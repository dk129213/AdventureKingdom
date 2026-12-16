const express = require('express');
const { db, stmts, calculateTotal } = require('../database');
const { requireAuth, requireStaff, requireRole } = require('../middleware/auth');
const { reservationLimiter } = require('../middleware/rateLimiter');
const { notifyOwner, notifyCustomer, notifyStatusChange } = require('../email');
const { isClosed } = require('../openingDays');

const router = express.Router();

const VALID_SLOTS = ['morning', 'afternoon', 'late-afternoon', 'evening'];
const VALID_THEMES = ['forest', 'royal', 'both'];
const VALID_PACKAGES = ['lion', 'royal'];

// --- Input sanitization (SQL injection prevention layer on top of parameterized queries) ---
function sanitizeString(str, maxLen = 200) {
  if (typeof str !== 'string') return '';
  return str
    .trim()
    .slice(0, maxLen)
    .replace(/[<>]/g, ''); // strip HTML angle brackets
}

function sanitizePhone(str) {
  if (typeof str !== 'string') return '';
  // Only allow digits, +, spaces, dashes, parens
  return str.trim().slice(0, 30).replace(/[^\d+\s\-()]/g, '');
}

function sanitizeEmail(str) {
  if (typeof str !== 'string') return '';
  return str.trim().toLowerCase().slice(0, 100);
}

// --- PUBLIC: Submit reservation (with transaction for race condition safety) ---
const { normalizeAddons, reviseAddons, saveAddons, replaceAddons, getAddons, ADDONS } = require('../addons');

const insertReservationTx = db.transaction((data) => {
  // Check availability inside the transaction — eliminates race condition
  const existing = stmts.getBookedSlots.all(data.party_date);
  const sameSlot = existing.filter(r => r.time_slot === data.time_slot);

  let isBooked = false;

  if (data.theme === 'both') {
    // Royal package needs BOTH rooms — conflict if ANY room is booked in this slot
    isBooked = sameSlot.length > 0;
  } else {
    // Single room — conflict if same room is booked OR a Royal ('both') is booked in this slot
    isBooked = sameSlot.some(r => r.theme === data.theme || r.theme === 'both');
  }

  if (isBooked) {
    return { conflict: true };
  }

  const { addonLines, ...reservation } = data;
  const result = stmts.insertReservation.run(reservation);
  const id = result.lastInsertRowid;

  // Same transaction as the reservation: a booking is never saved with half its add-ons.
  if (addonLines && addonLines.length) saveAddons(id, addonLines);

  return { conflict: false, id };
});

// Public: the add-ons available for booking. The form renders from this, so the form,
// the totals and the published price list all come from one catalogue.
router.get('/addons', (req, res) => {
  res.json({
    success: true,
    data: ADDONS.map((a) => ({
      id: a.id,
      nameHr: a.nameHr,
      nameEn: a.nameEn,
      price: a.price,
      pricingMode: a.pricingMode,
    })),
  });
});

router.post('/', reservationLimiter, (req, res) => {
  try {
    const {
      parent_name, parent_phone, parent_email,
      child_name, child_age, party_date, theme, time_slot,
      num_children, num_adults, package: pkg,
      addon_pizza, addon_cake, addon_extra_child,
      addons,
      notes
    } = req.body;

    // Validate required fields
    const errors = [];

    const cleanName = sanitizeString(parent_name, 100);
    const cleanPhone = sanitizePhone(parent_phone);
    const cleanEmail = sanitizeEmail(parent_email);
    const cleanChildName = sanitizeString(child_name, 100);

    if (cleanName.length < 2) errors.push('Parent name is required (min 2 characters).');
    if (cleanPhone.length < 6) errors.push('Valid phone number is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) errors.push('Valid email is required.');
    if (cleanChildName.length < 1) errors.push('Child name is required.');

    const age = parseInt(child_age);
    if (isNaN(age) || age < 1 || age > 12) errors.push('Child age must be between 1 and 12.');

    if (!party_date || !/^\d{4}-\d{2}-\d{2}$/.test(party_date)) errors.push('Valid date is required.');
    if (!VALID_THEMES.includes(theme)) errors.push('Invalid theme selection.');
    if (!VALID_SLOTS.includes(time_slot)) errors.push('Invalid time slot.');
    if (!VALID_PACKAGES.includes(pkg)) errors.push('Invalid package selection.');

    // Date validation
    if (party_date && /^\d{4}-\d{2}-\d{2}$/.test(party_date)) {
      const requestedDate = new Date(party_date + 'T00:00:00');
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      if (isNaN(requestedDate.getTime())) {
        errors.push('Invalid date format.');
      } else {
        if (requestedDate <= today) {
          errors.push('Party date must be in the future.');
        }
        const sixMonths = new Date(today);
        sixMonths.setMonth(sixMonths.getMonth() + 6);
        if (requestedDate > sixMonths) {
          errors.push('Cannot book more than 6 months in advance.');
        }
        if (isClosed(party_date)) {
          errors.push('Taj dan smo zatvoreni. Odaberite drugi datum. / We are closed on that day. Please choose another date.');
        }
      }
    }

    // Max children: 25 per room (Lion), 50 for Royal (both rooms)
    const maxChildren = pkg === 'royal' ? 50 : 25;
    const totalChildren = parseInt(num_children) || 0;
    if (totalChildren > maxChildren) {
      errors.push(`Total children (${totalChildren}) exceeds maximum of ${maxChildren} for ${pkg === 'royal' ? 'Royal Party' : 'Lion'} package.`);
    }

    if (errors.length > 0) {
      return res.status(400).json({ error: errors.join(' ') });
    }

    // Sanitize numeric add-ons (cap at reasonable max)
    const pizzaQty = Math.min(20, Math.max(0, parseInt(addon_pizza) || 0));
    const cakeQty = Math.min(10, Math.max(0, parseInt(addon_cake) || 0));
    // Extra-children add-on is retired: new reservations are always 0, regardless of
    // what the client sends. Existing rows keep their historical value.
    const extraChildQty = 0;
    const childCount = Math.min(maxChildren, Math.max(1, parseInt(num_children) || 1));
    const adultCount = Math.min(50, Math.max(0, parseInt(num_adults) || 0));

    // Add-ons chosen from the catalogue. Prices come from the catalogue, never the client.
    // Anything unbookable is dropped rather than failing the whole reservation.
    //
    // A page cached from before the add-on catalogue existed posts only the legacy pizza
    // and cake quantities and no `addons` list at all. Rebuild the lines from those so a
    // stale client can never book without being charged. It still cannot order the newer
    // add-ons -- its script has no way to read them -- so the warning below makes the
    // stale client visible in the logs rather than letting it pass unnoticed.
    let addonSelection = addons;
    if (!Array.isArray(addons)) {
      addonSelection = [];
      if (pizzaQty > 0) addonSelection.push({ id: 'addon_pizza', quantity: pizzaQty });
      if (cakeQty > 0) addonSelection.push({ id: 'addon_cake', quantity: cakeQty });
      if (addonSelection.length > 0) {
        console.warn('Reservation posted without an add-on list — stale cached client; rebuilt from legacy fields.');
      }
    }

    const { lines: addonLines, total: addonsTotal } = normalizeAddons(addonSelection, {
      numChildren: childCount,
    });

    // The legacy pizza/cake columns mirror their catalogue lines, so anything still
    // reading those columns keeps telling the truth.
    const pizzaLine = addonLines.find((l) => l.addon_id === 'addon_pizza');
    const cakeLine = addonLines.find((l) => l.addon_id === 'addon_cake');
    const legacyPizza = pizzaLine ? pizzaLine.quantity : pizzaQty;
    const legacyCake = cakeLine ? cakeLine.quantity : cakeQty;

    // Package plus every add-on line. Adding an add-on to the catalogue needs no change
    // here, because its price arrives through addonsTotal.
    const estimated_total = Number((calculateTotal(pkg, 0, 0, 0) + addonsTotal).toFixed(2));

    // Insert inside a transaction to prevent race condition
    try {
      const result = insertReservationTx({
        addonLines,
        parent_name: cleanName,
        parent_phone: cleanPhone,
        parent_email: cleanEmail,
        child_name: cleanChildName,
        child_age: age,
        party_date,
        theme,
        time_slot,
        num_children: childCount,
        num_adults: adultCount,
        package: pkg,
        addon_pizza: legacyPizza,
        addon_cake: legacyCake,
        addon_extra_child: extraChildQty,
        estimated_total,
        notes: notes ? sanitizeString(notes, 1000) : null
      });

      if (result.conflict) {
        return res.status(409).json({
          error: 'This time slot is already booked. Please choose a different time or date.'
        });
      }

      res.status(201).json({
        success: true,
        id: result.id,
        estimated_total,
        message: 'Reservation submitted successfully. We will contact you within 48 hours.'
      });

      // Send emails in background (don't block the response)
      const saved = stmts.getReservationById.get(result.id);
      const savedReservation = saved ? { ...saved, addons: getAddons(result.id) } : null;
      if (savedReservation) {
        notifyOwner(savedReservation).catch(() => {});
        notifyCustomer(savedReservation).catch(() => {});
      }
    } catch (dbErr) {
      // Double safety — catch constraint errors even outside the check
      if (dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE' || dbErr.message?.includes('UNIQUE constraint')) {
        return res.status(409).json({
          error: 'This time slot is already booked. Please choose a different time or date.'
        });
      }
      throw dbErr;
    }
  } catch (err) {
    console.error('Reservation error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// --- STAFF: Dashboard stats (MUST be before /:id to avoid route conflict) ---
router.get('/stats/overview', requireAuth, requireStaff, (req, res) => {
  try {
    const stats = stmts.getStats.get();
    const today = stmts.getTodayReservations.all();

    res.json({
      success: true,
      data: { ...stats, today_count: today.length, today }
    });
  } catch (err) {
    console.error('Stats error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// --- STAFF: List reservations ---
router.get('/', requireAuth, requireStaff, (req, res) => {
  try {
    const { status, date, search, upcoming, view } = req.query;
    let reservations;

    // "view" takes precedence — named quick-filter buckets
    if (view === 'active') {
      reservations = stmts.getActiveReservations.all();
    } else if (view === 'archive') {
      reservations = stmts.getArchivedReservations.all();
    } else if (view === 'today') {
      reservations = stmts.getTodayReservations.all();
    } else if (view === 'upcoming' || upcoming === 'true') {
      reservations = stmts.getUpcomingReservations.all();
    } else if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      reservations = stmts.getReservationsByDate.all(date);
    } else if (status && ['pending', 'confirmed', 'rejected', 'cancelled'].includes(status)) {
      reservations = stmts.getReservationsByStatus.all(status);
    } else {
      reservations = stmts.getReservations.all();
    }

    if (search && typeof search === 'string') {
      const q = search.toLowerCase().slice(0, 100);
      reservations = reservations.filter(r =>
        r.parent_name.toLowerCase().includes(q) ||
        r.parent_email.toLowerCase().includes(q) ||
        r.child_name.toLowerCase().includes(q) ||
        r.parent_phone.includes(q)
      );
    }

    res.json({
      success: true,
      data: reservations.map((r) => ({ ...r, addons: getAddons(r.id) })),
    });
  } catch (err) {
    console.error('List reservations error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// --- STAFF: Get single reservation ---
router.get('/:id', requireAuth, requireStaff, (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id) || id < 1) return res.status(400).json({ error: 'Invalid ID.' });

    const reservation = stmts.getReservationById.get(id);
    if (!reservation) return res.status(404).json({ error: 'Reservation not found.' });

    res.json({ success: true, data: { ...reservation, addons: getAddons(id) } });
  } catch (err) {
    console.error('Get reservation error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// --- STAFF: Update reservation status ---
router.patch('/:id/status', requireAuth, requireStaff, (req, res) => {
  try {
    const { status, rejection_reason } = req.body;
    const id = parseInt(req.params.id);

    if (isNaN(id) || id < 1) return res.status(400).json({ error: 'Invalid ID.' });
    if (!['confirmed', 'rejected', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    const existing = stmts.getReservationById.get(id);
    if (!existing) return res.status(404).json({ error: 'Reservation not found.' });

    stmts.updateReservationStatus.run(
      status,
      status === 'rejected' ? sanitizeString(rejection_reason || '', 500) : null,
      id
    );

    res.json({ success: true, message: `Reservation ${status}.` });

    // Send email notification to customer on confirm/reject
    if (status === 'confirmed' || status === 'rejected') {
      const updated = stmts.getReservationById.get(id);
      if (updated) {
        notifyStatusChange(updated, status, rejection_reason || null).catch(() => {});
      }
    }
  } catch (err) {
    console.error('Update status error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// --- ADMIN: Edit reservation details (admin only — staff cannot edit) ---
// Uses the same conflict check, package limits, and validation as POST,
// but excludes the reservation itself from the conflict check.
const updateReservationTx = db.transaction((id, data) => {
  // Conflict check (excluding this reservation's own row)
  const existing = stmts.getBookedSlotsExcluding.all(data.party_date, id);
  const sameSlot = existing.filter(r => r.time_slot === data.time_slot);
  let isBooked = false;
  if (data.theme === 'both') {
    isBooked = sameSlot.length > 0;
  } else {
    isBooked = sameSlot.some(r => r.theme === data.theme || r.theme === 'both');
  }
  if (isBooked) return { conflict: true };

  const { addonLines, ...reservation } = data;
  stmts.updateReservation.run({ ...reservation, id });

  // Same transaction as the reservation, exactly as on insert: an edit never half-applies,
  // so a booking can't end up updated with its old add-on lines (or with none at all).
  replaceAddons(id, addonLines || []);

  return { conflict: false };
});

router.put('/:id', requireAuth, requireRole('admin'), (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id) || id < 1) return res.status(400).json({ error: 'Invalid ID.' });

    const existing = stmts.getReservationById.get(id);
    if (!existing) return res.status(404).json({ error: 'Reservation not found.' });

    const {
      parent_name, parent_phone, parent_email,
      child_name, child_age, party_date, theme, time_slot,
      num_children, num_adults, package: pkg,
      addons,
      addon_pizza, addon_cake, addon_extra_child,
      notes, notify_customer
    } = req.body;

    const errors = [];

    const cleanName = sanitizeString(parent_name, 100);
    const cleanPhone = sanitizePhone(parent_phone);
    const cleanEmail = sanitizeEmail(parent_email);
    const cleanChildName = sanitizeString(child_name, 100);

    if (cleanName.length < 2) errors.push('Parent name is required (min 2 characters).');
    if (cleanPhone.length < 6) errors.push('Valid phone number is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) errors.push('Valid email is required.');
    if (cleanChildName.length < 1) errors.push('Child name is required.');

    const age = parseInt(child_age);
    if (isNaN(age) || age < 1 || age > 12) errors.push('Child age must be between 1 and 12.');

    if (!party_date || !/^\d{4}-\d{2}-\d{2}$/.test(party_date)) errors.push('Valid date is required.');
    if (!VALID_THEMES.includes(theme)) errors.push('Invalid theme selection.');
    if (!VALID_SLOTS.includes(time_slot)) errors.push('Invalid time slot.');
    if (!VALID_PACKAGES.includes(pkg)) errors.push('Invalid package selection.');

    // Admin can edit reservations with past dates (no future-only restriction).

    const maxChildren = pkg === 'royal' ? 50 : 25;

    if (errors.length > 0) return res.status(400).json({ error: errors.join(' ') });

    const childCount = Math.min(maxChildren, Math.max(1, parseInt(num_children) || 1));
    const adultCount = Math.min(50, Math.max(0, parseInt(num_adults) || 0));

    const existingAddons = getAddons(id);

    // The admin form sends the booking's full add-on list. An older cached page sends only
    // the three legacy quantities -- fall back to those and leave every other add-on line
    // on the booking exactly as booked.
    let addonLines;
    if (Array.isArray(addons)) {
      addonLines = reviseAddons(existingAddons, addons, { numChildren: childCount }).lines;
    } else {
      const LEGACY_PRICES = { addon_pizza: 10, addon_cake: 20, addon_extra_child: 8 };
      const legacyQty = {
        addon_pizza: Math.min(20, Math.max(0, parseInt(addon_pizza) || 0)),
        addon_cake: Math.min(10, Math.max(0, parseInt(addon_cake) || 0)),
        addon_extra_child: Math.min(30, Math.max(0, parseInt(addon_extra_child) || 0)),
      };
      addonLines = [
        ...existingAddons
          .filter((a) => !(a.addon_id in legacyQty))
          .map((a) => ({ addon_id: a.addon_id, quantity: a.quantity, unit_price: a.unit_price, line_total: a.line_total })),
        ...Object.entries(legacyQty)
          .filter(([, qty]) => qty > 0)
          .map(([addonId, qty]) => {
            const previous = existingAddons.find((a) => a.addon_id === addonId);
            const unitPrice = previous ? previous.unit_price : LEGACY_PRICES[addonId];
            return { addon_id: addonId, quantity: qty, unit_price: unitPrice, line_total: Number((qty * unitPrice).toFixed(2)) };
          }),
      ];
    }

    // Keep the legacy columns mirroring the add-on lines so older readers stay correct.
    const qtyOf = (addonId) => (addonLines.find((a) => a.addon_id === addonId) || {}).quantity || 0;
    const pizzaQty = qtyOf('addon_pizza');
    const cakeQty = qtyOf('addon_cake');
    const extraChildQty = qtyOf('addon_extra_child');

    // Extra children are retired, but the old bookings that carry them still fill the room.
    const totalChildren = childCount + extraChildQty;
    if (totalChildren > maxChildren) {
      return res.status(400).json({
        error: `Total children (${totalChildren}) exceeds maximum of ${maxChildren} for ${pkg === 'royal' ? 'Royal Party' : 'Lion'} package.`
      });
    }

    const addonsTotal = addonLines.reduce((sum, a) => sum + a.line_total, 0);
    const estimated_total = Number((calculateTotal(pkg, 0, 0, 0) + addonsTotal).toFixed(2));

    const result = updateReservationTx(id, {
      addonLines,
      parent_name: cleanName,
      parent_phone: cleanPhone,
      parent_email: cleanEmail,
      child_name: cleanChildName,
      child_age: age,
      party_date,
      theme,
      time_slot,
      num_children: childCount,
      num_adults: adultCount,
      package: pkg,
      addon_pizza: pizzaQty,
      addon_cake: cakeQty,
      addon_extra_child: extraChildQty,
      estimated_total,
      notes: notes ? sanitizeString(notes, 1000) : null
    });

    if (result.conflict) {
      return res.status(409).json({ error: 'This time slot is already booked. Please choose a different time or date.' });
    }

    const updated = { ...stmts.getReservationById.get(id), addons: getAddons(id) };
    res.json({ success: true, data: updated });

    // Optional: notify customer that reservation was updated (re-send confirmation email)
    if (notify_customer && updated) {
      notifyCustomer(updated).catch(() => {});
    }
  } catch (err) {
    console.error('Update reservation error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// --- ADMIN: Permanently delete a reservation (admin only — staff cannot delete) ---
router.delete('/:id', requireAuth, requireRole('admin'), (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id) || id < 1) return res.status(400).json({ error: 'Invalid ID.' });

    const existing = stmts.getReservationById.get(id);
    if (!existing) return res.status(404).json({ error: 'Reservation not found.' });

    stmts.deleteReservation.run(id);
    res.json({ success: true, message: 'Reservation deleted.' });
  } catch (err) {
    console.error('Delete reservation error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

module.exports = router;
