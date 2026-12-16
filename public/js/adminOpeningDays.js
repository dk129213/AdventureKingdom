/* =============================================
   Admin — Opening days
   =============================================
   Whether Adventure Friends is on the website, the day it opens, and the days the whole venue is closed. A click on a day
   is saved at once; every answer from the server brings the full picture back.
   ============================================= */

document.addEventListener('DOMContentLoaded', () => {
  const grid = document.getElementById('odGrid');
  if (!grid) return;
  const $ = (id) => document.getElementById(id);

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS_AHEAD = 12;

  let state = null; // { today, visible, opensOn, closed: [dates], booked: { date: { friends, birthdays } } }
  let shown = null; // first day of the month on screen, as a Date
  let busy = false;

  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const parse = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d); };
  const nice = (date) => { const d = parse(date); return `${WEEKDAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}.`; };
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /** "2 Adventure Friends bookings and 1 birthday", or '' when there are none. */
  function bookedText({ friends = 0, birthdays = 0 } = {}) {
    return [
      friends && count(friends, 'Adventure Friends booking', 'Adventure Friends bookings'),
      birthdays && count(birthdays, 'birthday', 'birthdays'),
    ].filter(Boolean).join(' and ');
  }

  async function api(url, options) {
    const res = await Auth.apiFetch(`/api/opening-days${url}`, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Something went wrong. Please try again.');
    state = data;
  }

  function render() {
    const now = parse(state.today);
    if (!shown) shown = new Date(now.getFullYear(), now.getMonth(), 1);
    const y = shown.getFullYear();
    const m = shown.getMonth();
    const monthsOn = (y - now.getFullYear()) * 12 + m - now.getMonth();

    $('odMonth').textContent = `${MONTHS[m]} ${y}`;
    $('odPrev').disabled = monthsOn <= 0;
    $('odNext').disabled = monthsOn >= MONTHS_AHEAD;

    const blanks = (shown.getDay() + 6) % 7; // the week starts on Monday
    let html = '<span></span>'.repeat(blanks);
    for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
      const date = iso(y, m, d);
      const closed = state.closed.includes(date);
      const opening = date === state.opensOn;
      const booked = state.booked[date];
      const total = booked ? booked.friends + booked.birthdays : 0;
      const label = [nice(date), closed ? 'closed' : 'open', opening && 'Adventure Friends opens', bookedText(booked)].filter(Boolean).join(', ');
      html += `<button type="button" class="od-day${closed ? ' is-closed' : ''}${opening ? ' is-opening' : ''}" data-date="${date}"
        aria-pressed="${closed}" aria-label="${label}" title="${label}" ${date < state.today ? 'disabled' : ''}>
        <span class="od-num">${d}</span>
        ${closed ? '<span class="od-tag">Closed</span>' : ''}
        ${opening ? '<span class="od-tag">Opens</span>' : ''}
        ${total ? `<span class="od-booked">${total} booked</span>` : ''}
      </button>`;
    }
    grid.innerHTML = html;
  }

  function fillVisible() {
    const { visible } = state;
    $('odVisible').textContent = visible ? 'It is ON. Families can see it and book.' : 'It is OFF. Families cannot see it.';
    const button = $('odVisibleSwitch');
    button.hidden = false;
    button.textContent = visible ? 'Turn off' : 'Turn on';
    button.className = `action-btn ${visible ? 'reject' : 'confirm'}`;
  }

  function fillOpening() {
    $('odOpensOn').value = state.opensOn;
    $('odOpensNote').textContent = !state.visible ? '' : state.opensOn > state.today
      ? `Families can book now, for ${nice(state.opensOn)} or later.`
      : `Open since ${nice(state.opensOn)}`;
  }

  async function load() {
    $('odMsg').textContent = '';
    $('odOpensMsg').textContent = '';
    $('odVisibleMsg').textContent = '';
    try {
      await api('/');
      fillVisible();
      fillOpening();
      render();
    } catch (err) {
      $('odMsg').textContent = err.message;
    }
  }

  // ---------- on or off ----------
  $('odVisibleSwitch').addEventListener('click', async () => {
    const visible = !state.visible;
    if (!confirm(visible
      ? 'Put Adventure Friends on the website?\n\nThe page, the bookings and the prices become public straight away.'
      : 'Take Adventure Friends off the website?\n\nFamilies can no longer see it or book. Bookings you already have stay in the admin, and nobody is e-mailed.')) return;
    $('odVisibleSwitch').disabled = true;
    try {
      await api('/visible', { method: 'PUT', body: JSON.stringify({ visible }) });
      fillVisible();
      fillOpening();
      $('odVisibleMsg').textContent = 'Saved.';
    } catch (err) {
      $('odVisibleMsg').textContent = err.message;
    } finally {
      $('odVisibleSwitch').disabled = false;
    }
  });

  // ---------- the opening day ----------
  $('odOpensSave').addEventListener('click', async () => {
    const date = $('odOpensOn').value;
    const msg = $('odOpensMsg');
    if (!state) return;
    if (!date) { msg.textContent = 'Please choose a date.'; return; }

    const early = Object.entries(state.booked).reduce((n, [day, b]) => n + (day < date ? b.friends : 0), 0);
    if (early && !confirm(`${count(early, 'Adventure Friends booking is', 'Adventure Friends bookings are')} already made for a day before ${nice(date)}\n\nThey stay booked and nobody is e-mailed, so please call the families. Change the opening day?`)) return;

    $('odOpensSave').disabled = true;
    try {
      await api('/opens-on', { method: 'PUT', body: JSON.stringify({ date }) });
      fillOpening();
      render();
      msg.textContent = 'Saved.';
    } catch (err) {
      msg.textContent = err.message;
    } finally {
      $('odOpensSave').disabled = false;
    }
  });

  // ---------- closing and opening a day ----------
  grid.addEventListener('click', async (e) => {
    const button = e.target.closest('[data-date]');
    if (!button || busy) return;
    const { date } = button.dataset;
    const closed = !state.closed.includes(date);

    const booked = bookedText(state.booked[date]);
    if (closed && booked && !confirm(`Already booked on ${nice(date)}: ${booked}.\n\nThey stay booked and nobody is e-mailed, so please call the families. Close this day?`)) return;

    busy = true;
    try {
      await api('/day', { method: 'PUT', body: JSON.stringify({ date, closed }) });
      render();
      $('odMsg').textContent = `${nice(date)} is ${closed ? 'closed' : 'open again'}.`;
      grid.querySelector(`[data-date="${date}"]`).focus(); // the grid was drawn afresh
    } catch (err) {
      $('odMsg').textContent = err.message;
    } finally {
      busy = false;
    }
  });

  const turn = (by) => () => {
    if (!state) return;
    shown = new Date(shown.getFullYear(), shown.getMonth() + by, 1);
    render();
  };
  $('odPrev').addEventListener('click', turn(-1));
  $('odNext').addEventListener('click', turn(1));

  document.querySelector('.dash-tab[data-tab="opening"]').addEventListener('click', load);
});
