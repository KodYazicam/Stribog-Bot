const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const { colors } = require('../config/config');
const { getGiveaway, getGiveawayEntries, addGiveawayEntry, removeGiveawayEntry, checkGiveawayEntry } = require('../utils/database');

module.exports = {
    async execute(interaction) {
        const messageId = interaction.message?.id;
        const giveaway = messageId ? getGiveaway.get(messageId) : null;

        if (!giveaway) {
            return interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(colors.danger)
                        .setDescription('This giveaway no longer exists.')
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

        const existingEntry = checkGiveawayEntry.get(giveaway.id, interaction.user.id);

        if (existingEntry) {
            removeGiveawayEntry.run(giveaway.id, interaction.user.id);
            const entries = getGiveawayEntries.all(giveaway.id);
            await interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(colors.warning)
                        .setDescription(`You have left the giveaway for **${giveaway.prize}**`)
                        .addFields({ name: 'Current Entries', value: `${entries.length}`, inline: true })
                ],
                ephemeral: true
            });
            await updateEntryCount(interaction, entries.length);
            return;
        }

        addGiveawayEntry.run(giveaway.id, interaction.user.id, Date.now());
        const entries = getGiveawayEntries.all(giveaway.id);
        await interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(colors.success)
                    .setTitle('🎉 Entered!')
                    .setDescription(`You have entered the giveaway for **${giveaway.prize}**`)
                    .addFields({ name: 'Current Entries', value: `${entries.length}`, inline: true })
            ],
            ephemeral: true
        });
        await updateEntryCount(interaction, entries.length);
    }
};

async function updateEntryCount(interaction, count) {
    try {
        const existing = interaction.message?.components?.[0]?.components?.[0];
        if (!existing) return;
        // Message components are read-only structures: setLabel() only exists on
        // ButtonBuilder. Rebuild the button instead of mutating the received one.
        const button = new ButtonBuilder()
            .setCustomId(existing.customId)
            .setLabel(`Enter (${count})`)
            .setStyle(existing.style ?? ButtonStyle.Primary)
            .setDisabled(Boolean(existing.disabled));
        if (existing.emoji) button.setEmoji(existing.emoji);
        await interaction.message.edit({
            components: [new ActionRowBuilder().addComponents(button)]
        });
    } catch (error) {
        // A deleted message is expected, but a programming error must not
        // disappear: log it instead of failing the whole button interaction.
        console.error('Giveaway entry-count update failed:', error);
    }
}
