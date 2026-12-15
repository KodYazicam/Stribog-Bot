const { test } = require('node:test');
const assert = require('node:assert/strict');

// Must be required before anything that opens the bot database.
require('./helpers/test-db');

const database = require('../src/utils/database');
const shop = require('../src/commands/economy/shop');

function seedItems(guildId, count, { description = null } = {}) {
    for (let index = 1; index <= count; index += 1) {
        database.insertShopItem.run(guildId, `Item ${index}`, description, 10, null);
    }
}

function makeViewInteraction(guildId, page = null) {
    const replies = [];
    return {
        guild: { id: guildId },
        user: { id: 'shop-view-user' },
        member: { permissions: { has: () => false } },
        replies,
        options: {
            getSubcommand: () => 'view',
            getInteger: (name) => (name === 'page' ? page : null)
        },
        async reply(payload) {
            replies.push(payload);
            return payload;
        }
    };
}

function embedOf(interaction) {
    return interaction.replies[0].embeds[0].toJSON();
}

function cleanUp(guildId) {
    database.db.prepare('DELETE FROM shop_items WHERE guild_id = ?').run(guildId);
}

test('a shop with more items than Discord fields renders across pages', async () => {
    const guildId = `shop-view-${process.pid}-${Date.now()}`;
    seedItems(guildId, 26);
    try {
        const first = makeViewInteraction(guildId);
        await shop.execute(first);
        const page1 = embedOf(first);
        assert.equal(page1.fields.length, 25);
        assert.match(page1.footer.text, /26 items available · page 1\/2/);

        const second = makeViewInteraction(guildId, 2);
        await shop.execute(second);
        const page2 = embedOf(second);
        assert.equal(page2.fields.length, 1);
        assert.match(page2.footer.text, /26 items available · page 2\/2/);
    } finally {
        cleanUp(guildId);
    }
});

test('an out-of-range page is clamped to the last page', async () => {
    const guildId = `shop-view-clamp-${process.pid}-${Date.now()}`;
    seedItems(guildId, 26);
    try {
        const interaction = makeViewInteraction(guildId, 99);
        await shop.execute(interaction);
        const embed = embedOf(interaction);
        assert.equal(embed.fields.length, 1);
        assert.match(embed.footer.text, /page 2\/2/);
    } finally {
        cleanUp(guildId);
    }
});

test('long item descriptions are split before the embed char limit', async () => {
    const guildId = `shop-view-long-${process.pid}-${Date.now()}`;
    seedItems(guildId, 8, { description: 'x'.repeat(900) });
    try {
        const collected = [];
        let page = 1;
        let pageCount = 1;
        do {
            const interaction = makeViewInteraction(guildId, page);
            await shop.execute(interaction);
            const embed = embedOf(interaction);
            const chars = embed.fields.reduce((total, field) => total + field.name.length + field.value.length, 0);
            assert.ok(chars <= 5000, `page ${page} has ${chars} field characters`);
            collected.push(...embed.fields);
            const match = /page (\d+)\/(\d+)/.exec(embed.footer.text);
            pageCount = match ? Number(match[2]) : 1;
            page += 1;
        } while (page <= pageCount);
        assert.equal(collected.length, 8, 'every item must appear on some page');
    } finally {
        cleanUp(guildId);
    }
});

test('an empty shop still answers with the empty-state embed', async () => {
    const guildId = `shop-view-empty-${process.pid}-${Date.now()}`;
    const interaction = makeViewInteraction(guildId);
    await shop.execute(interaction);
    assert.match(JSON.stringify(interaction.replies[0]), /shop is empty/i);
});
