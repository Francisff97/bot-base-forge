/**
 * Mapping between Discord messages and the platform payload, plus the
 * channel -> kind routing. Pure functions where possible so they are
 * unit-testable without a Discord connection.
 */

export const KIND = Object.freeze({
  announcement: 'announcement',
  feedback: 'feedback',
});

/** Which kind a channel syncs as, or null when the channel is not synced. */
export function kindForChannel(channelId, channels) {
  if (!channelId) return null;
  if (channelId === channels.announcementsChannelId) return KIND.announcement;
  if (channelId === channels.feedbackChannelId) return KIND.feedback;
  return null;
}

/**
 * Resolve effective channel ids: explicit env overrides win, otherwise the
 * values published by the platform (Admin > Add-ons > Discord) are used.
 */
export function resolveChannels(envConfig, remoteConfig) {
  return {
    guildId: envConfig.guildId || remoteConfig?.guildId || '',
    announcementsChannelId:
      envConfig.announcementsChannelId || remoteConfig?.announcementsChannelId || '',
    feedbackChannelId:
      envConfig.feedbackChannelId || remoteConfig?.feedbackChannelId || '',
  };
}

/** Build the `data` payload for a `discord.message` event. */
export function messageToPayload(message, kind) {
  const attachments = message.attachments
    ? [...message.attachments.values()].map((a) => ({
        url: a.url,
        name: a.name ?? null,
        content_type: a.contentType ?? null,
      }))
    : [];
  // Embed-only posts (e.g. webhook announcements) have empty content;
  // fall back to the embed title/description so the site shows something.
  let content = message.content ?? '';
  if (!content && message.embeds?.length) {
    content = message.embeds
      .map((e) => [e.title, e.description].filter(Boolean).join('\n'))
      .filter(Boolean)
      .join('\n\n');
  }
  return {
    guild_id: message.guildId ?? '',
    message_id: message.id,
    kind,
    channel_id: message.channelId,
    channel_name: message.channel?.name ?? '',
    author_id: message.author?.id ?? '',
    author_name: message.author?.username ?? '',
    author_avatar: message.author?.displayAvatarURL?.() ?? '',
    content,
    attachments,
    created_at: message.createdTimestamp,
  };
}

/** Should this message be synced at all? */
export function shouldSync(message, { channels, selfId, syncBotMessages }) {
  if (!message?.guildId) return false; // DMs are never synced
  if (message.author?.id === selfId) return false; // never sync ourselves
  if (message.author?.bot && !syncBotMessages) return false;
  if (message.system) return false;
  return kindForChannel(message.channelId, channels) !== null;
}

export class SyncState {
  constructor() {
    this.channels = { guildId: '', announcementsChannelId: '', feedbackChannelId: '' };
    this.lastSyncAt = null;
    this.lastError = null;
    this.syncedCount = 0;
  }

  recordSuccess() {
    this.lastSyncAt = Date.now();
    this.lastError = null;
    this.syncedCount++;
  }

  recordError(error) {
    this.lastError = error?.message ?? String(error);
  }
}
