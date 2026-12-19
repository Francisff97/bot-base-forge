import { REST, Routes } from 'discord.js';
import { loadConfig } from './config.js';
import { commandData } from './commands.js';

try {
  process.loadEnvFile();
} catch {
  /* no .env file: rely on the environment */
}

const config = loadConfig();
const rest = new REST().setToken(config.token);

// Guild commands appear instantly (best while developing / single server);
// global commands can take up to ~1 hour to propagate.
const route = config.guildId
  ? Routes.applicationGuildCommands(config.clientId, config.guildId)
  : Routes.applicationCommands(config.clientId);

const result = await rest.put(route, { body: commandData });
console.log(
  `Registered ${result.length} slash command(s) ` +
    (config.guildId ? `to guild ${config.guildId}` : 'globally'),
);
