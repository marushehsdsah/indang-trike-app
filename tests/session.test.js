const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuth } = require('../indang-trike-backend/auth');
const { SESSION_LIFETIME_MS, SESSION_RENEW_MS } = require('../utils/session');

const DAY = 24 * 60 * 60 * 1000;
const tick = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A Session model holding one login whose end can be moved or removed.
function sessions(expiresAt) {
  const stored = { current: { _id: 's1', expiresAt }, lookups: 0, fail: false };
  stored.Session = { findById: () => ({ select: () => ({ lean: async () => {
    stored.lookups += 1;
    if (stored.fail) throw new Error('database out of reach');
    return stored.current;
  } }) }) };
  return stored;
}

test('a login lasts 30 days from its last use, moved on at most once a day', () => {
  assert.equal(SESSION_LIFETIME_MS, 30 * DAY);
  assert.equal(SESSION_RENEW_MS, DAY);
});

test('a live connection stays open while its login is extended, and closes when the login ends or is removed', async () => {
  let now = 1_000_000;
  const store = sessions(new Date(now + 5));
  const auth = createAuth({ Session: store.Session }, () => now);
  let ended = 0;
  // Waits are capped at 20 ms here, as they are at a day on the server.
  auth.watchSessionEnd({ _id: 's1', expiresAt: store.current.expiresAt }, () => { ended += 1; }, 20);
  // The login was used and extended before the old end came: still open.
  store.current = { _id: 's1', expiresAt: new Date(now + 60_000) };
  now += 10; await tick(30);
  assert.equal(ended, 0);
  assert.ok(store.lookups >= 1, 'it looked again when the old end came');
  // A database hiccup ends nothing.
  store.fail = true; now += 60_001; await tick(30);
  assert.equal(ended, 0);
  // The login is gone (logged out, new password, suspension): it closes.
  store.fail = false; store.current = null; await tick(30);
  assert.equal(ended, 1);
  await tick(50);
  assert.equal(ended, 1, 'only once');
});

test('a wait longer than a timer allows is split, never cut short: a 30-day login is not closed at once', async () => {
  const now = 1_000_000;
  const store = sessions(new Date(now + SESSION_LIFETIME_MS));
  const auth = createAuth({ Session: store.Session }, () => now);
  let ended = 0;
  const stop = auth.watchSessionEnd({ _id: 's1', expiresAt: store.current.expiresAt }, () => { ended += 1; });
  await tick(30);
  // Node fires a timer over about 24.8 days at once; the watch waits a day at most.
  assert.deepEqual([ended, store.lookups], [0, 0]);
  stop();
});

test('stopping the watch (the connection closed) ends nothing later', async () => {
  let now = 1_000_000;
  const store = sessions(new Date(now + 5));
  const auth = createAuth({ Session: store.Session }, () => now);
  let ended = 0;
  const stop = auth.watchSessionEnd({ _id: 's1', expiresAt: store.current.expiresAt }, () => { ended += 1; }, 10);
  stop(); store.current = null; now += 100; await tick(40);
  assert.deepEqual([ended, store.lookups], [0, 0]);
});
