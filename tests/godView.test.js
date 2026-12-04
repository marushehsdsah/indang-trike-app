const { test } = require('node:test');
const assert = require('node:assert/strict');
const model = () => import('../web/god-view/src/model.mjs');

test('dashboard filters combine role with case-insensitive name and vehicle search', async () => {
  const { filterUsers } = await model();
  const users = [{ id: 'd', role: 'driver', name: 'Ana Cruz', plate: 'ABC-123', toda: 'Indang Poblacion' }, { id: 'p', role: 'passenger', name: 'Ana Reyes' }];
  assert.deepEqual(filterUsers(users, 'driver', ' ana ').map(user => user.id), ['d']);
  assert.deepEqual(filterUsers(users, 'all', 'abc-123').map(user => user.id), ['d']);
  assert.deepEqual(filterUsers(users, 'all', 'missing'), []);
});

test('dashboard ages a fix without a new snapshot and never shows a disconnected fix as live', async () => {
  const { isLive, locationLabel } = await model();
  const user = { locationStatus: 'live', location: { timestamp: 100000, accuracy: 8 } };
  assert.equal(isLive(user, 100001, true), true);
  assert.equal(isLive(user, 130001, true), false);
  assert.equal(isLive(user, 100001, false), false);
  assert.match(locationLabel(user, 140000, true), /Last known/);
  assert.match(locationLabel(user, 100001, false), /Updates paused/);
  assert.equal(locationLabel({ location: null }, 100001, true), 'Waiting for GPS');
});

test('transport delays count toward snapshot age instead of making old GPS fresh', async () => {
  const { snapshotTiming, isLive } = await model();
  const timing = snapshotTiming(200000, 100000, 145000);
  assert.equal(timing.connected, false);
  assert.equal(145000 + timing.serverOffset, 245000);
  assert.equal(isLive({ locationStatus: 'live', location: { timestamp: 200000 } }, 145000 + timing.serverOffset, timing.connected), false);
  assert.equal(snapshotTiming(200000, 100000, 100200).connected, true);
});

test('every ride stage is drawn as solid lines: the request, the driver to the passenger, the trip', async () => {
  const { routeFeatures, routeSummary, formatDistance, formatDuration } = await model();
  const approach = { coordinates: [[120.86, 14.39], [120.88, 14.38]], distanceMeters: 2100, durationSeconds: 380 };
  const trip = { coordinates: [[120.88, 14.38], [120.91, 14.32]], distanceMeters: 7900, durationSeconds: 1020 };
  const stops = { pickup: { name: 'CvSU', coordinate: [120.88, 14.38] }, dropoff: { name: 'Vista Mall', coordinate: [120.91, 14.32] } };
  const toPickup = { rideId: 'r1', stage: 'to-pickup', driverId: 'd', passengerId: 'p', approach, trip, ...stops };
  const kinds = (collection) => collection.features.map(({ properties, geometry }) => `${properties.kind}:${geometry.type}`);

  assert.deepEqual(kinds(routeFeatures([{ ...toPickup, stage: 'requested', driverId: null, approach: null }], null)), ['requested:LineString', 'pickup:Point', 'dropoff:Point']);
  assert.deepEqual(kinds(routeFeatures([toPickup], null)), ['trip:LineString', 'approach:LineString', 'pickup:Point', 'dropoff:Point']);
  assert.deepEqual(routeFeatures([toPickup], null).features[1].geometry.coordinates, approach.coordinates, 'the driver on the way to the passenger');
  assert.deepEqual(kinds(routeFeatures([{ ...toPickup, stage: 'to-destination', approach: null }], null)), ['trip:LineString', 'pickup:Point', 'dropoff:Point']);
  assert.deepEqual(kinds(routeFeatures([{ ...toPickup, approach: null }], null)), ['trip:LineString', 'pickup:Point', 'dropoff:Point'], 'no driver line without live GPS');
  assert.equal(routeFeatures([toPickup], 'r1').features[0].properties.selected, true);

  assert.deepEqual(routeSummary({ ...toPickup, stage: 'requested', approach: null }), ['Requested trip: 7.9 km · 17 min', 'Waiting for a driver']);
  assert.deepEqual(routeSummary(toPickup), ['Driver to passenger: 2.1 km · 6 min', 'Then trip: 7.9 km · 17 min']);
  assert.deepEqual(routeSummary({ ...toPickup, approach: null }), ['Driver to passenger: waiting for live GPS', 'Then trip: 7.9 km · 17 min']);
  assert.deepEqual(routeSummary({ ...toPickup, stage: 'to-destination' }), ['To destination: 7.9 km · 17 min']);
  assert.equal(formatDistance(640), '640 m');
  assert.equal(formatDuration(5400), '1 h 30 min');
});

test('a driver and passenger on a trip share one marker at the trike', async () => {
  const { mapPeople, tripOf } = await model();
  const at = (latitude) => ({ latitude, longitude: 120.88, timestamp: 1, accuracy: 5 });
  const users = [
    { id: 'd1', role: 'driver', name: 'Alex', location: at(14.38), locationStatus: 'live' },
    { id: 'p1', role: 'passenger', name: 'Bea', location: at(14.381), locationStatus: 'live' },
    { id: 'd2', role: 'driver', name: 'Cy', location: null, locationStatus: 'unavailable' },
    { id: 'p2', role: 'passenger', name: 'Di', location: at(14.2), locationStatus: 'stale' },
    { id: 'd3', role: 'driver', name: 'Ed', location: at(14.3), locationStatus: 'live' },
    { id: 'p3', role: 'passenger', name: 'Fe', location: at(14.31), locationStatus: 'live' },
  ];
  const routes = [
    { rideId: 'riding', stage: 'to-destination', driverId: 'd1', passengerId: 'p1' },
    { rideId: 'no-driver-fix', stage: 'to-destination', driverId: 'd2', passengerId: 'p2' },
    { rideId: 'on-the-way', stage: 'to-pickup', driverId: 'd3', passengerId: 'p3' },
  ];
  const people = mapPeople(users, routes);
  assert.deepEqual(people.map((item) => item.id), ['d3', 'p3', 'trip:riding', 'trip:no-driver-fix'], 'only riders together are merged');
  const riding = people.find((item) => item.id === 'trip:riding');
  assert.deepEqual({ ...riding, location: riding.location.latitude },
    { id: 'trip:riding', role: 'trip', name: 'Alex and Bea', location: 14.38, locationStatus: 'live', members: ['d1', 'p1'], selectId: 'd1' }, 'placed by the driver\'s phone');
  assert.equal(people.find((item) => item.id === 'trip:no-driver-fix').location.latitude, 14.2, 'the passenger\'s phone when the driver has no fix');
  assert.equal(tripOf('p1', routes).rideId, 'riding');
  assert.equal(tripOf('d3', routes), null, 'on the way to pickup is not a shared trip');
  assert.deepEqual(mapPeople(users.filter((user) => user.id !== 'p1'), routes).map((item) => item.id).includes('d1'), true, 'a trip whose passenger is filtered out shows the driver alone');
});

test('person details show the rating average and any safety reports', async () => {
  const { ratingLabel, safetyReportLabel } = await model();
  assert.equal(ratingLabel({ rating: { average: 4.75, count: 12 } }), 'Rated 4.8 from 12 trips');
  assert.equal(ratingLabel({ rating: { average: 5, count: 1 } }), 'Rated 5.0 from 1 trip');
  assert.equal(ratingLabel({ rating: { average: null, count: 0 } }), 'No ratings yet');
  assert.equal(ratingLabel({}), 'No ratings yet');
  assert.equal(safetyReportLabel({ safetyReports: 2 }), '2 safety reports to review');
  assert.equal(safetyReportLabel({ safetyReports: 1 }), '1 safety report to review');
  assert.equal(safetyReportLabel({ safetyReports: 0 }), null);
});

test('the Accounts view lists every passenger and driver, online first, filtered by type, connection and search', async () => {
  const { accountCounts, filterAccounts, formatPhone, roleCountLabel, sortAccounts } = await model();
  const accounts = [
    { key: 'p1', id: '09171234567', name: 'Ana Cruz', email: 'ana@example.com', role: 'PASSENGER', status: 'Offline' },
    { key: 'd1', id: '09181234567', name: 'Ben Reyes', email: 'ben@example.com', role: 'RIDER', status: 'Available', toda: 'ITODA', plate: 'ABC 123' },
    { key: 'd2', id: '09191234567', name: 'Cy Lim', email: '', role: 'RIDER', status: 'Offline', toda: 'PITODA', plate: 'XYZ 9' },
    { key: 'p2', id: '09201234567', name: 'Di Santos', email: 'di@example.com', role: 'PASSENGER', status: 'Online' },
  ];
  const keys = (list) => list.map((account) => account.key);
  assert.deepEqual(keys(sortAccounts(accounts)), ['d1', 'p2', 'p1', 'd2'], 'online accounts first, then by name');
  assert.deepEqual(keys(filterAccounts(accounts, 'all', 'online', '')), ['d1', 'p2'], 'a driver taking requests is online');
  assert.deepEqual(keys(filterAccounts(accounts, 'driver', 'offline', '')), ['d2']);
  assert.deepEqual(keys(filterAccounts(accounts, 'passenger', 'all', '')), ['p1', 'p2']);
  assert.deepEqual(keys(filterAccounts(accounts, 'all', 'all', '0918 123 4567')), ['d1'], 'a number matches with its spaces');
  assert.deepEqual(keys(filterAccounts(accounts, 'all', 'all', ' pitoda ')), ['d2']);
  assert.deepEqual(keys(filterAccounts(accounts, 'all', 'all', 'DI@EXAMPLE')), ['p2']);
  assert.deepEqual(filterAccounts(accounts, 'all', 'all', 'nobody'), []);
  const counts = accountCounts(accounts);
  assert.deepEqual(counts, { all: { total: 4, driver: 2, passenger: 2, admin: 0 }, online: { total: 2, driver: 1, passenger: 1, admin: 0 }, offline: { total: 2, driver: 1, passenger: 1, admin: 0 } });
  assert.equal(roleCountLabel(counts.online), '1 driver · 1 passenger');
  assert.equal(roleCountLabel(counts.all), '2 drivers · 2 passengers', 'no admins, so none are named');
  assert.equal(formatPhone('09171234567'), '0917 123 4567');
  assert.equal(formatPhone('+639171234567'), '+639171234567', 'anything else is shown as stored');
});

test('staff are shown and found by the username they log in with, everyone else by their mobile number', async () => {
  const { accountLogin, filterAccounts } = await model();
  const accounts = [
    { key: 'p1', id: '09171234567', name: 'Ana Cruz', email: '', role: 'PASSENGER', status: 'Offline' },
    { key: 's1', id: '09191234567', name: 'Pilot Super', email: '', role: 'SUPERADMIN', status: 'Offline', username: 'pilot.super' },
    { key: 'a1', id: '', name: 'Toda Officer', email: '', role: 'ADMIN', status: 'Online', toda: 'BCITODA', username: 'bci.officer' },
    { key: 'a2', id: '09201234567', name: 'Old Officer', email: '', role: 'ADMIN', status: 'Offline', toda: 'ITODA', username: '' },
  ];
  assert.deepEqual(accounts.map(accountLogin), ['0917 123 4567', 'Username: pilot.super', 'Username: bci.officer', 'No username yet']);
  assert.deepEqual(filterAccounts(accounts, 'all', 'all', 'BCI.OFF').map((account) => account.key), ['a1']);
  assert.deepEqual(filterAccounts(accounts, 'all', 'all', 'pilot.super').map((account) => account.key), ['s1']);
});

test('the Accounts view\'s Admins filter lists the superadmins and the admins of each TODA', async () => {
  const { accountCounts, accountRole, filterAccounts, roleCountLabel, staffLabel, staffNote } = await model();
  const accounts = [
    { key: 'p1', id: '09171234567', name: 'Ana Cruz', email: 'ana@example.com', role: 'PASSENGER', status: 'Offline' },
    { key: 'd1', id: '09181234567', name: 'Ben Reyes', email: 'ben@example.com', role: 'RIDER', status: 'Available', toda: 'ITODA', plate: 'ABC 123', approval: 'Pending' },
    { key: 's1', id: '09191234567', name: 'Pilot Super', email: '', role: 'SUPERADMIN', status: 'Offline' },
    { key: 'a1', id: '09201234567', name: 'Toda Officer', email: 'officer@example.com', role: 'ADMIN', status: 'Online', toda: 'BCITODA' },
    { key: 'a2', id: '09211234567', name: 'New Officer', email: 'new@example.com', role: 'ADMIN', status: 'Offline', toda: '' },
  ];
  const keys = (list) => list.map((account) => account.key);
  assert.deepEqual(accounts.map(accountRole), ['passenger', 'driver', 'admin', 'admin', 'admin']);
  assert.deepEqual(keys(filterAccounts(accounts, 'admin', 'all', '')), ['s1', 'a1', 'a2']);
  assert.deepEqual(keys(filterAccounts(accounts, 'admin', 'online', '')), ['a1']);
  assert.deepEqual(keys(filterAccounts(accounts, 'all', 'all', '')), ['p1', 'd1', 's1', 'a1', 'a2'], 'Everyone includes the staff');
  assert.deepEqual(keys(filterAccounts(accounts, 'passenger', 'all', '')), ['p1'], 'staff are not passengers');
  assert.deepEqual(keys(filterAccounts(accounts, 'pending', 'all', '')), ['d1']);
  assert.deepEqual(keys(filterAccounts(accounts, 'admin', 'all', 'bcitoda')), ['a1'], 'an admin is found by their TODA');
  assert.deepEqual(accounts.slice(2).map((account) => [staffLabel(account), staffNote(account)]),
    [['Superadmin', 'Every TODA'], ['Admin', 'BCITODA'], ['Admin', 'No TODA yet']]);
  const counts = accountCounts(accounts);
  assert.deepEqual(counts.all, { total: 5, driver: 1, passenger: 1, admin: 3 });
  assert.equal(roleCountLabel(counts.all), '1 driver · 1 passenger · 3 admins');
  assert.equal(roleCountLabel(counts.online), '1 driver · 0 passengers · 1 admin');
});

test('a trip history filters by status, with searches that found no driver among the cancelled', async () => {
  const { cancellationLabel, filterTrips, formatFare } = await model();
  const trips = [{ key: 'a', status: 'Completed' }, { key: 'b', status: 'Cancelled' }, { key: 'c', status: 'No driver' }, { key: 'd', status: 'Ongoing' }];
  const keys = (list) => list.map((trip) => trip.key);
  assert.deepEqual(keys(filterTrips(trips, 'all')), ['a', 'b', 'c', 'd']);
  assert.deepEqual(keys(filterTrips(trips, 'completed')), ['a']);
  assert.deepEqual(keys(filterTrips(trips, 'cancelled')), ['b', 'c']);
  assert.deepEqual(keys(filterTrips(trips, 'ongoing')), ['d']);
  assert.equal(formatFare(45), '₱45');
  assert.equal(formatFare(1250.5), '₱1,250.50');
  assert.equal(formatFare(null), '—');
  assert.equal(cancellationLabel({ cancelledBy: 'driver', cancellationReason: 'Flat tyre' }), 'By the driver: Flat tyre');
  assert.equal(cancellationLabel({ cancelledBy: 'passenger', cancellationReason: 'Cancelled by participant' }), 'By the passenger', 'the reason saved when none was given');
  assert.equal(cancellationLabel({ cancelledBy: null, cancellationReason: '' }), 'Cancelled');
  assert.equal(cancellationLabel({ cancelledBy: 'admin', cancellationReason: 'Cancelled by an IndangGO admin' }), 'By the admin', 'an admin gave no reason');
  assert.equal(cancellationLabel({ cancelledBy: 'admin', cancellationReason: 'Duplicate booking' }), 'By the admin: Duplicate booking');
});

// A PDF's text as drawn (Latin-1, as its WinAnsi strings are stored) and its
// page count, after checking that the cross-reference table points at every
// object and startxref at the table.
function readPdf(bytes) {
  const file = Buffer.from(bytes).toString('latin1');
  assert.ok(file.startsWith('%PDF-1.4\n') && file.endsWith('%%EOF\n'));
  const xref = Number(file.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  assert.ok(file.startsWith('xref\n', xref), 'startxref points at the table');
  const [, count, entries] = file.slice(xref).match(/^xref\n0 (\d+)\n0000000000 65535 f \n((?:\d{10} 00000 n \n)*)trailer/);
  const offsets = entries.trim().split('\n').map(line => Number(line.slice(0, 10)));
  assert.equal(offsets.length, Number(count) - 1);
  offsets.forEach((offset, index) => assert.ok(file.startsWith(`${index + 1} 0 obj\n`, offset), `object ${index + 1} is where the table says`));
  return { pages: Number(file.match(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/)[1]),
    text: [...file.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(([, value]) => value.replace(/\\(.)/g, '$1')) };
}

test('the PDF writer makes a well-formed file in the standard fonts, whose characters it encodes, measures and fits', async () => {
  const { createPdf, encodeText, fitText, textWidth } = await import('../web/god-view/src/pdf.mjs');
  const pdf = createPdf({ title: 'Test' });
  pdf.addPage(); pdf.text('Señora (Peña) \\ ₱45 → 3:45\u202fPM', 40, 60);
  pdf.addPage(); pdf.rect(40, 40, 100, 20, { fill: '#137a5b' }); pdf.line(40, 80, 200, 80);
  const { pages, text } = readPdf(pdf.toBytes());
  assert.equal(pages, 2);
  // ñ is WinAnsi; ₱ and → are not; browsers' narrow space before PM becomes a space.
  assert.deepEqual(text, ['Señora (Peña) \\ ?45 ? 3:45 PM']);
  assert.deepEqual(encodeText('’…–ā'), [0x92, 0x85, 0x96, 0x61], 'curly quotes, ellipsis and dashes have WinAnsi codes; ā loses its accent');
  assert.equal(textWidth('Hello', 'regular', 10), 22.78);
  assert.ok(textWidth('Hello', 'bold', 10) > textWidth('Hello', 'regular', 10));
  assert.equal(fitText('CvSU', 60), 'CvSU');
  const fitted = fitText('Cavite State University Main Campus', 60);
  assert.ok(fitted.endsWith('…') && textWidth(fitted) <= 60, fitted);
});

test("a driver's trip records PDF has their details, status, rating and totals, and pages through long histories", async () => {
  const { driverReport, driverStanding, pesos, reportFilename } = await import('../web/god-view/src/driverReport.mjs');
  const generatedAt = Date.parse('2026-10-27T07:45:00Z');
  const trips = Array.from({ length: 30 }, (_, index) => ({
    key: `ride${index}`, id: `#TR-${String(index).padStart(6, '0')}`, as: 'driver', status: index === 3 ? 'Cancelled' : 'Completed', stage: index === 3 ? 'cancelled' : 'completed',
    with: 'Bea Santos', pickup: 'CvSU Main Campus', destination: 'Indang Public Market', distanceMeters: 2300, passengers: 2, fare: 40, date: new Date(generatedAt - index * 3600e3).toISOString(),
    ...(index === 3 ? { cancelledBy: 'passenger', cancellationReason: 'Cancelled before pickup' } : {}),
    rating: index === 1 ? { stars: 5, tags: ['Friendly', 'Safe driving'], comment: '', flagged: false } : index === 2 ? { stars: 2, tags: ['Unsafe driving'], comment: '', flagged: true } : null,
  }));
  const account = { key: 'a1', id: '09171234567', name: 'José Peña', email: 'jose@example.com', role: 'RIDER', status: 'Offline', toda: 'BCITODA', plate: 'NBC 1234',
    approval: 'Approved', joined: '2026-09-01T02:00:00Z', rating: { average: 4.66, count: 12 } };
  const data = { account, period: { days: 14, since: new Date(generatedAt - 14 * 86400e3).toISOString() }, trips,
    summary: { trips: 30, completed: 29, cancelled: 1, noDriver: 0, ongoing: 0, fares: 1250.5 } };
  const { bytes, filename } = driverReport(data, { generatedAt });
  assert.equal(filename, 'indanggo-jose-pena-trips-last-14-days-2026-10-27.pdf');
  const { pages, text } = readPdf(bytes);
  assert.equal(pages, 2, '14 trips fit under the details, the rest on page 2');
  for (const value of ['José Peña', '0917 123 4567', 'jose@example.com', 'NBC 1234', 'BCITODA', 'Registered', 'Approved to take bookings',
    '4.7 out of 5 · 12 ratings', 'In this period: 3.5 from 2 ratings', 'Last 14 days', '30', '29', '1', 'PHP 1,250.50', 'From completed trips',
    '#TR-000000', '#TR-000029', 'Bea Santos', '5 / 5', 'Friendly +1', 'Safety report', 'Not earned', 'Page 1 of 2', 'Page 2 of 2']) {
    assert.ok(text.includes(value), `the PDF shows ${value}`);
  }
  assert.ok(text.some(value => value.startsWith('By the passenger')), 'who cancelled, with the reason when it fits');
  assert.equal(text.filter(value => value === 'PASSENGER').length, 2, 'the table header repeats on each page');
  assert.ok(!text.some(value => /Showing the newest/.test(value)), 'every trip is listed');

  // A pending or suspended driver, with no trips in the period, or more trips than the server lists.
  const none = readPdf(driverReport({ ...data, account: { ...account, approval: 'Pending', rating: { average: null, count: 0 } }, period: { ...data.period, days: 7 }, trips: [],
    summary: { trips: 0, completed: 0, cancelled: 0, noDriver: 0, ongoing: 0, fares: 0 } }, { generatedAt }).bytes);
  for (const value of ['Pending', 'No ratings yet', 'No ratings in this period', 'No trips were booked with this driver in the last 7 days.', 'PHP 0', 'Page 1 of 1']) assert.ok(none.text.includes(value), value);
  const capped = readPdf(driverReport({ ...data, summary: { ...data.summary, trips: 600 } }, { generatedAt }).bytes);
  assert.ok(capped.text.includes('Showing the newest 30 of 600 trips; the totals above cover them all.'));

  assert.deepEqual(driverStanding({ approval: 'Suspended', terminatedAt: '2026-10-20T02:00:00Z', terminationReason: 'Plate did not match' }), { label: 'Suspended', note: 'Since Oct 20, 2026 · Plate did not match' });
  assert.equal(driverStanding({}).label, 'Registered', 'drivers from before approval count as registered');
  assert.equal(pesos(45), 'PHP 45'); assert.equal(pesos(12.5), 'PHP 12.50'); assert.equal(pesos(null), '—');
  // A long total with centavos is set smaller to fit its box, never cut short.
  const big = readPdf(driverReport({ ...data, summary: { ...data.summary, fares: 123456.5 } }, { generatedAt }).bytes).text;
  assert.ok(big.includes('PHP 123,456.50'), 'the whole amount is shown');
  assert.equal(reportFilename({ name: '***' }, 30, generatedAt), 'indanggo-driver-trips-last-30-days-2026-10-27.pdf');
});

// The Fares tab's sheet, as /api/admin/fares sends it (indang-trike-backend/fares.js).
function fareSheet() {
  const { FARE_GROUPS, FARE_TODAS, MIN_FARE, MAX_FARE } = require('../indang-trike-backend/fares');
  const { TARIPA_PRICES, farePrices } = require('../data/fares');
  return { prices: farePrices({ 'poblacion/day': 32 }), taripa: TARIPA_PRICES, limits: { min: MIN_FARE, max: MAX_FARE },
    town: [{ key: 'extraPassenger', label: 'Each passenger past two', note: '' }, { key: 'flat', label: 'Flat fare', note: '' }], groups: FARE_GROUPS, todas: FARE_TODAS };
}

test('fares are typed as pesos and centavos within the limits', async () => {
  const { parseFare } = await model();
  const limits = { min: 1, max: 1000 };
  assert.equal(parseFare('35', limits), 35);
  assert.equal(parseFare(' 040 ', limits), 40);
  for (const [text, amount] of [['35.5', 35.5], ['12.50', 12.5], ['10.29', 10.29], ['1.05', 1.05], ['1000.00', 1000], ['999.99', 999.99]]) assert.equal(parseFare(text, limits), amount, text);
  for (const text of ['', '0', '0.50', '1001', '1000.01', '35.555', '35.', '.5', '35.5.0', '12,50', '-5', '3e1', 'abc', '₱35', '12345', null]) {
    assert.equal(parseFare(text, limits), null, String(text));
  }
});

test('a fare with centavos always shows two decimal places', async () => {
  const { fareText, formatFare, parseFare } = await model();
  assert.deepEqual([45, 12.5, 1250.5, 10.29, 1000].map(formatFare), ['₱45', '₱12.50', '₱1,250.50', '₱10.29', '₱1,000']);
  // A sum with a floating-point trace shows as the amount it stands for.
  assert.deepEqual([15.450000000000001, 24.999999999999996].map(formatFare), ['₱15.45', '₱25']);
  assert.equal(formatFare(null), '—');
  // A saved fare's box reads back as the same amount.
  for (const amount of [45, 12.5, 10.29, 1000, 1.05]) assert.equal(parseFare(fareText(amount), { min: 1, max: 1000 }), amount, String(amount));
  assert.deepEqual([45, 12.5].map(fareText), ['45', '12.50']);
});

test('each TODA lists the fares of the barangays it serves, and a shared place says who else lists it', async () => {
  const { todaGroups, sharedWith, sortTodas, groupKeys, fareLabels } = await model();
  const sheet = fareSheet();
  assert.deepEqual(todaGroups(sheet, 'bitoda').map(group => group.id), ['bancod-purok-1', 'bancod-purok-2', 'bancod-purok-3', 'bancod-purok-4', 'bancod-purok-5']);
  assert.deepEqual(todaGroups(sheet, 'pitoda').map(group => group.id), ['poblacion'], 'the Poblacion TODA charges the Poblacion fare');
  assert.equal(todaGroups(sheet, 'itoda').length, sheet.groups.length, 'ITODA serves every barangay');
  assert.deepEqual(todaGroups(sheet, 'itoda', 'purok iii').map(group => group.id), ['bancod-purok-3', 'kaytambog-3']);
  assert.deepEqual(todaGroups(sheet, 'itoda', 'guyam munti').map(group => group.id), ['guyam-pilipit'], 'searches barangays too');
  assert.deepEqual(todaGroups(sheet, 'missing'), []);
  assert.deepEqual(sharedWith(sheet, 'banaba-cerca', 'bcitoda'), ['ITODA']);
  assert.equal(sortTodas(sheet.todas)[0].name, 'ALITODA');
  const purok = sheet.groups.find(group => group.id === 'bancod-purok-3');
  assert.equal(groupKeys(purok).length, 2 * 2, 'two origins, special day and night; regular trips are not offered');
  assert.equal(sheet.groups.some(group => 'regular' in group), false);
  const labels = fareLabels(sheet);
  assert.equal(labels.get('area/bancod-purok-3/special/cvsu/night'), 'Bancod · Purok III, from the cvsu gate, at night');
  assert.equal(labels.get('poblacion/day'), 'Within the Poblacion, anywhere in the poblacion, by day');
  assert.equal(labels.get('flat'), 'Flat fare');
  assert.equal(labels.size, Object.keys(sheet.prices).length, 'every fare has a name');
});

test('typed fares become changes from the amount on screen; wrong ones block saving', async () => {
  const { fareChanges, keepDrafts } = await model();
  const sheet = fareSheet();
  const drafts = new Map([['poblacion/day', '35'], ['poblacion/night', '35'], ['flat', 'abc']]);
  assert.deepEqual(fareChanges(sheet, drafts), { changes: [{ key: 'poblacion/day', from: 32, to: 35 }], invalid: ['flat'] });
  // Fresh fares keep only what still differs from them.
  const fresh = { ...sheet, prices: { ...sheet.prices, 'poblacion/day': 35 } };
  assert.deepEqual([...keepDrafts(fresh, drafts).keys()], ['flat']);
  assert.deepEqual([...keepDrafts(fresh, new Map([['gone', '5']])).keys()], [], 'a fare no longer listed is dropped');
});

test('the TODAs view shows ratings as "4.8 ★ (12)", lists other TODAs last, and searches and sorts a TODA\'s drivers', async () => {
  const { OTHER_TODAS, driverCounts, driverTodas, starRating, todaDrivers } = await model();
  assert.deepEqual(starRating({ average: 4.8, count: 12 }), { average: '4.8', count: 12, label: 'Rated 4.8 out of 5 from 12 ratings' });
  assert.deepEqual(starRating({ average: 5, count: 1 }), { average: '5.0', count: 1, label: 'Rated 5.0 out of 5 from 1 rating' });
  assert.equal(starRating({ average: null, count: 0 }), null, 'no rating before the first one');
  assert.equal(starRating(undefined), null);

  const driver = (key, name, fields = {}) => ({ key, id: `0917000000${key}`, name, plate: `P-${key}`, toda: 'BITODA', status: 'Offline', approval: 'Approved', rating: { average: null, count: 0 }, ...fields });
  const drivers = [
    driver('1', 'Ana Cruz', { status: 'Available', rating: { average: 4.5, count: 2 } }),
    driver('2', 'Ben Reyes', { approval: 'Pending' }),
    driver('3', 'Cy Lim', { status: 'Online', rating: { average: 4.5, count: 8 } }),
    driver('4', 'Di Go', { approval: 'Suspended', rating: { average: 5, count: 1 } }),
  ];
  const sheet = { todas: [{ id: 'kimitoda', name: 'KIMITODA', drivers: [] }, { id: 'bitoda', name: 'BITODA', drivers }], other: { drivers: [], rating: { average: null, count: 0 } } };
  assert.deepEqual(driverTodas(sheet).map((toda) => toda.id), ['bitoda', 'kimitoda'], 'no other TODAs without drivers');
  const withOther = driverTodas({ ...sheet, other: { drivers: [driver('5', 'Ed Uy', { toda: 'Pilot TODA' })], rating: { average: null, count: 0 } } });
  assert.deepEqual(withOther.map((toda) => [toda.id, toda.name, toda.drivers.length]), [['bitoda', 'BITODA', 4], ['kimitoda', 'KIMITODA', 0], [OTHER_TODAS, 'Other TODAs', 1]]);
  assert.deepEqual(driverTodas(null), []);

  assert.deepEqual(driverCounts(drivers), { total: 4, online: 2, pending: 1, suspended: 1 });
  const toda = sheet.todas[1], names = (list) => list.map((item) => item.name);
  assert.deepEqual(names(todaDrivers(toda)), ['Ana Cruz', 'Ben Reyes', 'Cy Lim', 'Di Go']);
  assert.deepEqual(names(todaDrivers(toda, '', 'rating')), ['Di Go', 'Cy Lim', 'Ana Cruz', 'Ben Reyes'], 'highest first, more ratings breaking a tie, unrated last');
  assert.deepEqual(names(todaDrivers(toda, 'p-3')), ['Cy Lim'], 'by plate');
  assert.deepEqual(names(todaDrivers(toda, '0917 000 0002')), ['Ben Reyes'], 'by mobile number, with spaces');
  assert.deepEqual(names(todaDrivers(toda, 'REYES')), ['Ben Reyes']);
  assert.deepEqual(todaDrivers(toda, 'nobody'), []);
  assert.deepEqual(todaDrivers(null), []);
});

test('a driver\'s page says how they compare with their TODA\'s list, field by field', async () => {
  const { registeredSummary } = await model();
  const account = { name: 'Dante Reyes', toda: 'ITODA', plate: 'SIM 011' };
  const entry = { key: 'e25', toda: 'ITODA', franchiseNo: '0025', bodyNo: '048', plate: 'K215MR', driverName: 'DANTE P. REYES', operatorName: 'ROSA REYES', address: '', notes: '' };
  const result = (fields) => ({ status: 'match', toda: 'ITODA', franchiseNo: '0025', entry, listedToda: null, checks: { toda: 'match', name: 'match', plate: 'match' }, linked: null, candidates: [], ...fields });

  const match = registeredSummary(result({ linked: { self: true, at: '2026-11-20T02:00:00.000Z' } }), account);
  assert.deepEqual([match.tone, match.title, match.detail], ['match', "On ITODA's list", 'Franchise 0025: the TODA, name and plate match what they signed up with.']);
  assert.deepEqual(match.compared.map(row => [row.label, row.listed, row.signedUp, row.markLabel]),
    [['TODA', 'ITODA', '', 'Matches'], ['Driver', 'DANTE P. REYES', '', 'Matches'], ['Plate', 'K215MR', '', 'Matches']]);
  assert.deepEqual(match.details, [{ label: 'Franchise no.', value: '0025' }, { label: 'Body no.', value: '048' }, { label: 'Operator', value: 'ROSA REYES' }], 'blank ones left out');
  assert.deepEqual(match.link, { warning: false, text: 'Linked to this account when they were approved', at: '2026-11-20T02:00:00.000Z' });

  const check = registeredSummary(result({ status: 'check', checks: { toda: 'match', name: 'close', plate: 'differs' },
    linked: { self: false, at: null, key: 'd9', name: 'Dan Reyes', id: '09170000099', approval: 'Suspended' } }), account);
  assert.deepEqual([check.tone, check.title], ['check', 'On the list, but check the details']);
  assert.equal(check.detail, 'The name is close to the one on the list, not the same. The plate differs from the one on the list. Another account is already linked to this franchise.');
  assert.deepEqual(check.compared.map(row => [row.signedUp, row.markLabel]), [['', 'Matches'], ['Dante Reyes', 'Close'], ['SIM 011', 'Differs']]);
  assert.deepEqual(check.link, { warning: true, at: null, text: "Franchise 0025 is already linked to Dan Reyes (09170000099), suspended. One tricycle can't have two driver accounts." });

  const missing = registeredSummary(result({ status: 'notListed', entry: null, checks: null,
    candidates: [{ key: 'e30', franchiseNo: '0030', plate: 'SIM 011', driverName: 'DANTE REYES', checks: { name: 'match', plate: 'match' } }] }), account);
  assert.deepEqual([missing.tone, missing.title, missing.detail, missing.compared, missing.details, missing.link],
    ['missing', "Not on ITODA's list", 'No entry has franchise 0025. The entries below may be theirs.', [], [], null]);
  assert.deepEqual([missing.candidatesTitle, missing.candidates], ["Possible matches on ITODA's list",
    [{ key: 'e30', name: 'DANTE REYES', detail: 'Franchise 0030 · Plate SIM 011', reason: 'Same plate and same name' }]]);

  assert.deepEqual(['noFranchise', 'noList'].map(status => registeredSummary(result({ status, entry: null, checks: null }), account).tone), ['none', 'none']);
  assert.equal(registeredSummary(result({ status: 'noList', toda: null, entry: null, checks: null }), account).detail, "Their TODA isn't one of Indang's TODAs.");
  assert.equal(registeredSummary(undefined, account), null, 'an older API sends none');
});
