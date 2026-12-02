// Loading a TODA list of registered drivers (utils/registeredDrivers.js) into
// the RegisteredDriver collection: plan first (what would change, and the rows
// that cannot be loaded), then apply. Entries are matched by franchise number,
// so loading the same list again changes nothing, and a fuller list later only
// adds and updates. Each import is a batch that can be undone.
//
// The admin lookup: how a driver who signed up compares with their TODA's
// list (registeredCheck), shown on the admin screens as a guide only; the
// admin still decides. Approving a driver links their franchise's entry to
// their account (linkApproved), so a second account with the same franchise
// is flagged.
const { findToda } = require('../data/todaZones');
const { registeredDriverEntry, franchiseKey, plateKey, compareNames, comparePlates } = require('../utils/registeredDrivers');

// Entries an admin has not taken off the list.
const ON_LIST = { active: { $ne: false } };
// What the lookup reads of an entry, and of the account an entry is linked to.
const ENTRY_FIELDS = 'toda franchiseNo franchiseKey bodyNo plate plateKey driverName operatorName address notes linkedUserId linkedAt';
const HOLDER_FIELDS = 'phone firstName lastName role toda plate approval terminatedAt';
// The most possible matches shown for a driver not found by franchise number.
const MAX_CANDIDATES = 5;

// An entry as the admin screens show it.
function publicEntry(entry) {
  return {
    key: String(entry._id), toda: entry.toda, franchiseNo: entry.franchiseNo, bodyNo: entry.bodyNo || '', plate: entry.plate || '',
    driverName: entry.driverName, operatorName: entry.operatorName || '', address: entry.address || '', notes: entry.notes || '',
  };
}

const signedUpName = (user) => `${user.firstName ?? ''} ${user.lastName ?? ''}`;

// The entries on a TODA's list that may be the driver's, when their franchise
// number is not on it: the same plate, or a name that matches or is close.
// Best first: the same name and plate, then a similar name and the same
// plate, the same name, the same plate (a relief driver of the same
// tricycle, say), a similar name; then by franchise number.
function possibleMatches(user, list) {
  const scored = [];
  for (const entry of list) {
    const name = compareNames(signedUpName(user), entry.driverName);
    const plate = plateKey(user.plate) && plateKey(user.plate) === entry.plateKey ? 'match' : 'differs';
    if (name === 'differs' && plate !== 'match') continue;
    scored.push({ entry, name, plate, score: (plate === 'match' ? 3 : 0) + (name === 'match' ? 4 : name === 'close' ? 2 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score || a.entry.franchiseKey.localeCompare(b.entry.franchiseKey, undefined, { numeric: true }))
    .slice(0, MAX_CANDIDATES).map(({ entry, name, plate }) => ({ ...publicEntry(entry), checks: { name, plate } }));
}

// How a driver ({ _id, firstName, lastName, toda, plate, franchiseNo })
// compares with the list:
// - entry: the list's entry linked to their account, or else the one with
//   their franchise number (any TODA's), or null;
// - holder: the account the entry is linked to when that is another one that
//   still exists ({ key, name, id, approval }), or null;
// - listed: how many entries their TODA's list has;
// - list: that list itself, to find possible matches in when entry is null
//   (left out when only the status is wanted);
// - access: the admin's (admin.js adminAccess). An admin sees only their own
//   TODA's list, so an entry on another TODA's is named, not shown.
// Returns { status, toda, franchiseNo, entry, listedToda, checks, linked, candidates }:
// status is 'match' (on the list, and the TODA, name and plate all match, with
// no other account linked), 'check' (on the list, but something differs or
// cannot be compared), 'otherToda', 'notListed', 'noFranchise' (signed up
// before the app asked for it), or 'noList' (no list for their TODA).
function registeredCheck({ user, entry = null, holder = null, listed = 0, list = [], access }) {
  const toda = findToda(user.toda)?.name ?? null;
  const base = { toda, franchiseNo: user.franchiseNo || '', entry: null, listedToda: null, checks: null, linked: null, candidates: [] };
  if (entry) {
    if (entry.toda !== toda && !access?.superadmin) return { ...base, status: 'otherToda', listedToda: entry.toda };
    const self = Boolean(entry.linkedUserId) && String(entry.linkedUserId) === String(user._id);
    const linked = self ? { self: true, at: entry.linkedAt || null } : holder ? { self: false, at: entry.linkedAt || null, ...holder } : null;
    const checks = {
      toda: entry.toda === toda ? 'match' : 'differs',
      name: compareNames(signedUpName(user), entry.driverName),
      plate: comparePlates(user.plate, entry.plate),
    };
    const matches = checks.toda === 'match' && checks.name === 'match' && checks.plate === 'match' && !(linked && !linked.self);
    return { ...base, status: matches ? 'match' : 'check', entry: publicEntry(entry), checks, linked };
  }
  if (!toda || !listed) return { ...base, status: 'noList' };
  return { ...base, status: franchiseKey(user.franchiseNo) ? 'notListed' : 'noFranchise', candidates: possibleMatches(user, list) };
}

// Reads what registeredCheck needs for one driver. describe(user) shapes the
// account an entry is linked to ({ key, name, id, approval }).
async function lookupDriver({ RegisteredDriver, User }, user, access, describe) {
  const key = franchiseKey(user.franchiseNo), toda = findToda(user.toda)?.name ?? null;
  const entry = await RegisteredDriver.findOne({ ...ON_LIST, linkedUserId: user._id }).select(ENTRY_FIELDS).lean()
    ?? (key ? await RegisteredDriver.findOne({ ...ON_LIST, franchiseKey: key }).select(ENTRY_FIELDS).lean() : null);
  const other = entry?.linkedUserId && String(entry.linkedUserId) !== String(user._id)
    ? await User.findOne({ _id: entry.linkedUserId }).select(HOLDER_FIELDS).lean() : null;
  const list = !entry && toda ? await RegisteredDriver.find({ ...ON_LIST, toda }).select(ENTRY_FIELDS).lean() : [];
  return registeredCheck({ user, entry, holder: other ? describe(other) : null, listed: list.length, list, access });
}

// Each driver's status alone (registeredCheck's), for a list of drivers, in
// a few reads: their entries, the accounts those are linked to, and how many
// entries each TODA's list has. Returns a Map of user id -> status.
async function lookupStatuses({ RegisteredDriver, User }, users, access) {
  const ids = users.map((user) => user._id), keys = [...new Set(users.map((user) => franchiseKey(user.franchiseNo)).filter(Boolean))];
  const [entries, sizes] = await Promise.all([
    users.length ? RegisteredDriver.find({ ...ON_LIST, $or: [{ franchiseKey: { $in: keys } }, { linkedUserId: { $in: ids } }] }).select(ENTRY_FIELDS).lean() : [],
    users.length ? RegisteredDriver.aggregate([{ $match: ON_LIST }, { $group: { _id: '$toda', count: { $sum: 1 } } }]) : [],
  ]);
  const byLinked = new Map(entries.filter((entry) => entry.linkedUserId).map((entry) => [String(entry.linkedUserId), entry]));
  const byKey = new Map(entries.map((entry) => [entry.franchiseKey, entry]));
  const holderIds = [...new Set(entries.map((entry) => entry.linkedUserId).filter(Boolean).map(String))];
  const holders = new Set(holderIds.length ? (await User.find({ _id: { $in: holderIds } }).select('_id').lean()).map((holder) => String(holder._id)) : []);
  const listSize = new Map(sizes.map((size) => [size._id, size.count]));
  return new Map(users.map((user) => {
    const id = String(user._id), entry = byLinked.get(id) ?? byKey.get(franchiseKey(user.franchiseNo)) ?? null;
    // The status needs only whether another account holds the entry, not who.
    const holder = entry?.linkedUserId && String(entry.linkedUserId) !== id && holders.has(String(entry.linkedUserId))
      ? { key: String(entry.linkedUserId) } : null;
    const listed = listSize.get(findToda(user.toda)?.name) || 0;
    return [id, registeredCheck({ user, entry, holder, listed, access }).status];
  }));
}

// After an admin approves a driver: the entry for their franchise on their
// TODA's list is linked to their account, unless another account that still
// exists holds it. by: the approving admin ({ id, name }). Returns whether the
// driver's account is linked to an entry now.
async function linkApproved({ RegisteredDriver, User }, user, by, now) {
  const toda = findToda(user.toda)?.name, key = franchiseKey(user.franchiseNo);
  if (!toda || !key) return false;
  const entry = await RegisteredDriver.findOne({ ...ON_LIST, franchiseKey: key, toda }).select('linkedUserId').lean();
  if (!entry) return false;
  if (entry.linkedUserId && String(entry.linkedUserId) === String(user._id)) return true;
  if (entry.linkedUserId && await User.exists({ _id: entry.linkedUserId })) return false;
  // Only while it is still as read, so two admins approving at once cannot both link it.
  const result = await RegisteredDriver.updateOne({ _id: entry._id, linkedUserId: entry.linkedUserId ?? null },
    { $set: { linkedUserId: user._id, linkedAt: new Date(now), linkedBy: by } });
  return result.modifiedCount === 1;
}

// When a driver's account is removed (declined or deleted), its entry is free again.
const unlinkAccount = (RegisteredDriver, userId) => RegisteredDriver.updateMany({ linkedUserId: userId }, { $unset: { linkedUserId: 1, linkedAt: 1, linkedBy: 1 } });

// The fields an import sets; anything else on an entry (who linked it, active)
// is left as it is.
const IMPORTED_FIELDS = ['toda', 'franchiseNo', 'franchiseKey', 'bodyNo', 'plate', 'plateKey', 'driverName', 'driverKey', 'operatorName', 'operatorKey', 'address', 'notes'];

// rows: [{ row (its number in the sheet), toda, franchiseNo, ... }].
// Returns { add, update, same, problems: [{ row, message }] }.
async function planImport(RegisteredDriver, rows) {
  const problems = [], entries = new Map();
  for (const row of rows) {
    const { entry, problems: found } = registeredDriverEntry(row);
    if (!entry) { problems.push({ row: row.row, message: found.join('; ') }); continue; }
    const earlier = entries.get(entry.franchiseKey);
    if (earlier) { problems.push({ row: row.row, message: `franchise ${entry.franchiseNo} is already on row ${earlier.row}` }); continue; }
    entries.set(entry.franchiseKey, { ...entry, row: row.row });
  }
  const existing = new Map((await RegisteredDriver.find({ franchiseKey: { $in: [...entries.keys()] } }).lean())
    .map((doc) => [doc.franchiseKey, doc]));
  const add = [], update = [], same = [];
  for (const entry of entries.values()) {
    const doc = existing.get(entry.franchiseKey);
    if (!doc) add.push(entry);
    else if (IMPORTED_FIELDS.some((field) => (doc[field] ?? '') !== entry[field])) update.push({ ...entry, _id: doc._id, before: doc });
    else same.push(entry);
  }
  return { add, update, same, problems };
}

// Writes a plan; `batch` names this import, `by` is who ran it ({ id?, name }).
async function applyImport(RegisteredDriver, plan, { batch, by }) {
  const pick = (entry) => Object.fromEntries(IMPORTED_FIELDS.map((field) => [field, entry[field]]));
  const operations = [
    ...plan.add.map((entry) => ({ insertOne: { document: { ...pick(entry), importBatch: batch, lastImportBatch: batch, createdBy: by, updatedBy: by } } })),
    ...plan.update.map((entry) => ({ updateOne: { filter: { _id: entry._id }, update: { $set: { ...pick(entry), lastImportBatch: batch, updatedBy: by } } } })),
  ];
  if (!operations.length) return { added: 0, updated: 0 };
  await RegisteredDriver.createIndexes();
  const result = await RegisteredDriver.bulkWrite(operations, { ordered: true });
  return { added: result.insertedCount, updated: result.modifiedCount };
}

// Removes the entries an import added (entries it only updated keep the update).
async function undoImport(RegisteredDriver, batch) {
  const { deletedCount } = await RegisteredDriver.deleteMany({ importBatch: batch });
  return { removed: deletedCount };
}

module.exports = {
  planImport, applyImport, undoImport, IMPORTED_FIELDS,
  registeredCheck, lookupDriver, lookupStatuses, linkApproved, unlinkAccount, HOLDER_FIELDS, MAX_CANDIDATES,
};
