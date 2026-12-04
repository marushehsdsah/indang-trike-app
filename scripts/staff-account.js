#!/usr/bin/env node
// Staff accounts (utils/roles.js): superadmins, and admins of one TODA. Sign-up
// never makes one; they are made here, and log in with a username and
// password (utils/username.js), never with a mobile number.
//
//   node scripts/staff-account.js list
//   node scripts/staff-account.js set-username <mobile number> <username> [--apply]
//   node scripts/staff-account.js create <username> --role admin --toda <TODA> --first <name> --last <name> [--phone <number>] [--apply]
//   node scripts/staff-account.js create <username> --role superadmin --first <name> --last <name> [--phone <number>] [--apply]
//   node scripts/staff-account.js new-password <username> [--apply]
//
// set-username gives a staff account from before usernames the one it will
// log in with. A new account's password, and a new password, are made here
// and shown once: give it to the person (staff have no Forgot password). A
// new password also logs that account out everywhere.
//
// Without --apply it shows what it would do and writes nothing. It works on
// the database the backend uses (MONGO_URL from the environment or
// .env.backend; default the local one) and names it before anything else.
// It never builds indexes, so it is safe on a database whose server still
// runs the code from before usernames.
const path = require('node:path');
const { randomInt } = require('node:crypto');
const { createRequire } = require('node:module');

const backendRequire = createRequire(path.join(__dirname, '../indang-trike-backend/package.json'));
const mongoose = backendRequire('mongoose');
const bcrypt = backendRequire('bcryptjs');
const { createModels } = require('../indang-trike-backend/models');
const { STAFF_ROLES } = require('../utils/roles');
const { USERNAME_RULE, normalizeUsername } = require('../utils/username');
const { normalizePhilippinePhone, sanitizeName } = require('../utils/registration');
const { findToda } = require('../data/todaZones');
const { describe } = require('./import-registered-drivers');

const phoneVariants = (phone) => [phone, `0${phone.slice(3)}`, phone.slice(1), phone.slice(3)];
const localPhone = (phone) => { const normalized = normalizePhilippinePhone(phone); return normalized ? `0${normalized.slice(3)}` : ''; };
const fail = (message) => { throw new Error(message); };

// A password to read out or write down: no 0/O or 1/l/I to mix up.
function newPassword(length = 12) {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length }, () => letters[randomInt(letters.length)]).join('');
}

async function listStaff({ User }) {
  const staff = await User.find({ role: { $in: STAFF_ROLES } }).sort({ role: -1, createdAt: 1 }).select('username phone firstName lastName role toda').lean();
  return staff.map((user) => ({
    id: String(user._id), username: user.username || '', phone: localPhone(user.phone), name: [user.firstName, user.lastName].filter(Boolean).join(' '),
    role: user.role, toda: user.role === 'admin' ? findToda(user.toda)?.name || '' : null,
  }));
}

async function freeUsername({ User }, value, exceptId) {
  const username = normalizeUsername(value) || fail(`"${value}": ${USERNAME_RULE}`);
  const taken = await User.exists({ username, ...(exceptId ? { _id: { $ne: exceptId } } : {}) });
  if (taken) fail(`The username ${username} is already taken.`);
  return username;
}

// Returns what would change; writes only when apply.
async function setUsername(models, phoneValue, usernameValue, { apply = false } = {}) {
  const phone = normalizePhilippinePhone(phoneValue) || fail(`"${phoneValue}" is not a Philippine mobile number.`);
  const user = await models.User.findOne({ phone: { $in: phoneVariants(phone) } }).select('username role firstName lastName').lean();
  if (!user) fail(`No account uses ${localPhone(phone)}.`);
  if (!STAFF_ROLES.includes(user.role)) fail(`${localPhone(phone)} is a ${user.role || 'passenger'} account, not staff; only staff log in with a username.`);
  const username = await freeUsername(models, usernameValue, user._id);
  if (apply) await models.User.updateOne({ _id: user._id }, { $set: { username } });
  return { name: [user.firstName, user.lastName].filter(Boolean).join(' '), role: user.role, from: user.username || '', username };
}

// fields: { username, role, toda, firstName, lastName, phone }. Returns the
// account and, when applied, its password (shown once, never stored).
async function createStaff(models, fields, { apply = false } = {}) {
  const { User } = models;
  if (!STAFF_ROLES.includes(fields.role)) fail(`--role must be ${STAFF_ROLES.join(' or ')}.`);
  const username = await freeUsername(models, fields.username);
  const firstName = sanitizeName(fields.firstName).trim(), lastName = sanitizeName(fields.lastName).trim();
  if (!firstName || !lastName) fail('Give the person\'s names with --first and --last.');
  let toda;
  if (fields.role === 'admin') toda = findToda(fields.toda)?.name || fail(`An admin manages one of Indang's TODAs: --toda ${fields.toda ? `"${fields.toda}" is not one` : 'is missing'}.`);
  let phone;
  if (fields.phone) {
    phone = normalizePhilippinePhone(fields.phone) || fail(`"${fields.phone}" is not a Philippine mobile number.`);
    if (await User.exists({ phone: { $in: phoneVariants(phone) } })) fail(`${localPhone(phone)} already has an account.`);
  } else {
    // Before the update, every account's number had to be unique, a missing
    // one included; with that index still there a second account without a
    // number cannot be saved.
    const indexes = await User.collection.indexes().catch(() => []);
    if (indexes.some((index) => index.name === 'phone_1' && !index.partialFilterExpression)) {
      fail('This database still has the number index from before usernames: deploy the update first (its server swaps the index when it starts), or give --phone.');
    }
  }
  const account = { username, role: fields.role, ...(toda ? { toda } : {}), firstName, lastName, ...(phone ? { phone } : {}) };
  if (!apply) return { account };
  const password = newPassword();
  await User.create({ ...account, password: await bcrypt.hash(password, 10), email: '' });
  return { account, password };
}

async function resetStaffPassword({ User, Session }, usernameValue, { apply = false } = {}) {
  const username = normalizeUsername(usernameValue) || fail(`"${usernameValue}": ${USERNAME_RULE}`);
  const user = await User.findOne({ username, role: { $in: STAFF_ROLES } }).select('_id firstName lastName').lean();
  if (!user) fail(`No staff account has the username ${username}.`);
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
  if (!apply) return { name };
  const password = newPassword();
  await User.updateOne({ _id: user._id }, { $set: { password: await bcrypt.hash(password, 10) } });
  const { deletedCount } = await Session.deleteMany({ userId: user._id });
  return { name, password, loggedOut: deletedCount };
}

// --flag value pairs, and the words before them.
function parseArgs(args) {
  const words = [], flags = {};
  for (let at = 0; at < args.length; at += 1) {
    if (args[at] === '--apply') flags.apply = true;
    else if (args[at].startsWith('--')) { flags[args[at].slice(2)] = args[at + 1]; at += 1; }
    else words.push(args[at]);
  }
  return { words, flags };
}

async function main() {
  const { words: [command, ...rest], flags } = parseArgs(process.argv.slice(2));
  const usage = 'use: list | set-username <mobile number> <username> | create <username> --role admin|superadmin [--toda <TODA>] --first <name> --last <name> [--phone <number>] | new-password <username>; add --apply to write';
  if (!['list', 'set-username', 'create', 'new-password'].includes(command)) throw new Error(usage);

  try { process.loadEnvFile(path.join(__dirname, '../.env.backend')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const uri = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/indang_trike_db';
  console.log(`Database: ${describe(uri)}`);
  // No index building, no collection creation: see the note at the top.
  const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 8000, autoIndex: false, autoCreate: false }).asPromise();
  const models = createModels(connection);
  const apply = Boolean(flags.apply), nothingWritten = () => console.log('Nothing written. Run again with --apply to write it.');
  try {
    if (command === 'list') {
      const staff = await listStaff(models);
      if (!staff.length) console.log('No staff accounts.');
      for (const user of staff) {
        console.log(`  ${user.role === 'superadmin' ? 'Superadmin' : `Admin (${user.toda || 'no TODA yet'})`} · ${user.name || '(no name)'} · ${user.phone || 'no number'} · ${user.username ? `username ${user.username}` : 'NO USERNAME: cannot log in after the update'}`);
      }
      const missing = staff.filter((user) => !user.username).length;
      if (missing) console.log(`${missing} without a username. Give each one: node scripts/staff-account.js set-username <mobile number> <username> --apply`);
    } else if (command === 'set-username') {
      const [phone, username] = rest;
      if (!phone || !username) throw new Error(usage);
      const change = await setUsername(models, phone, username, { apply });
      console.log(`${change.name || '(no name)'} (${change.role}): username ${change.from ? `${change.from} -> ` : ''}${change.username}`);
      if (apply) console.log('Saved.'); else nothingWritten();
    } else if (command === 'create') {
      const [username] = rest;
      const { account, password } = await createStaff(models, { username, role: flags.role, toda: flags.toda, firstName: flags.first, lastName: flags.last, phone: flags.phone }, { apply });
      console.log(`${account.role === 'superadmin' ? 'Superadmin' : `Admin of ${account.toda}`}: ${account.firstName} ${account.lastName}, username ${account.username}${account.phone ? `, number ${localPhone(account.phone)}` : ''}`);
      if (apply) console.log(`Created. Password (shown only now, give it to them): ${password}`); else nothingWritten();
    } else {
      const [username] = rest;
      if (!username) throw new Error(usage);
      const result = await resetStaffPassword(models, username, { apply });
      if (apply) console.log(`New password for ${result.name} (shown only now): ${result.password}\nLogged out of ${result.loggedOut} device${result.loggedOut === 1 ? '' : 's'}.`);
      else { console.log(`Would set a new password for ${result.name} and log them out everywhere.`); nothingWritten(); }
    }
  } finally {
    await connection.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`staff-account: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { listStaff, setUsername, createStaff, resetStaffPassword, newPassword, parseArgs };
