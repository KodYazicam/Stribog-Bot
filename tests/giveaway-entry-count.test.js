const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { ActionRow, ButtonStyle } = require('discord.js');

require('./helpers/test-db');
const database = require('../src/utils/database');
const giveawayButton = require('../src/buttons/giveaway');

let sequence = 0;

function unique(prefix) {
    sequence += 1;
    return `${prefix}-${process.pid}-${Date.now()}-${sequence}`;
}

function makeGiveaway() {
    const messageId = unique('message');
    database.insertGiveaway.run(
        messageId,
        unique('channel'),
        unique('guild'),
        'Test prize',
        1,
        Date.now() + 60000,
        unique('host')
    );
    return database.getGiveaway.get(messageId);
}

function cleanup(giveaway) {
    database.db.prepare('DELETE FROM giveaway_entries WHERE giveaway_id = ?').run(giveaway.id);
    database.db.prepare('DELETE FROM giveaways WHERE id = ?').run(giveaway.id);
}

function makeInteraction(giveaway, userId) {
    const edits = [];
    const replies = [];
    // Message components are API structures, not builders: build the received
    // row the same way discord.js hands it to a button handler.
    const row = new ActionRow({
        type: 1,
        components: [
            {
                type: 2,
                style: ButtonStyle.Success,
                label: 'Enter (0)',
                custom_id: 'giveaway_enter',
                emoji: { name: '🎉' }
            }
        ]
    });
    const message = {
        id: giveaway.message_id,
        components: [row],
        edit: async payload => {
            edits.push(payload);
            return message;
        }
    };
    const interaction = {
        message,
        user: { id: userId },
        replied: false,
        deferred: false,
        async reply(payload) {
            this.replied = true;
            replies.push(payload);
            return payload;
        }
    };
    return { interaction, edits, replies };
}

function editedButton(edit) {
    return edit.components[0].components[0].data;
}

test('entering a giveaway rebuilds the entry button with the new count', async () => {
    const giveaway = makeGiveaway();
    try {
        const { interaction, edits, replies } = makeInteraction(giveaway, unique('user'));

        await giveawayButton.execute(interaction);

        assert.equal(replies.length, 1);
        assert.equal(edits.length, 1, 'the entry-count edit must run instead of throwing silently');
        const button = editedButton(edits[0]);
        assert.equal(button.label, 'Enter (1)');
        assert.equal(button.custom_id, 'giveaway_enter');
        assert.equal(button.style, ButtonStyle.Success);
        assert.deepEqual(button.emoji, { name: '🎉' }, 'the original emoji is preserved');
    } finally {
        cleanup(giveaway);
    }
});

test('leaving a giveaway rebuilds the entry button with the lower count', async () => {
    const giveaway = makeGiveaway();
    try {
        const userId = unique('user');
        database.addGiveawayEntry.run(giveaway.id, userId, Date.now());
        const { interaction, edits, replies } = makeInteraction(giveaway, userId);

        await giveawayButton.execute(interaction);

        assert.equal(replies.length, 1);
        assert.equal(edits.length, 1);
        assert.equal(editedButton(edits[0]).label, 'Enter (0)');
    } finally {
        cleanup(giveaway);
    }
});

test('logs an edit failure instead of swallowing it', async () => {
    const giveaway = makeGiveaway();
    const errorSpy = mock.method(console, 'error', () => {});
    try {
        const { interaction } = makeInteraction(giveaway, unique('user'));
        interaction.message.edit = async () => {
            throw new Error('message deleted');
        };

        await giveawayButton.execute(interaction);

        assert.equal(errorSpy.mock.callCount(), 1);
        assert.match(String(errorSpy.mock.calls[0].arguments[1]), /message deleted/);
    } finally {
        errorSpy.mock.restore();
        cleanup(giveaway);
    }
});
