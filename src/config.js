/**
 * Environment parsing. Never log secret values: only presence is reported.
 */

const SNOWFLAKE = /^\d{17,20}$/;

function optionalSnowflake(env, name) {
  const value = (env[name] ?? '').trim();
  if (!value) return '';
  if (!SNOWFLAKE.test(value)) {
    throw new Error(`${name} must be a Discord snowflake id (17-20 digits)`);
  }
  return value;
}

function bool(env, name, fallback) {
  const value = (env[name] ?? '').trim().toLowerCase();
  if (!value) return fallback;
  if (['1', 'true', 'yes', 'on'].includes(value)) return true;
  if (['0', 'false', 'no', 'off'].includes(value)) return false;
  throw new Error(`${name} must be a boolean (true/false)`);
}

function intInRange(env, name, fallback, min, max) {
  const raw = (env[name] ?? '').trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function url(env, name, fallback) {
  const raw = (env[name] ?? '').trim() || fallback;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`${name} must use http or https`);
  }
  return raw.replace(/\/+$/, '');
}

/**
 * @param {Record<string,string|undefined>} env
 * @param {{requireToken?: boolean}} [options] deploy-commands needs the token too.
 */
export function loadConfig(env = process.env, { requireToken = true } = {}) {
  const token = (env.DISCORD_TOKEN ?? '').trim();
  if (requireToken && !token) {
    throw new Error('DISCORD_TOKEN is required (see .env.example)');
  }
  const clientId = optionalSnowflake(env, 'DISCORD_CLIENT_ID');
  if (requireToken && !clientId) {
    throw new Error('DISCORD_CLIENT_ID is required (see .env.example)');
  }

  return Object.freeze({
    token,
    clientId,
    // Optional: when set, slash commands are registered to this guild only
    // (instant) instead of globally (up to ~1h propagation).
    guildId: optionalSnowflake(env, 'DISCORD_GUILD_ID'),
    // Optional overrides; when empty the bot reads them from the platform
    // API (GET /api/discord/config), which mirrors Admin > Add-ons > Discord.
    announcementsChannelId: optionalSnowflake(env, 'DISCORD_CHANNEL_ANNOUNCEMENTS'),
    feedbackChannelId: optionalSnowflake(env, 'DISCORD_CHANNEL_FEEDBACK'),

    platformBaseUrl: url(env, 'PLATFORM_BASE_URL', 'https://demo.base-forge.com'),
    // Must match APP_WEBHOOK_SECRET / DISCORD_WEBHOOK_SECRET on the platform.
    webhookSecret: (env.APP_WEBHOOK_SECRET ?? env.DISCORD_WEBHOOK_SECRET ?? '').trim(),

    syncEnabled: bool(env, 'SYNC_ENABLED', true),
    syncBotMessages: bool(env, 'SYNC_BOT_MESSAGES', true),
    bootstrapLimit: intInRange(env, 'BOOTSTRAP_LIMIT', 50, 0, 100),
    configRefreshMinutes: intInRange(env, 'CONFIG_REFRESH_MINUTES', 15, 1, 1440),
    healthPort: intInRange(env, 'HEALTH_PORT', 0, 0, 65535),
    logLevel: (env.LOG_LEVEL ?? 'info').trim().toLowerCase(),
  });
}

/** Safe summary for logs: booleans for secrets, never the values. */
export function describeConfig(config) {
  return {
    platformBaseUrl: config.platformBaseUrl,
    guildId: config.guildId || '(global commands)',
    syncEnabled: config.syncEnabled,
    hasToken: Boolean(config.token),
    hasWebhookSecret: Boolean(config.webhookSecret),
    bootstrapLimit: config.bootstrapLimit,
    healthPort: config.healthPort || 'off',
  };
}
