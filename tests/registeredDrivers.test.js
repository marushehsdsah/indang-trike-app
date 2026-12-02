const test = require('node:test');
const assert = require('node:assert/strict');
const {
  REGISTERED_DRIVERS_COLLECTION, registeredTodaName, franchiseNumber, franchiseKey, plateKey, nameKey, registeredDriverEntry,
  nameWords, compareNames, comparePlates,
} = require('../utils/registeredDrivers');
const { registeredCheck, MAX_CANDIDATES } = require('../indang-trike-backend/registeredDrivers');
const { parseCsv, decodeCsv } = require('../utils/csv');
const { readList, describe: describeDatabase } = require('../scripts/import-registered-drivers');

test('the registered drivers are kept in the collection the TODAs asked for', () => {
  assert.equal(REGISTERED_DRIVERS_COLLECTION, 'registered_toda_drivers_list');
});

test('a TODA written on a paper list is the app\'s TODA, under the app\'s name', () => {
  assert.deepEqual(['BCITODA', 'bcitoda ', 'CPHTIMI-TODA', 'KITODA', 'TBKITODA', 'KIMITODA', 'PCHTI-TODA', 'Test TODA', ''].map(registeredTodaName),
    ['BCITODA', 'BCITODA', 'PCHTI-TODA', 'KIMITODA', 'TBKTODA', 'KIMITODA', 'PCHTI-TODA', null, null]);
});

test('franchise numbers are kept as printed and compared without leading zeros or spacing', () => {
  assert.deepEqual(['0025', ' bci-0457 ', '00 25', '', '#25', '0/25', 'x'.repeat(21)].map(franchiseNumber),
    ['0025', 'BCI-0457', '00 25', '', '', '', '']);
  assert.deepEqual(['0025', '25', '00 25', '0000', 'BCI-0457', 'bci 0457'].map(franchiseKey), ['25', '25', '25', '0', 'BCI0457', 'BCI0457']);
});

test('plates are compared with the letter O as the digit 0, since the lists mix them up', () => {
  assert.equal(plateKey('508OKA'), plateKey('5080KA'));
  assert.equal(plateKey('o7k 318'), '07K318');
  assert.notEqual(plateKey('K215MR'), plateKey('K215MF'));
});

test('names are searched by their words, without accents, punctuation or order of writing', () => {
  assert.equal(nameKey('Rico Mañalac'), 'RICO MANALAC');
  assert.equal(nameKey('DELA CRUZ, Juan'), 'DELA CRUZ JUAN');
  assert.equal(nameKey(' rogelio  tabora jr. '), 'ROGELIO TABORA JR');
});

test('a list row becomes an entry, or says what keeps it out', () => {
  const row = { toda: 'KITODA', franchiseNo: '0016', bodyNo: '214', plate: '612xgc', driverName: 'Ramil  Buenafe', operatorName: 'Ramil Buenafe', address: 'Kayquit 1', notes: '' };
  assert.deepEqual(registeredDriverEntry(row).entry, {
    toda: 'KIMITODA', franchiseNo: '0016', franchiseKey: '16', bodyNo: '214', plate: '612XGC', plateKey: '612XGC',
    driverName: 'RAMIL BUENAFE', driverKey: 'RAMIL BUENAFE', operatorName: 'RAMIL BUENAFE', operatorKey: 'RAMIL BUENAFE', address: 'KAYQUIT 1', notes: '',
  });
  assert.deepEqual(registeredDriverEntry({ ...row, toda: 'Test TODA', franchiseNo: '', driverName: ' ' }).problems,
    ['"Test TODA" is not one of Indang\'s TODAs', 'no franchise number', 'no driver']);
  // Plate, body number, operator and address may be blank on a list.
  assert.ok(registeredDriverEntry({ toda: 'ITODA', franchiseNo: '0109', driverName: 'Juan Cruz' }).entry);
});

test('a CSV from Excel is read with its quotes, commas, line breaks and accents', () => {
  const text = '﻿TODA,Driver,Notes\r\nBCITODA,"CRUZ, JUAN","said ""hi""\nthen left"\r\n\r\nITODA,ANA,\r\n';
  assert.deepEqual(parseCsv(text), [['TODA', 'Driver', 'Notes'], ['BCITODA', 'CRUZ, JUAN', 'said "hi"\nthen left'], ['ITODA', 'ANA', '']]);
  assert.deepEqual(parseCsv('TODA;Driver\nBCITODA;ANA'), [['TODA', 'Driver'], ['BCITODA', 'ANA']], 'semicolons, as Excel writes in some regions');
  assert.equal(decodeCsv(Buffer.from('MAÑALAC', 'utf8')), 'MAÑALAC');
  assert.equal(decodeCsv(Buffer.from([0x4d, 0x41, 0xd1, 0x41, 0x4c, 0x41, 0x43])), 'MAÑALAC', 'Excel\'s plain CSV on Windows');
});

test('the import reads the columns by their names, in any order, and numbers rows as in the sheet', () => {
  const text = [
    'No.,TODA,Franchise No. (2026),Body No.,Plate No.,Driver,Operator,Address,Notes',
    '1,ALITODA,0025,048,K215MR,ARNEL VILLAFLOR,ARNEL VILLAFLOR/LIZA MAE VILLAFLOR,LIMBON,',
  ].join('\n');
  assert.deepEqual(readList(text), [{ row: 2, toda: 'ALITODA', franchiseNo: '0025', bodyNo: '048', plate: 'K215MR', driverName: 'ARNEL VILLAFLOR',
    operatorName: 'ARNEL VILLAFLOR/LIZA MAE VILLAFLOR', address: 'LIMBON', notes: '' }]);
  // The paper lists' own headings work too.
  assert.equal(readList('DRIVER,OPERETOR,FRANCHISE NO. 2026,TODA\nANA,BEN,0001,ITODA')[0].operatorName, 'BEN');
  assert.throws(() => readList('Name,Plate\nANA,X'), /no toda, franchiseNo, driverName column/);
});

test('the import names the database it writes to without its password', () => {
  assert.equal(describeDatabase('mongodb+srv://user:secret@cluster0.abc.mongodb.net/indang_trike_db?retryWrites=true'), 'cluster0.abc.mongodb.net/indang_trike_db');
  assert.equal(describeDatabase('mongodb://127.0.0.1:27017/indang_trike_db'), '127.0.0.1/indang_trike_db');
});

test('a name on the list matches the one signed up with in any order, without middle initials or accents', () => {
  assert.deepEqual(nameWords('DELA CRUZ, Juan P.'), ['DELACRUZ', 'JUAN'], 'particles join the word after them');
  for (const [signedUp, listed] of [
    ['Arnel Villaflor', 'ARNEL VILLAFLOR'], ['Leonardo Dimaano', 'LEONARDO C. DIMAANO'], ['Juan Dela Cruz', 'DELA CRUZ, JUAN'],
    ['Juan De La Cruz', 'JUAN DELA CRUZ'], ['Rico Mañalac', 'RICO MANALAC'], ['  arnel   VILLAFLOR ', 'Arnel Villaflor'],
  ]) assert.equal(compareNames(signedUp, listed), 'match', `${signedUp} / ${listed}`);
});

test('a name a word longer, or one letter off, is close; anything further differs, and JR is not SR', () => {
  for (const [signedUp, listed] of [
    ['Jeffrey Santos', 'JRFFREY SANTOS'], ['Rogelio Tabora', 'ROGELIO TABORA JR.'], ['Juan Santos Cruz', 'JUAN CRUZ'], ['Mario Ramos', 'MARIO RAMOS'.replace('RAMOS', 'RAMOZ')],
  ]) assert.equal(compareNames(signedUp, listed), 'close', `${signedUp} / ${listed}`);
  for (const [signedUp, listed] of [
    ['Juan Cruz Jr', 'JUAN CRUZ SR'], ['Juan Cruz', 'PEDRO CRUZ'], ['Ana', 'ANA REYES'], ['Jeffrey Santos Jr', 'JRFFREY SANTOS'],
    ['Juan Cruz', 'JUAN DELA CRUZ'], ['Juan Santos Reyes Cruz', 'JUAN CRUZ'], ['Arnel Villaflor', ''], ['', 'ARNEL VILLAFLOR'], ['Ana Lim', 'ANA LIM'.replace('LIM', 'LIN')],
  ]) assert.equal(compareNames(signedUp, listed), 'differs', `${signedUp} / ${listed}`);
});

test('a plate is compared with the list\'s, which may have none', () => {
  assert.deepEqual([comparePlates('k215mr', 'K215MR'), comparePlates('508OKA', '5080KA'), comparePlates('K215MB', 'K215MR'), comparePlates('K215MR', ''), comparePlates('', 'K215MR')],
    ['match', 'match', 'differs', 'none', 'differs']);
});

// The lookup's answer from what it read (indang-trike-backend/registeredDrivers.js).
const listEntry = (fields) => {
  const { entry } = registeredDriverEntry({ toda: 'ALITODA', franchiseNo: '0025', bodyNo: '048', plate: 'K215MR', driverName: 'ARNEL VILLAFLOR', operatorName: 'ARNEL VILLAFLOR', address: 'LIMBON', ...fields });
  return { _id: `e${entry.franchiseKey}`, ...entry };
};
const arnel = { _id: 'u1', firstName: 'Arnel', lastName: 'Villaflor', toda: 'alitoda', plate: 'K215MR', franchiseNo: '25' };
const todaAdmin = { superadmin: false, toda: 'ALITODA' }, superadmin = { superadmin: true, toda: null };

test('a driver whose franchise is on their TODA\'s list with the same name and plate is a match', () => {
  const result = registeredCheck({ user: arnel, entry: listEntry(), access: todaAdmin });
  assert.deepEqual(result, {
    status: 'match', toda: 'ALITODA', franchiseNo: '25', listedToda: null, linked: null, candidates: [],
    checks: { toda: 'match', name: 'match', plate: 'match' },
    entry: { key: 'e25', toda: 'ALITODA', franchiseNo: '0025', bodyNo: '048', plate: 'K215MR', driverName: 'ARNEL VILLAFLOR', operatorName: 'ARNEL VILLAFLOR', address: 'LIMBON', notes: '' },
  });
  // The entry keeps its own fields to itself.
  assert.equal(Object.hasOwn(result.entry, 'franchiseKey'), false);
});

test('a franchise on the list with anything different, or nothing to compare, is for the admin to check', () => {
  const check = (user, fields, access = todaAdmin) => registeredCheck({ user: { ...arnel, ...user }, entry: listEntry(fields), access });
  assert.deepEqual([check({ plate: 'K215MB' }).status, check({ plate: 'K215MB' }).checks.plate], ['check', 'differs']);
  assert.deepEqual([check({ firstName: 'Arnell' }).status, check({ firstName: 'Arnell' }).checks.name], ['check', 'close']);
  assert.deepEqual([check({ firstName: 'Pedro' }).checks.name, check({}, { plate: '' }).checks.plate, check({}, { plate: '' }).status], ['differs', 'none', 'check']);
  // A superadmin sees an entry on another TODA's list, with the TODA differing.
  const elsewhere = check({}, { toda: 'BCITODA' }, superadmin);
  assert.deepEqual([elsewhere.status, elsewhere.checks.toda, elsewhere.entry.toda], ['check', 'differs', 'BCITODA']);
});

test('an admin sees only that a franchise is on another TODA\'s list, not whose it is', () => {
  assert.deepEqual(registeredCheck({ user: arnel, entry: listEntry({ toda: 'BCITODA' }), access: todaAdmin }), {
    status: 'otherToda', toda: 'ALITODA', franchiseNo: '25', listedToda: 'BCITODA', entry: null, checks: null, linked: null, candidates: [],
  });
});

test('an entry linked to another account is flagged, and one linked to this driver says so', () => {
  const holder = { key: 'u9', name: 'Arnel Villaflor', id: '09170000009', approval: 'Approved' };
  const taken = registeredCheck({ user: arnel, entry: { ...listEntry(), linkedUserId: 'u9', linkedAt: '2026-11-20T00:00:00.000Z' }, holder, access: todaAdmin });
  assert.deepEqual([taken.status, taken.linked], ['check', { self: false, at: '2026-11-20T00:00:00.000Z', ...holder }]);
  // A link to an account that no longer exists (no holder) counts for nothing.
  assert.equal(registeredCheck({ user: arnel, entry: { ...listEntry(), linkedUserId: 'gone' }, access: todaAdmin }).status, 'match');
  const mine = registeredCheck({ user: arnel, entry: { ...listEntry(), linkedUserId: 'u1', linkedAt: '2026-11-21T00:00:00.000Z' }, access: todaAdmin });
  assert.deepEqual([mine.status, mine.linked], ['match', { self: true, at: '2026-11-21T00:00:00.000Z' }]);
});

test('a driver not found by franchise gets the TODA\'s entries with their plate or name, best first', () => {
  const list = [
    listEntry({ franchiseNo: '0050', plate: 'K3071R', driverName: 'LEONARDO C. DIMAANO' }),
    listEntry({ franchiseNo: '0069', plate: 'K215MR', driverName: 'WILFREDO SALCEDO' }),
    listEntry({ franchiseNo: '0082', plate: 'K557OW', driverName: 'ARNEL VILLAFLOR JR' }),
    listEntry({ franchiseNo: '0158', plate: 'K215MR', driverName: 'ARNEL VILLAFLOR' }),
    listEntry({ franchiseNo: '0201', plate: 'X1', driverName: 'ARNEL VILLAFLOR' }),
  ];
  const result = registeredCheck({ user: { ...arnel, franchiseNo: '0999' }, listed: list.length, list, access: todaAdmin });
  assert.equal(result.status, 'notListed');
  assert.deepEqual(result.candidates.map((candidate) => [candidate.franchiseNo, candidate.checks]), [
    ['0158', { name: 'match', plate: 'match' }], ['0201', { name: 'match', plate: 'differs' }],
    ['0069', { name: 'differs', plate: 'match' }], ['0082', { name: 'close', plate: 'differs' }],
  ]);
  // A similar name with the same plate comes before the same name alone.
  const similar = registeredCheck({ user: { ...arnel, franchiseNo: '0999' }, listed: 2, access: todaAdmin,
    list: [listEntry({ franchiseNo: '0201', plate: 'X1' }), listEntry({ franchiseNo: '0300', driverName: 'ARNEL VILLAFLOR JR' })] });
  assert.deepEqual(similar.candidates.map((candidate) => candidate.franchiseNo), ['0300', '0201']);
  assert.equal(registeredCheck({ user: { ...arnel, franchiseNo: '' }, listed: list.length, list, access: todaAdmin }).status, 'noFranchise');
  const many = Array.from({ length: 9 }, (_, index) => listEntry({ franchiseNo: `03${index}0`, driverName: 'ARNEL VILLAFLOR' }));
  assert.equal(registeredCheck({ user: { ...arnel, franchiseNo: '0999' }, listed: many.length, list: many, access: todaAdmin }).candidates.length, MAX_CANDIDATES);
});

test('with no list for the driver\'s TODA there is nothing to compare', () => {
  assert.deepEqual(registeredCheck({ user: arnel, listed: 0, access: todaAdmin }), {
    status: 'noList', toda: 'ALITODA', franchiseNo: '25', entry: null, listedToda: null, checks: null, linked: null, candidates: [],
  });
  const outside = registeredCheck({ user: { ...arnel, toda: 'Test TODA' }, listed: 20, access: superadmin });
  assert.deepEqual([outside.status, outside.toda], ['noList', null]);
});
