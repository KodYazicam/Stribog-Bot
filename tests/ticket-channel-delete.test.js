const { test } = require('node:test');
const assert = require('node:assert/strict');

require('./helpers/test-db');
const database = require('../src/utils/database');
const channelDelete = require('../src/events/channelDelete');

let sequence = 0;

function unique(prefix) {
    sequence += 1;
    return `${prefix}-${process.pid}-${Date.now()}-${sequence}`;
}

test('deleting a ticket channel marks its ticket closed', async () => {
    const channelId = unique('ticket-channel');
    const guildId = unique('ticket-guild');
    database.insertTicket.run(channelId, guildId, 'user-1', Date.now());

    try {
        assert.equal(database.getTicket.get(channelId).closed, 0);

        await channelDelete.execute({ id: channelId, guild: { id: guildId } });

        assert.equal(database.getTicket.get(channelId).closed, 1);
    } finally {
        database.db.prepare('DELETE FROM tickets WHERE channel_id = ?').run(channelId);
    }
});

test('deleting a non-ticket channel leaves tickets untouched', async () => {
    const channelId = unique('ticket-channel');
    const guildId = unique('ticket-guild');
    database.insertTicket.run(channelId, guildId, 'user-1', Date.now());

    try {
        await channelDelete.execute({ id: unique('other-channel'), guild: { id: guildId } });
        assert.equal(database.getTicket.get(channelId).closed, 0);
    } finally {
        database.db.prepare('DELETE FROM tickets WHERE channel_id = ?').run(channelId);
    }
});

test('a DM or already closed ticket is ignored', async () => {
    const channelId = unique('ticket-channel');
    const guildId = unique('ticket-guild');
    database.insertTicket.run(channelId, guildId, 'user-1', Date.now());
    database.closeTicket.run(channelId);

    try {
        // No guild: a DM channel delete must not touch ticket rows.
        await channelDelete.execute({ id: channelId, guild: null });
        assert.equal(database.getTicket.get(channelId).closed, 1);

        // Idempotent for an already closed ticket.
        await channelDelete.execute({ id: channelId, guild: { id: guildId } });
        assert.equal(database.getTicket.get(channelId).closed, 1);
    } finally {
        database.db.prepare('DELETE FROM tickets WHERE channel_id = ?').run(channelId);
    }
});
