import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { loadConfig, describeConfig } from '../src/config.js';
import { PlatformApi, signBody } from '../src/api.js';
import { kindForChannel, messageToPayload, resolveChannels, shouldSync } from '../src/sync.js';
import { commandData } from '../src/commands.js';
import { BRAND, helpEmbed } from '../src/embeds.js';

const CHANNELS = {
  guildId: '111111111111111111',
  announcementsChannelId: '222222222222222222',
  feedbackChannelId: '333333333333333333',
};

test('config: defaults point at the demo platform, secrets not described', () => {
  const config = loadConfig({ DISCORD_TOKEN: 'secret-token', DISCORD_CLIENT_ID: CHANNELS.guildId });
  assert.equal(config.platformBaseUrl, 'https://demo.base-forge.com');
  assert.equal(config.syncEnabled, true);
  const described = JSON.stringify(describeConfig(config));
  assert.ok(!described.includes('secret-token'));
});

test('config: rejects missing token and malformed snowflakes', () => {
  assert.throws(() => loadConfig({}), /DISCORD_TOKEN/);
  assert.throws(
    () => loadConfig({ DISCORD_TOKEN: 'x', DISCORD_CLIENT_ID: 'not-an-id' }),
    /snowflake/,
  );
});

test('signBody is hex HMAC-SHA256 of the raw body', () => {
  const expected = createHmac('sha256', 's3cret').update('{"a":1}').digest('hex');
  assert.equal(signBody('s3cret', '{"a":1}'), expected);
});

test('api: fetchConfig maps the platform payload', async () => {
  const api = new PlatformApi({
    baseUrl: 'https://demo.base-forge.com/',
    webhookSecret: 's',
    fetchImpl: async (url) => {
      assert.equal(url, 'https://demo.base-forge.com/api/discord/config');
      return Response.json({
        ok: true,
        enabled: true,
        config: { guild_id: '1', channels: { announcements: '2', feedback: '3' } },
      });
    },
  });
  assert.deepEqual(await api.fetchConfig(), {
    enabled: true,
    guildId: '1',
    announcementsChannelId: '2',
    feedbackChannelId: '3',
  });
});

test('api: postEvent signs the exact raw body; 4xx is not retried', async () => {
  let calls = 0;
  const api = new PlatformApi({
    baseUrl: 'https://example.test',
    webhookSecret: 's3cret',
    fetchImpl: async (_url, init) => {
      calls++;
      assert.equal(init.headers['x-signature'], signBody('s3cret', init.body));
      assert.deepEqual(JSON.parse(init.body), { event: 'bot.hello', data: { guild_id: '1' } });
      return new Response('{"ok":false}', { status: 401 });
    },
  });
  await assert.rejects(() => api.postEvent('bot.hello', { guild_id: '1' }), /401/);
  assert.equal(calls, 1);
});

test('api: postEvent without a secret fails before any request', async () => {
  const api = new PlatformApi({
    baseUrl: 'https://example.test',
    webhookSecret: '',
    fetchImpl: async () => { throw new Error('must not be called'); },
  });
  await assert.rejects(() => api.syncMessage({}), /APP_WEBHOOK_SECRET/);
});

test('sync routing: channel ids map to kinds, others are ignored', () => {
  assert.equal(kindForChannel(CHANNELS.announcementsChannelId, CHANNELS), 'announcement');
  assert.equal(kindForChannel(CHANNELS.feedbackChannelId, CHANNELS), 'feedback');
  assert.equal(kindForChannel('999999999999999999', CHANNELS), null);
  assert.equal(kindForChannel('', CHANNELS), null);
});

test('resolveChannels: env overrides win over platform config', () => {
  const resolved = resolveChannels(
    { guildId: '', announcementsChannelId: '999999999999999999', feedbackChannelId: '' },
    CHANNELS,
  );
  assert.equal(resolved.announcementsChannelId, '999999999999999999');
  assert.equal(resolved.feedbackChannelId, CHANNELS.feedbackChannelId);
  assert.equal(resolved.guildId, CHANNELS.guildId);
});

function fakeMessage(overrides = {}) {
  return {
    id: '444444444444444444',
    guildId: CHANNELS.guildId,
    channelId: CHANNELS.announcementsChannelId,
    channel: { name: 'announcements' },
    author: { id: '555555555555555555', username: 'milo', bot: false, displayAvatarURL: () => 'https://cdn.example/a.png' },
    content: 'New War Base Pack is live!',
    attachments: new Map(),
    embeds: [],
    createdTimestamp: 1_700_000_000_000,
    system: false,
    ...overrides,
  };
}

test('messageToPayload matches the platform contract', () => {
  const payload = messageToPayload(fakeMessage(), 'announcement');
  assert.deepEqual(payload, {
    guild_id: CHANNELS.guildId,
    message_id: '444444444444444444',
    kind: 'announcement',
    channel_id: CHANNELS.announcementsChannelId,
    channel_name: 'announcements',
    author_id: '555555555555555555',
    author_name: 'milo',
    author_avatar: 'https://cdn.example/a.png',
    content: 'New War Base Pack is live!',
    attachments: [],
    created_at: 1_700_000_000_000,
  });
});

test('messageToPayload falls back to embed text for webhook posts', () => {
  const payload = messageToPayload(
    fakeMessage({ content: '', embeds: [{ title: 'Sale', description: '-20% today' }] }),
    'announcement',
  );
  assert.equal(payload.content, 'Sale\n-20% today');
});

test('shouldSync: skips DMs, self, system and unconfigured channels', () => {
  const opts = { channels: CHANNELS, selfId: '666666666666666666', syncBotMessages: true };
  assert.equal(shouldSync(fakeMessage(), opts), true);
  assert.equal(shouldSync(fakeMessage({ guildId: null }), opts), false);
  assert.equal(shouldSync(fakeMessage({ channelId: '999999999999999999' }), opts), false);
  assert.equal(shouldSync(fakeMessage({ system: true }), opts), false);
  const self = fakeMessage();
  self.author = { ...self.author, id: opts.selfId, bot: true };
  assert.equal(shouldSync(self, opts), false);
  const otherBot = fakeMessage();
  otherBot.author = { ...otherBot.author, bot: true };
  assert.equal(shouldSync(otherBot, opts), true);
  assert.equal(shouldSync(otherBot, { ...opts, syncBotMessages: false }), false);
});

test('slash commands are well-formed and English', () => {
  const names = commandData.map((c) => c.name);
  assert.deepEqual(names, ['help', 'ping', 'site', 'packs', 'announcements', 'feedback', 'sync']);
  for (const command of commandData) {
    assert.ok(command.description.length > 0, command.name);
  }
  const sync = commandData.find((c) => c.name === 'sync');
  assert.deepEqual(sync.options.map((o) => o.name), ['status', 'bootstrap']);
});

test('embeds use the violet brand color', () => {
  const json = helpEmbed('https://demo.base-forge.com').toJSON();
  assert.equal(json.color, BRAND.violet);
  assert.match(json.title, /Base Forge/);
});
