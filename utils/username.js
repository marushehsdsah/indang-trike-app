// Staff accounts (utils/roles.js) log in with a username and password; their
// mobile number, if they have one, logs nothing in. Passengers and drivers
// log in with their mobile number and have no username.
//
// A username has 3 to 30 characters: letters, digits, dots, hyphens or
// underscores, starting with a letter. It is not case-sensitive and is saved
// in lower case. It always has a letter, and a mobile number never does, so
// one login field takes either (loginCredentials).
const USERNAME_PATTERN = /^[a-z][a-z0-9._-]{2,29}$/;
const USERNAME_RULE = 'A username has 3 to 30 characters (letters, digits, dots, hyphens or underscores) and starts with a letter.';

// The username as saved, or null if it breaks the rule above.
function normalizeUsername(value) {
  if (typeof value !== 'string') return null;
  const username = value.trim().toLowerCase();
  return USERNAME_PATTERN.test(username) ? username : null;
}

// What the app's login field sends (POST /api/login): a username when what
// was typed has a letter, else a mobile number of its digits.
function loginCredentials(account, password) {
  const value = String(account ?? '').trim();
  return /[a-z]/i.test(value) ? { username: value, password } : { phone: value.replace(/\D/g, ''), password };
}

module.exports = { USERNAME_RULE, normalizeUsername, loginCredentials };
