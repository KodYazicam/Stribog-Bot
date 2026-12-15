const { EmbedBuilder } = require('discord.js');
const { colors } = require('../config/config');
const { 
    getActiveGiveaways, 
    getAllActiveGiveaways,
    getGiveawayEntries, 
    endGiveaway, 
    deleteGiveawayEntries,
    getReminders,
    deleteReminder
} = require('./database');

async function processEndedGiveaways(client) {
    const now = Date.now();
    const endedGiveaways = getActiveGiveaways.all(now);

    for (const giveaway of endedGiveaways) {
        try {
            const channel = await client.channels.fetch(giveaway.channel_id).catch(() => null);
            if (!channel) {
                endGiveaway.run(giveaway.message_id);
                continue;
            }

            const message = await channel.messages.fetch(giveaway.message_id).catch(() => null);
            if (!message) {
                endGiveaway.run(giveaway.message_id);
                continue;
            }

            const entries = getGiveawayEntries.all(giveaway.id);
            
            let winners = [];
            if (entries.length > 0) {
                const shuffled = [...entries];
                for (let i = shuffled.length - 1; i > 0; i -= 1) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
                }
                winners = shuffled.slice(0, Math.min(giveaway.winners, entries.length));
            }

            const embed = EmbedBuilder.from(message.embeds[0])
                .setColor(colors.danger)
                .setTitle('🎉 Giveaway Ended!')
                .setFooter({ text: 'Giveaway ended' });

            if (winners.length > 0) {
                const winnerMentions = winners.map(w => `<@${w.user_id}>`).join(', ');
                embed.setDescription(`**Prize:** ${giveaway.prize}\n\n**Winners:** ${winnerMentions}`);
                
                await channel.send({
                    content: `🎉 Congratulations ${winnerMentions}! You won **${giveaway.prize}**!`,
                    reply: { messageReference: giveaway.message_id }
                });
            } else {
                embed.setDescription(`**Prize:** ${giveaway.prize}\n\n**Winners:** No valid entries`);
            }

            await message.edit({ embeds: [embed], components: [] });
            endGiveaway.run(giveaway.message_id);
            
        } catch (error) {
            console.error('Giveaway end error:', error);
            endGiveaway.run(giveaway.message_id);
        }
    }
}

// Overlapping giveaway ticks would read the same ended = 0 rows before either
// tick marks them ended, so both would announce winners and end the giveaway.
let giveawaysRunning = false;

async function checkGiveaways(client) {
    if (giveawaysRunning) return;
    giveawaysRunning = true;
    try {
        await processEndedGiveaways(client);
    } finally {
        giveawaysRunning = false;
    }
}

// Keep a slow tick from overlapping the next one: without this, a reminder
// whose delivery hangs would be fetched again by the next interval and could
// be sent twice.
let remindersRunning = false;

async function checkReminders(client) {
    if (remindersRunning) return;
    remindersRunning = true;

    try {
        const now = Date.now();
        const dueReminders = getReminders.all(now);
        const seen = new Set();

        for (const reminder of dueReminders) {
            // Never process the same row twice in one tick, even if the query
            // ever returns duplicates.
            if (seen.has(reminder.id)) continue;
            seen.add(reminder.id);

            try {
                const channel = await client.channels.fetch(reminder.channel_id).catch(() => null);
                const user = await client.users.fetch(reminder.user_id).catch(() => null);

                const embed = new EmbedBuilder()
                    .setColor(colors.info)
                    .setTitle('⏰ Reminder!')
                    .setDescription(reminder.message)
                    .setTimestamp();

                let delivered = false;

                if (channel) {
                    try {
                        await channel.send({
                            content: `<@${reminder.user_id}>`,
                            embeds: [embed]
                        });
                        delivered = true;
                    } catch {
                        // Fall back to a DM below.
                    }
                }

                if (!delivered && user) {
                    try {
                        await user.send({ embeds: [embed] });
                        delivered = true;
                    } catch {
                        // Delivery failed; keep the row so the next tick retries.
                    }
                }

                if (delivered) {
                    deleteReminder.run(reminder.id);
                } else {
                    console.error(`Reminder ${reminder.id} could not be delivered; keeping it for the next tick`);
                }
            } catch (error) {
                // An unexpected error must not lose the reminder either.
                console.error('Reminder error:', error);
            }
        }
    } finally {
        remindersRunning = false;
    }
}

function startScheduler(client) {
    setInterval(() => checkGiveaways(client), 10000);
    setInterval(() => checkReminders(client), 30000);
    
    console.log('Scheduler started');
}

module.exports = { startScheduler, checkGiveaways, checkReminders };
