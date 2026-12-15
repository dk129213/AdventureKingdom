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
  FRIENDS, OUTFIT_TIERS, EXPERIENCE, FRIEND_PRICE, SLOTS, SLOT_MINUTES, friendsById,
} = require('../friendsCatalogue');
const { stmts, availability, book, withFriend } = require('../friendsDb');
const { notifyFriendOwner, notifyFriendCustomer } = require('../friendsEmail');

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

// --- PUBLIC: what we offer ---
router.get('/catalogue', (req, res) => {
  res.json({
    success: true,
    price: FRIEND_PRICE,
    slotMinutes: SLOT_MINUTES,
    slots: SLOTS,
    experience: EXPERIENCE,
    friends: FRIENDS.map((f) => ({ id: f.id, nameHr: f.nameHr, nameEn: f.nameEn, photo: stampedPhoto(f.photo) })),
    outfits: OUTFIT_TIERS,
  });
});

// --- PUBLIC: which quarter hours are left on a day ---
router.get('/availability', (req, res) => {
  const date = String(req.query.date || '');
  const problem = dateProblem(date);
  if (problem) return res.status(400).json({ error: problem });
  res.json({ success: true, date, slots: availability(date) });
});

// --- PUBLIC: make a booking ---
router.post('/book', bookLimiter, (req, res) => {
  try {
    const { friend_id, date, slot, parent_name, parent_phone, parent_email, child_name, child_age, notes } = req.body || {};

    const errors = [];
    if (!friendsById[friend_id]) errors.push('Please choose an Adventure Friend.');

    const dateIssue = dateProblem(String(date || ''));
    if (dateIssue) errors.push(dateIssue);
    if (!SLOTS.includes(String(slot || ''))) errors.push('Please choose a valid appointment time.');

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
    const rows = stmts.list.all({
      status: req.query.status || null,
      date: DATE_RE.test(String(req.query.date || '')) ? req.query.date : null,
      limit: Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 200)),
    });
    res.json({ success: true, data: rows.map(withFriend), counts: stmts.counts.get() });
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
    stmts.list.all({ status: null, date, limit: 500 })
      .filter((b) => b.status === 'pending' || b.status === 'confirmed')
      .map((b) => [b.slot, withFriend(b)])
  );
  res.json({ success: true, date, slots: SLOTS.map((slot) => ({ slot, booking: booked[slot] || null })) });
});

router.post('/admin/:id/status', staff, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const status = String((req.body || {}).status || '');
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid ID.' });
  if (!['pending', 'confirmed', 'rejected', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }
  if (!stmts.byId.get(id)) return res.status(404).json({ error: 'Booking not found.' });
  stmts.setStatus.run({ id, status });
  res.json({ success: true, data: withFriend(stmts.byId.get(id)) });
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
