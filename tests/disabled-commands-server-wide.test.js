const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

require('./helpers/test-db');
const database = require('../src/utils/database');

const REPO_ROOT = path.join(__dirname, '..');

let sequence = 0;

function unique(prefix) {
    sequence += 1;
    return `${prefix}-${process.pid}-${Date.now()}-${sequence}`;
}

function cleanup(guildId) {
    database.db.prepare('DELETE FROM disabled_commands WHERE guild_id = ?').run(guildId);
}

function rowsFor(guildId, command) {
    return database.getDisabledCommands
        .all(guildId)
        .filter(row => row.command_name === command);
}

test('a repeated server-wide disable keeps a single row', () => {
    const guildId = unique('guild');
    const command = unique('cmd');

    try {
        database.disableCommand.run(guildId, command, null);
        database.disableCommand.run(guildId, command, null);

        const rows = rowsFor(guildId, command);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].channel_id, null);
    } finally {
        cleanup(guildId);
    }
});

test('channel-scoped disables stay independent from the server-wide rule', () => {
    const guildId = unique('guild');
    const command = unique('cmd');
    const channelA = unique('channel');
    const channelB = unique('channel');

    try {
        database.disableCommand.run(guildId, command, null);
        database.disableCommand.run(guildId, command, channelA);
        database.disableCommand.run(guildId, command, channelA);
        database.disableCommand.run(guildId, command, channelB);

        const rows = rowsFor(guildId, command);
        assert.equal(rows.length, 3);
        assert.deepEqual(
            rows.map(row => row.channel_id).sort(),
            [null, channelA, channelB].sort()
        );
    } finally {
        cleanup(guildId);
    }
});

test('the partial unique index rejects a duplicate server-wide insert', () => {
    const guildId = unique('guild');
    const command = unique('cmd');

    try {
        database.disableCommand.run(guildId, command, null);

        assert.throws(
            () => database.db
                .prepare('INSERT INTO disabled_commands (guild_id, command_name, channel_id) VALUES (?, ?, ?)')
                .run(guildId, command, null),
            /UNIQUE constraint failed/
        );
    } finally {
        cleanup(guildId);
    }
});

test('opening a legacy database collapses duplicate server-wide rows', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stribog-dedupe-'));
    const dbPath = path.join(dir, 'legacy.db');
    const Database = require('better-sqlite3');
    const legacy = new Database(dbPath);

    legacy.exec(`
        CREATE TABLE disabled_commands (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            guild_id TEXT NOT NULL,
            command_name TEXT NOT NULL,
            channel_id TEXT,
            UNIQUE(guild_id, command_name, channel_id)
        );

        INSERT INTO disabled_commands (guild_id, command_name, channel_id) VALUES ('g1', 'meme', NULL);
        INSERT INTO disabled_commands (guild_id, command_name, channel_id) VALUES ('g1', 'meme', NULL);
        INSERT INTO disabled_commands (guild_id, command_name, channel_id) VALUES ('g1', 'meme', 'c1');
    `);
    legacy.close();

    try {
        const output = execFileSync(
            process.execPath,
            ['-e', [
                "const database = require('./src/utils/database');",
                "process.stdout.write(JSON.stringify(database.getDisabledCommands.all('g1')));"
            ].join(' ')],
            { cwd: REPO_ROOT, env: { ...process.env, STRIBOG_DB_PATH: dbPath }, encoding: 'utf8' }
        );
        const rows = JSON.parse(output);

        assert.equal(rows.length, 2);
        assert.equal(rows.filter(row => row.channel_id === null).length, 1);
        assert.equal(rows.filter(row => row.channel_id === 'c1').length, 1);
    } finally {
        for (const suffix of ['', '-wal', '-shm']) {
            fs.rmSync(`${dbPath}${suffix}`, { force: true });
        }
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
