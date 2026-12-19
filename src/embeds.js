import { EmbedBuilder } from 'discord.js';

/** Base Forge violet brand palette. */
export const BRAND = Object.freeze({
  violet: 0x7c3aed,
  violetLight: 0x8b5cf6,
  violetDark: 0x4c1d95,
});

export function baseEmbed({ title, description, url } = {}) {
  const embed = new EmbedBuilder()
    .setColor(BRAND.violet)
    .setFooter({ text: 'Base Forge' })
    .setTimestamp();
  if (title) embed.setTitle(title);
  if (description) embed.setDescription(description);
  if (url) embed.setURL(url);
  return embed;
}

export function helpEmbed(platformBaseUrl) {
  return baseEmbed({
    title: '⚒️ Base Forge — Commands',
    description:
      'Pro bases, packs and coaching for Clash of Clans.\n' +
      'Announcements and customer feedback posted in the configured channels ' +
      'are synced to the website automatically.',
    url: platformBaseUrl,
  }).addFields(
    { name: '/site', value: 'Open the Base Forge website', inline: true },
    { name: '/packs', value: 'Browse base packs', inline: true },
    { name: '/announcements', value: 'Latest announcements on the site', inline: true },
    { name: '/feedback', value: 'Customer feedback on the site', inline: true },
    { name: '/ping', value: 'Bot latency check', inline: true },
    { name: '/sync status', value: 'Sync status (staff)', inline: true },
  );
}

export function linkEmbed({ title, description, url, label }) {
  return baseEmbed({ title, description, url }).addFields({
    name: 'Link',
    value: `[${label}](${url})`,
  });
}

export function pingEmbed(websocketMs, roundTripMs) {
  return baseEmbed({ title: '🏓 Pong' }).addFields(
    { name: 'WebSocket', value: `${Math.round(websocketMs)} ms`, inline: true },
    { name: 'Round trip', value: `${Math.round(roundTripMs)} ms`, inline: true },
  );
}

export function syncStatusEmbed(status) {
  const yn = (v) => (v ? '✅' : '❌');
  return baseEmbed({ title: '🔄 Sync status' }).addFields(
    { name: 'Platform', value: status.platformBaseUrl },
    { name: 'Sync enabled', value: yn(status.syncEnabled), inline: true },
    { name: 'Webhook secret set', value: yn(status.hasWebhookSecret), inline: true },
    { name: 'Guild', value: status.guildId || '—', inline: true },
    { name: 'Announcements channel', value: status.announcementsChannelId ? `<#${status.announcementsChannelId}>` : 'not configured', inline: true },
    { name: 'Feedback channel', value: status.feedbackChannelId ? `<#${status.feedbackChannelId}>` : 'not configured', inline: true },
    { name: 'Last sync', value: status.lastSyncAt ? `<t:${Math.floor(status.lastSyncAt / 1000)}:R>` : 'never' },
    ...(status.lastError ? [{ name: 'Last error', value: status.lastError.slice(0, 500) }] : []),
  );
}

export function errorEmbed(message) {
  return baseEmbed({ title: '⚠️ Something went wrong', description: message })
    .setColor(BRAND.violetDark);
}
