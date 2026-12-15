/* =============================================
   Admin — Adventure Friends
   =============================================
   Two views: every appointment on a chosen day, and everything still to come.
   Status changes happen in place, so the whole table is not reloaded for one click.
   ============================================= */

document.addEventListener('DOMContentLoaded', () => {
  const dateInput = document.getElementById('frAdminDate');
  if (!dateInput) return;

  const dayBody = document.getElementById('frAdminDayBody');
  const listBody = document.getElementById('frAdminListBody');
  const counts = document.getElementById('frAdminCounts');

  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };

  function isoDate(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function croDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}.` : iso || '';
  }

  const BADGE = {
    pending: '<span class="status-badge pending">Pending</span>',
    confirmed: '<span class="status-badge confirmed">Confirmed</span>',
    rejected: '<span class="status-badge rejected">Rejected</span>',
    cancelled: '<span class="status-badge rejected">Cancelled</span>',
  };

  function actions(b) {
    const buttons = [];
    if (b.status !== 'confirmed') buttons.push(`<button class="action-btn confirm" data-fr-status="confirmed" data-fr-id="${b.id}">Confirm</button>`);
    if (b.status !== 'cancelled') buttons.push(`<button class="action-btn reject" data-fr-status="cancelled" data-fr-id="${b.id}">Cancel</button>`);
    return buttons.join(' ');
  }

  function contact(b) {
    return `<a href="tel:${esc(b.parent_phone)}">${esc(b.parent_phone)}</a><br>`
      + `<a href="mailto:${esc(b.parent_email)}">${esc(b.parent_email)}</a>`;
  }

  // --- the chosen day, all 20 slots ---
  async function loadDay() {
    const date = dateInput.value;
    if (!date) return;
    dayBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:24px;color:#999;">Loading...</td></tr>';
    try {
      const res = await Auth.apiFetch(`/api/friends/admin/day?date=${encodeURIComponent(date)}`);
      const data = await res.json();
      if (!data.success) throw new Error('failed');
      dayBody.innerHTML = data.slots.map((s) => {
        if (!s.booking) {
          return `<tr><td><strong>${esc(s.slot)}</strong></td><td colspan="6" style="color:#aaa;">free</td></tr>`;
        }
        const b = s.booking;
        return `<tr>
          <td><strong>${esc(s.slot)}</strong></td>
          <td>${esc(b.friendNameEn)}</td>
          <td>${esc(b.child_name)}${b.child_age ? ` (${esc(b.child_age)})` : ''}</td>
          <td>${esc(b.parent_name)}</td>
          <td style="font-size:0.85rem;">${contact(b)}</td>
          <td>${BADGE[b.status] || esc(b.status)}</td>
          <td>${actions(b)}</td>
        </tr>`;
      }).join('');
    } catch {
      dayBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:24px;color:#c00;">Failed to load.</td></tr>';
    }
  }

  // --- everything still to come ---
  async function loadList() {
    listBody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:24px;color:#999;">Loading...</td></tr>';
    try {
      const res = await Auth.apiFetch('/api/friends/admin/bookings?limit=200');
      const data = await res.json();
      if (!data.success) throw new Error('failed');

      if (data.counts) {
        counts.textContent = `${data.counts.today} today · ${data.counts.pending} pending · `
          + `${data.counts.confirmed} confirmed · ${data.counts.total} in total`;
      }

      if (!data.data.length) {
        listBody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:24px;color:#999;">No bookings yet.</td></tr>';
        return;
      }

      listBody.innerHTML = data.data.map((b) => `<tr>
        <td>${esc(croDate(b.booking_date))}</td>
        <td><strong>${esc(b.slot)}</strong></td>
        <td>${esc(b.friendNameEn)}</td>
        <td>${esc(b.child_name)}${b.child_age ? ` (${esc(b.child_age)})` : ''}</td>
        <td>${esc(b.parent_name)}</td>
        <td style="font-size:0.85rem;">${contact(b)}</td>
        <td>${BADGE[b.status] || esc(b.status)}</td>
        <td>${actions(b)}</td>
      </tr>`).join('');
    } catch {
      listBody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:24px;color:#c00;">Failed to load.</td></tr>';
    }
  }

  function refresh() { loadDay(); loadList(); }

  // one delegated handler for both tables
  document.getElementById('tab-friends').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-fr-status]');
    if (!btn) return;
    btn.disabled = true;
    try {
      await Auth.apiFetch(`/api/friends/admin/${btn.dataset.frId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: btn.dataset.frStatus }),
      });
      refresh();
    } catch {
      btn.disabled = false;
    }
  });

  dateInput.addEventListener('change', loadDay);
  document.getElementById('frAdminToday').addEventListener('click', () => {
    dateInput.value = isoDate(new Date());
    loadDay();
  });
  document.getElementById('frAdminRefresh').addEventListener('click', refresh);

  // load when the tab is first opened, then keep it fresh on each visit
  const tabButton = document.querySelector('.dash-tab[data-tab="friends"]');
  if (tabButton) tabButton.addEventListener('click', refresh);

  dateInput.value = isoDate(new Date());
});
