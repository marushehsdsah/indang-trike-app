// How long a login lasts (indang-trike-backend/auth.js). A login ends 30 days
// after it was last used: each use moves its end to 30 days on, at most once
// a day, so someone who opens the app even once a month is never logged out,
// and a phone left unused for 30 days logs itself out. Logging out, a new
// password, and suspending or deleting the account still end it at once.
const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_LIFETIME_MS = 30 * DAY_MS;
const SESSION_RENEW_MS = DAY_MS;

module.exports = { SESSION_LIFETIME_MS, SESSION_RENEW_MS };
