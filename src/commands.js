import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { errorEmbed, helpEmbed, linkEmbed, pingEmbed, syncStatusEmbed } from './embeds.js';

/**
 * Slash command definitions + handlers.
 * Handlers receive a context: { config, state, bootstrap } so they stay
 * testable and free of module-level state.
 */
export const commandDefinitions = [
  new SlashCommandBuilder().setName('help').setDescription('What this bot does'),
  new SlashCommandBuilder().setName('ping').setDescription('Bot latency check'),
  new SlashCommandBuilder().setName('site').setDescription('Open the Base Forge website'),
  new SlashCommandBuilder().setName('packs').setDescription('Browse Base Forge base packs'),
  new SlashCommandBuilder()
    .setName('announcements')
    .setDescription('Latest announcements on the website'),
  new SlashCommandBuilder()
    .setName('feedback')
    .setDescription('Customer feedback on the website'),
  new SlashCommandBuilder()
    .setName('sync')
    .setDescription('Announcements/feedback sync (staff)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('status').setDescription('Show sync status'))
    .addSubcommand((s) =>
      s.setName('bootstrap').setDescription('Re-sync the latest messages from both channels')),
];

export const commandData = commandDefinitions.map((c) => c.toJSON());

const LINK_COMMANDS = {
  site: { title: '⚒️ Base Forge', description: 'Pro bases, packs and coaching.', path: '/', label: 'Open Base Forge' },
  packs: { title: '📦 Base packs', description: 'Ready-to-use base packs for every Town Hall.', path: '/packs', label: 'Browse packs' },
  announcements: { title: '📣 Announcements', description: 'The latest news, synced from Discord.', path: '/announcements', label: 'Read announcements' },
  feedback: { title: '⭐ Customer feedback', description: 'What customers say about Base Forge.', path: '/feedback', label: 'Read feedback' },
};

export async function handleInteraction(interaction, ctx) {
  if (!interaction.isChatInputCommand()) return;
  const { config, state } = ctx;
  const base = config.platformBaseUrl;

  try {
    switch (interaction.commandName) {
      case 'help':
        await interaction.reply({ embeds: [helpEmbed(base)] });
        break;
      case 'ping': {
        const sent = await interaction.reply({ embeds: [pingEmbed(interaction.client.ws.ping, 0)], fetchReply: true });
        const roundTrip = sent.createdTimestamp - interaction.createdTimestamp;
        await interaction.editReply({ embeds: [pingEmbed(interaction.client.ws.ping, roundTrip)] });
        break;
      }
      case 'site':
      case 'packs':
      case 'announcements':
      case 'feedback': {
        const link = LINK_COMMANDS[interaction.commandName];
        await interaction.reply({
          embeds: [linkEmbed({ ...link, url: `${base}${link.path}` })],
        });
        break;
      }
      case 'sync': {
        const sub = interaction.options.getSubcommand();
        if (sub === 'status') {
          await interaction.reply({
            ephemeral: true,
            embeds: [syncStatusEmbed({
              platformBaseUrl: base,
              syncEnabled: config.syncEnabled,
              hasWebhookSecret: Boolean(config.webhookSecret),
              guildId: state.channels.guildId,
              announcementsChannelId: state.channels.announcementsChannelId,
              feedbackChannelId: state.channels.feedbackChannelId,
              lastSyncAt: state.lastSyncAt,
              lastError: state.lastError,
            })],
          });
        } else if (sub === 'bootstrap') {
          await interaction.deferReply({ ephemeral: true });
          const count = await ctx.bootstrap();
          await interaction.editReply(`🔄 Bootstrap complete: ${count} message(s) synced to ${base}.`);
        }
        break;
      }
      default:
        await interaction.reply({ ephemeral: true, embeds: [errorEmbed('Unknown command.')] });
    }
  } catch (error) {
    console.error(`[commands] /${interaction.commandName} failed:`, error.message);
    const reply = { ephemeral: true, embeds: [errorEmbed('Please try again in a moment.')] };
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(reply).catch(() => {});
    } else {
      await interaction.reply(reply).catch(() => {});
    }
  }
}
