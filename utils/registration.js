const { containsProfanity } = require('./profanity');
const { DOCUMENT_MISSING, missingDocument } = require('./driverDocuments');
const { franchiseNumber } = require('./registeredDrivers');

// The form's message when a driver's franchise number is missing or not one; the server sends the same one.
const FRANCHISE_MISSING = 'Enter your franchise (MTOP) number, using letters, numbers and dashes only.';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Names allow letters (including Ñ and accented letters) and spaces only.
const NAME_DISALLOWED = /[^A-Za-zÀ-ÖØ-öø-ÿ ]/g;

function sanitizeName(text) {
  return String(text ?? '').replace(NAME_DISALLOWED, '');
}

function normalizePhilippinePhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');

  if (/^09\d{9}$/.test(digits)) return `+63${digits.slice(1)}`;
  if (/^9\d{9}$/.test(digits)) return `+63${digits}`;
  if (/^639\d{9}$/.test(digits)) return `+${digits}`;

  return null;
}

// What the register phone field keeps after its "+63" prefix: digits only, at
// most 10. A typed or pasted 09… or 639… number keeps just its last 10 digits.
function cleanLocalPhone(text) {
  return String(text ?? '').replace(/\D/g, '').replace(/^(?:63|0)(?=9)/, '').slice(0, 10);
}

function validateRegistration(form) {
  if (!form.firstName?.trim()) return 'First name is required.';
  if (!form.lastName?.trim()) return 'Last name is required.';
  if (sanitizeName(form.firstName) !== form.firstName || sanitizeName(form.lastName) !== form.lastName) {
    return 'Names can only contain letters and spaces.';
  }
  if (containsProfanity(`${form.firstName} ${form.lastName}`)) return 'Please use a respectful name.';
  if (!EMAIL_PATTERN.test(form.email?.trim() ?? '')) return 'Enter a valid email address.';
  if (!normalizePhilippinePhone(form.phone)) return 'Enter a valid Philippine mobile number.';
  if ((form.password ?? '').length < 8) return 'Password must be at least 8 characters.';
  if (form.password !== form.confirmPassword) return 'Passwords do not match.';
  if (!form.acceptedTerms) return 'You must accept the Terms of Service and Privacy Policy.';
  if (form.role && !['passenger', 'driver'].includes(form.role)) return 'Choose passenger or driver.';
  if (form.role === 'driver' && (!form.plate?.trim() || !form.toda?.trim() || !Number.isInteger(form.capacity) || form.capacity < 1 || form.capacity > 4)) {
    return 'Enter your plate, TODA, and capacity (1–4).';
  }
  // The franchise (MTOP) number, which the admin looks up in the TODA's registered drivers.
  if (form.role === 'driver' && !franchiseNumber(form.franchiseNo)) return FRANCHISE_MISSING;
  // A driver adds a photo of each document for the admin who approves them.
  if (form.role === 'driver' && missingDocument(form.documents)) return DOCUMENT_MISSING[missingDocument(form.documents)];

  return null;
}

function getApiBaseUrl({ configuredUrl, scriptUrl, platform } = {}) {
  if (configuredUrl?.trim()) return configuredUrl.trim().replace(/\/$/, '');

  if (scriptUrl) {
    try {
      let hostname = new URL(scriptUrl).hostname;
      if (platform === 'android' && (hostname === 'localhost' || hostname === '127.0.0.1')) {
        hostname = '10.0.2.2';
      }
      return `http://${hostname}:3000`;
    } catch {
      // Fall through to the platform-specific local development address.
    }
  }

  return platform === 'android'
    ? 'http://10.0.2.2:3000'
    : 'http://127.0.0.1:3000';
}

async function readResponseBody(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

async function postRegistration(path, form, extra, { apiBaseUrl, fetchImpl = fetch } = {}) {
  const validationError = validateRegistration(form);
  if (validationError) throw new Error(validationError);
  if (!apiBaseUrl) throw new Error('The registration service address is not configured.');

  let response;
  try {
    response = await fetchImpl(`${apiBaseUrl.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: normalizePhilippinePhone(form.phone),
        password: form.password,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim().toLowerCase(),
        role: form.role || 'passenger',
        ...(form.role === 'driver' ? { plate: form.plate.trim().toUpperCase(), toda: form.toda.trim(), capacity: form.capacity, franchiseNo: franchiseNumber(form.franchiseNo) } : {}),
        ...extra,
      }),
    });
  } catch {
    throw new Error('Could not connect to the registration service. Check that the backend is running.');
  }

  const body = await readResponseBody(response);
  if (!response.ok) {
    throw new Error(body.error || `Registration failed (${response.status}).`);
  }

  return body;
}

// Step one of signing up: the server checks the form and emails a 6-digit code.
function requestRegistrationCode(form, options) {
  return postRegistration('/api/register/code', form, {}, options);
}

// Step two: the same form with the emailed code creates the account. A
// driver's document photos are large, so the code is checked first and the
// photos go only with a code that works, once.
async function submitRegistration(form, options) {
  const code = String(form.code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit code from your email.');
  if (form.role !== 'driver') return postRegistration('/api/register', form, { code }, options);
  await postRegistration('/api/register/verify', form, { code }, options);
  return postRegistration('/api/register', form, { code, documents: form.documents }, options);
}

module.exports = {
  getApiBaseUrl,
  normalizePhilippinePhone,
  cleanLocalPhone,
  requestRegistrationCode,
  sanitizeName,
  submitRegistration,
  validateRegistration,
  FRANCHISE_MISSING,
};
