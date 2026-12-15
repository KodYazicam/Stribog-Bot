const { test } = require('node:test');
const assert = require('node:assert/strict');

// Must be required before anything that loads src/utils/database so this file
// gets its own SQLite database instead of the shared data/bot.db.
require('./helpers/test-db');
const database = require('../src/utils/database');
const { checkReminders } = require('../src/utils/scheduler');

let sequence = 0;

function unique(prefix) {
    sequence += 1;
    return `${prefix}-${process.pid}-${Date.now()}-${sequence}`;
}

function insertDueReminder() {
    const userId = unique('reminder-user');
    const channelId = unique('reminder-channel');
    const message = unique('reminder-message');
    const now = Date.now();
    const { lastInsertRowid } = database.insertReminder.run(userId, channelId, message, now - 1000, now);
    return { id: lastInsertRowid, userId, channelId, message };
}

function reminderExists(id) {
    return Boolean(database.db.prepare('SELECT 1 FROM reminders WHERE id = ?').get(id));
}

function cleanup(id) {
    database.db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
}

function makeClient({
    channelFetchFails = false,
    channelSendFails = false,
    userFetchFails = false,
    userSendFails = false
} = {}) {
    const calls = { channelFetch: 0, userFetch: 0, channelSends: [], userSends: [] };

    const client = {
        channels: {
            fetch: async () => {
                calls.channelFetch += 1;
                if (channelFetchFails) throw new Error('transient channel fetch failure');
                return {
                    send: async payload => {
                        calls.channelSends.push(payload);
                        if (channelSendFails) throw new Error('channel send failed');
                        return payload;
                    }
                };
            }
        },
        users: {
            fetch: async () => {
                calls.userFetch += 1;
                if (userFetchFails) throw new Error('transient user fetch failure');
                return {
                    send: async payload => {
                        calls.userSends.push(payload);
                        if (userSendFails) throw new Error('DM send failed');
                        return payload;
                    }
                };
            }
        }
    };

    return { client, calls };
}

test('a transient user fetch failure keeps the reminder for the next tick', async t => {
    t.mock.method(console, 'error', () => {});
    const reminder = insertDueReminder();
    const { client, calls } = makeClient({ channelFetchFails: true, userFetchFails: true });

    try {
        await checkReminders(client);

        assert.equal(reminderExists(reminder.id), true, 'undelivered reminder must not be deleted');
        assert.equal(calls.channelFetch, 1);
        assert.equal(calls.userFetch, 1);
        assert.equal(calls.channelSends.length, 0);
        assert.equal(calls.userSends.length, 0);

        // The next tick with a healthy client delivers it and only then deletes it.
        const retry = makeClient();
        await checkReminders(retry.client);

        assert.equal(reminderExists(reminder.id), false, 'delivered reminder should be deleted');
        assert.equal(retry.calls.channelSends.length, 1);
    } finally {
        cleanup(reminder.id);
    }
});

test('a failed channel send falls back to a DM and deletes the reminder', async t => {
    t.mock.method(console, 'error', () => {});
    const reminder = insertDueReminder();
    const { client, calls } = makeClient({ channelSendFails: true });

    try {
        await checkReminders(client);

        assert.equal(calls.channelSends.length, 1);
        assert.equal(calls.userSends.length, 1, 'the DM fallback should be attempted');
        assert.equal(reminderExists(reminder.id), false, 'a successful DM delivery should delete the reminder');
    } finally {
        cleanup(reminder.id);
    }
});

test('when both the channel and the DM fail the reminder is kept', async t => {
    t.mock.method(console, 'error', () => {});
    const reminder = insertDueReminder();
    const { client, calls } = makeClient({ channelSendFails: true, userSendFails: true });

    try {
        await checkReminders(client);

        assert.equal(calls.channelSends.length, 1);
        assert.equal(calls.userSends.length, 1);
        assert.equal(reminderExists(reminder.id), true, 'undelivered reminder must not be deleted');
    } finally {
        cleanup(reminder.id);
    }
});
