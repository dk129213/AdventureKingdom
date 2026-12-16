// --- Adventure Friends: API ---
//
// Public: the catalogue, a day's availability, and making a booking.
// Staff/admin: listing appointments and changing their status.
//
// The booking endpoint never trusts the price from the client; it always comes from the
// catalogue. The slot is decided by the database's unique index rather than by checking
// and then writing, so two parents cannot take the same quarter hour.

const express = require('express');
const fs = require('fs');
const path = require('path');
const rateLimit = require('express-rate-limit');
const { requireAuth, requireRole, requireStaff } = require('../middleware/auth');
const {
  FRIENDS, OUTFIT_TIERS, OUTFIT_ITEMS, EXPERIENCE, FRIEND_PRICE, FRIEND_ANCHOR, ANCHOR_DATE, WEEKDAY_SLOTS, slotsFor, SLOT_MINUTES, friendsById,
} = require('../friendsCatalogue');
const { stmts, availability, book, withFriend, setStatus, productDetails, saveProducts } = require('../friendsDb');
const { publishIfChanged } = require('../cjenik');
const { zagrebNow } = require('../zagrebTime');
const { friendsVisible, opensOn, friendsShut } = require('../openingDays');
const { notifyFriendOwner, notifyFriendCustomer, notifyFriendStatus } = require('../friendsEmail');

const router = express.Router();

// One booking per quarter hour per address; a family booking for two children in one
// sitting is normal, a script hammering the form is not.
const bookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 4,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Previše zahtjeva. Pokušajte ponovno za 15 minuta. / Too many requests, please try again in 15 minutes.' },
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ['pending', 'confirmed', 'rejected', 'cancelled'];

// The host serves images with a long cache, and these are injected by script rather than
// written into the HTML, so they miss the page-level asset stamping. Carrying the file's
// modification time means replacing a photo takes effect at once instead of in a month.
const PHOTO_DIR = path.join(__dirname, '..', '..', 'public', 'images', 'friends');
const photoStamps = new Map();

function stampedPhoto(file) {
  try {
    const { mtimeMs } = fs.statSync(path.join(PHOTO_DIR, file));
    const hit = photoStamps.get(file);
    if (!hit || hit.mtimeMs !== mtimeMs) {
      photoStamps.set(file, { mtimeMs, tag: Math.floor(mtimeMs).toString(36) });
    }
    return file + '?v=' + photoStamps.get(file).tag;
  } catch {
    return file;
  }
}

function clean(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen).replace(/[<>]/g, '');
}
function cleanPhone(value) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, 30).replace(/[^\d+\s\-()]/g, '');
}
function cleanEmail(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase().slice(0, 100);
}

/** EAN-8, UPC-A or EAN-13, including the check digit, so a mistyped barcode is never published. */
function validBarcode(code) {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false;
  const digits = [...code].map(Number).reverse();
  const sum = digits.slice(1).reduce((t, d, i) => t + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[0];
}

/** today..+6 months, matching the birthday form's window. */
function dateProblem(date) {
  if (!DATE_RE.test(date)) return 'Valid date required (YYYY-MM-DD).';
  const wanted = new Date(date + 'T00:00:00');
  if (Number.isNaN(wanted.getTime())) return 'Valid date required (YYYY-MM-DD).';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (wanted < today) return 'Cannot book a date in the past.';
  const limit = new Date(today);
  limit.setMonth(limit.getMonth() + 6);
  if (wanted > limit) return 'Cannot book more than 6 months in advance.';
  return null;
}

/** True once an appointment's start time has gone by, on the Kingdom's clock rather than the server's. */
function slotHasPassed(date, slot) {
  const now = zagrebNow();
  return `${date} ${slot}` <= `${now.date} ${now.time}`;
}

/** A day's times, with everything that cannot be booked any more marked as gone. */
function freeTimes(date) {
  const shut = friendsShut(date);
  if (shut) return { shut, slots: [] };
  return { shut: null, slots: availability(date).map((s) => (slotHasPassed(date, s.slot) ? { ...s, available: false } : s)) };
}

/** The first day with a free time, or today when the whole six months are full or closed. */
function firstFreeDay() {
  const { date: today } = zagrebNow();
  const day = new Date(`${today > opensOn() ? today : opensOn()}T00:00:00Z`);
  for (let i = 0; i < 190; i++, day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    if (dateProblem(date)) break;
    if (freeTimes(date).slots.some((s) => s.available)) return date;
  }
  return today;
}

// --- PUBLIC, but only while the owner has Adventure Friends on the website ---
router.use(['/catalogue', '/availability', '/book'], (req, res, next) => {
  if (friendsVisible()) return next();
  res.status(404).json({ error: 'Adventure Friends trenutno nije u ponudi. / Adventure Friends is not available at the moment.' });
});

// --- PUBLIC: what we offer ---
router.get('/catalogue', (req, res) => {
  const details = productDetails();
  res.json({
    success: true,
    price: FRIEND_PRICE,
    anchor: FRIEND_ANCHOR,
    anchorDate: ANCHOR_DATE,
    slotMinutes: SLOT_MINUTES,
    opensOn: opensOn() > zagrebNow().date ? opensOn() : null, // null once we are open
    slots: WEEKDAY_SLOTS, // greyed-out placeholders until a day is chosen
    experience: EXPERIENCE,
    friends: FRIENDS.map((f) => ({ id: f.id, nameHr: f.nameHr, nameEn: f.nameEn, photo: stampedPhoto(f.photo) })),
    outfits: OUTFIT_TIERS.map((t) => ({
      ...t,
      items: t.items.map((i) => ({ ...i, available: details[i.id].available })),
    })),
  });
});

// --- PUBLIC: which quarter hours are left on a day (date=first: on the first day with one free) ---
router.get('/availability', (req, res) => {
  const date = req.query.date === 'first' ? firstFreeDay() : String(req.query.date || '');
  const problem = dateProblem(date);
  if (problem) return res.status(400).json({ error: problem });
  res.json({
    success: true,
    date,
    ...freeTimes(date),
  });
});

// --- PUBLIC: make a booking ---
router.post('/book', bookLimiter, (req, res) => {
  try {
    const { friend_id, date, slot, parent_name, parent_phone, parent_email, child_name, child_age, notes } = req.body || {};

    const errors = [];
    if (!friendsById[friend_id]) errors.push('Please choose an Adventure Friend.');

    const dateIssue = dateProblem(String(date || ''));
    if (dateIssue) errors.push(dateIssue);
    else if (friendsShut(date) === 'not_open_yet') errors.push('Taj dan još nismo otvoreni. Odaberite kasniji datum. / We are not open yet on that day. Please choose a later date.');
    else if (friendsShut(date)) errors.push('Taj dan smo zatvoreni. Odaberite drugi datum. / We are closed on that day. Please choose another date.');
    else if (!slotsFor(date).includes(String(slot || ''))) errors.push('Odaberite termin koji nudimo taj dan. / Please choose a time we offer on that day.');
    else if (slotHasPassed(date, slot)) errors.push('Taj je termin već prošao. / That time has already passed.');

    const name = clean(parent_name, 100);
    const phone = cleanPhone(parent_phone);
    const email = cleanEmail(parent_email);
    const child = clean(child_name, 100);
    const age = child_age === '' || child_age === null || child_age === undefined ? null : parseInt(child_age, 10);

    if (name.length < 2) errors.push('Parent name is required.');
    if (phone.length < 6) errors.push('A valid phone number is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('A valid e-mail address is required.');
    if (child.length < 1) errors.push("The child's name is required.");
    if (age !== null && (Number.isNaN(age) || age < 1 || age > 16)) errors.push('Child age must be between 1 and 16.');

    if (errors.length) return res.status(400).json({ error: errors.join(' ') });

    const result = book({
      friend_id,
      booking_date: date,
      slot,
      parent_name: name,
      parent_phone: phone,
      parent_email: email,
      child_name: child,
      child_age: age,
      notes: notes ? clean(notes, 500) : null,
    });

    if (!result.ok) {
      return res.status(409).json({
        error: 'Taj je termin upravo rezerviran. Odaberite drugi. / That time has just been taken — please pick another.',
        reason: result.reason,
      });
    }

    const saved = withFriend(stmts.byId.get(result.id));
    res.status(201).json({ success: true, id: result.id, booking: saved });

    // E-mails must never hold up the response, or break the booking if they fail.
    notifyFriendOwner(saved).catch(() => {});
    notifyFriendCustomer(saved).catch(() => {});
  } catch (err) {
    console.error('Adventure Friends booking error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// --- STAFF: see the appointments ---
const staff = [requireAuth, requireStaff];

router.get('/admin/bookings', staff, (req, res) => {
  try {
    const today = zagrebNow().date;
    const { status, date, view } = req.query;
    let rows = stmts.list.all({
      status: STATUSES.includes(status) ? status : null,
      date: DATE_RE.test(String(date || '')) ? date : null,
      view: ['upcoming', 'past'].includes(view) ? view : null,
      today,
      limit: 1000,
    });
    // Searched here rather than in SQL: SQLite only lower-cases A-Z, so "šime" would miss "Šime".
    const search = String(req.query.search || '').trim().toLowerCase();
    if (search) {
      rows = rows.filter((r) => [r.parent_name, r.parent_email, r.parent_phone, r.child_name, `#${r.id}`]
        .some((v) => String(v).toLowerCase().includes(search)));
    }
    res.json({ success: true, data: rows.map(withFriend), counts: stmts.counts.get({ today }) });
  } catch (err) {
    console.error('Adventure Friends list error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.get('/admin/day', staff, (req, res) => {
  const date = String(req.query.date || '');
  const problem = DATE_RE.test(date) ? null : 'Valid date required (YYYY-MM-DD).';
  if (problem) return res.status(400).json({ error: problem });
  const booked = Object.fromEntries(
    stmts.list.all({ status: null, date, view: null, today: '', limit: 500 })
      .filter((b) => b.status === 'pending' || b.status === 'confirmed')
      .map((b) => [b.slot, withFriend(b)])
  );
  // A booking made before the hours changed still has to show, so its time is added to the day.
  const slots = [...new Set([...slotsFor(date), ...Object.keys(booked)])].sort();
  res.json({ success: true, date, shut: friendsShut(date), slots: slots.map((slot) => ({ slot, booking: booked[slot] || null })) });
});

router.post('/admin/:id/status', staff, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { status, reason } = req.body || {};
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid ID.' });
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status.' });

    const before = stmts.byId.get(id);
    if (!before) return res.status(404).json({ error: 'Booking not found.' });

    const cleanReason = status === 'rejected' ? clean(reason, 500) || null : null;
    // A second click on Confirm must not send the family a second e-mail.
    if (before.status === status) return res.json({ success: true, data: withFriend(before), emailed: false });

    if (setStatus(id, status, cleanReason) === 'slot_taken') {
      return res.status(409).json({ error: 'Another booking has that time now. Cancel it first, or ask the family to pick another time.' });
    }

    const saved = withFriend(stmts.byId.get(id));
    // As with birthdays: the customer hears about a confirmation or a rejection. Not when the
    // time has already gone, though: tidying up old entries must not mail anybody.
    const emailed = ['confirmed', 'rejected'].includes(status) && !slotHasPassed(saved.booking_date, saved.slot);
    res.json({ success: true, data: saved, emailed });
    if (emailed) notifyFriendStatus(saved).catch(() => {});
  } catch (err) {
    console.error('Adventure Friends status error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// --- ADMIN: code, brand, barcode and stock of the clothing (goods price list, point III) ---
const admin = [requireAuth, requireRole('admin')];

router.get('/admin/products', admin, (req, res) => {
  const details = productDetails();
  res.json({
    success: true,
    data: OUTFIT_ITEMS.map((i) => ({ id: i.id, nameHr: i.nameHr, nameEn: i.nameEn, price: i.price, ...details[i.id] })),
  });
});

router.put('/admin/products', admin, (req, res) => {
  try {
    const rows = (req.body || {}).products;
    if (!Array.isArray(rows) || !rows.length || rows.length > OUTFIT_ITEMS.length) {
      return res.status(400).json({ error: 'Nothing to save.' });
    }
    const known = Object.fromEntries(OUTFIT_ITEMS.map((i) => [i.id, i]));
    const cleaned = [];
    for (const r of rows) {
      const item = known[(r || {}).id];
      if (!item) return res.status(400).json({ error: 'Unknown item.' });
      const barkod = clean(r.barkod, 20).replace(/[\s-]/g, '');
      if (barkod && !validBarcode(barkod)) {
        return res.status(400).json({ error: `${item.nameEn}: that barcode is not valid. Check the digits under the bars.`, id: item.id });
      }
      // A leading = + - or @ would be run as a formula when the file is opened in Excel.
      const text = (v, max) => clean(v, max).replace(/^[=+\-@\s]+/, '');
      cleaned.push({ id: item.id, sifra: text(r.sifra, 40), marka: text(r.marka, 60), barkod, available: r.available !== false });
    }
    saveProducts(cleaned);
    // Nothing is published while Adventure Friends is off; the details are saved all the same.
    const version = friendsVisible() ? publishIfChanged('proizvodi') : null;
    res.json({ success: true, file: version && version.file });
  } catch (err) {
    console.error('Adventure Friends products error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// --- ADMIN: permanent delete ---
router.delete('/admin/:id', [requireAuth, requireRole('admin')], (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid ID.' });
  if (!stmts.byId.get(id)) return res.status(404).json({ error: 'Booking not found.' });
  stmts.remove.run(id);
  res.json({ success: true });
});

module.exports = router;
