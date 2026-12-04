const { randomBytes, randomInt, createHash } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { HttpError, requireValue, cleanText, normalizePhilippinePhone, profileFields, publicUser, documentImages } = require('./policy');
const { suspensionOf, suspensionMessage } = require('../utils/reports');
const { maskEmail } = require('../utils/maskEmail');
const { usesEmail, STAFF_ROLES } = require('../utils/roles');
const { franchiseNumber } = require('../utils/registeredDrivers');
const { FRANCHISE_MISSING } = require('../utils/registration');
const { normalizeUsername } = require('../utils/username');
const { SESSION_LIFETIME_MS, SESSION_RENEW_MS } = require('../utils/session');

const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const hashCode = (email, code) => createHash('sha256').update(`${email}:${code}`).digest('hex');
// An emailed code (sign-up or password reset) lasts 10 minutes, can be resent
// after a minute, and allows five wrong tries before a new one is needed.
const CODE_TTL_MS = 10 * 60 * 1000, CODE_RESEND_MS = 60 * 1000, CODE_ATTEMPTS = 5;
const validPassword = (password) => typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password) <= 72;
const PASSWORD_RULE = 'Password must have at least 8 characters and at most 72 bytes.';

function createAuth(models, clock, { sendEmail } = {}) {
  const { User, Session, EmailCode, ResetCode, Blocked, DriverDocument } = models;
  // Stores a new code in `Codes` (EmailCode or ResetCode) and emails it.
  async function issueCode(Codes, email, purpose, extra = {}) {
    requireValue(sendEmail, 503, 'Email verification is not set up on this server.');
    const previous = await Codes.findOne({ email });
    requireValue(!previous || clock() - previous.sentAt >= CODE_RESEND_MS, 429, 'A code was just sent. Wait a minute before asking for another.');
    const code = String(randomInt(1000000)).padStart(6, '0');
    await Codes.deleteMany({ email });
    await Codes.create({ email, codeHash: hashCode(email, code), sentAt: new Date(clock()), expiresAt: new Date(clock() + CODE_TTL_MS), ...extra });
    try { await sendEmail({ to: email, code, purpose }); }
    catch (error) {
      await Codes.deleteMany({ email });
      console.error(`${purpose} code email failed:`, error.message);
      throw new HttpError(503, 'Could not send the code. Check the email address and try again.');
    }
  }
  // Returns the stored code entry when `code` matches. Every check takes one of
  // the code's tries in the same database step that reads it, so guesses sent
  // in parallel cannot all slip under the limit.
  async function checkCode(Codes, email, code) {
    const live = { email, expiresAt: { $gt: new Date(clock()) } };
    const entry = await Codes.findOneAndUpdate({ ...live, attempts: { $lt: CODE_ATTEMPTS } }, { $inc: { attempts: 1 } }, { returnDocument: 'after' });
    if (!entry) {
      requireValue(!await Codes.exists(live), 429, 'Too many wrong codes. Ask for a new one.');
      throw new HttpError(400, 'The code expired. Ask for a new one.');
    }
    if (typeof code !== 'string' || !/^\d{6}$/.test(code) || hashCode(email, code) !== entry.codeHash) {
      throw new HttpError(400, 'Incorrect code. Check your email and try again.');
    }
    return entry;
  }
  // Uses up a checked code. Only one request can delete it, so two requests
  // racing with the same code cannot both go ahead.
  async function useCode(Codes, entry) {
    const { deletedCount } = await Codes.deleteOne({ _id: entry._id });
    requireValue(deletedCount === 1, 400, 'The code expired. Ask for a new one.');
  }
  // Everything about a signup except the email code, checked before a code is
  // sent so a mistake shows up before the person waits for an email.
  async function checkSignup(body) {
    const phone = normalizePhilippinePhone(body.phone);
    requireValue(phone, 400, 'Enter a valid Philippine mobile number.');
    requireValue(validPassword(body.password), 400, PASSWORD_RULE);
    const role = body.role ?? 'passenger';
    requireValue(['passenger', 'driver'].includes(role), 400, 'Choose passenger or driver.');
    const fields = profileFields(body, role);
    // A driver gives their franchise (MTOP) number, which admins look up in
    // the TODA's registered drivers. Kept from sign-up; the profile does not change it.
    if (role === 'driver') {
      fields.franchiseNo = franchiseNumber(body.franchiseNo);
      requireValue(fields.franchiseNo, 400, FRANCHISE_MISSING);
    }
    // Also check the legacy national format so normalization cannot duplicate an account.
    // A number or email from an account disabled for fake bookings cannot sign up again.
    requireValue(!await Blocked.exists({ $or: [{ phone }, { email: fields.email }] }), 403, 'This mobile number or email cannot be used to create an account.');
    requireValue(!await User.exists({ phone: { $in: [phone, `0${phone.slice(3)}`, phone.slice(1), phone.slice(3)] } }), 409, 'Phone number already registered.');
    // One account per email, so one inbox cannot verify a pile of accounts.
    requireValue(!await User.exists({ email: fields.email }), 409, 'This email already has an account.');
    return { phone, role, fields };
  }
  async function sendSignupCode(body) {
    requireValue(sendEmail, 503, 'Email verification is not set up on this server.');
    const { fields: { email } } = await checkSignup(body);
    await issueCode(EmailCode, email, 'signup');
    return { email, message: 'We sent a 6-digit code to your email.' };
  }
  // Checks a sign-up code without using it up, so the app sends a driver's
  // document photos only once the code is right. A right code gives its try
  // back, leaving the sign-up that follows one to check it with.
  async function verifySignupCode(body) {
    const entry = await checkCode(EmailCode, cleanText(body.email, 254).toLowerCase(), body.code);
    await EmailCode.updateOne({ _id: entry._id }, { $inc: { attempts: -1 } });
    return { ok: true };
  }
  async function register(body) {
    const { phone, role, fields } = await checkSignup(body);
    // A driver's document photos are checked before the code, so a bad photo
    // does not use up one of the code's tries.
    const documents = role === 'driver' ? documentImages(body.documents) : null;
    await useCode(EmailCode, await checkCode(EmailCode, fields.email, body.code));
    let user;
    try {
      // A new driver waits for an admin to check them against their TODA's list.
      user = await User.create({ phone, password: await bcrypt.hash(body.password, 10), role, ...fields, ...(role === 'driver' ? { approval: 'pending' } : {}) });
    } catch (error) {
      if (error.code === 11000) throw new HttpError(409, 'Phone number already registered.');
      throw error;
    }
    if (documents) {
      // A driver is never left waiting for approval without their photos.
      try { await DriverDocument.insertMany(Object.entries(documents).map(([kind, image]) => ({ userId: user._id, kind, image }))); }
      catch (error) {
        await Promise.all([User.deleteOne({ _id: user._id }), DriverDocument.deleteMany({ userId: user._id })]);
        throw error;
      }
    }
    return publicUser(user);
  }
  // Staff log in with their username, passengers and drivers with their
  // mobile number (utils/username.js). Neither finds the other kind of
  // account, so a staff account's number logs nothing in, and gets the same
  // answer as a wrong password: trying numbers cannot tell which are staff.
  async function loginAccount(body) {
    if (body.username !== undefined) {
      const username = normalizeUsername(body.username);
      return { user: username && await User.findOne({ username, role: { $in: STAFF_ROLES } }), failure: 'Invalid username or password.' };
    }
    const phone = normalizePhilippinePhone(body.phone);
    return { user: phone && await User.findOne({ phone: { $in: [phone, `0${phone.slice(3)}`, phone.slice(1), phone.slice(3)] }, role: { $nin: STAFF_ROLES } }),
      failure: 'Invalid phone number or password.' };
  }
  async function login(body) {
    const passwordGiven = typeof body.password === 'string' && Buffer.byteLength(body.password) <= 72;
    const { user, failure } = await loginAccount(body);
    requireValue(passwordGiven && user && await bcrypt.compare(body.password, user.password), 401, failure);
    // Only after the password, so the message tells nothing to someone guessing.
    const suspension = suspensionOf(user, clock());
    requireValue(!suspension, 403, suspensionMessage(suspension));
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(clock() + SESSION_LIFETIME_MS);
    await Session.create({ userId: user._id, tokenHash: hashToken(token), expiresAt });
    return { token, expiresAt, user: publicUser(user) };
  }
  // Forgot password goes by the mobile number the account logs in with: a code
  // goes to the email that account signed up with, the app checks it, then the
  // code and a new password change it. The app shows the email only masked.
  // It is for passengers and drivers. Staff have none (utils/roles.js
  // usesEmail: superadmins, and for now TODA admins): their passwords are
  // replaced only by seeding the database again, and their numbers get the
  // same answer as one no account uses, so trying numbers cannot tell which
  // ones are staff (even one saved with an email earlier).
  async function resetAccount(body) {
    const phone = normalizePhilippinePhone(body.phone);
    requireValue(phone, 400, 'Enter a valid Philippine mobile number.');
    const user = await User.findOne({ phone: { $in: [phone, `0${phone.slice(3)}`, phone.slice(1), phone.slice(3)] } });
    requireValue(user?.email && usesEmail(user.role), 404, 'No account uses this mobile number.');
    return { user, email: user.email.toLowerCase() };
  }
  async function sendResetCode(body) {
    requireValue(sendEmail, 503, 'Email verification is not set up on this server.');
    const { user, email } = await resetAccount(body);
    await issueCode(ResetCode, email, 'reset', { userId: user._id });
    return { email: maskEmail(email), message: `We sent a 6-digit code to ${maskEmail(email)}.` };
  }
  async function checkResetCode(body) {
    await checkCode(ResetCode, (await resetAccount(body)).email, body.code);
    return { ok: true };
  }
  async function resetPassword(body) {
    const { email } = await resetAccount(body);
    requireValue(validPassword(body.password), 400, PASSWORD_RULE);
    const entry = await checkCode(ResetCode, email, body.code);
    // A code sent before its account became staff changes nothing.
    const user = await User.findById(entry.userId);
    requireValue(user && usesEmail(user.role), 400, 'The code expired. Ask for a new one.');
    const password = await bcrypt.hash(body.password, 10);
    await useCode(ResetCode, entry);
    await User.updateOne({ _id: user._id }, { $set: { password } });
    // Whoever knew the old password is logged out everywhere.
    await Session.deleteMany({ userId: user._id });
    return { message: 'Your password was changed. Log in with your new password.' };
  }
  async function authenticate(token) {
    requireValue(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token), 401, 'Please log in again.');
    const session = await Session.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date(clock()) } });
    requireValue(session, 401, 'Your session has expired. Please log in again.');
    const user = await User.findById(session.userId);
    requireValue(user, 401, 'Please log in again.');
    // A suspension also ends every session; this covers any that slip through.
    const suspension = suspensionOf(user, clock());
    requireValue(!suspension, 401, suspensionMessage(suspension));
    // A login lasts SESSION_LIFETIME_MS from its last use (utils/session.js):
    // each use moves its end on, at most once a day, so not every request writes.
    if (+session.expiresAt - clock() < SESSION_LIFETIME_MS - SESSION_RENEW_MS) {
      session.expiresAt = new Date(clock() + SESSION_LIFETIME_MS);
      await Session.updateOne({ _id: session._id }, { $set: { expiresAt: session.expiresAt } });
    }
    return { user, session };
  }
  // Calls onEnd when a live connection's login ends. A login is extended while
  // it is used, so when the end the connection knew of comes, it looks again.
  // A timer cannot wait the whole lifetime (Node's limit is under 25 days), so
  // it waits at most maxWaitMs at a time; returns a function that stops it.
  function watchSessionEnd(session, onEnd, maxWaitMs = SESSION_RENEW_MS) {
    let timer, stopped = false;
    const waitUntil = (until) => {
      timer = setTimeout(check, Math.min(Math.max(0, +until - clock()), maxWaitMs));
      timer.unref?.();
    };
    async function check() {
      if (stopped) return;
      let current;
      // The database out of reach ends nothing: it looks again in a minute.
      try { current = await Session.findById(session._id).select('expiresAt').lean(); }
      catch { if (!stopped) waitUntil(clock() + Math.min(maxWaitMs, 60000)); return; }
      if (stopped) return;
      if (current && +current.expiresAt > clock()) waitUntil(current.expiresAt);
      else { stopped = true; onEnd(); }
    }
    waitUntil(session.expiresAt);
    return () => { stopped = true; clearTimeout(timer); };
  }
  async function middleware(req, res, next) {
    try {
      const token = req.headers.authorization?.replace(/^Bearer /, '');
      const identity = await authenticate(token);
      Object.assign(req, identity);
      next();
    } catch (error) { next(error); }
  }
  return { sendSignupCode, verifySignupCode, register, login, sendResetCode, checkResetCode, resetPassword, authenticate, watchSessionEnd, middleware };
}

module.exports = { createAuth, maskEmail };
