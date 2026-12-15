const { test } = require('node:test');
const assert = require('node:assert/strict');

// Must be required before anything that loads src/utils/database so this file
// gets its own SQLite database instead of the shared data/bot.db.
require('./helpers/test-db');
const database = require('../src/utils/database');
const { checkGiveaways } = require('../src/utils/scheduler');

let sequence = 0;

function unique(prefix) {
    sequence += 1;
    return `${prefix}-${process.pid}-${Date.now()}-${sequence}`;
}

test('overlapping giveaway ticks process an expired giveaway once', async () => {
    const messageId = unique('giveaway-message');
    const channelId = unique('giveaway-channel');
    database.insertGiveaway.run(messageId, channelId, 'guild-1', 'Prize', 1, Date.now() - 1000, 'host-1');

    try {
        let fetchCalls = 0;
        let release;
        const gate = new Promise(resolve => {
            release = resolve;
        });
        const client = {
            channels: {
                fetch: async () => {
                    fetchCalls += 1;
                    await gate;
                    return null;
                }
            }
        };

        // The first tick hangs inside channels.fetch; the second tick starts
        // before it finishes and must not read the same ended = 0 row again.
        const first = checkGiveaways(client);
        const second = checkGiveaways(client);
        release();
        await Promise.all([first, second]);

        assert.equal(fetchCalls, 1, 'the second tick must not process the same giveaway');

        const row = database.db.prepare('SELECT ended FROM giveaways WHERE message_id = ?').get(messageId);
        assert.equal(row.ended, 1);
    } finally {
        database.db.prepare('DELETE FROM giveaways WHERE message_id = ?').run(messageId);
    }
});

test('a tick after the previous one finished still processes new giveaways', async () => {
    const firstId = unique('giveaway-message');
    const secondId = unique('giveaway-message');
    database.insertGiveaway.run(firstId, unique('giveaway-channel'), 'guild-1', 'Prize', 1, Date.now() - 1000, 'host-1');

    try {
        let fetchCalls = 0;
        const client = { channels: { fetch: async () => (fetchCalls += 1, null) } };

        await checkGiveaways(client);
        assert.equal(fetchCalls, 1);

        database.insertGiveaway.run(secondId, unique('giveaway-channel'), 'guild-1', 'Prize', 1, Date.now() - 1000, 'host-1');
        await checkGiveaways(client);
        assert.equal(fetchCalls, 2, 'the guard must be released after a tick completes');
    } finally {
        database.db.prepare('DELETE FROM giveaways WHERE message_id IN (?, ?)').run(firstId, secondId);
    }
});
