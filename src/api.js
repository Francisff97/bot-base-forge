import { createHmac } from 'node:crypto';

/**
 * Client for the Base Forge platform Discord API:
 *
 *   GET  /api/discord/config    -> { ok, enabled, config: { guild_id,
 *                                    channels: { announcements, feedback } } }
 *   POST /api/discord/incoming  -> HMAC-SHA256 signed envelope { event, data }
 *                                    header: x-signature: <hex hmac of raw body>
 *     event "bot.hello"       data { guild_id, channels: { announcements, feedback } }
 *     event "discord.message" data { guild_id, message_id, kind, channel_id,
 *                                    channel_name, author_id, author_name,
 *                                    author_avatar, content, attachments,
 *                                    created_at (epoch ms) }
 *
 * The secret must match APP_WEBHOOK_SECRET (or DISCORD_WEBHOOK_SECRET)
 * on the platform. It is never logged.
 */
export function signBody(secret, rawBody) {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class PlatformApi {
  constructor({ baseUrl, webhookSecret, fetchImpl = fetch, timeoutMs = 10_000, retries = 3 }) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.webhookSecret = webhookSecret;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.retries = retries;
  }

  async #request(path, init) {
    let lastError;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        const res = await this.fetch(`${this.baseUrl}${path}`, {
          ...init,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (res.ok) return res;
        const body = await res.text().catch(() => '');
        const error = new Error(`platform ${path} responded ${res.status}: ${body.slice(0, 200)}`);
        // 4xx (bad signature, invalid payload, feature off) will not fix
        // itself by retrying; only retry transient 5xx / network errors.
        if (res.status < 500) throw error;
        lastError = error;
      } catch (error) {
        if (error.message?.startsWith('platform ')) throw error;
        lastError = error;
      }
      if (attempt < this.retries) await sleep(500 * 2 ** attempt);
    }
    throw lastError;
  }

  /** @returns {Promise<{guildId:string, announcementsChannelId:string, feedbackChannelId:string, enabled:boolean}>} */
  async fetchConfig() {
    const res = await this.#request('/api/discord/config', {
      headers: { accept: 'application/json' },
    });
    const json = await res.json();
    const config = json?.config ?? {};
    return {
      enabled: Boolean(json?.enabled),
      guildId: String(config.guild_id ?? ''),
      announcementsChannelId: String(config.channels?.announcements ?? ''),
      feedbackChannelId: String(config.channels?.feedback ?? ''),
    };
  }

  async postEvent(event, data) {
    if (!this.webhookSecret) {
      throw new Error('APP_WEBHOOK_SECRET is not set: cannot sign platform payloads');
    }
    const rawBody = JSON.stringify({ event, data });
    const res = await this.#request('/api/discord/incoming', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-signature': signBody(this.webhookSecret, rawBody),
      },
      body: rawBody,
    });
    return res.json().catch(() => ({ ok: true }));
  }

  botHello({ guildId, announcementsChannelId, feedbackChannelId }) {
    return this.postEvent('bot.hello', {
      guild_id: guildId,
      channels: {
        announcements: announcementsChannelId,
        feedback: feedbackChannelId,
      },
    });
  }

  syncMessage(payload) {
    return this.postEvent('discord.message', payload);
  }
}
