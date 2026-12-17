// --- Objava cjenika / Machine-readable price list publishing ---
//
// Implements Odluka o objavi cjenika proizvoda i usluga kao mjera izravne kontrole cijena
// (NN 101/2026, amended by NN 110/2026 — in force 17 November 2026):
//
//   II.  .csv or .xml, suitable for automatic processing. A service provider updates on
//        every change, by 08:00 on the day the change is published. Published price lists
//        stay available for 30 days from publication / from each change.
//   IV.  For each service: naziv usluge; maloprodajna cijena + whether it was applied
//        during a special form of sale, with that sale's name; sidrena cijena.
//   VI.  The file name includes the outlet type, the outlet address, the outlet label,
//        the storage number and a timestamp with the date and time the file was sent.
//   VII. Automated collection in real time must be possible.
//
// Everything is sold as a service, so there is one file. A new version is written only when the
// content actually changes, so restarts and redeploys do not spam the archive with identical files.

const fs = require('fs');
const path = require('path');
const { OUTLET, SERVICES } = require('./priceList');
const { zagrebNow } = require('./zagrebTime');
const { friendsVisible } = require('./openingDays');

const DIR = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'cjenik');
if (!fs.existsSync(DIR)) fs.mkdirSync(DIR, { recursive: true });

const RETENTION_DAYS = 30;
const SEP = ';'; // Croatian convention: semicolon separator, decimal comma
const BOM = '﻿'; // so the file opens correctly in Excel for an inspector

const HEADER = [
  'naziv_usluge',
  'maloprodajna_cijena',
  'posebni_oblik_prodaje',
  'naziv_posebnog_oblika_prodaje',
  'sidrena_cijena',
];

/** ASCII slug — file names must survive any filesystem and any inspector's tooling. */
function slug(text) {
  const map = { š: 's', Š: 's', đ: 'd', Đ: 'd', č: 'c', Č: 'c', ć: 'c', Ć: 'c', ž: 'z', Ž: 'z' };
  return String(text)
    .replace(/[šŠđĐčČćĆžŽ]/g, (c) => map[c])
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 1234.5 -> "1234,50" */
function money(value) {
  return Number(value).toFixed(2).replace('.', ',');
}

/** A CSV field: quote it only when it has to be quoted. */
function field(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** The services on offer now: without Adventure Friends while the owner has it turned off. */
const currentServices = () => SERVICES.filter((s) => !s.friends || friendsVisible());

/** The price list as CSV text, exactly the columns point IV requires. */
function buildCsv() {
  const rows = [HEADER.join(SEP)];
  for (const s of currentServices()) {
    rows.push([
      field(s.naziv),
      field(money(s.cijena)),
      field(s.posebniOblik ? 'DA' : 'NE'),
      field(s.posebniOblik || ''),
      // Empty when the service did not exist on 10.9.2026 and so had no price that day.
      field(s.sidrena === null || s.sidrena === undefined ? '' : money(s.sidrena)),
    ].join(SEP));
  }
  return BOM + rows.join('\r\n') + '\r\n';
}

/** `ostalo_<adresa>_<oznaka>_<brojPohrane>_<YYYYMMDD-HHmm>.csv` (point VI). */
function fileNameFor(brojPohrane, when = new Date()) {
  const now = zagrebNow(when);
  const stamp = `${now.date.replace(/-/g, '')}-${now.time.replace(':', '')}`;
  return [outletPrefix(), brojPohrane, stamp].join('_') + '.csv';
}

// A goods list was published for part of 16.12.2026, with "proizvodi" in its name. Such a file can
// still be opened and is listed in the archive, but no new one is ever written.
const FILE_RE = /^([a-z0-9-]+_[a-z0-9-]+_[a-z0-9-]+)(?:_(proizvodi))?_(\d+)_(\d{8}-\d{4})\.csv$/;

/** The part of a published file name that identifies the outlet (point VI). */
function outletPrefix() {
  return [slug(OUTLET.oblik), slug(OUTLET.adresa), slug(OUTLET.oznaka)].join('_');
}

/** Every published version, newest first. `tag` is 'proizvodi' for the old goods files. */
function listVersions(tag = null) {
  return fs.readdirSync(DIR)
    .map((f) => ({ file: f, m: f.match(FILE_RE) }))
    .filter(({ m }) => m && (m[2] || null) === tag)
    .map(({ file, m }) => ({
      file, prefix: m[1], brojPohrane: parseInt(m[3], 10), stamp: m[4], mtime: fs.statSync(path.join(DIR, file)).mtimeMs,
    }))
    .sort((a, b) => b.brojPohrane - a.brojPohrane);
}

function readVersion(file) {
  if (!FILE_RE.test(file)) return null; // nothing but our own files, ever
  const full = path.join(DIR, file);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, 'utf8');
}

/** Drop versions older than the 30 days point II requires them to stay available for. */
function prune() {
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const versions = listVersions();
  // Newest first, so versions[i - 1] is the one that replaced versions[i]. The 30 days run from
  // that moment: a list that stood for two months must not vanish the day a price changes.
  for (let i = 1; i < versions.length; i++) { // from 1: never delete the current one
    if (versions[i - 1].mtime < cutoff) {
      try { fs.unlinkSync(path.join(DIR, versions[i].file)); } catch { /* already gone */ }
    }
  }
}

/**
 * Publish the price list if it differs from its newest published version.
 * Returns the current version either way.
 */
function publishIfChanged() {
  const csv = buildCsv();
  const newest = listVersions()[0];

  // The outlet type, address and label live in the file NAME, not in the contents, so a
  // change to any of them has to publish a new file even when no price moved. Comparing
  // contents alone would leave the old name standing as the current price list.
  const upToDate = newest
    && newest.prefix === outletPrefix()
    && readVersion(newest.file) === csv;

  if (upToDate) {
    prune();
    return newest;
  }

  const brojPohrane = newest ? newest.brojPohrane + 1 : 1;
  const file = fileNameFor(brojPohrane);
  fs.writeFileSync(path.join(DIR, file), csv, 'utf8');
  console.log(`Cjenik: published ${file} (${currentServices().length} services).`);
  prune();
  return listVersions()[0];
}

module.exports = {
  currentServices,
  DIR, RETENTION_DAYS, OUTLET,
  buildCsv, fileNameFor, outletPrefix, listVersions, readVersion, publishIfChanged, money, slug,
};
