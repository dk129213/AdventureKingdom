// --- Opening days: admin API ---
// Every answer carries the whole overview, so the calendar always shows what is really saved.

const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { zagrebNow } = require('../zagrebTime');
const { isDate, setFriendsVisible, setOpensOn, setClosed, overview } = require('../openingDays');
const { publishIfChanged } = require('../cjenik');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

router.get('/', (req, res) => {
  res.json({ success: true, ...overview() });
});

// Put Adventure Friends on the website, or take it off. The price list follows at once.
router.put('/visible', (req, res) => {
  const { visible } = req.body || {};
  if (typeof visible !== 'boolean') return res.status(400).json({ error: 'Please choose on or off.' });
  setFriendsVisible(visible);
  publishIfChanged();
  res.json({ success: true, ...overview() });
});

// The first day Adventure Friends can be booked for.
router.put('/opens-on', (req, res) => {
  const { date } = req.body || {};
  if (!isDate(date)) return res.status(400).json({ error: 'Please choose a date.' });
  // Families can book six months ahead, so a later opening day would leave them nothing to pick.
  const limit = new Date();
  limit.setMonth(limit.getMonth() + 6);
  if (date > zagrebNow(limit).date) return res.status(400).json({ error: 'Please choose a date within the next 6 months.' });
  setOpensOn(date);
  res.json({ success: true, ...overview() });
});

// Close one day, or open it again.
router.put('/day', (req, res) => {
  const { date, closed } = req.body || {};
  if (!isDate(date) || typeof closed !== 'boolean') return res.status(400).json({ error: 'Please choose a day.' });
  if (date < zagrebNow().date) return res.status(400).json({ error: 'That day has already passed.' });
  setClosed(date, closed);
  res.json({ success: true, ...overview() });
});

module.exports = router;
