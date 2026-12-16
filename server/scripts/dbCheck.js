// --- Database safety check around an update ---
//
//   node server/scripts/dbCheck.js before   takes a verified copy of the live database
//   node server/scripts/dbCheck.js after    compares the live database with that copy, row by row
//
// The live database is only ever opened read-only, and only counts and row numbers are
// printed, never a customer's details.

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), override: true, quiet: true });
const fs = require('fs');
const Database = require('better-sqlite3');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const live = path.join(dataDir, 'adventure.db');
const backupDir = path.join(dataDir, 'backups');
const PREFIX = 'before-update-';

const openReadOnly = (file) => new Database(file, { readonly: true, fileMustExist: true });
const isHealthy = (db) => db.pragma('integrity_check', { simple: true }) === 'ok';
const tablesOf = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").pluck().all();
const countOf = (db, table) => db.prepare(`SELECT COUNT(*) FROM "${table}"`).pluck().get();

function stop(message) {
  console.error(`\nSTOP. ${message}\n`);
  process.exit(1);
}

async function before() {
  const db = openReadOnly(live);
  if (!isHealthy(db)) stop('The live database did not pass its health check. Do not update.');

  fs.mkdirSync(backupDir, { recursive: true });
  const file = path.join(backupDir, `${PREFIX}${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.db`);
  await db.backup(file); // SQLite's own backup: complete even while the site is in use

  const copy = openReadOnly(file);
  if (!isHealthy(copy)) stop('The copy did not pass its health check. Do not update.');
  for (const table of tablesOf(copy)) console.log(`  ${table}: ${countOf(copy, table)}`);
  console.log(`\nOK. Live database: ${live}\n    Safe copy:     ${file}\n`);
}

function after() {
  const newest = fs.existsSync(backupDir) && fs.readdirSync(backupDir).filter((f) => f.startsWith(PREFIX) && f.endsWith('.db')).sort().pop();
  if (!newest) stop('There is no copy to compare with. Run this with "before" first.');
  const old = openReadOnly(path.join(backupDir, newest));
  const db = openReadOnly(live);
  if (!isHealthy(db)) stop('The live database did not pass its health check.');

  const liveTables = tablesOf(db);
  const problems = [];
  for (const table of tablesOf(old)) {
    if (!liveTables.includes(table)) { problems.push(`${table}: the whole table is gone`); continue; }
    const columns = old.prepare(`PRAGMA table_info("${table}")`).all().map((c) => `"${c.name}"`).join(', ');
    const find = db.prepare(`SELECT ${columns} FROM "${table}" WHERE rowid = ?`);
    const missing = [];
    const changed = [];
    for (const { __row, ...was } of old.prepare(`SELECT rowid AS __row, ${columns} FROM "${table}"`).all()) {
      const now = find.get(__row);
      if (!now) missing.push(__row);
      else if (JSON.stringify(now) !== JSON.stringify(was)) changed.push(__row);
    }
    const total = countOf(old, table);
    const added = countOf(db, table) - (total - missing.length);
    console.log(`  ${table}: ${total - missing.length - changed.length} of ${total} rows identical${added ? `, ${added} new` : ''}`);
    if (missing.length) problems.push(`${table}: missing row ${missing.join(', ')}`);
    if (changed.length) problems.push(`${table}: changed row ${changed.join(', ')}`);
  }
  const created = liveTables.filter((t) => !tablesOf(old).includes(t));
  if (created.length) console.log(`  New tables: ${created.join(', ')}`);

  if (problems.length) stop(`These differ from the copy (${newest}):\n  ${problems.join('\n  ')}\nA booking that somebody edited or deleted in the admin since then shows up here too.`);
  console.log(`\nOK. Nothing is missing and nothing has changed since ${newest}.\n`);
}

const run = { before, after }[process.argv[2]];
if (!run) stop('Use: node server/scripts/dbCheck.js before   (or: after)');
Promise.resolve().then(run).catch((err) => stop(err.message));
