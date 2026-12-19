import { createServer } from 'node:http';
import { ActivityType, Client, Events, GatewayIntentBits } from 'discord.js';
import { loadConfig, describeConfig } from './config.js';
import { PlatformApi } from './api.js';
import { handleInteraction } from './commands.js';
import { kindForChannel, messageToPayload, resolveChannels, shouldSync, SyncState } from './sync.js';

// Load .env when present (Node >= 20.12); real env vars always win.
try {
  process.loadEnvFile();
} catch {
  /* no .env file: rely on the environment */
}

const config = loadConfig();
const api = new PlatformApi({ baseUrl: config.platformBaseUrl, webhookSecret: config.webhookSecret });
const state = new SyncState();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    // Privileged: enable "Message Content Intent" in the Developer Portal,
    // otherwise message.content arrives empty and sync stores blanks.
    GatewayIntentBits.MessageContent,
  ],
});

async function refreshChannels({ hello = false } = {}) {
  let remote = null;
  try {
    remote = await api.fetchConfig();
  } catch (error) {
    console.warn(`[sync] could not fetch platform config: ${error.message}`);
  }
  const previous = JSON.stringify(state.channels);
  state.channels = resolveChannels(config, remote);
  const changed = JSON.stringify(state.channels) !== previous;
  if (changed) {
    console.log('[sync] channels:', {
      guildId: state.channels.guildId || '(none)',
      announcements: state.channels.announcementsChannelId || '(none)',
      feedback: state.channels.feedbackChannelId || '(none)',
    });
  }
  if (config.syncEnabled && state.channels.guildId && (hello || changed)) {
    // bot.hello tells the platform which channels are current, so it can
    // drop messages from channels that are no longer configured.
    await api.botHello(state.channels);
    state.recordSuccess();
  }
  return changed;
}

async function syncMessage(message) {
  const kind = kindForChannel(message.channelId, state.channels);
  if (!kind) return false;
  await api.syncMessage(messageToPayload(message, kind));
  state.recordSuccess();
  return true;
}

/** Re-sync the latest messages of both configured channels. Returns count. */
async function bootstrap() {
  if (!config.syncEnabled) return 0;
  if (config.bootstrapLimit === 0) return 0;
  let count = 0;
  for (const channelId of [state.channels.announcementsChannelId, state.channels.feedbackChannelId]) {
    if (!channelId) continue;
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) {
      console.warn(`[sync] channel ${channelId} not reachable (bot in guild? permissions?)`);
      continue;
    }
    const messages = await channel.messages.fetch({ limit: config.bootstrapLimit });
    // Oldest first so the platform ends up with chronological upserts.
    for (const message of [...messages.values()].reverse()) {
      if (!shouldSync(message, { channels: state.channels, selfId: client.user.id, syncBotMessages: config.syncBotMessages })) continue;
      if (await syncMessage(message)) count++;
    }
  }
  console.log(`[sync] bootstrap synced ${count} message(s)`);
  return count;
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`[bot] logged in as ${readyClient.user.tag}`);
  console.log('[bot] config:', describeConfig(config));
  readyClient.user.setActivity('Base Forge', { type: ActivityType.Watching });
  if (!config.syncEnabled) {
    console.log('[sync] disabled (SYNC_ENABLED=false)');
    return;
  }
  if (!config.webhookSecret) {
    console.warn('[sync] APP_WEBHOOK_SECRET not set: sync will fail until it matches the platform secret');
  }
  try {
    await refreshChannels({ hello: true });
    await bootstrap();
  } catch (error) {
    state.recordError(error);
    console.error(`[sync] startup sync failed: ${error.message}`);
  }
  setInterval(() => {
    refreshChannels().catch((error) => {
      state.recordError(error);
      console.warn(`[sync] config refresh failed: ${error.message}`);
    });
  }, config.configRefreshMinutes * 60_000).unref();
});

for (const event of [Events.MessageCreate, Events.MessageUpdate]) {
  client.on(event, async (_oldOrMessage, maybeNew) => {
    const message = maybeNew ?? _oldOrMessage;
    if (!config.syncEnabled || message.partial) return;
    if (!shouldSync(message, { channels: state.channels, selfId: client.user?.id, syncBotMessages: config.syncBotMessages })) return;
    try {
      await syncMessage(message);
    } catch (error) {
      state.recordError(error);
      console.error(`[sync] message ${message.id} failed: ${error.message}`);
    }
  });
}

// Note: the platform API has no delete event, so deletions on Discord are
// not propagated; remove stale rows from the platform admin if needed.

client.on(Events.InteractionCreate, (interaction) =>
  handleInteraction(interaction, { config, state, bootstrap }));

client.on(Events.Error, (error) => console.error('[bot] client error:', error.message));

if (config.healthPort > 0) {
  createServer((req, res) => {
    if (req.url === '/healthz') {
      const ok = client.isReady();
      res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok, lastSyncAt: state.lastSyncAt, synced: state.syncedCount }));
    } else {
      res.writeHead(404).end();
    }
  }).listen(config.healthPort, () => console.log(`[bot] health endpoint on :${config.healthPort}/healthz`));
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`[bot] ${signal}: shutting down`);
    client.destroy();
    process.exit(0);
  });
}

await client.login(config.token);
