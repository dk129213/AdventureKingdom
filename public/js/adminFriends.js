/* =============================================
   Admin — Adventure Friends
   =============================================
   Appointments for the plush workshop, separate from birthday reservations. Confirming or
   rejecting one e-mails the customer, exactly as it does for a birthday. The last view holds
   the codes, barcodes and stock the goods price list has to publish.
   ============================================= */

document.addEventListener('DOMContentLoaded', () => {
  const tab = document.getElementById('tab-friends');
  if (!tab) return;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => {
    const d = document.createElement('div');
    d.textContent = s == null ? '' : s;
    return d.innerHTML.replace(/"/g, '&quot;');
  };

  const bookings = new Map(); // id -> booking, from whatever was loaded last
  let view = 'upcoming';
  let rejecting = null;

  function isoDate(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function niceDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return iso || '';
    return `${WEEKDAYS[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]} ${+m[3]}.${+m[2]}.${m[1]}.`;
  }

  async function api(url, options) {
    const res = await Auth.apiFetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  }

  // ---------- table cells ----------
  const badge = (b) => `<span class="status-badge ${esc(b.status)}">${esc(b.status)}</span>`;
  const child = (b) => esc(b.child_name) + (b.child_age ? ` (${esc(b.child_age)}yr)` : '')
    + (b.notes ? '<span class="fr-admin-note">Has a note</span>' : '');
  const parent = (b) => `${esc(b.parent_name)}<br><a href="tel:${esc(b.parent_phone)}">${esc(b.parent_phone)}</a><br>`
    + `<a href="mailto:${esc(b.parent_email)}"><small>${esc(b.parent_email)}</small></a>`;

  function actions(b) {
    const button = (action, style, label) => `<button class="action-btn ${style}" data-fr-action="${action}" data-id="${b.id}">${label}</button>`;
    return button('view', 'view', 'View')
      + (b.status !== 'confirmed' ? button('confirm', 'confirm', 'Confirm') : '')
      + (b.status === 'pending' ? button('reject', 'reject', 'Reject') : '')
      + (b.status === 'confirmed' ? button('cancel', 'reject', 'Cancel') : '')
      + `<button class="action-btn delete" data-fr-action="delete" data-id="${b.id}" title="Permanently delete" aria-label="Permanently delete">&#x1F5D1;</button>`;
  }

  /** Copy each column heading onto its cells, so phones can show every row as a card. */
  function labelCells(body) {
    const heads = [...body.closest('table').querySelectorAll('th')].map((th) => th.textContent);
    body.querySelectorAll('tr').forEach((tr) => [...tr.cells].forEach((td, i) => {
      if (td.colSpan === 1) td.dataset.label = heads[i];
    }));
  }

  const message = (cols, text) => `<tr><td colspan="${cols}" class="fr-admin-empty">${esc(text)}</td></tr>`;

  // ---------- counts ----------
  function showCounts(c) {
    $('frStatPending').textContent = c.pending;
    $('frStatConfirmed').textContent = c.confirmed;
    $('frStatToday').textContent = c.today;
    $('frStatTotal').textContent = c.total;
    $('frTabCount').textContent = c.pending;
    $('frTabCount').hidden = !c.pending;
  }

  // ---------- appointments ----------
  const EMPTY = {
    upcoming: 'No upcoming appointments.',
    pending: 'Nothing is waiting for an answer.',
    past: 'No past appointments.',
    all: 'No appointments yet.',
  };

  async function loadList() {
    const body = $('frListBody');
    const search = $('frSearch').value.trim();
    const query = new URLSearchParams();
    if (view === 'pending') query.set('status', 'pending');
    if (view === 'pending' || view === 'upcoming') query.set('view', 'upcoming');
    if (view === 'past') query.set('view', 'past');
    if (search) query.set('search', search);
    try {
      const data = await api(`/api/friends/admin/bookings?${query}`);
      showCounts(data.counts);
      data.data.forEach((b) => bookings.set(b.id, b));
      body.innerHTML = data.data.length
        ? data.data.map((b) => `<tr>
            <td>#${b.id}</td>
            <td>${esc(niceDate(b.booking_date))}</td>
            <td><strong>${esc(b.slot)}</strong></td>
            <td>${esc(b.friendNameEn)}</td>
            <td>${child(b)}</td>
            <td>${parent(b)}</td>
            <td>${badge(b)}</td>
            <td>${actions(b)}</td>
          </tr>`).join('')
        : message(8, search ? 'Nothing matches that search in this view.' : EMPTY[view]);
      labelCells(body);
    } catch (err) {
      body.innerHTML = message(8, err.message);
    }
  }

  async function loadDay() {
    const body = $('frDayBody');
    if (!$('frDay').value) return;
    try {
      const data = await api(`/api/friends/admin/day?date=${encodeURIComponent($('frDay').value)}`);
      const free = { closed: 'Closed', not_open_yet: 'Not open yet' }[data.shut] || 'Free';
      body.innerHTML = data.slots.map(({ slot, booking: b }) => {
        if (!b) return `<tr class="fr-admin-free"><td>${esc(slot)}</td><td colspan="5">${free}</td></tr>`;
        bookings.set(b.id, b);
        return `<tr>
          <td><strong>${esc(slot)}</strong></td>
          <td>${esc(b.friendNameEn)}</td>
          <td>${child(b)}</td>
          <td>${parent(b)}</td>
          <td>${badge(b)}</td>
          <td>${actions(b)}</td>
        </tr>`;
      }).join('');
      labelCells(body);
    } catch (err) {
      body.innerHTML = message(6, err.message);
    }
  }

  // ---------- clothing: codes, barcodes, stock ----------
  let stock = [];
  const FIELDS = ['sifra', 'marka', 'barkod'];

  function showMissing() {
    const missing = stock.filter((p) => FIELDS.some((f) => !p[f])).length;
    $('frStockMissing').textContent = missing
      ? `${missing} of ${stock.length} items still need a code, brand or barcode.`
      : 'Every item has its code, brand and barcode.';
  }

  async function loadStock() {
    const body = $('frStockBody');
    $('frStockMsg').textContent = '';
    try {
      stock = (await api('/api/friends/admin/products')).data;
      showMissing();
      body.innerHTML = stock.map((p) => `<tr data-product="${esc(p.id)}">
        <td><strong>${esc(p.nameEn)}</strong><br><small>${esc(p.nameHr)}</small></td>
        <td>${Number(p.price).toFixed(2).replace('.', ',')} €</td>
        <td><input type="text" data-field="sifra" maxlength="40" value="${esc(p.sifra)}" aria-label="Code, ${esc(p.nameEn)}"></td>
        <td><input type="text" data-field="marka" maxlength="60" value="${esc(p.marka)}" aria-label="Brand, ${esc(p.nameEn)}"></td>
        <td><input type="text" data-field="barkod" maxlength="20" inputmode="numeric" value="${esc(p.barkod)}" aria-label="Barcode, ${esc(p.nameEn)}"></td>
        <td><input type="checkbox" data-field="available" ${p.available ? 'checked' : ''} aria-label="In stock, ${esc(p.nameEn)}"></td>
      </tr>`).join('');
      labelCells(body);
    } catch (err) {
      body.innerHTML = message(6, err.message);
    }
  }

  $('frStockSave').addEventListener('click', async () => {
    const msg = $('frStockMsg');
    const changed = [];
    $('frStockBody').querySelectorAll('[data-product]').forEach((row) => {
      const old = stock.find((p) => p.id === row.dataset.product);
      const now = { id: old.id, available: row.querySelector('[data-field="available"]').checked };
      FIELDS.forEach((f) => {
        const input = row.querySelector(`[data-field="${f}"]`);
        input.classList.remove('is-wrong');
        now[f] = input.value.trim();
      });
      if (now.available !== old.available || FIELDS.some((f) => now[f] !== old[f])) changed.push(now);
    });
    if (!changed.length) { msg.textContent = 'Nothing has changed.'; return; }

    $('frStockSave').disabled = true;
    try {
      const res = await Auth.apiFetch('/api/friends/admin/products', { method: 'PUT', body: JSON.stringify({ products: changed }) });
      const data = await res.json();
      if (!res.ok) {
        const row = data.id && $('frStockBody').querySelector(`[data-product="${data.id}"] [data-field="barkod"]`);
        if (row) { row.classList.add('is-wrong'); row.focus(); }
        throw new Error(data.error);
      }
      await loadStock();
      msg.textContent = data.file ? 'Saved. The new price list is published.' : 'Saved. It will be published when Adventure Friends is turned on.';
    } catch (err) {
      msg.textContent = err.message;
    } finally {
      $('frStockSave').disabled = false;
    }
  });

  // ---------- switching views ----------
  function refresh() {
    $('frViews').querySelectorAll('.quick-tab').forEach((t) => t.classList.toggle('active', t.dataset.frView === view));
    $('frListPanel').hidden = view === 'day' || view === 'stock';
    $('frDayPanel').hidden = view !== 'day';
    $('frStockPanel').hidden = view !== 'stock';
    if (view === 'stock') return loadStock();
    if (view === 'day') return Promise.all([loadDay(), loadList()]); // the list brings the counts
    return loadList();
  }

  $('frViews').addEventListener('click', (e) => {
    const button = e.target.closest('[data-fr-view]');
    if (!button) return;
    view = button.dataset.frView;
    $('frMsg').textContent = '';
    refresh();
  });
  $('frRefresh').addEventListener('click', refresh);
  $('frSearch').addEventListener('input', () => {
    clearTimeout(loadList.timer);
    loadList.timer = setTimeout(loadList, 250);
  });
  $('frDay').addEventListener('change', loadDay);
  $('frDayToday').addEventListener('click', () => { $('frDay').value = isoDate(new Date()); loadDay(); });

  // ---------- acting on a booking ----------
  async function setStatus(id, status, reason) {
    $('frMsg').textContent = '';
    try {
      const done = await api(`/api/friends/admin/${id}/status`, { method: 'POST', body: JSON.stringify({ status, reason }) });
      $('frMsg').textContent = `Booking #${id} is ${status}. `
        + (done.emailed ? 'An e-mail is on its way to the customer.' : 'The customer was not e-mailed.');
    } catch (err) {
      alert(err.message);
    }
    await refresh();
  }

  const who = (b) => `${b.child_name}, ${niceDate(b.booking_date)} at ${b.slot}`;

  function showDetails(b) {
    const row = (label, html) => `<div class="detail-row"><span class="detail-label">${label}</span><span class="detail-value">${html}</span></div>`;
    $('frDetailTitle').textContent = `Adventure Friends #${b.id}`;
    $('frDetailBody').innerHTML = [
      row('Status', badge(b)),
      row('Date', esc(niceDate(b.booking_date))),
      row('Time', esc(b.slot)),
      row('Friend', esc(b.friendNameEn)),
      row('Child', esc(b.child_name) + (b.child_age ? `, age ${esc(b.child_age)}` : '')),
      row('Parent', esc(b.parent_name)),
      row('Phone', `<a href="tel:${esc(b.parent_phone)}">${esc(b.parent_phone)}</a>`),
      row('E-mail', `<a href="mailto:${esc(b.parent_email)}">${esc(b.parent_email)}</a>`),
      row('Price', `${Number(b.price).toFixed(2).replace('.', ',')} €`),
      b.notes ? row('Note', esc(b.notes)) : '',
      b.rejection_reason ? row('Rejection reason', esc(b.rejection_reason)) : '',
    ].join('');
    $('frDetailModal').style.display = 'flex';
  }

  tab.addEventListener('click', async (e) => {
    const button = e.target.closest('[data-fr-action]');
    if (!button) return;
    const b = bookings.get(Number(button.dataset.id));
    if (!b) return;
    const action = button.dataset.frAction;

    if (action === 'view') return showDetails(b);
    if (action === 'reject') {
      rejecting = b.id;
      $('frRejectWho').textContent = who(b);
      $('frRejectReason').value = '';
      $('frRejectModal').style.display = 'flex';
      $('frRejectReason').focus();
      return;
    }
    if (action === 'cancel' && !confirm(`Cancel ${who(b)}?\n\nThe time becomes free again. The customer is NOT e-mailed, so please call them: ${b.parent_phone}`)) return;
    if (action === 'delete' && !confirm(`Permanently delete ${who(b)}?\n\nThis cannot be undone, and the customer is not told.`)) return;

    button.disabled = true;
    if (action === 'confirm') await setStatus(b.id, 'confirmed');
    if (action === 'cancel') await setStatus(b.id, 'cancelled');
    if (action === 'delete') {
      try { await api(`/api/friends/admin/${b.id}`, { method: 'DELETE' }); } catch (err) { alert(err.message); }
      await refresh();
    }
  });

  $('frRejectSend').addEventListener('click', async () => {
    $('frRejectModal').style.display = 'none';
    if (rejecting) await setStatus(rejecting, 'rejected', $('frRejectReason').value.trim());
    rejecting = null;
  });

  document.querySelectorAll('[data-fr-close]').forEach((x) => x.addEventListener('click', () => {
    x.closest('.modal-overlay').style.display = 'none';
  }));

  // ---------- start ----------
  $('frDay').value = isoDate(new Date());
  document.querySelector('.dash-tab[data-tab="friends"]').addEventListener('click', refresh);

  // Show how many are waiting on the tab itself, as soon as somebody is logged in.
  new MutationObserver((_, observer) => {
    if (!$('dashboard').classList.contains('active')) return;
    observer.disconnect();
    loadList();
  }).observe($('dashboard'), { attributes: true, attributeFilter: ['class'] });
});
