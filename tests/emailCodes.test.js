const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuth } = require('../indang-trike-backend/auth');
const { maskEmail } = require('../utils/maskEmail');
const { createBrevoMailer } = require('../indang-trike-backend/mailer');

// Just enough of the User, Session, EmailCode and ResetCode models for auth.js, in memory.
function fakeModels() {
  const matches = (doc, query) => Object.entries(query).every(([key, value]) => {
    if (value?.$in) return value.$in.includes(doc[key]);
    if (value?.$nin) return !value.$nin.includes(doc[key]);
    if (value?.$gt) return doc[key] > value.$gt;
    if (value?.$lt !== undefined) return doc[key] < value.$lt;
    return doc[key] === value;
  });
  const apply = (doc, update) => {
    for (const [key, by] of Object.entries(update.$inc ?? {})) doc[key] += by;
    Object.assign(doc, update.$set);
  };
  const collection = () => {
    const docs = [];
    return {
      docs,
      findOne: async (query) => docs.find((doc) => matches(doc, query)) ?? null,
      findById: async (id) => docs.find((doc) => doc._id === id) ?? null,
      exists: async (query) => docs.some((doc) => matches(doc, query)),
      create: async (doc) => { const created = { _id: `id${docs.length + 1}-${Math.random()}`, attempts: 0, ...doc }; docs.push(created); return created; },
      deleteOne: async (query) => {
        const index = docs.findIndex((doc) => matches(doc, query));
        if (index >= 0) docs.splice(index, 1);
        return { deletedCount: index >= 0 ? 1 : 0 };
      },
      // Reads and updates in one step, like MongoDB: no await in between.
      findOneAndUpdate: async (query, update) => {
        const doc = docs.find((item) => matches(item, query));
        if (doc) apply(doc, update);
        return doc ?? null;
      },
      deleteMany: async (query) => { for (let i = docs.length - 1; i >= 0; i -= 1) if (matches(docs[i], query)) docs.splice(i, 1); },
      updateOne: async (query, update) => {
        const doc = docs.find((item) => matches(item, query));
        if (doc) apply(doc, update);
      },
    };
  };
  // Blocked stays empty here; blocked numbers are covered by backend.integration.js.
  return { User: collection(), Session: collection(), EmailCode: collection(), ResetCode: collection(), Blocked: collection() };
}
function setup() {
  let now = Date.parse('2026-10-19T08:00:00Z');
  const sent = [], models = fakeModels();
  const auth = createAuth(models, () => now, { sendEmail: async (message) => { sent.push(message); } });
  return { auth, models, sent, advance: (ms) => { now += ms; } };
}
const form = { phone: '09171234567', password: 'strong-password', firstName: 'Juan', lastName: 'Dela Cruz', email: 'juan@gmail.com' };

test('the account is created only with the code emailed for that address', async () => {
  const { auth, models, sent } = setup();
  assert.deepEqual(await auth.sendSignupCode(form), { email: 'juan@gmail.com', message: 'We sent a 6-digit code to your email.' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'juan@gmail.com');
  assert.match(sent[0].code, /^\d{6}$/);
  assert.equal(models.User.docs.length, 0);
  assert.notEqual(models.EmailCode.docs[0].codeHash, sent[0].code);

  await assert.rejects(auth.register(form), { status: 400, message: /Incorrect code/ });
  const wrong = sent[0].code === '000000' ? '111111' : '000000';
  await assert.rejects(auth.register({ ...form, code: wrong }), { status: 400 });
  const user = await auth.register({ ...form, code: sent[0].code });
  assert.equal(user.email, 'juan@gmail.com');
  assert.equal(models.EmailCode.docs.length, 0);
  // The code works once.
  await assert.rejects(auth.register({ ...form, phone: '09181234567', email: 'juan@gmail.com', code: sent[0].code }), { status: 409 });
});

test('a form with mistakes, a taken phone or a taken email gets no code', async () => {
  const { auth, sent } = setup();
  await assert.rejects(auth.sendSignupCode({ ...form, password: 'short' }), { status: 400 });
  await assert.rejects(auth.sendSignupCode({ ...form, email: 'not-an-email' }), { status: 400 });
  await auth.sendSignupCode(form);
  await auth.register({ ...form, code: sent[0].code });
  await assert.rejects(auth.sendSignupCode({ ...form, email: 'other@gmail.com' }), { status: 409, message: /Phone number/ });
  await assert.rejects(auth.sendSignupCode({ ...form, phone: '09181234567' }), { status: 409, message: /email already/ });
  assert.equal(sent.length, 1);
});

test('codes can be resent after a minute, expire after ten, and allow five wrong tries', async () => {
  const { auth, sent, advance } = setup();
  await auth.sendSignupCode(form);
  await assert.rejects(auth.sendSignupCode(form), { status: 429 });
  advance(60000);
  await auth.sendSignupCode(form);
  assert.equal(sent.length, 2);
  // Only the newest code counts; an old one is a wrong try.
  let tries = 0;
  if (sent[0].code !== sent[1].code) { await assert.rejects(auth.register({ ...form, code: sent[0].code }), { status: 400 }); tries += 1; }

  const wrong = sent[1].code === '000000' ? '111111' : '000000';
  for (; tries < 5; tries += 1) await assert.rejects(auth.register({ ...form, code: wrong }), { status: 400 });
  await assert.rejects(auth.register({ ...form, code: sent[1].code }), { status: 429, message: /Too many wrong codes/ });

  advance(60000);
  await auth.sendSignupCode(form);
  advance(10 * 60 * 1000);
  await assert.rejects(auth.register({ ...form, code: sent[2].code }), { status: 400, message: /expired/ });
});

test('without a mailer no codes are sent, and a failed send leaves no usable code', async () => {
  const models = fakeModels();
  await assert.rejects(createAuth(models, Date.now).sendSignupCode(form), { status: 503 });
  const failing = createAuth(models, Date.now, { sendEmail: async () => { throw new Error('Brevo answered 401'); } });
  const quiet = console.error; console.error = () => {};
  try { await assert.rejects(failing.sendSignupCode(form), { status: 503, message: /Could not send the code/ }); }
  finally { console.error = quiet; }
  assert.equal(models.EmailCode.docs.length, 0);
});

test('the Brevo mailer sends the code from the verified sender', async () => {
  assert.equal(createBrevoMailer({ apiKey: '', senderEmail: '' }), null);
  const calls = [];
  const send = createBrevoMailer({ apiKey: 'key', senderEmail: 'me@gmail.com', fetchImpl: async (url, options) => { calls.push({ url, options }); return { ok: true }; } });
  await send({ to: 'juan@gmail.com', code: '123456' });
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(calls[0].options.headers['api-key'], 'key');
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.sender, { name: 'IndangGO', email: 'me@gmail.com' });
  assert.deepEqual(body.to, [{ email: 'juan@gmail.com' }]);
  assert.match(body.textContent, /123456/);
  const failing = createBrevoMailer({ apiKey: 'key', senderEmail: 'me@gmail.com', fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'Key not found' }) });
  await assert.rejects(failing({ to: 'juan@gmail.com', code: '123456' }), /Brevo answered 401/);
});

async function signedUp() {
  const context = setup();
  await context.auth.sendSignupCode(form);
  await context.auth.register({ ...form, code: context.sent[0].code });
  context.sent.length = 0;
  return context;
}

test('a forgotten password is changed with the code emailed to the account, which logs it out everywhere', async () => {
  const { auth, models, sent } = await signedUp();
  await auth.login({ phone: form.phone, password: form.password });
  assert.equal(models.Session.docs.length, 1);

  // The number used on Log in finds the account; its email gets the code and
  // the app is told the address only masked.
  assert.deepEqual(await auth.sendResetCode({ phone: '0917 123 4567' }), { email: 'j***@gmail.com', message: 'We sent a 6-digit code to j***@gmail.com.' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'juan@gmail.com');
  assert.equal(sent[0].purpose, 'reset');
  const wrong = sent[0].code === '000000' ? '111111' : '000000';
  await assert.rejects(auth.checkResetCode({ phone: form.phone, code: wrong }), { status: 400 });
  assert.deepEqual(await auth.checkResetCode({ phone: form.phone, code: sent[0].code }), { ok: true });

  await assert.rejects(auth.resetPassword({ phone: form.phone, code: sent[0].code, password: 'short' }), { status: 400 });
  await auth.resetPassword({ phone: form.phone, code: sent[0].code, password: 'brand-new-password' });
  assert.equal(models.Session.docs.length, 0);
  await assert.rejects(auth.login({ phone: form.phone, password: form.password }), { status: 401 });
  assert.match((await auth.login({ phone: form.phone, password: 'brand-new-password' })).token, /^[a-f0-9]{64}$/);
  // The code works once.
  await assert.rejects(auth.resetPassword({ phone: form.phone, code: sent[0].code, password: 'another-password' }), { status: 400 });
});

test('an unknown number is told so and gets no email; reset codes have the same limits', async () => {
  const { auth, sent, advance } = await signedUp();
  await assert.rejects(auth.sendResetCode({ phone: '09180000000' }), { status: 404, message: 'No account uses this mobile number.' });
  assert.equal(sent.length, 0);
  await assert.rejects(auth.sendResetCode({ phone: '12345' }), { status: 400 });

  await auth.sendResetCode({ phone: form.phone });
  // Within the minute: no second email.
  await assert.rejects(auth.sendResetCode({ phone: form.phone }), { status: 429 });
  assert.equal(sent.length, 1);
  const wrong = sent[0].code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) await assert.rejects(auth.checkResetCode({ phone: form.phone, code: wrong }), { status: 400 });
  await assert.rejects(auth.resetPassword({ phone: form.phone, code: sent[0].code, password: 'brand-new-password' }), { status: 429 });
  advance(60000);
  await auth.sendResetCode({ phone: form.phone });
  advance(10 * 60 * 1000);
  await assert.rejects(auth.resetPassword({ phone: form.phone, code: sent[1].code, password: 'brand-new-password' }), { status: 400, message: /expired/ });
});

test('staff have no Forgot password: a superadmin\'s or admin\'s number is answered as one no account uses', async () => {
  const { auth, models, sent } = setup();
  const NO_ACCOUNT = { status: 404, message: 'No account uses this mobile number.' };
  // Seeded with no email, and ones made before that still have an email.
  await models.User.create({ phone: '+639171111111', password: 'stored-hash', firstName: 'Pilot', lastName: 'Super', email: '', role: 'superadmin' });
  await models.User.create({ phone: '+639172222222', password: 'stored-hash', firstName: 'Old', lastName: 'Super', email: 'old.super@gmail.com', role: 'superadmin' });
  await models.User.create({ phone: '+639175555555', password: 'stored-hash', firstName: 'Toda', lastName: 'Officer', email: '', role: 'admin', toda: 'BCITODA' });
  await models.User.create({ phone: '+639176666666', password: 'stored-hash', firstName: 'Old', lastName: 'Officer', email: 'old.officer@gmail.com', role: 'admin', toda: 'ITODA' });
  for (const phone of ['09171111111', '09172222222', '09175555555', '09176666666', '09180000000']) {
    await assert.rejects(auth.sendResetCode({ phone }), NO_ACCOUNT, phone);
    await assert.rejects(auth.checkResetCode({ phone, code: '123456' }), NO_ACCOUNT, phone);
    await assert.rejects(auth.resetPassword({ phone, code: '123456', password: 'brand-new-password' }), NO_ACCOUNT, phone);
  }
  assert.equal(sent.length, 0, 'no code is emailed');
  assert.equal(models.ResetCode.docs.length, 0);
  assert.ok(models.User.docs.every((user) => user.password === 'stored-hash'), 'no password changed');

  // A code sent before the account became staff changes nothing, even
  // reached through another account with that email.
  for (const [index, role] of ['admin', 'superadmin'].entries()) {
    const email = `officer${index}@gmail.com`;
    const account = await models.User.create({ phone: `+63917333333${index}`, password: 'stored-hash', firstName: 'Toda', lastName: 'Officer', email, role: 'passenger' });
    await auth.sendResetCode({ phone: `0917333333${index}` });
    const code = sent.at(-1).code;
    assert.equal(sent.at(-1).to, email, role);
    account.role = role;
    await assert.rejects(auth.resetPassword({ phone: `0917333333${index}`, code, password: 'brand-new-password' }), NO_ACCOUNT, role);
    await models.User.create({ phone: `+63917444444${index}`, password: 'stored-hash', firstName: 'Same', lastName: 'Email', email, role: 'passenger' });
    await assert.rejects(auth.resetPassword({ phone: `0917444444${index}`, code, password: 'brand-new-password' }), { status: 400, message: /expired/ }, role);
    assert.equal(account.password, 'stored-hash', role);
  }
});

test('a reset code is not a sign-up code', async () => {
  const { auth, sent, advance } = await signedUp();
  await auth.sendResetCode({ phone: form.phone });
  advance(60000);
  await assert.rejects(auth.register({ ...form, phone: '09181234567', email: 'new@gmail.com', code: sent[0].code }), { status: 400, message: /expired/ });
});

test('the reset email says it is for a password reset', async () => {
  let body;
  const send = createBrevoMailer({ apiKey: 'key', senderEmail: 'me@gmail.com', fetchImpl: async (url, options) => { body = JSON.parse(options.body); return { ok: true }; } });
  await send({ to: 'juan@gmail.com', code: '123456', purpose: 'reset' });
  assert.equal(body.subject, '123456 is your IndangGO password reset code');
  assert.match(body.textContent, /did not ask to reset your password/);
});

test('a driver is emailed the admin\'s decision on their account, with the reason as plain text', async () => {
  const bodies = [];
  const send = createBrevoMailer({ apiKey: 'key', senderEmail: 'me@gmail.com', fetchImpl: async (url, options) => { bodies.push(JSON.parse(options.body)); return { ok: true }; } });
  await send({ to: 'ben@gmail.com', purpose: 'driverApproved', name: 'Ben' });
  await send({ to: 'ben@gmail.com', purpose: 'driverTerminated', name: 'Ben', reason: 'Plate <b>ABC</b> is not on the list' });
  await send({ to: 'ben@gmail.com', purpose: 'driverDeleted', name: 'Ben' });
  await send({ to: 'ben@gmail.com', purpose: 'driverDeclined', name: 'Ben', reason: 'Plate number mistyped' });
  assert.deepEqual(bodies.map((body) => body.subject), ['Your IndangGO driver registration is approved', 'Your IndangGO driver account was suspended',
    'Your IndangGO driver account was deleted', 'Your IndangGO driver registration was declined']);
  assert.equal(bodies[3].textContent, 'Hi Ben,\n\nWe regret to inform you that your driver registration has been declined because the information you provided does not match the records of registered drivers from the TODAs in Indang.'
    + '\n\nYou may register again by providing the correct information and required credentials.\n\nReason: Plate number mistyped\n\n— The IndangGO Team');
  assert.equal(bodies[0].textContent, 'Hi Ben,\n\nWe are pleased to inform you that your driver registration has been approved. You can now accept bookings from passengers.'
    + '\n\nOpen the app and go online to start receiving bookings.\n\n— The IndangGO Team');
  assert.match(bodies[0].htmlContent, /<p>— The IndangGO Team<\/p>$/);
  assert.match(bodies[1].textContent, /and suspended your driver account\.\n\nYou cannot log in while it is suspended/);
  assert.match(bodies[1].textContent, /cannot be used to sign up again\.\n\nReason: Plate <b>ABC<\/b> is not on the list\n\n— The IndangGO Team$/);
  assert.doesNotMatch(bodies[1].textContent, /terminat/i);
  assert.match(bodies[1].htmlContent, /Reason: Plate &lt;b&gt;ABC&lt;\/b&gt; is not on the list/, 'the admin\'s text is never HTML');
  assert.match(bodies[2].textContent, /sign up again with the correct ones\.\n\n— The IndangGO Team$/, 'no reason line without a reason');
  assert.deepEqual(bodies[0].to, [{ email: 'ben@gmail.com' }]);
});

test('guesses sent in parallel still get only five tries between them', async () => {
  const { auth, sent } = await signedUp();
  await auth.sendResetCode({ phone: form.phone });
  const wrong = sent[0].code === '000000' ? '111111' : '000000';
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => auth.checkResetCode({ phone: form.phone, code: wrong })));
  assert.equal(results.filter(({ reason }) => reason?.status === 400).length, 5, 'five are compared');
  assert.equal(results.filter(({ reason }) => reason?.status === 429).length, 15, 'the rest are refused');
  await assert.rejects(auth.checkResetCode({ phone: form.phone, code: sent[0].code }), { status: 429 });
});

test('a reset email that fails to send leaves no usable code', async () => {
  const models = fakeModels();
  models.User.docs.push({ _id: 'u1', email: 'juan@gmail.com', phone: '+639171234567', password: 'x' });
  const failing = createAuth(models, Date.now, { sendEmail: async () => { throw new Error('Brevo answered 500'); } });
  const quiet = console.error; console.error = () => {};
  try {
    await assert.rejects(failing.sendResetCode({ phone: form.phone }), { status: 503 });
  } finally { console.error = quiet; }
  assert.equal(models.ResetCode.docs.length, 0, 'no usable code is left behind');
});

test('an email is masked to its first and last letters', () => {
  assert.equal(maskEmail('romar06.rdc@gmail.com'), 'ro********c@gmail.com');
  assert.equal(maskEmail('juan@gmail.com'), 'j***@gmail.com');
  assert.equal(maskEmail('ab@gmail.com'), 'a*@gmail.com');
  assert.equal(maskEmail('a@gmail.com'), 'a*@gmail.com');
});

test('one sign-up code creates one account, even when two requests use it at once', async () => {
  const { auth, models, sent } = setup();
  await auth.sendSignupCode(form);
  const [first, second] = await Promise.allSettled([
    auth.register({ ...form, code: sent[0].code }),
    auth.register({ ...form, phone: '09181234567', code: sent[0].code }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), ['fulfilled', 'rejected']);
  assert.equal(models.User.docs.filter((user) => user.email === 'juan@gmail.com').length, 1);
});

test('a reset code changes the password once, even when two requests use it at once', async () => {
  const { auth, sent } = await signedUp();
  await auth.sendResetCode({ phone: form.phone });
  const results = await Promise.allSettled(['first-new-password', 'second-new-password']
    .map((password) => auth.resetPassword({ phone: form.phone, code: sent[0].code, password })));
  assert.deepEqual(results.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
});
