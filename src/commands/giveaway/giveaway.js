const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { colors } = require('../../config/config');
const { insertGiveaway, getGiveaway, getGiveawayEntries, endGiveaway } = require('../../utils/database');

// Message IDs are global snowflakes, so a lookup by ID alone can resolve to a
// row owned by another guild. Treat a foreign row exactly like a missing one:
// the caller learns nothing and no cross-guild state is touched.
function getOwnedGiveaway(interaction, messageId) {
    const giveaway = getGiveaway.get(messageId);
    if (!giveaway) return null;
    if (!interaction.guild || String(giveaway.guild_id) !== String(interaction.guild.id)) return null;
    return giveaway;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('giveaway')
        .setDescription('Manage giveaways')
        .addSubcommand(subcommand =>
            subcommand
                .setName('start')
                .setDescription('Start a new giveaway')
                .addStringOption(option =>
                    option.setName('prize')
                        .setDescription('What are you giving away?')
                        .setRequired(true))
                .addStringOption(option =>
                    option.setName('duration')
                        .setDescription('Duration (e.g., 1h, 1d, 1w)')
                        .setRequired(true))
                .addIntegerOption(option =>
                    option.setName('winners')
                        .setDescription('Number of winners')
                        .setMinValue(1)
                        .setMaxValue(20)
                        .setRequired(false)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('end')
                .setDescription('End a giveaway early')
                .addStringOption(option =>
                    option.setName('message_id')
                        .setDescription('The giveaway message ID')
                        .setRequired(true)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('reroll')
                .setDescription('Reroll a giveaway')
                .addStringOption(option =>
                    option.setName('message_id')
                        .setDescription('The giveaway message ID')
                        .setRequired(true)))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    
    cooldown: 5,
    
    async execute(interaction, client) {
        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'start') {
            const prize = interaction.options.getString('prize');
            const durationStr = interaction.options.getString('duration');
            const winners = interaction.options.getInteger('winners') || 1;

            const duration = parseDuration(durationStr);
            if (!duration) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(colors.danger)
                            .setDescription('Invalid duration. Use 1m, 1h, 1d, or 1w (maximum 365d).')
                    ],
                    ephemeral: true
                });
            }

            const endTime = Date.now() + duration;

            const embed = new EmbedBuilder()
                .setColor(colors.primary)
                .setTitle('🎉 GIVEAWAY 🎉')
                .setDescription(`**Prize:** ${prize}\n\n**Winners:** ${winners}\n**Ends:** <t:${Math.floor(endTime / 1000)}:R>\n**Hosted by:** ${interaction.user}`)
                .setFooter({ text: 'Click the button below to enter!' })
                .setTimestamp(endTime);

            const row = new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setCustomId('giveaway_enter')
                        .setLabel('Enter (0)')
                        .setStyle(ButtonStyle.Success)
                        .setEmoji('🎉')
                );

            const message = await interaction.channel.send({ embeds: [embed], components: [row] });

            insertGiveaway.run(
                message.id,
                interaction.channel.id,
                interaction.guild.id,
                prize,
                winners,
                endTime,
                interaction.user.id
            );

            await interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(colors.success)
                        .setDescription(`Giveaway started! [Jump to message](${message.url})`)
                ],
                ephemeral: true
            });

        } else if (subcommand === 'end') {
            const messageId = interaction.options.getString('message_id');
            const giveaway = getOwnedGiveaway(interaction, messageId);

            if (!giveaway) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(colors.danger)
                            .setDescription('Giveaway not found.')
                    ],
                    ephemeral: true
                });
            }

            if (giveaway.ended) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(colors.warning)
                            .setDescription('This giveaway has already ended.')
                    ],
                    ephemeral: true
                });
            }

            const result = await endGiveawayNow(client, giveaway);

            if (!result.ok) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(colors.warning)
                            .setDescription('The giveaway message no longer exists. The giveaway has been marked as ended.')
                    ],
                    ephemeral: true
                });
            }

            await interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(colors.success)
                        .setDescription('Giveaway ended!')
                ],
                ephemeral: true
            });

        } else if (subcommand === 'reroll') {
            const messageId = interaction.options.getString('message_id');
            const giveaway = getOwnedGiveaway(interaction, messageId);

            if (!giveaway) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(colors.danger)
                            .setDescription('Giveaway not found.')
                    ],
                    ephemeral: true
                });
            }

            if (!giveaway.ended) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(colors.warning)
                            .setDescription('This giveaway has not ended yet.')
                    ],
                    ephemeral: true
                });
            }

            const channel = await client.channels.fetch(giveaway.channel_id).catch(() => null);
            if (!channel) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(colors.danger)
                            .setDescription('The giveaway message no longer exists.')
                    ],
                    ephemeral: true
                });
            }

            const message = await channel.messages.fetch(messageId).catch(() => null);
            if (!message) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(colors.danger)
                            .setDescription('The giveaway message no longer exists.')
                    ],
                    ephemeral: true
                });
            }

            const entries = getGiveawayEntries.all(giveaway.id);
            if (entries.length === 0) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(colors.warning)
                            .setDescription('No valid entries.')
                    ],
                    ephemeral: true
                });
            }

            const winners = pickWinners(entries, giveaway.winners);
            const winnerMentions = winners.map(w => `<@${w.user_id}>`).join(', ');
            const winnerLabel = winners.length === 1 ? 'New winner' : 'New winners';

            await channel.send({
                content: `🎉 Congratulations ${winnerMentions}! You won the reroll for **${giveaway.prize}**!`
            });

            await interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(colors.success)
                        .setDescription(`Rerolled! ${winnerLabel}: ${winnerMentions}`)
                ],
                ephemeral: true
            });
        }
    }
};

// Discord timestamps and the scheduler both stop being useful past a year, and
// an overflowing duration (e.g. 100000000w) makes EmbedBuilder.setTimestamp()
// throw a RangeError before the giveaway is stored. Cap it like /reminder does.
const MAX_GIVEAWAY_DURATION = 365 * 24 * 60 * 60 * 1000;

function parseDuration(str) {
    const match = str.match(/^(\d+)(m|h|d|w)$/);
    if (!match) return null;

    const value = parseInt(match[1]);
    const unit = match[2];

    const multipliers = {
        'm': 60 * 1000,
        'h': 60 * 60 * 1000,
        'd': 24 * 60 * 60 * 1000,
        'w': 7 * 24 * 60 * 60 * 1000
    };

    const duration = value * multipliers[unit];
    if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_GIVEAWAY_DURATION) return null;
    return duration;
}

// Draw the configured number of distinct winners, capped by the entry count.
// Used by both the natural/early end path and the reroll path so the announced
// winner count always matches the giveaway configuration.
function pickWinners(entries, count) {
    const shuffled = [...entries].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, Math.min(count, shuffled.length));
}

async function endGiveawayNow(client, giveaway) {
    const channel = await client.channels.fetch(giveaway.channel_id).catch(() => null);
    if (!channel) {
        endGiveaway.run(giveaway.message_id);
        return { ok: false, reason: 'missing_channel' };
    }

    const message = await channel.messages.fetch(giveaway.message_id).catch(() => null);
    if (!message) {
        endGiveaway.run(giveaway.message_id);
        return { ok: false, reason: 'missing_message' };
    }

    endGiveaway.run(giveaway.message_id);

    const embed = EmbedBuilder.from(message.embeds[0])
        .setColor(colors.danger)
        .setTitle('🎉 GIVEAWAY ENDED 🎉')
        .setFooter({ text: 'Giveaway ended' });

    const row = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId('giveaway_ended')
                .setLabel('Giveaway Ended')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(true)
        );

    await message.edit({ embeds: [embed], components: [row] });

    const entries = getGiveawayEntries.all(giveaway.id);

    if (entries.length === 0) {
        await channel.send({
            embeds: [
                new EmbedBuilder()
                    .setColor(colors.warning)
                    .setDescription(`No one entered the giveaway for **${giveaway.prize}**`)
            ]
        });
        return { ok: true };
    }

    const winners = pickWinners(entries, giveaway.winners);
    const winnerMentions = winners.map(w => `<@${w.user_id}>`).join(', ');

    await channel.send({
        content: `🎉 Congratulations ${winnerMentions}! You won **${giveaway.prize}**!`,
        embeds: [
            new EmbedBuilder()
                .setColor(colors.success)
                .setTitle('🎊 Winners!')
                .setDescription(`**Prize:** ${giveaway.prize}\n**Winners:** ${winnerMentions}`)
                .setTimestamp()
        ]
    });

    return { ok: true };
}

module.exports.endGiveawayNow = endGiveawayNow;
