// --- Opening days ---
//
// What the owner decides in the admin, under "Opening days":
//   - whether Adventure Friends is on the website at all (off until it is turned on)
//   - the day Adventure Friends opens: no appointment can be booked for an earlier day
//   - the days the whole venue is closed: neither Adventure Friends nor birthdays can be booked
//
// Both live in tables of their own. Bookings that already exist are never changed here.

const { db } = require('./database');
const { zagrebNow } = require('./zagrebTime');
require('./friendsDb'); // creates friend_bookings, which is counted below

db.exec(`
  CREATE TABLE IF NOT EXISTS closed_days (
    date TEXT PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Used until the owner picks a day in the admin.
const DEFAULT_OPENS_ON = '2026-12-18';
const OPENS_ON_KEY = 'friends_opens_on';
const VISIBLE_KEY = 'friends_visible';

const stmts = {
  setting: db.prepare('SELECT value FROM site_settings WHERE key = ?'),
  saveSetting: db.prepare(`
    INSERT INTO site_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `),
  isClosed: db.prepare('SELECT 1 FROM closed_days WHERE date = ?'),
  close: db.prepare('INSERT OR IGNORE INTO closed_days (date) VALUES (?)'),
  open: db.prepare('DELETE FROM closed_days WHERE date = ?'),
  closedFrom: db.prepare('SELECT date FROM closed_days WHERE date >= ? ORDER BY date'),
  friendsBooked: db.prepare(`
    SELECT booking_date AS date, COUNT(*) AS n FROM friend_bookings
    WHERE booking_date >= ? AND status IN ('pending','confirmed') GROUP BY booking_date
  `),
  birthdaysBooked: db.prepare(`
    SELECT party_date AS date, COUNT(*) AS n FROM reservations
    WHERE party_date >= ? AND status IN ('pending','confirmed') GROUP BY party_date
  `),
};

/** True for a real calendar day written YYYY-MM-DD; 2026-02-31 is not one. */
function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const opensOn = () => (stmts.setting.get(OPENS_ON_KEY) || { value: DEFAULT_OPENS_ON }).value;
const setOpensOn = (date) => stmts.saveSetting.run(OPENS_ON_KEY, date);

// While this is off there is no page, no booking, no links and no prices, anywhere public.
const friendsVisible = () => (stmts.setting.get(VISIBLE_KEY) || {}).value === 'yes';
const setFriendsVisible = (on) => stmts.saveSetting.run(VISIBLE_KEY, on ? 'yes' : 'no');

/** A page or sitemap without the parts between friends:start and friends:end, while it is off. */
function withoutHiddenParts(text) {
  return friendsVisible() ? text : text.replace(/[ \t]*<!-- friends:start -->[\s\S]*?<!-- friends:end -->\r?\n?/g, '');
}

const isClosed = (date) => Boolean(stmts.isClosed.get(date));
const setClosed = (date, closed) => (closed ? stmts.close : stmts.open).run(date);

/** Why Adventure Friends cannot be booked on a day: 'not_open_yet', 'closed', or null when it can. */
function friendsShut(date) {
  if (date < opensOn()) return 'not_open_yet';
  return isClosed(date) ? 'closed' : null;
}

/** Everything the admin calendar shows, from today on. */
function overview() {
  const today = zagrebNow().date;
  const booked = {};
  const add = (rows, kind) => rows.forEach(({ date, n }) => {
    booked[date] = { friends: 0, birthdays: 0, ...booked[date], [kind]: n };
  });
  add(stmts.friendsBooked.all(today), 'friends');
  add(stmts.birthdaysBooked.all(today), 'birthdays');
  return { today, visible: friendsVisible(), opensOn: opensOn(), closed: stmts.closedFrom.all(today).map((r) => r.date), booked };
}

module.exports = { friendsVisible, setFriendsVisible, withoutHiddenParts, isDate, opensOn, setOpensOn, isClosed, setClosed, friendsShut, overview };
