#!/usr/bin/env node
// Loads a list of TODA registered drivers into the database collection
// registered_toda_drivers_list (utils/registeredDrivers.js), where admins
// look a driver up before approving them.
//
//   node scripts/import-registered-drivers.js <list.csv>           shows what would change; writes nothing
//   node scripts/import-registered-drivers.js <list.csv> --apply   writes it
//   node scripts/import-registered-drivers.js --undo <batch>       removes the entries that import added
//
// The list is a CSV with a header row naming its columns: TODA, Franchise No.,
// Body No., Plate No., Driver, Operator, Address, Notes (in any order; other
// columns, like "No.", are ignored). From Excel: File > Save As > CSV UTF-8.
// Rows are matched by franchise number, so loading the same list again
// changes nothing, and a fuller list later adds the rest.
//
// It writes to the database the backend uses (MONGO_URL from the environment
// or .env.backend; default the local one) and names it before anything else.
// Keep the list itself out of the repository: it holds real people's details.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const mongoose = createRequire(path.join(__dirname, '../indang-trike-backend/package.json'))('mongoose');
const { createModels } = require('../indang-trike-backend/models');
const { planImport, applyImport, undoImport } = require('../indang-trike-backend/registeredDrivers');
const { parseCsv, decodeCsv } = require('../utils/csv');

// A header cell's column, by its first word(s).
const COLUMNS = [
  [/^toda/, 'toda'], [/^franchis/, 'franchiseNo'], [/^body/, 'bodyNo'], [/^plate/, 'plate'],
  [/^driver/, 'driverName'], [/^operat|^opere/, 'operatorName'], [/^address/, 'address'], [/^notes?/, 'notes'],
];

// The CSV's rows as { row, toda, franchiseNo, ... }, row being its line in the sheet.
function readList(text) {
  const [header = [], ...lines] = parseCsv(text);
  const columns = header.map((name) => COLUMNS.find(([pattern]) => pattern.test(name.trim().toLowerCase()))?.[1] ?? null);
  const missing = ['toda', 'franchiseNo', 'driverName'].filter((column) => !columns.includes(column));
  if (missing.length) throw new Error(`the header row has no ${missing.join(', ')} column (found: ${header.join(' | ')})`);
  return lines.map((fields, index) => ({
    row: index + 2,
    ...Object.fromEntries(columns.map((column, at) => [column, fields[at] ?? '']).filter(([column]) => column)),
  }));
}

// Where MONGO_URL points, without its user name or password.
function describe(uri) {
  try {
    const url = new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:'));
    return `${url.hostname}/${url.pathname.slice(1) || '(default database)'}`;
  } catch { return '(unreadable MONGO_URL)'; }
}

async function main() {
  const args = process.argv.slice(2);
  const undo = args.includes('--undo') ? args[args.indexOf('--undo') + 1] : null;
  const apply = args.includes('--apply'), file = args.find((arg) => !arg.startsWith('--') && arg !== undo);
  if (!undo && !file) throw new Error('give the list: node scripts/import-registered-drivers.js <list.csv> [--apply]');
  if (file && /\.xlsx?$/i.test(file)) throw new Error('save the sheet as CSV first (Excel: File > Save As > CSV UTF-8)');

  try { process.loadEnvFile(path.join(__dirname, '../.env.backend')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const uri = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/indang_trike_db';
  console.log(`Database: ${describe(uri)}`);
  // No index building: the server builds them when it starts, and a script
  // run before an update is deployed must not build the update's indexes.
  const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 8000, autoIndex: false }).asPromise();
  try {
    const { RegisteredDriver } = createModels(connection);
    if (undo) {
      const { removed } = await undoImport(RegisteredDriver, undo);
      console.log(`Removed ${removed} entr${removed === 1 ? 'y' : 'ies'} added by ${undo}.`);
      return;
    }
    const rows = readList(decodeCsv(fs.readFileSync(file)));
    const plan = await planImport(RegisteredDriver, rows);
    console.log(`${path.basename(file)}: ${rows.length} rows -> ${plan.add.length} new, ${plan.update.length} changed, ${plan.same.length} already there, ${plan.problems.length} with problems`);
    for (const { row, message } of plan.problems) console.log(`  row ${row}: ${message}`);
    for (const entry of plan.update) {
      const changed = Object.keys(entry.before).filter((field) => field in entry && field !== '_id' && field !== 'row' && (entry.before[field] ?? '') !== entry[field]);
      console.log(`  changes franchise ${entry.franchiseNo} (${entry.toda}): ${changed.join(', ')}`);
    }
    const byToda = {};
    for (const entry of [...plan.add, ...plan.update, ...plan.same]) byToda[entry.toda] = (byToda[entry.toda] || 0) + 1;
    console.log(`  per TODA: ${Object.entries(byToda).map(([toda, count]) => `${toda} ${count}`).join(', ')}`);
    if (!apply) { console.log('Nothing written. Run again with --apply to write it.'); return; }
    if (plan.problems.length) throw new Error('fix the rows with problems first; nothing was written');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const batch = `import-${stamp}`;
    const { added, updated } = await applyImport(RegisteredDriver, plan, { batch, by: { name: `Import of ${path.basename(file)}` } });
    console.log(`Wrote ${added} new and ${updated} changed entries as ${batch}.`);
    console.log(`To undo what it added: node scripts/import-registered-drivers.js --undo ${batch}`);
  } finally {
    await connection.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`import-registered-drivers: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { readList, describe };
