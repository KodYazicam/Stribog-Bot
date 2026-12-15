const { test } = require('node:test');
const assert = require('node:assert/strict');
const { formatDuration } = require('../src/utils/duration');

test('sub-minute durations stay in seconds', () => {
    assert.equal(formatDuration(0), '0 seconds');
    assert.equal(formatDuration(1000), '1 second');
    assert.equal(formatDuration(45_000), '45 seconds');
});

test('whole minutes drop the zero seconds part', () => {
    assert.equal(formatDuration(60_000), '1 minute');
    assert.equal(formatDuration(30 * 60 * 1000), '30 minutes');
    assert.equal(formatDuration(90_000), '1m 30s');
});

test('hour-scale durations keep hours and minutes', () => {
    assert.equal(formatDuration(60 * 60 * 1000), '1 hour');
    assert.equal(formatDuration(2 * 60 * 60 * 1000), '2 hours');
    assert.equal(formatDuration(90 * 60 * 1000), '1h 30m');
});

test('malformed or negative input degrades to zero instead of throwing', () => {
    assert.equal(formatDuration(undefined), '0 seconds');
    assert.equal(formatDuration(Number.NaN), '0 seconds');
    assert.equal(formatDuration(-5000), '0 seconds');
});
