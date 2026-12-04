export function filterUsers(users, role, query) {
  const needle = query.trim().toLocaleLowerCase();
  return users.filter(user => (role === 'all' || user.role === role) &&
    [user.name, user.plate, user.toda].filter(Boolean).join(' ').toLocaleLowerCase().includes(needle));
}

export function isLive(user, now, connected) {
  return Boolean(connected && user.location && user.locationStatus === 'live' && now - user.location.timestamp <= 30000);
}

export function snapshotTiming(serverTime, requestStarted, receivedAt) {
  // Conservatively include the entire round trip in the snapshot's age. A
  // delayed response must never reset an old measured position to "live".
  return { connected: receivedAt - requestStarted <= 10000, serverOffset: serverTime - requestStarted };
}

export function ageLabel(timestamp, now) {
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export function locationLabel(user, now, connected) {
  if (!user.location) return 'Waiting for GPS';
  if (!connected) return 'Updates paused · last known';
  if (!isLive(user, now, connected)) return `Last known · ${ageLabel(user.location.timestamp, now)}`;
  return `Live GPS · ${ageLabel(user.location.timestamp, now)}`;
}

export function formatDistance(meters) {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.max(10, Math.round(meters / 10) * 10)} m`;
}

export function formatDuration(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// The route lines for a ride's details, by stage.
export function routeSummary(route) {
  const leg = (line) => `${formatDistance(line.distanceMeters)} · ${formatDuration(line.durationSeconds)}`;
  if (route.stage === 'requested') return [route.trip ? `Requested trip: ${leg(route.trip)}` : 'Requested trip', 'Waiting for a driver'];
  if (route.stage === 'to-pickup') {
    const parts = [route.approach ? `Driver to passenger: ${leg(route.approach)}` : 'Driver to passenger: waiting for live GPS'];
    if (route.trip) parts.push(`Then trip: ${leg(route.trip)}`);
    return parts;
  }
  return [route.trip ? `To destination: ${leg(route.trip)}` : 'To destination'];
}

// "Rated 4.8 from 12 trips", or "No ratings yet". Ratings come from the
// people they rode with (utils/rating.js).
export function ratingLabel(user) {
  const rating = user.rating;
  if (!rating || rating.average === null || rating.average === undefined) return 'No ratings yet';
  return `Rated ${rating.average.toFixed(1)} from ${rating.count} trip${rating.count === 1 ? '' : 's'}`;
}

// "2 safety reports to review", or null when there are none.
// "3 language warnings", or null: how often offensive words were censored
// from what they sent (utils/profanity.js).
export function languageWarningLabel(user) {
  const count = user.languageWarnings || 0;
  return count ? `${count} language warning${count === 1 ? '' : 's'}` : null;
}

export function safetyReportLabel(user) {
  const count = user.safetyReports || 0;
  return count ? `${count} safety report${count === 1 ? '' : 's'} to review` : null;
}

export function statusLabel(user) {
  return { idle: 'Browsing', available: user.available ? 'Ready for requests' : 'Unavailable for matching', unavailable: 'Not accepting rides',
    offered: 'Ride request offered', searching: 'Finding a driver', accepted: 'Heading to pickup', arrived: 'At pickup', in_progress: 'On a trip' }[user.status] || 'Connected';
}

// Each ride's path as solid lines, by what is happening: "requested" (the
// passenger's booked trip while waiting for a driver), "approach" (the driver
// on the way to the passenger) and "trip" (pickup to destination once
// matched), plus the pickup and destination points.
export function routeFeatures(routes, selectedRideId) {
  const features = [];
  for (const route of routes) {
    const selected = route.rideId === selectedRideId;
    const line = (kind, path) => { if (path) features.push({ type: 'Feature', properties: { kind, selected, rideId: route.rideId }, geometry: { type: 'LineString', coordinates: path.coordinates } }); };
    if (route.stage === 'requested') line('requested', route.trip);
    else {
      line('trip', route.trip);
      // Drawn last, so on top where it meets the trip at the pickup.
      if (route.stage === 'to-pickup') line('approach', route.approach);
    }
    for (const [kind, stop] of [['pickup', route.pickup], ['dropoff', route.dropoff]]) {
      if (stop) features.push({ type: 'Feature', properties: { kind, rideId: route.rideId, name: stop.name }, geometry: { type: 'Point', coordinates: stop.coordinate } });
    }
  }
  return { type: 'FeatureCollection', features };
}

// The Accounts view lists every account from /api/admin/accounts, which names
// drivers RIDER (as the admin app does), staff ADMIN (an admin of one TODA,
// its toda) or SUPERADMIN, and gives each a status: Offline, Online (the app
// is open) or Available (a driver taking requests).
export const accountRole = (account) => account.role === 'RIDER' ? 'driver'
  : account.role === 'ADMIN' || account.role === 'SUPERADMIN' ? 'admin' : 'passenger';
// A staff account's tag: Superadmin, or Admin with the TODA it manages.
export const staffLabel = (account) => account.role === 'SUPERADMIN' ? 'Superadmin' : 'Admin';
export const staffNote = (account) => account.role === 'SUPERADMIN' ? 'Every TODA' : account.toda || 'No TODA yet';
export const isOnline = (account) => account.status !== 'Offline';

// 09171234567 → 0917 123 4567, as people write mobile numbers.
export function formatPhone(phone) {
  return /^09\d{9}$/.test(phone) ? `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}` : phone;
}

// What an account logs in with: a staff account's username (the API sends
// username only for staff), or anyone else's mobile number.
export function accountLogin(account) {
  if (account.username === undefined) return formatPhone(account.id);
  return account.username ? `Username: ${account.username}` : 'No username yet';
}

// role: all, driver, passenger, admin (superadmins and admins) or pending
// (drivers waiting for approval); status: all, online or offline. A number
// matches with or without its spaces.
export function filterAccounts(accounts, role, status, query) {
  const needle = query.trim().toLocaleLowerCase(), digits = needle.replace(/[\s-]/g, '');
  return accounts.filter(account =>
    (role === 'all' || (role === 'pending' ? account.approval === 'Pending' : accountRole(account) === role)) &&
    (status === 'all' || (status === 'online') === isOnline(account)) &&
    ([account.name, account.email, account.plate, account.toda, account.username].filter(Boolean).join(' ').toLocaleLowerCase().includes(needle) || account.id.includes(digits)));
}

// The days a driver's trip records PDF can cover (driverReport.mjs); the
// trip history endpoint allows 1 to 30.
export const REPORT_PERIODS = [7, 14, 30];

// A driver's approval (indang-trike-backend/admin.js): Pending until an admin
// checks them against their TODA's list of registered drivers, Approved, or
// Suspended. The decisions open to each, in the order their buttons show.
export const DRIVER_ACTIONS = { Pending: ['approve', 'terminate', 'delete'], Approved: ['terminate', 'delete'], Suspended: ['unblock'] };

// A compared field's mark on the TODA list check.
const CHECK_MARKS = { match: 'Matches', close: 'Close', differs: 'Differs', none: 'Nothing to compare' };

// How a driver compares with their TODA's list of registered drivers
// (account.registered, indang-trike-backend/registeredDrivers.js), as their
// account page shows it; a guide for the admin, who decides. Returns null when
// there is nothing to show (an older API). tone: match, check, missing or none.
export function registeredSummary(registered, account) {
  if (!registered?.status) return null;
  const { status, entry, checks, linked, candidates = [], toda, franchiseNo, listedToda } = registered;
  const maybe = candidates.length ? ' The entries below may be theirs.' : '';
  const heads = {
    match: () => ['match', `On ${entry.toda}'s list`, `Franchise ${entry.franchiseNo}: the TODA, name and plate match what they signed up with.`],
    check: () => ['check', 'On the list, but check the details', [
      checks.toda === 'differs' && `It's on ${entry.toda}'s list, not ${toda || 'their TODA'}'s.`,
      checks.name === 'close' && 'The name is close to the one on the list, not the same.',
      checks.name === 'differs' && 'The name differs from the one on the list.',
      checks.plate === 'differs' && 'The plate differs from the one on the list.',
      checks.plate === 'none' && 'The list has no plate to compare.',
      linked && !linked.self && 'Another account is already linked to this franchise.',
    ].filter(Boolean).join(' ')],
    otherToda: () => ['check', `On ${listedToda}'s list, not ${toda}'s`, `Franchise ${franchiseNo} is on another TODA's list. Ask the driver which TODA they belong to.`],
    notListed: () => ['missing', `Not on ${toda}'s list`, `No entry has franchise ${franchiseNo}.${maybe}`],
    noFranchise: () => ['none', 'No franchise number', `This driver signed up before the app asked for one.${maybe}`],
    noList: () => ['none', toda ? `${toda}'s list isn't loaded yet` : 'No TODA list to check',
      toda ? "There's nothing to compare with until the list is added." : "Their TODA isn't one of Indang's TODAs."],
  };
  if (!heads[status]) return null;
  const [tone, title, detail] = heads[status]();
  const compared = entry && checks ? [
    { label: 'TODA', listed: entry.toda, signedUp: account?.toda || '', mark: checks.toda },
    { label: 'Driver', listed: entry.driverName, signedUp: account?.name || '', mark: checks.name },
    { label: 'Plate', listed: entry.plate || 'None on the list', signedUp: account?.plate || '', mark: checks.plate },
  ].map(row => ({ ...row, markLabel: CHECK_MARKS[row.mark] || CHECK_MARKS.none, signedUp: row.mark === 'match' ? '' : row.signedUp })) : [];
  const details = entry ? [['Franchise no.', entry.franchiseNo], ['Body no.', entry.bodyNo], ['Operator', entry.operatorName], ['Address', entry.address], ['Notes', entry.notes]]
    .filter(([, value]) => value).map(([label, value]) => ({ label, value })) : [];
  const link = !linked ? null : linked.self
    ? { warning: false, text: 'Linked to this account when they were approved', at: linked.at || null }
    : { warning: true, text: `Franchise ${entry.franchiseNo} is already linked to ${linked.name} (${linked.id}), ${String(linked.approval).toLowerCase()}. One tricycle can't have two driver accounts.`, at: null };
  const reason = ({ name, plate }) => {
    const text = [plate === 'match' ? 'same plate' : '', name === 'match' ? 'same name' : name === 'close' ? 'similar name' : ''].filter(Boolean).join(' and ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  return {
    tone, title, detail, compared, details, link,
    candidatesTitle: candidates.length ? `Possible matches on ${toda}'s list` : '',
    candidates: candidates.map(candidate => ({ key: candidate.key, name: candidate.driverName,
      detail: [`Franchise ${candidate.franchiseNo}`, candidate.plate && `Plate ${candidate.plate}`].filter(Boolean).join(' · '), reason: reason(candidate.checks || {}) })),
  };
}

// Online accounts first, then by name.
export function sortAccounts(accounts) {
  return [...accounts].sort((a, b) => Number(isOnline(b)) - Number(isOnline(a)) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

// { all, online, offline }, each { total, driver, passenger, admin }.
export function accountCounts(accounts) {
  const counts = Object.fromEntries(['all', 'online', 'offline'].map(group => [group, { total: 0, driver: 0, passenger: 0, admin: 0 }]));
  for (const account of accounts) {
    for (const group of ['all', isOnline(account) ? 'online' : 'offline']) { counts[group].total += 1; counts[group][accountRole(account)] += 1; }
  }
  return counts;
}

// Admins are named only when there are some.
export function roleCountLabel({ driver, passenger, admin = 0 }) {
  return `${driver} driver${driver === 1 ? '' : 's'} · ${passenger} passenger${passenger === 1 ? '' : 's'}${admin ? ` · ${admin} admin${admin === 1 ? '' : 's'}` : ''}`;
}

// An account's trip history (/api/admin/accounts/:id). A trip's status is
// Completed, Cancelled, No driver (the search found none) or Ongoing; the
// Cancelled filter includes No driver.
export function filterTrips(trips, status) {
  if (status === 'all') return trips;
  return trips.filter(trip => status === 'cancelled' ? ['Cancelled', 'No driver'].includes(trip.status) : trip.status.toLowerCase() === status);
}

// ₱45, or ₱12.50 with centavos (never ₱12.5).
export function formatFare(fare) {
  return Number.isFinite(fare) ? `₱${pesoDigits(fare)}` : '—';
}
export function pesoDigits(amount) {
  const centavos = !Number.isInteger(Math.round(amount * 100) / 100);
  return amount.toLocaleString('en-PH', { minimumFractionDigits: centavos ? 2 : 0, maximumFractionDigits: 2 });
}

// "By the driver: Flat tyre". The server saves "Cancelled by participant", or
// "Cancelled by an IndangGO admin" for an admin, when no reason was given
// (indang-trike-backend/dispatch.js and admin.js).
const UNEXPLAINED = ['Cancelled by participant', 'Cancelled by an IndangGO admin'];
export function cancellationLabel(trip) {
  const who = trip.cancelledBy ? `By the ${trip.cancelledBy}` : 'Cancelled';
  const reason = trip.cancellationReason && !UNEXPLAINED.includes(trip.cancellationReason) ? trip.cancellationReason : '';
  return reason ? `${who}: ${reason}` : who;
}

// The ride a driver and passenger are on together, if any.
export function tripOf(id, routes) {
  return routes.find((route) => route.stage === 'to-destination' && (route.driverId === id || route.passengerId === id)) ?? null;
}

// What the map marks: people, except that a driver and passenger on a trip
// together become one marker at the trike, placed by the driver's phone (or
// the passenger's when the driver has no fix). Selecting it selects the driver.
export function mapPeople(users, routes) {
  const byId = new Map(users.map((user) => [user.id, user]));
  const merged = new Set(), trips = [];
  for (const route of routes) {
    if (route.stage !== 'to-destination') continue;
    const driver = byId.get(route.driverId), passenger = byId.get(route.passengerId);
    if (!driver || !passenger) continue;
    const at = driver.location ? driver : passenger;
    trips.push({ id: `trip:${route.rideId}`, role: 'trip', name: `${driver.name} and ${passenger.name}`, location: at.location,
      locationStatus: at.locationStatus, members: [driver.id, passenger.id], selectId: driver.id });
    merged.add(driver.id).add(passenger.id);
  }
  return [...users.filter((user) => !merged.has(user.id)), ...trips];
}

// The Fares tab (/api/admin/fares): each TODA's fares, which an admin changes
// when the fares change. A sheet has `prices` (the amounts in force, by key),
// `taripa` (the ordinance's), `limits` ({ min, max } in pesos), `town` (the
// amounts every TODA shares), `groups` (places, each with special-trip rows
// whose key ends /day or /night; every booking is a special trip) and `todas`
// (each with the groups it lists).
export const SPECIAL_CELLS = [{ part: 'day', label: 'Day' }, { part: 'night', label: 'Night' }];

// A saved fare as its box shows it, for parseFare to read back: "45", "12.50".
export const fareText = (amount) => (Number.isInteger(amount) ? String(amount) : amount.toFixed(2));

// What the admin typed, as pesos and centavos within the limits ("12.50" is
// 12.5; at most two decimal places), or null.
export function parseFare(text, { min, max }) {
  const value = String(text ?? '').trim();
  if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(value)) return null;
  const amount = Math.round(Number(value) * 100) / 100;
  return amount >= min && amount <= max ? amount : null;
}

// Every fare's name: "Alulod · Bukana, from the Poblacion, by day".
export function fareLabels(sheet) {
  const labels = new Map(sheet.town.map(({ key, label }) => [key, label]));
  const when = (period) => (period === 'day' ? 'by day' : 'at night');
  for (const group of sheet.groups) {
    for (const row of group.special) for (const { part } of SPECIAL_CELLS) labels.set(`${row.key}/${part}`, `${group.label}, ${row.from.toLowerCase()}, ${when(part)}`);
  }
  return labels;
}

// The TODAs by name.
export function sortTodas(todas) {
  return [...todas].sort((a, b) => a.name.localeCompare(b.name));
}

// The groups a TODA lists, matching a search of their names and barangays.
export function todaGroups(sheet, todaId, query = '') {
  const toda = sheet.todas.find((item) => item.id === todaId);
  if (!toda) return [];
  const listed = new Set(toda.groups), needle = query.trim().toLocaleLowerCase();
  return sheet.groups.filter((group) => listed.has(group.id) && [group.label, group.note, ...group.barangays].join(' ').toLocaleLowerCase().includes(needle));
}

// The other TODAs that list a group: changing its fares changes theirs too.
export function sharedWith(sheet, groupId, todaId) {
  return sortTodas(sheet.todas.filter((toda) => toda.id !== todaId && toda.groups.includes(groupId))).map((toda) => toda.name);
}

// Every fare key a group shows.
export function groupKeys(group) {
  return group.special.flatMap((row) => SPECIAL_CELLS.map(({ part }) => `${row.key}/${part}`));
}

// drafts: fare key → what the admin typed. changes: the fares to save
// ({ key, from, to }, `from` being the amount on screen); invalid: keys typed
// as something other than an amount within the limits (parseFare).
export function fareChanges(sheet, drafts) {
  const changes = [], invalid = [];
  for (const [key, text] of drafts) {
    const to = parseFare(text, sheet.limits);
    if (to === null) invalid.push(key);
    else if (to !== sheet.prices[key]) changes.push({ key, from: sheet.prices[key], to });
  }
  return { changes, invalid };
}

// The drafts still worth keeping once fresh fares arrive: those that differ
// from the amount now in force, or are not yet valid.
export function keepDrafts(sheet, drafts) {
  return new Map([...drafts].filter(([key, text]) => Object.hasOwn(sheet.prices, key) && parseFare(text, sheet.limits) !== sheet.prices[key]));
}

// The TODAs tab (GET /api/admin/todas, indang-trike-backend/admin.js buildTodas).

// A rating as the TODAs tab shows it, "4.8 ★ (12)": the average to one
// decimal and how many ratings it is from; null before the first rating.
export function starRating(rating) {
  const count = Number(rating?.count) || 0;
  if (count < 1 || !Number.isFinite(rating.average)) return null;
  const average = rating.average.toFixed(1);
  return { average, count, label: `Rated ${average} out of 5 from ${count} rating${count === 1 ? '' : 's'}` };
}

// The list's TODAs: the Indang TODAs by name, then "Other TODAs" for the
// drivers whose TODA is none of them, when there are any.
export const OTHER_TODAS = 'other';
export function driverTodas(sheet) {
  if (!sheet) return [];
  const listed = sortTodas(sheet.todas);
  return sheet.other?.drivers.length
    ? [...listed, { id: OTHER_TODAS, name: 'Other TODAs', barangays: [], wholeTown: false, stops: [], ...sheet.other }] : listed;
}

// How many of a TODA's drivers are online, and how many wait for approval
// or are suspended.
export function driverCounts(drivers) {
  return { total: drivers.length, online: drivers.filter(isOnline).length,
    pending: drivers.filter((driver) => driver.approval === 'Pending').length,
    suspended: drivers.filter((driver) => driver.approval === 'Suspended').length };
}

// A TODA's drivers that match a search of their name, plate, the TODA they
// gave or mobile number (with or without its spaces), by name or by rating:
// the highest average first, more ratings breaking a tie, unrated drivers last.
export function todaDrivers(toda, query = '', order = 'name') {
  const needle = query.trim().toLocaleLowerCase(), digits = needle.replace(/[\s-]/g, '');
  const shown = (toda?.drivers || []).filter((driver) => [driver.name, driver.plate, driver.toda].filter(Boolean).join(' ').toLocaleLowerCase().includes(needle)
    || driver.id.includes(digits));
  if (order !== 'rating') return shown;
  const average = (driver) => (driver.rating?.count > 0 ? driver.rating.average : -1);
  return [...shown].sort((a, b) => average(b) - average(a) || (b.rating?.count || 0) - (a.rating?.count || 0) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}
