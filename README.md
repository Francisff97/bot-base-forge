# Base Forge Discord Bot

Discord bot for [Base Forge](https://demo.base-forge.com): slash commands with
violet brand embeds, plus automatic sync of the **announcements** and
**customer feedback** channels to the Base Forge platform, where they appear
on the website (`/announcements`, `/feedback`).

Built with [discord.js](https://discord.js.org) v14 on Node.js ≥ 20 (ESM, no
build step).

## Commands

| Command | Description |
|---|---|
| `/help` | What the bot does |
| `/ping` | WebSocket + round-trip latency |
| `/site` | Link to the Base Forge website |
| `/packs` | Link to base packs |
| `/announcements` | Link to announcements on the website |
| `/feedback` | Link to customer feedback on the website |
| `/sync status` | Sync status (Manage Server only) |
| `/sync bootstrap` | Re-sync the latest messages from both channels (Manage Server only) |

## How sync works

The bot talks to the platform's existing Discord API:

- `GET /api/discord/config` — guild and channel ids configured in
  **Admin → Add-ons → Discord** on the platform. The bot re-reads this every
  `CONFIG_REFRESH_MINUTES` minutes, so channel changes need no restart.
  Explicit `DISCORD_CHANNEL_*` env vars override the platform values.
- `POST /api/discord/incoming` — HMAC-SHA256 signed envelope
  (`x-signature: <hex hmac of the raw JSON body>`):
  - `bot.hello` on startup / config change, so the platform can drop
    messages from channels that are no longer configured;
  - `discord.message` for every created/edited message in the configured
    channels, and for the last `BOOTSTRAP_LIMIT` messages at startup
    (upsert by message id on the platform).

The signing secret must match `APP_WEBHOOK_SECRET` (or
`DISCORD_WEBHOOK_SECRET`) on the platform. It is never logged.

Known platform limitation: the API has no delete event, so deleting a message
on Discord does not remove it from the website.

## Setup

1. Create an application in the
   [Discord Developer Portal](https://discord.com/developers/applications).
2. **Bot** tab: create the bot, copy the token, and enable the privileged
   **Message Content Intent** (without it, synced messages arrive empty).
3. Invite the bot with scopes `bot` + `applications.commands` and permissions
   *View Channel*, *Send Messages*, *Embed Links*, *Read Message History*:
   `https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&scope=bot%20applications.commands&permissions=84992`
4. Configure the server/channel ids in the platform admin
   (**Admin → Add-ons → Discord**) and set the same webhook secret on both
   sides.
5. Configure and run:

```bash
cp .env.example .env   # fill in DISCORD_TOKEN, DISCORD_CLIENT_ID, APP_WEBHOOK_SECRET
npm install
npm run deploy-commands   # register slash commands (guild if DISCORD_GUILD_ID set, else global)
npm start
```

## Configuration

See [`.env.example`](.env.example) — every variable is documented there.
Highlights: `PLATFORM_BASE_URL` (default `https://demo.base-forge.com`),
`SYNC_ENABLED`, `SYNC_BOT_MESSAGES`, `BOOTSTRAP_LIMIT`,
`CONFIG_REFRESH_MINUTES`, optional `HEALTH_PORT` exposing `GET /healthz`.

## Development

```bash
npm test    # node:test unit tests (config, HMAC signing, sync mapping, commands)
npm run lint
npm run check
```

## Docker

```bash
docker build -t bot-base-forge .
docker run --env-file .env bot-base-forge
```

## Security

- Never commit `.env`; the token and webhook secret only live in the
  environment. Logs only report whether secrets are set, never their values.
- If a token leaks, reset it immediately in the Developer Portal.
