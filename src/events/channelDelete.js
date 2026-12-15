const { getTicket, closeTicket } = require('../utils/database');

module.exports = {
    name: 'channelDelete',
    async execute(channel) {
        // A ticket channel deleted with Discord's own "Delete Channel" action
        // never runs the Close button, so its row would stay open forever and
        // keep counting against the user's open-ticket limit.
        if (!channel?.id || !channel.guild) return;

        const ticket = getTicket.get(channel.id);
        if (!ticket || ticket.closed === 1) return;

        closeTicket.run(channel.id);
        console.log(`Ticket channel ${channel.id} was deleted; marked the ticket closed`);
    }
};
