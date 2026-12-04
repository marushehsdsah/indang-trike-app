const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeUsername, loginCredentials, USERNAME_RULE } = require('../utils/username');

test('a username has 3 to 30 letters, digits, dots, hyphens or underscores, starts with a letter, and is kept in lower case', () => {
  assert.deepEqual(['alitoda.admin', ' ALITODA.Admin ', 'j_cruz-2', 'abc', 'a'.repeat(30)].map(normalizeUsername),
    ['alitoda.admin', 'alitoda.admin', 'j_cruz-2', 'abc', 'a'.repeat(30)]);
  for (const bad of ['ab', 'a'.repeat(31), '1admin', '.admin', 'juan cruz', 'juan@cruz', 'ñino', '09171234567', '', null, undefined, 42]) {
    assert.equal(normalizeUsername(bad), null, String(bad));
  }
  assert.match(USERNAME_RULE, /3 to 30 characters/);
});

test('the login field sends a username when it has a letter, else a mobile number of its digits', () => {
  assert.deepEqual(loginCredentials('alitoda.admin', 'pw'), { username: 'alitoda.admin', password: 'pw' });
  assert.deepEqual(loginCredentials('  Juan.Cruz ', 'pw'), { username: 'Juan.Cruz', password: 'pw' }, 'the server ignores case');
  assert.deepEqual(loginCredentials('09171234567', 'pw'), { phone: '09171234567', password: 'pw' });
  assert.deepEqual(loginCredentials('+63 917 123 4567', 'pw'), { phone: '639171234567', password: 'pw' });
  assert.deepEqual(loginCredentials('', 'pw'), { phone: '', password: 'pw' });
});
