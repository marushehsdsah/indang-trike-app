// Each Indang TODA's list of registered drivers: one entry per tricycle
// (franchise), as on the TODA's 2026 member list. Admins compare a driver who
// signs up with it before approving them. Stored in the database collection
// REGISTERED_DRIVERS_COLLECTION (indang-trike-backend/models.js), loaded from
// a spreadsheet by scripts/import-registered-drivers.js.
const { findToda } = require('../data/todaZones');

const REGISTERED_DRIVERS_COLLECTION = 'registered_toda_drivers_list';

// TODA names written on the paper lists that differ from the app's own.
const LIST_TODA_NAMES = { 'CPHTIMI-TODA': 'PCHTI-TODA', KITODA: 'KIMITODA', TBKITODA: 'TBKTODA' };

// The app's name for a TODA as written on a list or a form, or null for a
// TODA that is not one of Indang's.
function registeredTodaName(name) {
  const written = String(name ?? '').trim().toUpperCase();
  return findToda(LIST_TODA_NAMES[written] ?? written)?.name ?? null;
}

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// A franchise (MTOP) number as kept: capital letters, digits, spaces and
// dashes, as printed (e.g. "0025"), or '' when there is none or it is not one.
const FRANCHISE_PATTERN = /^[A-Z0-9](?:[A-Z0-9 -]{0,18}[A-Z0-9])?$/;
function franchiseNumber(value) {
  // Too long is refused, never cut short into another number.
  const number = clean(value, 200).toUpperCase();
  return FRANCHISE_PATTERN.test(number) ? number : '';
}

// What two franchise numbers are compared by: "0025", "25" and "00 25" are
// the same franchise; letters and digits only.
function franchiseKey(value) {
  const key = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^\d+$/.test(key) ? key.replace(/^0+(?=\d)/, '') : key;
}

// What two plates are compared by: letters and digits only, and the letter O
// as the digit 0, since the lists (and people) mix them up.
function plateKey(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0');
}

// A name as searched: capitals without accents (Ñ as N) and words of letters
// only, so "Dela Cruz, Juan" and "JUAN DELA CRUZ" have the same words.
function nameKey(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z]+/g, ' ').trim();
}

// Surname particles written apart or together ("DE LA CRUZ", "DELA CRUZ"):
// each is joined to the word after it, so both read DELACRUZ.
const NAME_PARTICLES = new Set(['DE', 'DEL', 'DELA', 'DELAS', 'DELOS', 'LA', 'LAS', 'LOS', 'SAN', 'STA', 'STO']);

// A name's words as compared: nameKey's words, particles joined to the next
// word, and single letters (middle initials, "P.") left out.
function nameWords(value) {
  const words = [];
  let particle = '';
  for (const word of nameKey(value).split(' ').filter(Boolean)) {
    if (NAME_PARTICLES.has(word)) { particle += word; continue; }
    words.push(particle + word);
    particle = '';
  }
  if (particle) words.push(particle);
  return words.filter((word) => word.length > 1);
}

// Whether two words differ by one letter typed wrong, added or missing
// ("JRFFREY" and "JEFFREY"), for words of four letters or more.
function nearWord(a, b) {
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else { i += 1; j += 1; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// How the name a driver signed up with compares with a name on the list:
// 'match' when they have the same words in any order (middle initials aside);
// 'close' when they nearly do: one has a word more (a middle name, "JR"), or a
// word differs by one letter; otherwise 'differs'. JR and SR differ.
function compareNames(signedUp, listed) {
  const a = nameWords(signedUp), b = nameWords(listed);
  if (!a.length || !b.length) return 'differs';
  if ([...a].sort().join(' ') === [...b].sort().join(' ')) return 'match';
  const [fewer, more] = a.length <= b.length ? [a, b] : [b, a];
  if (fewer.length < 2 || more.length - fewer.length > 1) return 'differs';
  const left = [...more];
  let near = 0;
  for (const word of fewer) {
    let at = left.indexOf(word);
    if (at < 0) { at = left.findIndex((other) => nearWord(word, other)); near += 1; }
    if (at < 0) return 'differs';
    left.splice(at, 1);
  }
  // A word more and a word misspelt at once is too far apart to call close.
  return near + left.length <= 1 ? 'close' : 'differs';
}

// How the plate a driver signed up with compares with the list's: 'match',
// 'differs', or 'none' when the list has no plate for the tricycle.
function comparePlates(signedUp, listed) {
  if (!plateKey(listed)) return 'none';
  return plateKey(signedUp) === plateKey(listed) ? 'match' : 'differs';
}

// One list row ({ toda, franchiseNo, bodyNo, plate, driverName, operatorName,
// address, notes }, any of them missing) as a registered-driver entry, or the
// problems that keep it out.
function registeredDriverEntry(row) {
  const toda = registeredTodaName(row.toda), franchiseNo = franchiseNumber(row.franchiseNo);
  const driverName = clean(row.driverName, 120).toUpperCase(), operatorName = clean(row.operatorName, 160).toUpperCase();
  const plate = clean(row.plate, 24).toUpperCase();
  const problems = [];
  if (!toda) problems.push(row.toda ? `"${clean(row.toda, 40)}" is not one of Indang's TODAs` : 'no TODA');
  if (!franchiseNo) problems.push(row.franchiseNo ? `"${clean(row.franchiseNo, 40)}" is not a franchise number` : 'no franchise number');
  if (!driverName) problems.push('no driver');
  if (problems.length) return { problems };
  return {
    problems,
    entry: {
      toda, franchiseNo, franchiseKey: franchiseKey(franchiseNo), bodyNo: clean(row.bodyNo, 12), plate, plateKey: plateKey(plate),
      driverName, driverKey: nameKey(driverName), operatorName, operatorKey: nameKey(operatorName),
      address: clean(row.address, 120).toUpperCase(), notes: clean(row.notes, 300),
    },
  };
}

module.exports = {
  REGISTERED_DRIVERS_COLLECTION, LIST_TODA_NAMES, registeredTodaName, franchiseNumber, franchiseKey, plateKey, nameKey, registeredDriverEntry,
  nameWords, compareNames, comparePlates,
};
