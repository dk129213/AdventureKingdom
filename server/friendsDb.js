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
const { slotsFor, SLOT_CAPACITY, FRIEND_PRICE, OUTFIT_ITEMS, friendsById } = require('./friendsCatalogue');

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
    rejection_reason TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_slot_taken
    ON friend_bookings (booking_date, slot)
    WHERE status IN ('pending','confirmed');

  CREATE INDEX IF NOT EXISTS idx_friend_bookings_date ON friend_bookings (booking_date);
  CREATE INDEX IF NOT EXISTS idx_friend_bookings_created ON friend_bookings (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_friend_bookings_status ON friend_bookings (status);

  -- What the goods price list needs and the catalogue cannot know (NN 101/2026, point III).
  -- An item with no row here is in stock and has no code, brand or barcode entered yet.
  CREATE TABLE IF NOT EXISTS friend_products (
    id TEXT PRIMARY KEY,
    sifra TEXT NOT NULL DEFAULT '',
    marka TEXT NOT NULL DEFAULT '',
    barkod TEXT NOT NULL DEFAULT '',
    available INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Databases made before bookings could be declined with a reason. This table only.
if (!db.prepare('PRAGMA table_info(friend_bookings)').all().some((c) => c.name === 'rejection_reason')) {
  db.exec('ALTER TABLE friend_bookings ADD COLUMN rejection_reason TEXT');
}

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

  // `view`: upcoming (still to come and still on), past, or anything else for every booking.
  list: db.prepare(`
    SELECT * FROM friend_bookings
    WHERE (@status IS NULL OR status = @status)
      AND (@date IS NULL OR booking_date = @date)
      AND (@view IS NOT 'upcoming' OR (booking_date >= @today AND status IN ('pending','confirmed')))
      AND (@view IS NOT 'past' OR booking_date < @today)
    ORDER BY
      CASE WHEN @view IS 'upcoming' THEN booking_date || slot END ASC,
      booking_date DESC, slot DESC
    LIMIT @limit
  `),

  setStatus: db.prepare(`
    UPDATE friend_bookings
    SET status = @status, rejection_reason = @reason, updated_at = datetime('now')
    WHERE id = @id
  `),

  remove: db.prepare('DELETE FROM friend_bookings WHERE id = ?'),

  counts: db.prepare(`
    SELECT
      COALESCE(SUM(status = 'pending' AND booking_date >= @today), 0) AS pending,
      COALESCE(SUM(status = 'confirmed' AND booking_date >= @today), 0) AS confirmed,
      COALESCE(SUM(status IN ('pending','confirmed') AND booking_date = @today), 0) AS today,
      COUNT(*) AS total
    FROM friend_bookings
  `),

  purge: db.prepare("DELETE FROM friend_bookings WHERE booking_date < date('now', '-12 months')"),

  products: db.prepare('SELECT * FROM friend_products'),

  saveProduct: db.prepare(`
    INSERT INTO friend_products (id, sifra, marka, barkod, available)
    VALUES (@id, @sifra, @marka, @barkod, @available)
    ON CONFLICT(id) DO UPDATE SET
      sifra = excluded.sifra, marka = excluded.marka, barkod = excluded.barkod,
      available = excluded.available, updated_at = datetime('now')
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
  return slotsFor(date).map((slot) => {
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

/**
 * Change a booking's status. Returns 'ok', or 'slot_taken' when bringing a declined or
 * cancelled booking back would put two children in the same quarter hour.
 */
function setStatus(id, status, reason = null) {
  try {
    stmts.setStatus.run({ id, status, reason });
    return 'ok';
  } catch (err) {
    if (String(err.code || '').startsWith('SQLITE_CONSTRAINT')) return 'slot_taken';
    throw err;
  }
}

/** Code, brand, barcode and stock for every clothing item, keyed by item id. */
function productDetails() {
  const saved = Object.fromEntries(stmts.products.all().map((r) => [r.id, r]));
  return Object.fromEntries(OUTFIT_ITEMS.map(({ id }) => {
    const r = saved[id];
    return [id, { sifra: r ? r.sifra : '', marka: r ? r.marka : '', barkod: r ? r.barkod : '', available: r ? r.available === 1 : true }];
  }));
}

const saveProducts = db.transaction((rows) => {
  rows.forEach((r) => stmts.saveProduct.run({ ...r, available: r.available ? 1 : 0 }));
});

/** Remove bookings whose date is more than a year ago. This table only. Returns how many. */
const purgeOldBookings = () => stmts.purge.run().changes;

module.exports = { stmts, availability, book, withFriend, setStatus, productDetails, saveProducts, purgeOldBookings };
