// --- Adventure Friends: storage ---
//
// Appointments live in their own table. The reservations table is never touched, and
// dropping friend_bookings returns the database to exactly its previous state.
//
// Double booking is prevented by the database itself, not by checking first and writing
// after: a partial unique index on (date, slot) covers only the bookings that still hold
// the slot, so a cancelled appointment frees its time again while two parents tapping
// 16:30 at the same instant cannot both succeed.

const { db } = require('./database');
const { SLOTS, SLOT_CAPACITY, FRIEND_PRICE, friendsById } = require('./friendsCatalogue');

db.exec(`
  CREATE TABLE IF NOT EXISTS friend_bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    friend_id TEXT NOT NULL,
    booking_date TEXT NOT NULL,
    slot TEXT NOT NULL,
    parent_name TEXT NOT NULL,
    parent_phone TEXT NOT NULL,
    parent_email TEXT NOT NULL,
    child_name TEXT NOT NULL,
    child_age INTEGER,
    notes TEXT,
    price REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending','confirmed','rejected','cancelled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_slot_taken
    ON friend_bookings (booking_date, slot)
    WHERE status IN ('pending','confirmed');

  CREATE INDEX IF NOT EXISTS idx_friend_bookings_date ON friend_bookings (booking_date);
  CREATE INDEX IF NOT EXISTS idx_friend_bookings_created ON friend_bookings (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_friend_bookings_status ON friend_bookings (status);
`);

const stmts = {
  insert: db.prepare(`
    INSERT INTO friend_bookings
      (friend_id, booking_date, slot, parent_name, parent_phone, parent_email,
       child_name, child_age, notes, price)
    VALUES
      (@friend_id, @booking_date, @slot, @parent_name, @parent_phone, @parent_email,
       @child_name, @child_age, @notes, @price)
  `),

  takenOn: db.prepare(`
    SELECT slot FROM friend_bookings
    WHERE booking_date = ? AND status IN ('pending','confirmed')
  `),

  byId: db.prepare('SELECT * FROM friend_bookings WHERE id = ?'),

  list: db.prepare(`
    SELECT * FROM friend_bookings
    WHERE (@status IS NULL OR status = @status)
      AND (@date IS NULL OR booking_date = @date)
    ORDER BY booking_date DESC, slot DESC
    LIMIT @limit
  `),

  upcoming: db.prepare(`
    SELECT * FROM friend_bookings
    WHERE booking_date >= date('now','localtime') AND status IN ('pending','confirmed')
    ORDER BY booking_date, slot
  `),

  setStatus: db.prepare(`
    UPDATE friend_bookings
    SET status = @status, updated_at = datetime('now')
    WHERE id = @id
  `),

  remove: db.prepare('DELETE FROM friend_bookings WHERE id = ?'),

  counts: db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM friend_bookings WHERE status = 'pending') AS pending,
      (SELECT COUNT(*) FROM friend_bookings WHERE status = 'confirmed') AS confirmed,
      (SELECT COUNT(*) FROM friend_bookings
        WHERE booking_date = date('now','localtime') AND status IN ('pending','confirmed')) AS today,
      (SELECT COUNT(*) FROM friend_bookings) AS total
  `),
};

/**
 * Which of the day's slots are still free, and which are gone.
 * One child builds at a time, so a slot with a booking on it is simply gone; SLOT_CAPACITY
 * is here so that raising it later is a one-line change in the catalogue.
 */
function availability(date) {
  const used = new Map();
  for (const row of stmts.takenOn.all(date)) {
    used.set(row.slot, (used.get(row.slot) || 0) + 1);
  }
  return SLOTS.map((slot) => {
    const count = used.get(slot) || 0;
    return { slot, available: count < SLOT_CAPACITY, taken: count >= SLOT_CAPACITY };
  });
}

/**
 * Write the booking. Returns { ok: true, id } or { ok: false, reason: 'slot_taken' }.
 * The unique index is what decides, so the answer is correct even under a race.
 */
function book(data) {
  try {
    const result = stmts.insert.run({ ...data, price: FRIEND_PRICE });
    return { ok: true, id: Number(result.lastInsertRowid) };
  } catch (err) {
    if (String(err.code || '').startsWith('SQLITE_CONSTRAINT')) {
      return { ok: false, reason: 'slot_taken' };
    }
    throw err;
  }
}

/** A booking with its friend's display names resolved from the catalogue. */
function withFriend(row) {
  if (!row) return null;
  const f = friendsById[row.friend_id];
  return {
    ...row,
    friendNameHr: f ? f.nameHr : row.friend_id,
    friendNameEn: f ? f.nameEn : row.friend_id,
    friendPhoto: f ? f.photo : null,
  };
}

module.exports = { stmts, availability, book, withFriend };
