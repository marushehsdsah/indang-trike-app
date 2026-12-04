import { API_BASE_URL } from './config.mjs';
import { DRIVER_ACTIONS, REPORT_PERIODS, accountCounts, accountLogin, accountRole, cancellationLabel, filterAccounts, filterTrips, filterUsers, formatDistance, formatFare, formatPhone, isLive, isOnline, locationLabel, mapPeople, ratingLabel, roleCountLabel, routeSummary, languageWarningLabel, safetyReportLabel, sortAccounts, staffLabel, staffNote, statusLabel, snapshotTiming, tripOf,
  SPECIAL_CELLS, fareChanges, fareLabels, fareText, groupKeys, keepDrafts, parseFare, pesoDigits, sharedWith, sortTodas, todaGroups,
  OTHER_TODAS, driverCounts, driverTodas, starRating, todaDrivers, registeredSummary } from './model.mjs';

const $ = id => document.getElementById(id);
const tokenKey = 'indanggo.god-view.session';
let token = '', generation = 0, snapshot = null, selected = null, role = 'all', view = 'live';
let connected = false, timer, pending = false, controller, fleetMap = null, mapStarting = false, serverOffset = 0;
// The Accounts view: every passenger and driver account, online or offline.
let accounts = null, accountsTotal = 0, accountsUpdated = 0, accountsTimer, accountsPending = false;
const accountFilters = { type: 'all', status: 'all' };
// One account's trip history (#accounts/<id>), of every trip or of the
// trips booked in the last historyDays (7, 14 or 30).
let historyId = null, history = null, historyUpdated = 0, historyTimer, historyPending = false, historyFilter = 'all', historyDays = 0, listScroll = 0;
// A decision on a driver being sent (approve, suspend, delete or unblock), the
// trip being cancelled, and how many of either were made, so a trip history
// asked for before one is dropped.
let deciding = null, cancelling = null, decisions = 0;
// A driver's trip records being made into a PDF (driverReport.mjs).
let downloading = false;
// The Reports view (#reports): drivers' reports about passengers.
let reports = null, reportsUpdated = 0, reportsTimer, reportsPending = false, reportFilter = 'pending', reviewing = null;
// The Fares view (#fares, or #fares/<TODA id>): each TODA's fares, the TODA
// shown, and the fares typed but not saved yet (fare key → text), which stay
// while the admin looks at other TODAs or views.
let fares = null, fareNames = new Map(), faresUpdated = 0, faresPending = false, faresSaving = false, fareToda = null, fareDrafts = new Map();
// The TODAs view (#todas, or #todas/<TODA id>): every TODA's drivers and the
// TODA shown. historyFrom: the list a trip history was opened from (accounts
// or todas), which its back link and the tabs return to.
let todaSheet = null, todaUpdated = 0, todaTimer, todaPending = false, driverToda = null, historyFrom = 'accounts';
const now = () => Date.now() + serverOffset;
const visibleUsers = () => filterUsers(snapshot?.users || [], role, $('search').value);
const routeFor = (user) => user && (snapshot?.routes || []).find(route => route.driverId === user.id || route.passengerId === user.id);
// A matched ride's path shows while its driver or passenger is listed.
const visibleRoutes = (users) => { const ids = new Set(users.map(user => user.id)); return (snapshot?.routes || []).filter(route => ids.has(route.driverId) || ids.has(route.passengerId)); };
const text = (tag, value, className = '') => { const node = document.createElement(tag); node.textContent = value; node.className = className; return node; };
const initials = name => name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase();
// The login is kept in this browser, past closing the tab, until Sign out or
// until it ends (30 days unused). One kept only for the tab, as before, is moved over.
function storeToken(value) {
  token = value;
  try { value ? localStorage.setItem(tokenKey, value) : localStorage.removeItem(tokenKey); sessionStorage.removeItem(tokenKey); } catch {}
}
// The top bar's "Administrator · <name>": the signed-in account's full name.
function showAdminName(user) { $('admin-name').textContent = [user?.firstName, user?.lastName].map(part => (part || '').trim()).filter(Boolean).join(' '); }
function showError(id, message) { $(id).textContent = message; $(id).hidden = !message; }

// Skeleton loading (styles.css .skeleton): grey shapes stand in for a view's
// data until its first load arrives, never for data already shown, and never
// after a load failed (the error shows instead).
function bone(className = '', width = '') {
  const node = document.createElement('span'); node.className = `bone${className ? ` ${className}` : ''}`;
  if (width) node.style.width = width;
  return node;
}
// Rows of shapes for a list's skeleton, with an avatar for lists of people.
function fillSkeleton(id, rows, avatar) {
  $(id).replaceChildren(...Array.from({ length: rows }, (_, index) => {
    const row = document.createElement('div'), lines = document.createElement('div');
    row.className = 'skeleton-row'; lines.className = 'skeleton-lines';
    lines.append(bone('', `${[55, 42, 61, 48, 37, 52][index % 6]}%`), bone('thin', `${[34, 27, 40, 30, 24, 36][index % 6]}%`));
    if (avatar) row.append(bone('avatar-bone'));
    row.append(lines, bone('pill'));
    return row;
  }));
}
// Shows the skeleton `id` while `loading`; true when data has just replaced
// it, so the data fades in.
function showSkeleton(id, loading) {
  const skeleton = $(id), replaced = !skeleton.hidden && !loading;
  skeleton.hidden = !loading;
  return replaced;
}
// A summary's numbers shimmer while `loading`; returns them, to fade in.
function loadingMetrics(firstId, loading) {
  const metrics = $(firstId).closest('.metrics');
  metrics.classList.toggle('loading', loading);
  return [...metrics.querySelectorAll('strong')];
}
// Fades nodes in once (styles.css .fade-in).
function fadeIn(...nodes) {
  for (const node of nodes) {
    node.classList.remove('fade-in'); void node.offsetWidth; node.classList.add('fade-in');
    node.addEventListener('animationend', function done(event) {
      if (event.target !== node) return;
      node.classList.remove('fade-in'); node.removeEventListener('animationend', done);
    });
  }
}

async function request(path, { auth = token, body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api${path}`, { method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(70000)]) : AbortSignal.timeout(70000) });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Cannot reach the server. Check your connection and try again; a sleeping server can take a minute to wake.');
  }
  // An older API answers a route it lacks with an HTML page.
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'The request failed.'), { status: response.status, missingRoute: response.status === 404 && !data.error });
  return data;
}

function endSession(message = '') {
  generation += 1; clearTimeout(timer); controller?.abort(); pending = false;
  storeToken(''); snapshot = null; selected = null; connected = false; showAdminName(null);
  fleetMap?.remove(); fleetMap = null; mapStarting = false;
  clearTimeout(accountsTimer); accountsPending = false; accounts = null; accountsUpdated = 0; showError('accounts-error', ''); renderAccounts();
  clearTimeout(historyTimer); historyPending = false; history = null; historyUpdated = 0; showError('history-error', ''); renderHistory();
  clearTimeout(reportsTimer); reportsPending = false; reports = null; reportsUpdated = 0; showError('reports-error', ''); renderReports();
  faresPending = false; faresSaving = false; fares = null; fareNames = new Map(); faresUpdated = 0; fareDrafts = new Map();
  showError('fares-error', ''); showError('fares-note', ''); $('fare-search').value = ''; renderFares();
  clearTimeout(todaTimer); todaPending = false; todaSheet = null; todaUpdated = 0; $('driver-search').value = ''; showError('todas-error', ''); renderTodas();
  deciding = null; cancelling = null; closeReport(); showError('accounts-note', ''); showError('history-note', ''); $('accounts-badge').hidden = true;
  showError('history-action-error', ''); showError('reports-action-error', '');
  $('user-list').replaceChildren(); $('person-details').replaceChildren(); $('person-details').hidden = true;
  $('dashboard').hidden = true; $('login').hidden = false;
  $('password').value = ''; showError('login-error', message);
}

async function startMap() {
  if (fleetMap || mapStarting || !snapshot || view !== 'live') return;
  const run = generation;
  mapStarting = true;
  try {
    const [mapModule, data] = await Promise.all([import('./map.mjs'), request('/admin/map')]);
    if (run !== generation) return;
    fleetMap = mapModule.createFleetMap($('map'), snapshot.serviceArea, data.boundary, data.places, selectUser, message => showError('map-error', message));
    // Someone picked with Show on map before the map was up.
    if (selected) selectUser(selected); else render();
  } catch (error) {
    if (run === generation) showError('map-error', error.status === 401 || error.status === 403 ? 'Map access expired. Refresh to sign in again.' : 'Map unavailable. You can still use the people list; use Refresh now to retry.');
  } finally { if (run === generation) mapStarting = false; }
}

function applySnapshot(data, requestStarted) {
  snapshot = data;
  ({ connected, serverOffset } = snapshotTiming(data.serverTime, requestStarted, Date.now()));
  if (selected && !data.users.some(user => user.id === selected)) selected = null;
  $('area-name').textContent = data.serviceArea.name;
  $('last-updated').textContent = `Updated ${new Date(data.serverTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
  // Drivers waiting for approval, on the Accounts tab.
  $('accounts-badge').textContent = data.pendingDrivers || ''; $('accounts-badge').hidden = !data.pendingDrivers;
  showError('connection-error', connected ? '' : 'Updates are delayed. Displayed positions are last known while we reconnect.'); render(); startMap();
}

async function refresh() {
  if (!token || pending || document.hidden) return;
  clearTimeout(timer); pending = true;
  const run = generation;
  controller = new AbortController();
  const requestStarted = Date.now();
  try {
    const data = await request('/admin/overview', { signal: controller.signal });
    if (run === generation) applySnapshot(data, requestStarted);
  } catch (error) {
    if (run !== generation) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    connected = false; showError('connection-error', `${error.message} Displayed positions are last known.`); render();
  } finally {
    if (run === generation) { pending = false; if (!document.hidden) timer = setTimeout(refresh, 3000); }
  }
}

function selectUser(id) {
  selected = id; render();
  const user = snapshot?.users.find(item => item.id === id);
  fleetMap?.focus(user, routeFor(user));
}

// The driver and passenger on a trip together, when the selection is one of them.
function selectedTrip() {
  const route = selected && tripOf(selected, snapshot?.routes || []);
  const people = route && [route.driverId, route.passengerId].map(id => snapshot.users.find(user => user.id === id));
  return route && people.every(Boolean) ? { route, driver: people[0], passenger: people[1] } : null;
}

function renderTripDetails(panel, { route, driver, passenger }) {
  panel.append(text('span', 'ON A TRIP', 'eyebrow trip-text'), text('h2', `${driver.name} & ${passenger.name}`));
  panel.append(text('p', 'Driver and passenger are travelling together.', 'detail-status'));
  for (const [label, person, className] of [['DRIVER', driver, 'driver-text'], ['PASSENGER', passenger, 'passenger-text']]) {
    const member = document.createElement('div'); member.className = 'detail-member';
    member.append(text('span', label, `eyebrow ${className}`), text('strong', person.name));
    if (person.plate || person.toda) member.append(text('p', [person.plate, person.toda].filter(Boolean).join(' · '), 'muted small'));
    member.append(text('p', ratingLabel(person), 'muted small'));
    if (safetyReportLabel(person)) member.append(text('p', safetyReportLabel(person), 'outside-label'));
    if (languageWarningLabel(person)) member.append(text('p', languageWarningLabel(person), 'outside-label'));
    member.append(text('p', locationLabel(person, now(), connected), 'detail-gps'));
    panel.append(member);
  }
  if (driver.ride) panel.append(text('p', `${driver.ride.pickup} → ${driver.ride.destination}`, 'trip-summary'));
  for (const line of routeSummary(route)) panel.append(text('p', line, 'route-summary'));
}

function renderDetails() {
  const panel = $('person-details'), trip = selectedTrip(), user = trip ? null : visibleUsers().find(item => item.id === selected);
  panel.replaceChildren(); panel.hidden = !user && !trip;
  if (!user && !trip) return;
  const close = text('button', '×', 'detail-close'); close.type = 'button'; close.setAttribute('aria-label', 'Close user details');
  close.addEventListener('click', () => { selected = null; render(); });
  if (trip) { panel.append(close); renderTripDetails(panel, trip); return; }
  panel.append(close, text('span', user.role === 'driver' ? 'DRIVER' : 'PASSENGER', `eyebrow ${user.role}-text`), text('h2', user.name));
  panel.append(text('p', statusLabel(user), 'detail-status'));
  if (user.plate || user.toda) panel.append(text('p', [user.plate, user.toda].filter(Boolean).join(' · '), 'muted small'));
  panel.append(text('p', ratingLabel(user), 'muted small'));
  if (safetyReportLabel(user)) panel.append(text('p', safetyReportLabel(user), 'outside-label'));
  if (languageWarningLabel(user)) panel.append(text('p', languageWarningLabel(user), 'outside-label'));
  panel.append(text('p', locationLabel(user, now(), connected), 'detail-gps'));
  if (user.location) {
    panel.append(text('p', `${user.location.latitude.toFixed(5)}, ${user.location.longitude.toFixed(5)} · ±${Math.round(user.location.accuracy)} m`, 'small muted'));
    panel.append(text('p', `Measured ${new Date(user.location.timestamp).toLocaleString()}`, 'small muted'));
    if (!user.inServiceArea) panel.append(text('p', `Outside ${snapshot.serviceArea.name}`, 'outside-label'));
  }
  if (user.ride) panel.append(text('p', `${user.ride.pickup} → ${user.ride.destination}`, 'trip-summary'));
  const route = routeFor(user);
  if (route) for (const line of routeSummary(route)) panel.append(text('p', line, 'route-summary'));
}

function render() {
  const users = visibleUsers(), summary = snapshot?.summary;
  for (const [key, field] of [['online', 'online'], ['drivers', 'drivers'], ['passengers', 'passengers'], ['rides', 'activeRides']]) $('count-' + key).textContent = connected && summary ? summary[field] : '—';
  $('available-note').textContent = connected && summary ? `${summary.availableDrivers} ready for requests` : 'Waiting for an update';
  $('connection-status').textContent = connected ? 'Live updates' : 'Updates paused';
  $('connection-status').className = `connection ${connected ? 'live' : 'paused'}`;
  $('result-count').textContent = users.length;
  $('list-footnote').textContent = connected ? `${users.filter(user => isLive(user, now(), connected)).length} live locations · updates every 3s` : 'Last snapshot · reconnecting';
  $('fit-users').disabled = !users.some(user => user.location);
  const focused = document.activeElement?.dataset.userId;
  // Selecting either person on a trip highlights both.
  const trip = selected && tripOf(selected, snapshot?.routes || []);
  const highlighted = new Set(trip ? [trip.driverId, trip.passengerId] : [selected]);
  const list = $('user-list'), nodes = users.map(user => {
    const button = document.createElement('button'); button.type = 'button'; button.className = `user-row${highlighted.has(user.id) ? ' selected' : ''}`;
    button.dataset.userId = user.id; button.setAttribute('aria-pressed', String(highlighted.has(user.id)));
    const avatar = text('span', initials(user.name), `avatar ${user.role}`);
    const copy = document.createElement('span'); copy.className = 'user-copy';
    copy.append(text('strong', user.name), text('span', `${user.role === 'driver' ? 'Driver' : 'Passenger'} · ${statusLabel(user)}`, 'user-subtitle'), text('span', locationLabel(user, now(), connected), `user-gps${isLive(user, now(), connected) ? ' live-text' : ''}`));
    button.append(avatar, copy, text('span', '›', 'row-arrow'));
    button.addEventListener('click', () => selectUser(user.id)); return button;
  });
  list.replaceChildren(...nodes);
  if (focused) nodes.find(node => node.dataset.userId === focused)?.focus({ preventScroll: true });
  // Until the first update: skeletons, not "No one online yet".
  const loading = !snapshot && $('connection-error').hidden, numbers = loadingMetrics('count-online', loading);
  if (showSkeleton('people-skeleton', loading)) fadeIn(list, ...numbers);
  $('empty').hidden = users.length > 0 || loading;
  $('empty').querySelector('h3').textContent = snapshot?.users.length ? 'No matching people' : 'No one online yet';
  $('empty').querySelector('p').textContent = snapshot?.users.length ? 'Try another name or account type.' : 'Connected drivers and passengers will appear here when they open the app.';
  const routes = visibleRoutes(users);
  fleetMap?.update(mapPeople(users, routes), selected, now(), connected, routes); renderDetails();
}

// Live map, Accounts (#accounts) or one account's trip history
// (#accounts/<id>), from the address, so a reload or the back button keeps
// the view.
function showView() {
  const previous = view, account = location.hash.match(/^#accounts\/([a-f\d]{24})$/i)?.[1] ?? null;
  const faresPage = location.hash.match(/^#fares(?:\/([a-z\d-]{1,40}))?$/i), todasPage = location.hash.match(/^#todas(?:\/([a-z\d-]{1,40}))?$/i);
  view = account ? 'history' : location.hash === '#accounts' ? 'accounts' : location.hash === '#reports' ? 'reports' : faresPage ? 'fares' : todasPage ? 'todas' : 'live';
  // A trip history opened from Accounts or from a TODA's drivers goes back there.
  if (view === 'history' && previous !== 'history') {
    historyFrom = previous === 'todas' ? 'todas' : 'accounts';
    if (previous === 'accounts' || previous === 'todas') listScroll = scrollY;
  }
  const changed = account !== historyId;
  if (changed) { historyId = account; history = null; historyUpdated = 0; showError('history-error', ''); }
  // A decision's note or refusal, and the PDF dialog, stay only while their page does.
  if (previous !== view || changed) { showError('history-note', ''); showError('history-action-error', ''); closeReport(); if (view !== 'accounts') showError('accounts-note', ''); }
  if (previous !== view) { showError('fares-note', ''); showError('reports-action-error', ''); }
  $('live-view').hidden = view !== 'live'; $('accounts-view').hidden = view !== 'accounts'; $('history-view').hidden = view !== 'history'; $('reports-view').hidden = view !== 'reports';
  $('fares-view').hidden = view !== 'fares'; $('todas-view').hidden = view !== 'todas';
  for (const tab of document.querySelectorAll('.view-tab')) {
    if (tab.dataset.view === (view === 'history' ? historyFrom : view)) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
  }
  if (view === 'live') startMap();
  else if (view === 'reports') { renderReports(); loadReports(); }
  else if (view === 'fares') {
    const toda = faresPage[1]?.toLowerCase() ?? null, switched = previous === 'fares' && toda !== fareToda;
    if (toda) fareToda = toda;
    renderFares();
    // Fares load when the view opens; picking another TODA only shows its fares.
    if (previous !== 'fares' || !fares) loadFares();
    // From far down a long list, back to the top of the TODA picked.
    if (switched && $('toda-title').getBoundingClientRect().top < 0) $('fares-panel').scrollIntoView({ block: 'start' });
  }
  else if (view === 'todas') {
    const toda = todasPage[1]?.toLowerCase() ?? null, switched = previous === 'todas' && toda !== driverToda;
    if (toda) driverToda = toda;
    renderTodas();
    // Drivers load when the view opens; picking another TODA only shows its drivers.
    if (previous !== 'todas' || !todaSheet) loadTodas();
    if (previous === 'history' && historyFrom === 'todas') scrollTo(0, listScroll);
    else if (switched && $('driver-toda-title').getBoundingClientRect().top < 0) $('todas-panel').scrollIntoView({ block: 'start' });
  }
  else if (view === 'accounts') {
    renderAccounts(); loadAccounts();
    // Back from a trip history to where the list was.
    if (previous === 'history' && historyFrom === 'accounts') scrollTo(0, listScroll);
  } else {
    if (changed) scrollTo(0, 0);
    // The back link returns to the list the history was opened from.
    const back = document.querySelector('#history-view .back-link'), fromTodas = historyFrom === 'todas', toda = fromTodas ? shownDriverToda() : null;
    back.href = fromTodas ? `#todas${toda ? `/${toda.id}` : ''}` : '#accounts';
    back.textContent = fromTodas ? `← ${toda ? `${toda.name} drivers` : 'TODAs'}` : '← All accounts';
    renderHistory(); loadHistory();
  }
}

function showOnMap(id) {
  location.hash = 'live'; showView(); selectUser(id);
}

// The TODAs view: the TODA picked, or the first in the list.
function shownDriverToda() {
  const list = driverTodas(todaSheet);
  return list.find(toda => toda.id === driverToda) ?? list[0] ?? null;
}

async function loadTodas() {
  if (!token || view !== 'todas' || todaPending || document.hidden) return;
  clearTimeout(todaTimer); todaPending = true;
  const run = generation;
  try {
    const data = await request('/admin/todas');
    if (run !== generation) return;
    todaSheet = data; todaUpdated = Date.now();
    showError('todas-error', '');
  } catch (error) {
    if (run !== generation) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    showError('todas-error', error.missingRoute ? 'This server cannot list TODA drivers yet. Deploy the latest API, then refresh.' : `${error.message}${todaSheet ? ' Showing the last list loaded.' : ''}`);
  } finally {
    if (run === generation) {
      todaPending = false; renderTodas();
      if (view === 'todas' && !document.hidden) todaTimer = setTimeout(loadTodas, 15000);
    }
  }
}

// "4.8 ★ (12)": the driver's average and how many ratings it is from.
function ratingBadge(rating) {
  const stars = starRating(rating);
  if (!stars) return text('span', 'No ratings yet', 'cell-note no-rating');
  const badge = document.createElement('span'); badge.className = 'driver-rating';
  badge.setAttribute('role', 'img'); badge.setAttribute('aria-label', stars.label); badge.title = stars.label;
  badge.append(text('strong', stars.average), text('span', '★', 'rating-star'), text('span', `(${stars.count})`, 'rating-count'));
  return badge;
}

function driverRow(driver, showToda) {
  const row = document.createElement('tr'), online = isOnline(driver);
  const cell = (className, ...children) => { const node = document.createElement('td'); node.className = className; node.append(...children); return node; };
  // The name opens the driver's account and trips, as does a click anywhere else on the row.
  const link = text('a', driver.name, 'account-link'); link.href = `#accounts/${driver.key}`; link.dataset.driverKey = driver.key;
  const name = document.createElement('strong'); name.append(link);
  const copy = document.createElement('span'); copy.className = 'user-copy';
  copy.append(name, text('span', [driver.plate || 'No plate', showToda ? driver.toda || 'No TODA given' : ''].filter(Boolean).join(' · '), 'user-subtitle'));
  const who = document.createElement('div'); who.className = 'account-who';
  who.append(text('span', initials(driver.name), 'avatar driver'), copy);
  row.className = 'account-row';
  row.addEventListener('click', event => { if (!event.target.closest('a, button')) link.click(); });
  const status = [text('span', online ? 'Online' : 'Offline', `status-pill ${online ? 'online' : 'offline'}`)];
  if (driver.approval && driver.approval !== 'Approved') status.push(text('span', driver.approval, `status-pill ${driver.approval.toLowerCase()}`));
  if (driver.status === 'Available') status.push(text('span', 'Ready for requests', 'cell-note'));
  row.append(cell('cell-who', who), cell('cell-phone', formatPhone(driver.id)), cell('cell-rating', ratingBadge(driver.rating)), cell('cell-status', ...status));
  return row;
}

function renderTodas() {
  const list = driverTodas(todaSheet), toda = shownDriverToda(), failed = !todaSheet && !$('todas-error').hidden;
  $('todas-updated').textContent = todaUpdated ? `Updated ${new Date(todaUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'Loading drivers…';
  // Indang's TODAs; "Other TODAs" is not one.
  $('driver-toda-count').textContent = todaSheet ? todaSheet.todas.length : 0;
  const focusedToda = document.activeElement?.closest?.('#driver-toda-list') ? document.activeElement.dataset.toda : null;
  $('driver-toda-list').replaceChildren(...list.map(item => {
    const counts = driverCounts(item.drivers), button = text('button', '', 'toda-row'); button.type = 'button'; button.dataset.toda = item.id;
    if (item.id === toda?.id) button.setAttribute('aria-current', 'true');
    const copy = document.createElement('span'); copy.className = 'user-copy';
    copy.append(text('strong', item.name), text('span', !counts.total ? 'No drivers yet' : counts.online ? `${counts.online} online` : 'None online', 'user-subtitle'));
    const count = text('span', String(counts.total), 'toda-driver-count'); count.append(text('span', counts.total === 1 ? ' driver' : ' drivers', 'search-label'));
    button.append(copy, count);
    button.addEventListener('click', () => { location.hash = `todas/${item.id}`; });
    return button;
  }));
  if (focusedToda) $('driver-toda-list').querySelector(`[data-toda="${CSS.escape(focusedToda)}"]`)?.focus({ preventScroll: true });

  const other = toda?.id === OTHER_TODAS, counts = driverCounts(toda?.drivers || []);
  $('driver-toda-title').textContent = toda ? toda.name : todaSheet ? 'No TODAs' : failed ? 'Drivers unavailable' : 'Loading drivers…';
  const stops = toda?.stops?.length ? `; also picks up at ${toda.stops.map(stop => `${stop.name} (${stop.barangay})`).join(', ')}` : '';
  $('driver-toda-serves').textContent = !toda ? '' : other ? 'Drivers whose TODA is not one of Indang’s TODAs, with the TODA they signed up with.'
    : `${toda.wholeTown ? 'Serves every barangay in Indang' : `Serves ${toda.barangays.join(', ')}`}${stops}.`;
  const summary = [];
  if (toda) {
    summary.push(text('span', plural(counts.total, 'driver'), 'summary-chip'));
    if (counts.total) summary.push(text('span', `${counts.online} online`, 'summary-chip'));
    if (counts.pending) summary.push(text('span', `${counts.pending} waiting for approval`, 'summary-chip pending'));
    if (counts.suspended) summary.push(text('span', `${counts.suspended} suspended`, 'summary-chip suspended'));
    if (!other) {
      const rating = document.createElement('span'); rating.className = 'summary-chip';
      rating.append(text('span', 'TODA rating ', 'chip-label'), ratingBadge(toda.rating));
      summary.push(rating);
    }
  }
  $('driver-toda-summary').replaceChildren(...summary);
  $('driver-search').disabled = $('driver-sort').disabled = !todaSheet;

  const shown = todaDrivers(toda, $('driver-search').value, $('driver-sort').value);
  const focusedDriver = document.activeElement?.dataset?.driverKey;
  $('driver-rows').replaceChildren(...shown.map(driver => driverRow(driver, other)));
  if (focusedDriver) $('driver-rows').querySelector(`[data-driver-key="${CSS.escape(focusedDriver)}"]`)?.focus({ preventScroll: true });
  $('drivers-table').hidden = !shown.length;
  const empty = $('drivers-empty');
  empty.hidden = shown.length > 0;
  empty.querySelector('h3').textContent = failed ? 'Drivers unavailable' : !todaSheet ? 'Loading drivers' : !toda ? 'No TODAs' : counts.total ? 'No matching drivers' : 'No drivers yet';
  empty.querySelector('p').textContent = failed ? 'Use Refresh now to try again.' : !todaSheet ? 'Getting every TODA’s drivers.' : !toda ? 'The TODA list is empty.'
    : counts.total ? 'Try another name, plate or mobile number.' : `No driver has signed up under ${toda.name} yet.`;
}

async function loadAccounts() {
  if (!token || view !== 'accounts' || accountsPending || document.hidden) return;
  clearTimeout(accountsTimer); accountsPending = true;
  const run = generation;
  try {
    const data = await request('/admin/accounts');
    if (run !== generation) return;
    accounts = sortAccounts(data.accounts); accountsTotal = data.total ?? data.accounts.length; accountsUpdated = Date.now();
    showError('accounts-error', '');
  } catch (error) {
    if (run !== generation) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    showError('accounts-error', error.status === 404 ? 'This server cannot list accounts yet. Deploy the latest API, then refresh.' : `${error.message}${accounts ? ' Showing the last list loaded.' : ''}`);
  } finally {
    if (run === generation) {
      accountsPending = false; renderAccounts();
      if (view === 'accounts' && !document.hidden) accountsTimer = setTimeout(loadAccounts, 10000);
    }
  }
}

function accountRow(account) {
  const row = document.createElement('tr'), kind = accountRole(account), online = isOnline(account), staff = kind === 'admin';
  const cell = (className, ...children) => { const node = document.createElement('td'); node.className = className; node.append(...children); return node; };
  // The name opens the account's trip history, as does a click anywhere else
  // on the row. Staff accounts never book or drive, so theirs has none.
  const name = document.createElement('strong');
  if (staff) name.textContent = account.name;
  else {
    const link = text('a', account.name, 'account-link'); link.href = `#accounts/${account.key}`;
    name.append(link);
    row.className = 'account-row';
    row.addEventListener('click', event => { if (!event.target.closest('a, button')) link.click(); });
  }
  const who = document.createElement('div'); who.className = 'account-who';
  const copy = document.createElement('span'); copy.className = 'user-copy';
  copy.append(name, text('span', account.email || 'No email', 'user-subtitle'));
  who.append(text('span', initials(account.name), `avatar ${kind}`), copy);
  const vehicle = kind === 'driver' ? [text('span', account.plate || 'No plate', 'cell-main'), text('span', account.toda || 'No TODA', 'cell-note')] : [text('span', '—', 'cell-note')];
  const status = [text('span', online ? 'Online' : 'Offline', `status-pill ${online ? 'online' : 'offline'}`)];
  if (account.status === 'Available') status.push(text('span', 'Ready for requests', 'cell-note'));
  const action = [];
  // Staff are never on the map: their phone's GPS stays off.
  if (online && !staff) {
    const button = text('button', 'Show on map', 'quiet'); button.type = 'button'; button.dataset.accountKey = account.key;
    button.addEventListener('click', () => showOnMap(account.key)); action.push(button);
  }
  const type = staff ? [text('span', staffLabel(account), 'role-tag admin'), text('span', staffNote(account), 'cell-note')]
    : [text('span', kind === 'driver' ? 'Driver' : 'Passenger', `role-tag ${kind}`)];
  if (account.approval && account.approval !== 'Approved') type.push(text('span', account.approval, `status-pill ${account.approval.toLowerCase()}`));
  row.append(cell('cell-who', who), cell('cell-type', ...type),
    cell('cell-phone', accountLogin(account)), cell(`cell-vehicle${kind === 'driver' ? '' : ' is-empty'}`, ...vehicle), cell('cell-status', ...status), cell('cell-action', ...action));
  return row;
}

function renderAccounts() {
  const list = accounts || [], counts = accountCounts(list);
  const shown = filterAccounts(list, accountFilters.type, accountFilters.status, $('account-search').value);
  for (const group of ['all', 'online', 'offline']) {
    $(`account-count-${group}`).textContent = accounts ? (group === 'all' ? accountsTotal : counts[group].total) : '—';
    $(`account-note-${group}`).textContent = accounts ? roleCountLabel(counts[group]) : 'Loading…';
  }
  $('accounts-updated').textContent = accountsUpdated ? `Updated ${new Date(accountsUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'Loading accounts…';
  $('account-result-count').textContent = `${shown.length} shown`;
  const focused = document.activeElement?.dataset.accountKey, rows = shown.map(accountRow);
  $('account-rows').replaceChildren(...rows);
  if (focused) $('account-rows').querySelector(`[data-account-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  $('accounts-table').hidden = !shown.length;
  const failed = !accounts && !$('accounts-error').hidden, empty = $('accounts-empty');
  const loading = !accounts && !failed, numbers = loadingMetrics('account-count-all', loading);
  if (showSkeleton('accounts-skeleton', loading)) fadeIn($('accounts-table'), empty, ...numbers);
  empty.hidden = shown.length > 0 || loading;
  empty.querySelector('h3').textContent = failed ? 'Accounts unavailable' : !accounts ? 'Loading accounts' : list.length ? 'No matching accounts' : 'No accounts yet';
  empty.querySelector('p').textContent = failed ? 'Use Refresh now to try again.' : !accounts ? 'Getting every driver and passenger account.' : list.length ? 'Try another name, number, type or status.' : 'Drivers and passengers appear here once they sign up in the app.';
  $('accounts-footnote').textContent = accounts && accountsTotal > list.length
    ? `Showing the newest ${list.length} of ${accountsTotal} accounts; the online and offline counts cover those shown.`
    : 'Online means the app is open and connected. Refreshes every 10 seconds.';
}

async function loadHistory() {
  if (!token || view !== 'history' || historyPending || document.hidden) return;
  clearTimeout(historyTimer); historyPending = true;
  const run = generation, id = historyId, days = historyDays, seen = decisions;
  try {
    const data = await request(`/admin/accounts/${id}${days ? `?days=${days}` : ''}`);
    if (run !== generation || id !== historyId || days !== historyDays || seen !== decisions) return;
    history = data; historyUpdated = Date.now();
    // An older API ignores the period and sends every trip.
    showError('history-error', days && !data.period ? 'This server cannot filter trips by date yet. Deploy the latest API, then refresh.' : '');
  } catch (error) {
    if (run !== generation || id !== historyId || days !== historyDays || seen !== decisions) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    showError('history-error', error.missingRoute ? 'This server cannot show trip histories yet. Deploy the latest API, then refresh.' : `${error.message}${historyFor(days) ? ' Showing the trips last loaded.' : ''}`);
  } finally {
    if (run === generation) {
      historyPending = false; renderHistory();
      // Another account or period may have been chosen, or a decision made, while this one loaded.
      if (view === 'history' && !document.hidden) historyTimer = setTimeout(loadHistory, id === historyId && days === historyDays && seen === decisions ? 10000 : 0);
    }
  }
}

// The trip history loaded for this period, or null while it loads; the
// account's details show from any period's.
const historyFor = days => history && (history.period?.days ?? 0) === days ? history : null;
const shortDate = date => date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

function renderProfile(account) {
  const profile = $('history-profile'), failed = !account && !$('history-error').hidden;
  if (failed) { delete profile.dataset.loading; profile.replaceChildren(text('h1', 'Account unavailable')); return; }
  if (!account) {
    // A skeleton of the profile, built once so its timing is not restarted
    // by every redraw; the heading stays for screen readers.
    if (profile.dataset.loading) return;
    const lines = document.createElement('div'), skeleton = document.createElement('div');
    lines.className = 'skeleton-lines'; skeleton.className = 'skeleton profile-skeleton';
    lines.append(text('h1', 'Loading account…', 'search-label'), bone('thin', '30%'), bone('title'), bone('thin', '85%'));
    skeleton.append(bone('avatar-bone large'), lines);
    profile.replaceChildren(skeleton); profile.dataset.loading = 'true';
    return;
  }
  const arrived = Boolean(profile.dataset.loading);
  delete profile.dataset.loading;
  const kind = accountRole(account), online = isOnline(account);
  const heading = document.createElement('h1');
  heading.append(text('span', account.name, 'profile-name'), text('span', online ? 'Online' : 'Offline', `status-pill ${online ? 'online' : 'offline'}`));
  if (account.approval && account.approval !== 'Approved') heading.append(text('span', account.approval === 'Pending' ? 'Pending approval' : account.approval, `status-pill ${account.approval.toLowerCase()}`));
  const copy = document.createElement('div'); copy.className = 'profile-copy';
  const details = [formatPhone(account.id), account.email, kind === 'driver' ? [account.plate, account.toda, account.franchiseNo && `Franchise ${account.franchiseNo}`].filter(Boolean).join(' · ') : '',
    account.joined ? `Joined ${shortDate(new Date(account.joined))}` : '', ratingLabel(account)];
  copy.append(text('span', `${kind === 'driver' ? 'DRIVER' : 'PASSENGER'} ACCOUNT`, `eyebrow ${kind}-text`), heading, text('p', details.filter(Boolean).join(' · '), 'muted'));
  if (account.terminatedAt) copy.append(text('p', `Suspended ${shortDate(new Date(account.terminatedAt))}${account.terminationReason ? ` · ${account.terminationReason}` : ''}`, 'outside-label'));
  if (online) {
    const button = text('button', 'Show on map', 'quiet'); button.type = 'button';
    button.addEventListener('click', () => showOnMap(account.key)); copy.append(button);
  }
  // How a driver compares with their TODA's list, as a guide for the decision below.
  const check = kind === 'driver' ? registeredCheck(registeredSummary(account.registered, account)) : null;
  if (check) copy.append(check);
  // A driver's approval: check them against their TODA's list, then decide.
  const decisions = DRIVER_ACTIONS[account.approval] || [];
  if (decisions.length) {
    const actions = document.createElement('div'); actions.className = 'report-actions profile-actions';
    for (const decision of decisions) {
      const button = text('button', deciding === decision ? 'Saving…' : DRIVER_DECISIONS[decision].label, `report-button ${DRIVER_DECISIONS[decision].className}`);
      button.type = 'button'; button.disabled = Boolean(deciding || cancelling); button.dataset.decision = decision;
      button.addEventListener('click', () => decideDriver(account, decision)); actions.append(button);
    }
    copy.append(actions);
    if (account.approval === 'Pending') copy.append(text('p', `Check these details against ${account.toda || 'the TODA'}'s list of registered drivers. Until approved, this driver gets no bookings.`, 'muted small'));
  }
  profile.replaceChildren(text('span', initials(account.name), `avatar large ${kind}`), copy);
  if (arrived) fadeIn(profile);
}

// The TODA list check on a driver's account page (model.mjs registeredSummary),
// or null when there is none.
function registeredCheck(summary) {
  if (!summary) return null;
  const box = document.createElement('section');
  box.className = `registered-check ${summary.tone}`; box.setAttribute('aria-label', 'TODA list check');
  box.append(text('span', 'TODA LIST CHECK', 'eyebrow'), text('p', summary.title, 'check-title'));
  if (summary.detail) box.append(text('p', summary.detail, 'check-detail muted'));
  if (summary.compared.length || summary.details.length) {
    const rows = document.createElement('div'); rows.className = 'check-rows';
    for (const row of summary.compared) {
      const line = document.createElement('div'); line.className = 'check-row';
      const value = text('span', row.listed, 'check-value');
      if (row.signedUp) value.append(text('span', `Signed up: ${row.signedUp}`, 'check-signed'));
      line.append(text('span', row.label, 'check-label'), value, text('span', row.markLabel, `check-mark ${row.mark}`));
      rows.append(line);
    }
    for (const row of summary.details) {
      const line = document.createElement('div'); line.className = 'check-row';
      line.append(text('span', row.label, 'check-label'), text('span', row.value, 'check-value plain'));
      rows.append(line);
    }
    box.append(rows);
  }
  if (summary.link) box.append(text('p', summary.link.at ? `${summary.link.text} on ${shortDate(new Date(summary.link.at))}.` : summary.link.text.replace(/([^.])$/, '$1.'),
    summary.link.warning ? 'check-warning' : 'check-detail muted'));
  if (summary.candidates.length) {
    box.append(text('p', summary.candidatesTitle, 'check-subtitle'));
    const list = document.createElement('ul'); list.className = 'check-candidates';
    for (const candidate of summary.candidates) {
      const item = document.createElement('li'), who = document.createElement('span');
      who.append(text('strong', candidate.name), text('span', candidate.detail, 'check-signed'));
      item.append(who, text('span', candidate.reason, 'check-mark close'));
      list.append(item);
    }
    box.append(list);
  }
  box.append(text('p', 'A guide only: you decide. Compare the document photos in the app too.', 'small muted'));
  return box;
}

// What each decision on a driver asks and says. Suspend and Delete ask for
// an optional reason, which goes in the email to the driver.
const DRIVER_DECISIONS = {
  approve: { label: 'Approve', className: 'approve', done: 'Approved.',
    ask: name => `Approve ${name}?\n\nThey can go online and get bookings right away.` },
  terminate: { label: 'Suspend', className: 'severe', done: 'Suspended.', reason: true,
    ask: name => `Suspend ${name}'s account?\n\nThey are signed out at once, any trip they are on is cancelled, and their mobile number and email cannot sign up again unless you unblock them.\n\nReason for the email to the driver (optional):` },
  delete: { label: 'Delete', className: 'dismiss', done: 'Deleted.', reason: true,
    ask: name => `Delete ${name}'s account?\n\nIt is removed for good and they are signed out at once. They can sign up again with corrected details.\n\nReason for the email to the driver (optional):` },
  unblock: { label: 'Unblock', className: 'approve', done: 'Unblocked.',
    ask: name => `Unblock ${name}?\n\nTheir mobile number and email are freed, and they wait for approval again.` },
};

async function decideDriver(account, decision) {
  if (deciding || cancelling) return;
  const choice = DRIVER_DECISIONS[decision];
  let body = {};
  if (choice.reason) {
    const reason = prompt(choice.ask(account.name), '');
    if (reason === null) return;
    body = { reason };
  } else if (!confirm(choice.ask(account.name))) return;
  deciding = decision; showError('history-note', ''); showError('history-action-error', ''); renderHistory();
  const run = generation;
  try {
    const { driver, emailed } = await request(`/admin/drivers/${account.key}/${decision}`, { body });
    if (run !== generation) return;
    // A trip history loading now was asked for before the decision.
    decisions += 1;
    const told = decision === 'unblock' ? `${account.name} waits for approval again.`
      : emailed ? `${account.name} was emailed.` : `The email to ${account.name} could not be sent; let them know yourself.`;
    if (decision === 'delete') {
      // The account is gone: back to the list, with the note there.
      location.hash = 'accounts'; showView(); showError('accounts-note', `${account.name}'s account was deleted. ${told}`);
    } else {
      if (history?.account?.key === account.key) history = { ...history, account: { ...history.account, approval: driver.approval, terminatedAt: driver.terminatedAt, terminationReason: driver.terminationReason } };
      showError('history-note', `${choice.done} ${told}`);
    }
  } catch (error) {
    if (run !== generation) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    // Its own line: the trip history reloading next clears only its own errors.
    showError('history-action-error', error.missingRoute ? 'This server cannot approve drivers yet. Deploy the latest API, then refresh.' : error.message);
  } finally {
    if (run === generation) { deciding = null; renderHistory(); if (view === 'history') loadHistory(); }
  }
}

// Cancels a booking or trip that has not ended, after the admin confirms. The
// reason, if one is typed, is what the passenger and driver see.
async function cancelTrip(trip) {
  if (cancelling || deciding) return;
  const reason = prompt(`Cancel trip ${trip.id}, ${trip.pickup} → ${trip.destination}?\n\nIt ends at once: the passenger, and the driver if one accepted, see it cancelled in the app, and the driver is free for the next booking.\n\nReason shown to them (optional):`, '');
  if (reason === null) return;
  cancelling = trip.key; showError('history-note', ''); showError('history-action-error', ''); renderHistory();
  const run = generation;
  try {
    const { trip: cancelled } = await request(`/admin/rides/${trip.key}/cancel`, { body: { reason } });
    if (run !== generation) return;
    // A trip history loading now was asked for before the cancellation.
    decisions += 1;
    if (history?.trips) history = { ...history, trips: history.trips.map(item => item.key === trip.key ? { ...item, status: cancelled.status, cancelledBy: cancelled.cancelledBy, cancellationReason: cancelled.cancellationReason } : item) };
    showError('history-note', `Trip ${trip.id} was cancelled.`);
  } catch (error) {
    if (run !== generation) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    showError('history-action-error', error.missingRoute ? 'This server cannot cancel trips yet. Deploy the latest API, then refresh.' : error.message);
  } finally {
    if (run === generation) { cancelling = null; renderHistory(); if (view === 'history') loadHistory(); }
  }
}

function tripRow(trip) {
  const row = document.createElement('tr'), date = new Date(trip.date);
  const cell = (className, ...children) => { const node = document.createElement('td'); node.className = className; node.append(...children); return node; };
  const route = [Number.isFinite(trip.distanceMeters) ? formatDistance(trip.distanceMeters) : '', trip.passengers ? `${trip.passengers} passenger${trip.passengers === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
  const statusNote = { Ongoing: () => statusLabel({ status: trip.stage }), Cancelled: () => cancellationLabel(trip), 'No driver': () => 'No driver accepted' }[trip.status]?.() || '';
  const status = [text('span', trip.status, `status-pill ${trip.status.toLowerCase().replace(' ', '-')}`)];
  if (statusNote) status.push(text('span', statusNote, 'cell-note'));
  // A booking or trip that has not ended can be cancelled from here.
  if (trip.status === 'Ongoing') {
    const actions = document.createElement('div'); actions.className = 'trip-actions';
    const button = text('button', cancelling === trip.key ? 'Cancelling…' : 'Cancel booking', 'report-button cancel-trip');
    button.type = 'button'; button.disabled = Boolean(cancelling || deciding); button.dataset.cancelTrip = trip.key;
    button.addEventListener('click', () => cancelTrip(trip)); actions.append(button); status.push(actions);
  }
  // A trip with a driver can be rated once it ends, completed or cancelled.
  const rating = [];
  if (trip.rating) {
    rating.push(text('span', `★ ${trip.rating.stars}`, 'cell-main stars'));
    const said = [trip.rating.tags.join(', '), trip.rating.comment && `“${trip.rating.comment}”`].filter(Boolean).join(' · ');
    if (said) rating.push(text('span', said, 'cell-note'));
    if (trip.rating.flagged) rating.push(text('span', 'Safety report', 'cell-flag'));
  } else rating.push(text('span', trip.with && ['Completed', 'Cancelled'].includes(trip.status) ? 'Not rated' : '—', 'cell-note'));
  row.append(cell('cell-date', text('span', shortDate(date), 'cell-main'), text('span', date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), 'cell-note')),
    cell('cell-trip', text('span', trip.id, 'trip-id')),
    cell('cell-route', text('span', `${trip.pickup} → ${trip.destination}`, 'cell-main'), ...(route ? [text('span', route, 'cell-note')] : [])),
    cell('cell-with', text('span', trip.with || 'No driver', trip.with ? 'cell-main' : 'cell-note')),
    cell('cell-fare', text('span', formatFare(trip.fare), trip.status === 'Completed' ? 'cell-main' : 'cell-note')),
    cell('cell-status', ...status), cell('cell-rating', ...rating));
  return row;
}

function renderHistory() {
  const loaded = historyFor(historyDays), account = history?.account, summary = loaded?.summary, driver = Boolean(account) && accountRole(account) === 'driver';
  renderProfile(account);
  const within = historyDays ? ` in the last ${historyDays} days` : '';
  const counts = { total: summary?.trips, completed: summary?.completed, cancelled: summary && summary.cancelled + summary.noDriver };
  for (const [key, value] of Object.entries(counts)) $(`history-count-${key}`).textContent = summary ? value : '—';
  $('history-note-total').textContent = !summary ? 'Loading…' : summary.ongoing ? `${summary.ongoing} ongoing now` : driver ? 'Accepted as the driver' : 'Booked as the passenger';
  $('history-note-cancelled').textContent = !summary ? 'Loading…' : summary.noDriver ? `${summary.noDriver} found no driver` : 'By the passenger, driver or an admin';
  // Only a driver's trip records download as a PDF.
  $('history-download').hidden = !driver;
  $('history-fares-label').textContent = driver ? 'Fares earned' : 'Fares paid';
  $('history-fares').textContent = summary ? formatFare(summary.fares) : '—';
  $('history-with-heading').textContent = driver ? 'Passenger' : 'Driver';
  $('history-rating-heading').textContent = driver ? 'Passenger’s rating' : 'Driver’s rating';
  $('history-updated').textContent = historyUpdated ? `Updated ${new Date(historyUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'Loading trips…';
  const trips = loaded?.trips || [], shown = filterTrips(trips, historyFilter);
  $('history-result-count').textContent = `${shown.length} shown`;
  $('history-rows').replaceChildren(...shown.map(tripRow));
  $('history-table').hidden = !shown.length;
  const failed = !loaded && !$('history-error').hidden, empty = $('history-empty');
  // Also while another period loads: none of its trips are on screen yet.
  const loading = !loaded && !failed, numbers = loadingMetrics('history-count-total', loading);
  if (showSkeleton('history-skeleton', loading)) fadeIn($('history-table'), empty, ...numbers);
  empty.hidden = shown.length > 0 || loading;
  empty.querySelector('h3').textContent = failed ? 'Trip history unavailable' : !loaded ? 'Loading trips' : trips.length ? `No ${historyFilter} trips${within}` : historyDays ? `No trips${within}` : 'No trips yet';
  empty.querySelector('p').textContent = failed ? 'Use Refresh now to try again.' : !loaded ? `Getting every trip this account booked or drove${within}.` : trips.length ? 'Try another status.'
    : historyDays ? 'Choose All time to see older trips.' : driver ? 'Trips appear here once this driver accepts a request.' : 'Trips appear here once this passenger books a ride.';
  $('history-footnote').textContent = summary && summary.trips > trips.length
    ? `Showing the newest ${trips.length} of ${summary.trips} trips; the totals above cover them all.`
    : 'Times are when each trip was booked. Refreshes every 10 seconds.';
}

// A driver's trip records as a PDF: the dialog asks which days it covers (7,
// 14 or 30), starting from the period on screen when it is one of those.
function openReport() {
  const account = history?.account;
  if (!account || accountRole(account) !== 'driver') return;
  $('report-driver').textContent = [account.name, account.plate, account.toda].filter(Boolean).join(' · ');
  const days = REPORT_PERIODS.includes(historyDays) ? historyDays : REPORT_PERIODS[0];
  for (const input of $('report-form').elements.days) input.checked = Number(input.value) === days;
  showError('report-error', ''); renderReport(); $('report-dialog').showModal();
}

function renderReport() {
  $('report-download').disabled = downloading; $('report-cancel').disabled = downloading;
  $('report-download').textContent = downloading ? 'Preparing…' : 'Download PDF';
  for (const input of $('report-form').elements.days) input.disabled = downloading;
}

function closeReport() { if ($('report-dialog').open) $('report-dialog').close(); }

// Loads the driver's trips for the chosen days and saves them as a PDF.
async function downloadReport(event) {
  event.preventDefault();
  if (downloading) return;
  const run = generation, id = historyId, days = Number($('report-form').elements.days.value);
  downloading = true; showError('report-error', ''); renderReport();
  try {
    const [data, { driverReport }] = await Promise.all([request(`/admin/accounts/${id}?days=${days}`), import('./driverReport.mjs')]);
    if (run !== generation || id !== historyId) return;
    // An older API ignores the period and sends every trip.
    if (!data.period) throw new Error('This server cannot filter trips by date yet. Deploy the latest API, then refresh.');
    const { bytes, filename } = driverReport(data, { generatedAt: now() });
    saveFile(bytes, filename, 'application/pdf');
    closeReport(); showError('history-note', `Downloaded ${data.account.name}'s trips from the last ${days} days as ${filename}.`);
  } catch (error) {
    if (run !== generation || id !== historyId) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    showError('report-error', error.missingRoute ? 'This server cannot show trip histories yet. Deploy the latest API, then refresh.' : error.message);
  } finally { downloading = false; renderReport(); }
}

// Gives the browser a file to save, as if a link to it were clicked.
function saveFile(bytes, filename, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(link); link.click(); link.remove();
  // Long enough for the download to start.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Reports load every 10 seconds on the Reports view, and every 30 elsewhere
// for the tab's count of reports waiting for review.
async function loadReports() {
  if (!token || reportsPending || document.hidden) return;
  clearTimeout(reportsTimer); reportsPending = true;
  const run = generation;
  try {
    const data = await request('/admin/reports');
    if (run !== generation) return;
    reports = data.reports; reportsUpdated = Date.now(); showError('reports-error', '');
  } catch (error) {
    if (run !== generation) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    showError('reports-error', error.missingRoute ? 'This server cannot show reports yet. Deploy the latest API, then refresh.' : `${error.message}${reports ? ' Showing the reports last loaded.' : ''}`);
  } finally {
    if (run === generation) {
      reportsPending = false; renderReports();
      if (!document.hidden) reportsTimer = setTimeout(loadReports, view === 'reports' ? 10000 : 30000);
    }
  }
}

const dateTime = date => `${shortDate(date)}, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

// Where a passenger stands: suspended until when, disabled, or how many offenses so far.
function standing(passenger) {
  if (passenger.disabled) return { label: 'Disabled', className: 'disabled' };
  if (passenger.suspendedUntil) return { label: `Suspended until ${dateTime(new Date(passenger.suspendedUntil))}`, className: 'suspended' };
  return { label: passenger.offenses ? `${passenger.offenses} upheld report${passenger.offenses === 1 ? '' : 's'}` : 'No upheld reports', className: 'clear' };
}

async function review(report, decision) {
  if (reviewing) return;
  const passenger = report.passenger;
  const question = decision === 'uphold'
    ? passenger.nextPenalty === 'Permanently disabled'
      ? `Uphold this report and permanently disable ${passenger.name}'s account?\n\nThis is their third offense: the account is disabled for good and its mobile number and email can never sign up again.`
      : `Uphold this report and give ${passenger.name} a ${passenger.nextPenalty.toLowerCase()}?\n\nThey are signed out at once and any booking they have is cancelled.`
    : `Dismiss this report? ${passenger.name} gets no penalty for it.`;
  if (!confirm(question)) return;
  reviewing = report.key; showError('reports-action-error', ''); renderReports();
  try {
    const { report: updated } = await request(`/admin/reports/${report.key}/${decision}`, { body: {} });
    // The passenger's standing changed on their other reports too.
    reports = reports.map(item => item.key === updated.key ? updated : item.passenger?.key === updated.passenger?.key ? { ...item, passenger: updated.passenger } : item);
  } catch (error) {
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    // Its own line: the reports reloading next clear only their own errors.
    showError('reports-action-error', error.message);
  } finally { reviewing = null; renderReports(); loadReports(); }
}

function reportRow(report) {
  const row = document.createElement('tr'), date = new Date(report.date), passenger = report.passenger, driver = report.driver, trip = report.trip;
  const cell = (className, ...children) => { const node = document.createElement('td'); node.className = className; node.append(...children); return node; };
  const who = document.createElement('div'); who.className = 'account-who';
  const copy = document.createElement('span'); copy.className = 'user-copy';
  if (passenger) {
    const link = text('a', passenger.name, 'account-link'); link.href = `#accounts/${passenger.key}`;
    const name = document.createElement('strong'); name.append(link);
    const state = standing(passenger);
    copy.append(name, text('span', [formatPhone(passenger.phone), passenger.email].filter(Boolean).join(' · '), 'user-subtitle'), text('span', state.label, `standing ${state.className}`));
    who.append(text('span', initials(passenger.name), 'avatar passenger'), copy);
  } else who.append(text('span', 'Deleted account', 'cell-note'));
  const what = [text('span', report.reasonLabel, `cell-main reason ${report.reason}`)];
  if (report.details) what.push(text('span', `“${report.details}”`, 'cell-quote'));
  if (driver) what.push(text('span', `By ${driver.name}${driver.plate ? ` · ${driver.plate}` : ''}${driver.toda ? ` · ${driver.toda}` : ''}`, 'cell-note'));
  const tripCells = trip ? [text('span', trip.id, 'trip-id'), text('span', trip.route, 'cell-note'),
    text('span', trip.status === 'Cancelled' && trip.cancelledBy ? `Cancelled by the ${trip.cancelledBy}` : trip.status, 'cell-note')] : [text('span', '—', 'cell-note')];
  const decision = [];
  if (report.status === 'pending' && passenger) {
    const actions = document.createElement('div'); actions.className = 'report-actions';
    const uphold = text('button', `Uphold · ${passenger.nextPenalty === 'Permanently disabled' ? 'disable' : passenger.nextPenalty.replace(' suspension', '')}`, `report-button ${passenger.nextPenalty === 'Permanently disabled' ? 'severe' : 'uphold'}`);
    const dismiss = text('button', 'Dismiss', 'report-button dismiss');
    for (const [button, decisionName] of [[uphold, 'uphold'], [dismiss, 'dismiss']]) {
      button.type = 'button'; button.disabled = Boolean(reviewing);
      button.addEventListener('click', () => review(report, decisionName)); actions.append(button);
    }
    decision.push(actions, text('span', reviewing === report.key ? 'Saving…' : `Next penalty: ${passenger.nextPenalty}`, 'cell-note'));
  } else {
    decision.push(text('span', report.status === 'pending' ? 'Waiting' : report.status === 'upheld' ? 'Upheld' : 'Dismissed', `status-pill ${report.status}`));
    if (report.penalty) decision.push(text('span', report.penalty.permanent ? 'Disabled · number and email blocked' : `${report.penalty.label} · until ${dateTime(new Date(report.penalty.until))}`, 'cell-flag'));
    if (report.reviewedAt) decision.push(text('span', `Reviewed ${dateTime(new Date(report.reviewedAt))}`, 'cell-note'));
  }
  row.append(cell('cell-date', text('span', shortDate(date), 'cell-main'), text('span', date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), 'cell-note')),
    cell('cell-who', who), cell('cell-what', ...what), cell('cell-trip', ...tripCells), cell('cell-decision', ...decision));
  return row;
}

function renderReports() {
  const list = reports || [], pending = list.filter(item => item.status === 'pending');
  const passengers = new Map(list.filter(item => item.passenger).map(item => [item.passenger.key, item.passenger]));
  $('report-count-pending').textContent = reports ? pending.length : '—';
  $('report-note-pending').textContent = !reports ? 'Loading…' : pending.length ? `About ${new Set(pending.map(item => item.passenger?.key)).size} passenger${new Set(pending.map(item => item.passenger?.key)).size === 1 ? '' : 's'}` : 'All caught up';
  $('report-count-suspended').textContent = reports ? [...passengers.values()].filter(item => item.suspendedUntil && !item.disabled).length : '—';
  $('report-count-disabled').textContent = reports ? [...passengers.values()].filter(item => item.disabled).length : '—';
  $('reports-badge').textContent = pending.length; $('reports-badge').hidden = !pending.length;
  $('reports-updated').textContent = reportsUpdated ? `Updated ${new Date(reportsUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'Loading reports…';
  const shown = list.filter(item => reportFilter === 'all' || item.status === reportFilter);
  $('report-result-count').textContent = `${shown.length} shown`;
  $('report-rows').replaceChildren(...shown.map(reportRow));
  $('reports-table').hidden = !shown.length;
  const failed = !reports && !$('reports-error').hidden, empty = $('reports-empty');
  const loading = !reports && !failed, numbers = loadingMetrics('report-count-pending', loading);
  if (showSkeleton('reports-skeleton', loading)) fadeIn($('reports-table'), empty, ...numbers);
  empty.hidden = shown.length > 0 || loading;
  empty.querySelector('h3').textContent = failed ? 'Reports unavailable' : !reports ? 'Loading reports' : reportFilter === 'pending' ? 'No reports waiting' : list.length ? 'No reports here' : 'No reports yet';
  empty.querySelector('p').textContent = failed ? 'Use Refresh now to try again.' : !reports ? "Getting drivers' reports about passengers." : reportFilter === 'pending' ? 'New reports from drivers appear here for review.' : 'Try another filter.';
}

// The Fares view. Loads each TODA's fares; the fares typed but not saved stay.
// A fare typed while another admin saved a new amount for it is pointed out,
// so nothing they saved is overwritten unseen.
// keepError: leave the error shown (why a save failed) unless there is news
// about the fares being typed.
async function loadFares({ keepError = false } = {}) {
  if (!token || faresPending) return;
  faresPending = true;
  const run = generation;
  try {
    const data = await request('/admin/fares');
    if (run !== generation) return;
    const notice = applyFares(data);
    if (notice || !keepError) showError('fares-error', notice);
  } catch (error) {
    if (run !== generation) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    showError('fares-error', error.missingRoute ? 'This server cannot show fares yet. Deploy the latest API, then refresh.' : `${error.message}${fares ? ' Showing the fares last loaded.' : ''}`);
  } finally {
    if (run === generation) { faresPending = false; renderFares(); }
  }
}

// Takes the fares the server sent. Returns what to tell the admin when a fare
// they typed has a new amount in force since (another admin saved it), or ''.
function applyFares(data) {
  const before = fares;
  const moved = before ? [...fareDrafts.keys()].filter(key => Object.hasOwn(data.prices, key) && before.prices[key] !== data.prices[key]) : [];
  fares = data; fareNames = fareLabels(data); faresUpdated = Date.now(); fareDrafts = keepDrafts(data, fareDrafts);
  const kept = moved.filter(key => fareDrafts.has(key));
  if (!kept.length) return '';
  const list = kept.slice(0, 3).map(key => `${fareNames.get(key) ?? key} is now ${pesos(data.prices[key])}`).join('; ');
  return `Another admin changed fares you are editing: ${list}${kept.length > 3 ? `, and ${plural(kept.length - 3, 'more')}` : ''}. Check your changes, then save again.`;
}

// ₱1,000, or ₱12.50 with centavos.
const pesos = amount => `₱${pesoDigits(Number(amount))}`;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const shownToda = () => fares && (fares.todas.find(toda => toda.id === fareToda) ?? sortTodas(fares.todas)[0]);

// One fare's box: ₱ and the amount, with what it was or the taripa's amount below.
function fareBox(tag, key, label) {
  const box = document.createElement(tag); box.className = 'fare-cell';
  const field = document.createElement('label'); field.className = 'fare-field';
  const input = document.createElement('input');
  // Pesos and centavos: up to "1000.00".
  Object.assign(input, { type: 'text', inputMode: 'decimal', autocomplete: 'off', maxLength: 7, spellcheck: false, value: fareDrafts.get(key) ?? fareText(fares.prices[key]) });
  input.dataset.fareKey = key; input.setAttribute('aria-label', fareNames.get(key) ?? label);
  field.append(text('span', label, 'fare-cell-label'), text('span', '₱', 'peso'), input);
  box.append(field, text('span', '', 'fare-was'));
  return box;
}

// A group's rows in the table: the place, then each trip's day and night fares.
function groupBody(group, toda) {
  const body = document.createElement('tbody'); body.className = 'fare-group';
  group.special.forEach((row, index) => {
    const line = document.createElement('tr');
    if (index === 0) {
      const place = document.createElement('th'); place.scope = 'rowgroup'; place.rowSpan = group.special.length; place.className = 'cell-area';
      // Where it is, unless its name already says so ("Bancod · Purok I").
      const named = group.barangays.every(name => group.label.toLocaleLowerCase().includes(name.toLocaleLowerCase()));
      const where = group.note || (named ? '' : `In ${group.barangays.join(' and ')}`);
      place.append(text('span', group.label, 'cell-main'));
      if (where) place.append(text('span', where, 'cell-note'));
      const others = sharedWith(fares, group.id, toda.id);
      if (others.length) place.append(text('span', `Also listed under ${others.length > 4 ? `${others.slice(0, 4).join(', ')} and ${others.length - 4} more` : others.join(', ')}`, 'cell-shared'));
      line.append(place);
    }
    const trip = document.createElement('td'); trip.className = 'cell-trip'; trip.append(text('span', row.from, 'trip-from'));
    line.append(trip, ...SPECIAL_CELLS.map(({ part, label }) => fareBox('td', `${row.key}/${part}`, label)));
    body.append(line);
  });
  return body;
}

function renderFareTables() {
  const toda = shownToda(), groups = toda ? todaGroups(fares, toda.id, $('fare-search').value) : [];
  const table = $('special-table'), shown = groups.filter(group => group.special.length);
  table.querySelectorAll('tbody').forEach(body => body.remove());
  table.append(...shown.map(group => groupBody(group, toda)));
  table.hidden = !shown.length;
  const empty = $('fares-empty'), failed = !fares && !$('fares-error').hidden;
  empty.hidden = groups.length > 0;
  empty.querySelector('h3').textContent = failed ? 'Fares unavailable' : !fares ? 'Loading fares' : toda?.groups.length ? 'No matching areas' : 'No fares listed';
  empty.querySelector('p').textContent = failed ? 'Use Refresh now to try again.' : !fares ? "Getting each TODA's fares." : toda?.groups.length ? 'Try another area or barangay.' : 'This TODA serves no barangay the taripa lists.';
  paintFares();
}

function renderFares() {
  const toda = shownToda();
  $('fares-updated').textContent = faresUpdated ? `Updated ${new Date(faresUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'Loading fares…';
  const differ = fares ? Object.keys(fares.prices).filter(key => fares.prices[key] !== fares.taripa[key]).length : 0;
  $('fares-status').textContent = !fares ? '' : [fares.updatedAt ? `Last changed ${dateTime(new Date(fares.updatedAt))} by ${fares.updatedBy || 'an admin'}` : '',
    differ ? `${plural(differ, 'fare')} differ${differ === 1 ? 's' : ''} from the municipal taripa` : 'Every fare matches the municipal taripa'].filter(Boolean).join(' · ');
  $('town-fares').replaceChildren(...(fares?.town || []).map(({ key, label, note }) => {
    const card = fareBox('div', key, label); card.classList.add('town-fare');
    card.prepend(text('span', note, 'town-note')); card.prepend(text('strong', label, 'town-label'));
    return card;
  }));
  const list = fares ? sortTodas(fares.todas) : [];
  $('toda-count').textContent = list.length;
  $('toda-list').replaceChildren(...list.map(item => {
    const button = text('button', '', 'toda-row'); button.type = 'button'; button.dataset.toda = item.id;
    if (item.id === toda?.id) button.setAttribute('aria-current', 'true');
    const copy = document.createElement('span'); copy.className = 'user-copy';
    copy.append(text('strong', item.name), text('span', item.wholeTown ? 'Every barangay' : item.barangays.join(', '), 'user-subtitle'));
    const badge = text('span', '', 'toda-changes'); badge.dataset.todaChanges = item.id; badge.hidden = true;
    button.append(copy, badge);
    button.addEventListener('click', () => { location.hash = `fares/${item.id}`; });
    return button;
  }));
  $('toda-title').textContent = toda ? toda.name : fares ? 'No TODAs' : !$('fares-error').hidden ? 'Fares unavailable' : 'Loading fares…';
  $('toda-serves').textContent = !toda ? '' : toda.wholeTown ? 'Serves every barangay in Indang' : `Serves ${toda.barangays.join(', ')}`;
  const stops = toda?.stops || [];
  $('toda-stops').hidden = !stops.length;
  $('toda-stops').textContent = stops.length ? `Also picks up at ${stops.map(stop => `${stop.name} (${stop.barangay})`).join(', ')}. A trip's fare depends on where it goes, not on the TODA, so trips from there use the fares listed for those barangays.` : '';
  $('fare-search').disabled = !fares;
  renderFareTables();
}

// Marks each fare typed but not saved, and any that cannot be saved, without
// touching what is being typed; then the save bar and the unsaved counts.
function paintFares() {
  const check = fares ? fareChanges(fares, fareDrafts) : { changes: [], invalid: [] };
  const invalid = new Set(check.invalid);
  for (const input of document.querySelectorAll('#fares-view [data-fare-key]')) {
    const key = input.dataset.fareKey, box = input.closest('.fare-cell'), drafted = fareDrafts.has(key), wrong = invalid.has(key);
    box.classList.toggle('is-changed', drafted && !wrong); box.classList.toggle('is-invalid', wrong);
    input.setAttribute('aria-invalid', String(wrong)); input.disabled = faresSaving;
    const note = box.querySelector('.fare-was');
    note.textContent = invalid.has(key) ? `${pesos(fares.limits.min)}–${pesos(fares.limits.max)}`
      : drafted ? `Was ${pesos(fares.prices[key])}` : fares.prices[key] !== fares.taripa[key] ? `Taripa ${pesos(fares.taripa[key])}` : '';
    note.classList.toggle('is-taripa', !drafted && fares.prices[key] !== fares.taripa[key]);
  }
  const unsaved = fareDrafts.size;
  $('fares-badge').textContent = unsaved || ''; $('fares-badge').hidden = !unsaved;
  for (const badge of document.querySelectorAll('[data-toda-changes]')) {
    const toda = fares?.todas.find(item => item.id === badge.dataset.todaChanges);
    const keys = new Set(toda ? fares.groups.filter(group => toda.groups.includes(group.id)).flatMap(groupKeys) : []);
    const count = [...fareDrafts.keys()].filter(key => keys.has(key)).length;
    badge.textContent = count ? `${count} unsaved` : ''; badge.hidden = !count;
  }
  $('fare-savebar').hidden = !unsaved;
  $('fare-change-count').textContent = faresSaving ? 'Saving…' : `${plural(unsaved, 'unsaved fare change')}`;
  $('fare-problem').textContent = check.invalid.length ? `Fares are ${pesos(fares.limits.min)} to ${pesos(fares.limits.max)}, with at most 2 decimal places, like ₱12.50.` : '';
  $('fare-save').disabled = faresSaving || !check.changes.length || Boolean(check.invalid.length);
  $('fare-discard').disabled = faresSaving;
  $('fare-save').textContent = faresSaving ? 'Saving…' : 'Save changes';
}

function editFare(input) {
  if (!fares || faresSaving) return;
  const key = input.dataset.fareKey;
  if (parseFare(input.value, fares.limits) === fares.prices[key]) fareDrafts.delete(key); else fareDrafts.set(key, input.value);
  // The same fare shown twice on the page shows what was typed in both.
  for (const other of document.querySelectorAll(`#fares-view [data-fare-key="${CSS.escape(key)}"]`)) if (other !== input) other.value = input.value;
  showError('fares-note', '');
  paintFares();
}

async function saveFares() {
  if (!fares || faresSaving) return;
  const { changes, invalid } = fareChanges(fares, fareDrafts);
  if (!changes.length || invalid.length) return;
  const lines = changes.slice(0, 8).map(({ key, from, to }) => `• ${fareNames.get(key) ?? key}: ${pesos(from)} → ${pesos(to)}`);
  if (changes.length > 8) lines.push(`• and ${plural(changes.length - 8, 'more fare')}`);
  if (!confirm(`Save ${plural(changes.length, 'fare change')}?\n\n${lines.join('\n')}\n\nNew bookings are charged the new fares at once. Trips already booked keep their fare.`)) return;
  faresSaving = true; showError('fares-note', ''); paintFares();
  const run = generation;
  let reload = false;
  try {
    const data = await request('/admin/fares', { body: { changes } });
    if (run !== generation) return;
    showError('fares-error', applyFares(data));
    showError('fares-note', `Saved ${plural(changes.length, 'fare change')}. New bookings are charged the new fares.`);
  } catch (error) {
    if (run !== generation) return;
    if (error.status === 401 || error.status === 403) { endSession(error.message); return; }
    showError('fares-error', error.missingRoute ? 'This server cannot change fares yet. Deploy the latest API, then refresh.' : error.message);
    // Someone else saved fares: show the ones in force now.
    reload = error.status === 409;
  } finally {
    if (run === generation) { faresSaving = false; renderFares(); if (reload) loadFares({ keepError: true }); }
  }
}

function discardFares() {
  if (!fareDrafts.size || faresSaving) return;
  if (!confirm(`Discard ${plural(fareDrafts.size, 'unsaved fare change')}?`)) return;
  fareDrafts = new Map(); showError('fares-error', ''); renderFares();
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault(); const run = ++generation;
  $('sign-in').disabled = true; $('login-progress').hidden = false; showError('login-error', '');
  let candidate;
  try {
    // Superadmins log in with their username (utils/username.js), not a mobile number.
    candidate = await request('/login', { auth: '', body: { username: $('username').value, password: $('password').value } });
    const requestStarted = Date.now();
    const data = await request('/admin/overview', { auth: candidate.token });
    if (run !== generation) return;
    storeToken(candidate.token); $('password').value = '';
    showAdminName(candidate.user);
    $('login').hidden = true; $('dashboard').hidden = false;
    applySnapshot(data, requestStarted); timer = setTimeout(refresh, 3000); showView(); loadReports();
  } catch (error) {
    if (candidate?.token) request('/logout', { auth: candidate.token, body: {} }).catch(() => {});
    if (run === generation) showError('login-error', error.message);
  } finally { $('sign-in').disabled = false; $('login-progress').hidden = true; }
});

$('sign-out').addEventListener('click', async () => {
  if (fareDrafts.size && !confirm(`Sign out and discard ${plural(fareDrafts.size, 'unsaved fare change')}?`)) return;
  const previous = token; endSession();
  try { await request('/logout', { auth: previous, body: {} }); }
  catch { showError('login-error', 'Signed out of this browser. The server could not confirm session revocation.'); }
});
$('search').addEventListener('input', render);
$('role-filters').addEventListener('click', event => {
  const button = event.target.closest('button[data-role]'); if (!button) return;
  role = button.dataset.role;
  for (const item of $('role-filters').querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
  render();
});
$('refresh').addEventListener('click', refresh);
$('fit-area').addEventListener('click', () => fleetMap?.fitArea());
$('fit-users').addEventListener('click', () => fleetMap?.fitUsers(visibleUsers()));
window.addEventListener('hashchange', showView);
$('account-search').addEventListener('input', renderAccounts);
for (const [group, key] of [['account-types', 'type'], ['account-statuses', 'status']]) $(group).addEventListener('click', event => {
  const button = event.target.closest(`button[data-${key}]`); if (!button) return;
  accountFilters[key] = button.dataset[key];
  for (const item of $(group).querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
  renderAccounts();
});
$('accounts-refresh').addEventListener('click', loadAccounts);
$('history-statuses').addEventListener('click', event => {
  const button = event.target.closest('button[data-trip]'); if (!button) return;
  historyFilter = button.dataset.trip;
  for (const item of $('history-statuses').querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
  renderHistory();
});
$('history-period').addEventListener('change', event => { historyDays = Number(event.target.value); renderHistory(); loadHistory(); });
$('history-refresh').addEventListener('click', loadHistory);
$('history-download').addEventListener('click', openReport);
$('report-form').addEventListener('submit', downloadReport);
$('report-cancel').addEventListener('click', closeReport);
// Escape closes the dialog, except while the PDF is being made.
$('report-dialog').addEventListener('cancel', event => { if (downloading) event.preventDefault(); });
$('reports-refresh').addEventListener('click', loadReports);
$('report-statuses').addEventListener('click', event => {
  const button = event.target.closest('button[data-report]'); if (!button) return;
  reportFilter = button.dataset.report;
  for (const item of $('report-statuses').querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
  renderReports();
});
$('fares-view').addEventListener('input', event => { if (event.target.matches('[data-fare-key]')) editFare(event.target); });
$('fare-search').addEventListener('input', renderFareTables);
$('fares-refresh').addEventListener('click', () => loadFares());
$('todas-refresh').addEventListener('click', loadTodas);
$('driver-search').addEventListener('input', renderTodas);
$('driver-sort').addEventListener('change', renderTodas);
$('fare-save').addEventListener('click', saveFares);
$('fare-discard').addEventListener('click', discardFares);
// Leaving or reloading the page would lose fares typed but not saved.
window.addEventListener('beforeunload', event => { if (token && fareDrafts.size) { event.preventDefault(); event.returnValue = ''; } });
document.addEventListener('visibilitychange', () => {
  clearTimeout(timer); clearTimeout(accountsTimer); clearTimeout(historyTimer); clearTimeout(reportsTimer); clearTimeout(todaTimer);
  if (!document.hidden) { refresh(); loadAccounts(); loadHistory(); loadReports(); loadTodas(); }
});
// Age GPS on screen even if the next network request is slow.
setInterval(() => { if (snapshot && !document.hidden) {
  if (now() - snapshot.serverTime > 10000) { connected = false; showError('connection-error', 'Updates are delayed. Displayed positions are last known while we reconnect.'); }
  render();
} }, 1000);
fillSkeleton('people-skeleton', 6, true); fillSkeleton('accounts-skeleton', 6, true);
fillSkeleton('reports-skeleton', 4, false); fillSkeleton('history-skeleton', 5, false);
try { const kept = localStorage.getItem(tokenKey) || sessionStorage.getItem(tokenKey) || ''; if (kept) storeToken(kept); } catch {}
if (token) {
  $('login').hidden = true; $('dashboard').hidden = false; refresh(); loadReports();
  // A reload keeps the session but not the name: ask the API whose it is.
  const run = generation;
  request('/me').then(({ user }) => { if (run === generation) showAdminName(user); }).catch(() => {});
}
showView();
