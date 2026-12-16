/* =============================================
   Adventure Friends — booking page
   =============================================
   Renders the catalogue from the server, so adding a ninth friend never means editing
   this file. Availability is fetched whenever the date changes, and again after a
   booking, because somebody else may have taken a slot while the form was open.
   ============================================= */

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('frForm');
  if (!form) return;

  const els = {
    friends: document.getElementById('frFriends'),
    slots: document.getElementById('frSlots'),
    includes: document.getElementById('frIncludes'),
    outfits: document.getElementById('frOutfits'),
    price: document.getElementById('frPrice'),
    date: document.getElementById('frDate'),
    error: document.getElementById('frError'),
    submit: document.getElementById('frSubmit'),
    done: document.getElementById('frDone'),
    certFriend: document.getElementById('frCertFriend'),
    certPhoto: document.getElementById('frCertPhoto'),
    certChild: document.getElementById('frCertChild'),
    certWhen: document.getElementById('frCertWhen'),
    slotsEmpty: document.getElementById('frSlotsEmpty'),
    opening: document.getElementById('frOpening'),
    childName: document.getElementById('frChildName'),
    heart: document.getElementById('frHeart'),
    heartPhoto: document.getElementById('frHeartPhoto'),
    sumFriend: document.getElementById('frSumFriend'),
    sumWhen: document.getElementById('frSumWhen'),
    sumChild: document.getElementById('frSumChild'),
    sumPrice: document.getElementById('frSumPrice'),
  };

  // One picture per line of the catalogue's `experience` list, in the same order.
  const NAVY = 'stroke="#0B1D36" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';
  const HEART = 'M32 54C14 41 7 32 7 22 7 14 13 9 20 9c5 0 9 3 12 8 3-5 7-8 12-8 7 0 13 5 13 13 0 10-7 19-25 32z';
  const INCLUDE_ICONS = [
    // teddy
    `<circle cx="15" cy="17" r="9" fill="#E2A14A" ${NAVY}/><circle cx="49" cy="17" r="9" fill="#E2A14A" ${NAVY}/><circle cx="32" cy="34" r="23" fill="#F0BB6C" ${NAVY}/><ellipse cx="32" cy="42" rx="11" ry="8.5" fill="#FFF0C2"/><circle cx="23" cy="31" r="2.8" fill="#0B1D36"/><circle cx="41" cy="31" r="2.8" fill="#0B1D36"/><path d="M28.5 38h7L32 42z" fill="#0B1D36"/><path d="M32 42v2.5M27 46q5 3.5 10 0" fill="none" ${NAVY} style="stroke-width:2"/>`,
    // stitched heart
    `<path d="${HEART}" fill="#C8102E" ${NAVY}/><path d="M32 47C18 37 12.500 30 12.500 22.500c0-5 3.500-8 7.500-8 5 0 8.500 3.500 12 10 3.500-6.500 7-10 12-10 4 0 7.500 3 7.500 8C51.500 30 46 37 32 47z" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="4 3"/>`,
    // bag
    `<path d="M22 22v-4a10 10 0 0 1 20 0v4" fill="none" ${NAVY}/><path d="M11 22h42l4 36H7z" fill="#5FB4EC" ${NAVY}/><path d="M32 50c-7-5-10-8.500-10-12.500 0-3 2.300-5 5-5 2 0 3.800 1.200 5 3.300 1.200-2.100 3-3.300 5-3.300 2.700 0 5 2 5 5 0 4-3 7.500-10 12.500z" fill="#fff"/>`,
    // birth certificate
    `<rect x="8" y="7" width="48" height="42" rx="4" fill="#FFF0C2" ${NAVY}/><path d="M17 18h30M17 26h30M17 34h15" fill="none" ${NAVY}/><path d="M39 44l-3 15 8-4 8 4-3-15" fill="#C8102E" ${NAVY}/><circle cx="44" cy="40" r="8" fill="#FFC72C" ${NAVY}/>`,
    // castle
    `<path d="M6 58V22h5v5h5v-5h5v12h6v-5h10v5h6V22h5v5h5v-5h5v36z" fill="#B4BEF7" ${NAVY}/><path d="M25 58V49a7 7 0 0 1 14 0v9z" fill="#0B1D36"/><path d="M32 29V8" fill="none" ${NAVY}/><path d="M32 7l13 5-13 5z" fill="#C8102E" ${NAVY}/>`,
  ];
  const SEAL = `<svg viewBox="0 0 64 60"><path d="${HEART}" fill="#C8102E" stroke="#fff" stroke-width="4"/><path d="M21 30l8 8 15-16" fill="none" stroke="#fff" stroke-width="5.500" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  let catalogue = null;
  let chosenFriend = null;
  let chosenSlot = null;
  const submitLabel = els.submit.innerHTML;

  const lang = () => document.documentElement.getAttribute('data-lang') || 'hr';
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };
  const money = (n) => Number(n).toFixed(2).replace('.', ',') + '\u00A0€';

  /** Local YYYY-MM-DD — never toISOString(), which shifts the date in our timezone. */
  function isoDate(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function croDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}.` : iso || '';
  }

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** The anchor price the law asks for beside every advertised price (NN 101/2026). */
  function anchorNote(price) {
    const [y, m, d] = catalogue.anchorDate.split('-').map(Number);
    return `<small class="fr-anchor"><span data-hr>Cijena na ${d}.${m}.${y}.: ${money(price)}</span>`
      + `<span data-en>Price on ${d} ${MONTHS[m - 1]} ${y}: ${money(price)}</span></small>`;
  }

  function showError(message) {
    els.error.textContent = message;
    els.error.style.display = 'block';
    els.error.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function clearError() { els.error.style.display = 'none'; }

  // ---------- render ----------
  function renderIncludes() {
    const { hr, en } = catalogue.experience;
    els.includes.innerHTML = hr.map((text, i) => `
      <li>
        <svg viewBox="0 0 64 64" aria-hidden="true">${INCLUDE_ICONS[i] || INCLUDE_ICONS[1]}</svg>
        <span data-hr>${esc(text)}</span><span data-en>${esc(en[i])}</span>
      </li>`).join('');
    els.price.textContent = money(catalogue.price);
    els.sumPrice.innerHTML = money(catalogue.price) + anchorNote(catalogue.anchor);
  }

  function renderFriends() {
    els.friends.innerHTML = catalogue.friends.map((f) => `
      <label class="fr-friend" data-friend-id="${esc(f.id)}">
        <input type="radio" name="friend_id" value="${esc(f.id)}">
        <span class="fr-seal" aria-hidden="true">${SEAL}</span>
        <span class="fr-photo"><img src="images/friends/${esc(f.photo)}" alt="" loading="lazy" width="600" height="600"></span>
        <span class="fr-friend-text">
          <span class="fr-friend-name"><span data-hr>${esc(f.nameHr)}</span><span data-en>${esc(f.nameEn)}</span></span>
          <span class="fr-friend-price">${money(catalogue.price)}${anchorNote(catalogue.anchor)}</span>
        </span>
      </label>`).join('');

    // `change` rather than `click`, so arrow keys choose a friend too.
    els.friends.addEventListener('change', (e) => chooseFriend(e.target.value));

    // The homepage links each friend here as ?friend=friend_leo.
    const wanted = new URLSearchParams(window.location.search).get('friend');
    if (catalogue.friends.some((f) => f.id === wanted)) {
      els.friends.querySelector(`input[value="${wanted}"]`).checked = true;
      chooseFriend(wanted);
      form.scrollIntoView({ block: 'start' });
    }
  }

  function chooseFriend(id) {
    chosenFriend = id;
    els.friends.querySelectorAll('.fr-friend').forEach((c) => c.classList.toggle('is-chosen', c.getAttribute('data-friend-id') === id));
    clearError();
    renderTicket();
  }

  function renderOutfits() {
    els.outfits.innerHTML = catalogue.outfits.map((tier) => `
      <div class="fr-tag${tier.items.length > 3 ? ' is-wide' : ''}">
        <h3 data-hr>${esc(tier.titleHr)}</h3>
        <h3 data-en>${esc(tier.titleEn)}</h3>
        <span class="fr-tag-price">${money(tier.price)}${anchorNote(tier.anchor)}</span>
        <ul>
          ${tier.items.map((i) => `<li${i.available ? '' : ' class="is-out"'}><span data-hr>${esc(i.nameHr)}${i.available ? '' : ' (trenutno nema)'}</span><span data-en>${esc(i.nameEn)}${i.available ? '' : ' (out of stock)'}</span></li>`).join('')}
        </ul>
      </div>`).join('');
  }

  // ---------- the ticket and the heart ----------
  // Friend, time and name each fill a third of the heart.
  function renderTicket() {
    if (!catalogue) return;
    const hr = lang() === 'hr';
    const friend = catalogue.friends.find((f) => f.id === chosenFriend);
    const child = els.childName.value.trim();
    const when = chosenSlot ? croDate(els.date.value) + (hr ? ' u ' : ' at ') + chosenSlot : '';
    const line = (el, value, empty) => {
      el.textContent = value || empty;
      el.classList.toggle('is-empty', !value);
    };
    line(els.sumFriend, friend && (hr ? friend.nameHr : friend.nameEn), hr ? 'još nije odabran' : 'not chosen yet');
    line(els.sumWhen, when, hr ? 'još nije odabran' : 'not chosen yet');
    line(els.sumChild, child, hr ? 'upišite ime' : 'add a name');

    els.heartPhoto.hidden = !friend;
    if (friend) els.heartPhoto.src = 'images/friends/' + friend.photo;
    els.heart.setAttribute('data-fill', String([friend, chosenSlot, child].filter(Boolean).length));
  }
  els.childName.addEventListener('input', renderTicket);
  new MutationObserver(renderTicket).observe(document.documentElement, { attributes: true, attributeFilter: ['data-lang'] });

  function renderSlots(slots) {
    els.slots.innerHTML = slots.map((s) => `
      <button type="button" class="fr-slot" data-slot="${esc(s.slot)}" ${s.available ? '' : 'disabled'}
              aria-label="${esc(s.slot)}${s.available ? '' : ' — zauzeto'}">${esc(s.slot)}</button>`).join('');

    els.slots.querySelectorAll('.fr-slot').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenSlot = btn.getAttribute('data-slot');
        els.slots.querySelectorAll('.fr-slot').forEach((b) => {
          b.classList.toggle('is-chosen', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        });
        clearError();
        renderTicket();
      });
    });
  }

  function placeholderSlots() {
    els.slots.innerHTML = (catalogue ? catalogue.slots : []).map(
      (s) => `<button type="button" class="fr-slot" disabled>${esc(s)}</button>`).join('');
  }

  // ---------- availability ----------
  async function loadAvailability(wanted = els.date.value) {
    const date = wanted;
    const before = els.date.value;
    chosenSlot = null;
    renderTicket();
    els.slotsEmpty.hidden = true;
    if (!date) { placeholderSlots(); return; }
    try {
      const res = await fetch(`/api/friends/availability?date=${encodeURIComponent(date)}`);
      const data = await res.json();
      if (!res.ok || !data.success) { placeholderSlots(); return; }
      if (before !== els.date.value) return; // the date was changed again while this was loading
      els.date.value = data.date;
      renderSlots(data.slots);
      const [hr, en] = EMPTY_DAY[data.shut || 'full'];
      els.slotsEmpty.innerHTML = `<span data-hr>${hr}</span><span data-en>${en}</span>`;
      els.slotsEmpty.hidden = data.slots.some((s) => s.available);
    } catch {
      placeholderSlots();
    }
  }

  // ---------- submit ----------
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearError();

    const hr = lang() === 'hr';
    if (!chosenFriend) return showError(hr ? 'Odaberite svog Adventure Frienda.' : 'Please choose your Adventure Friend.');
    if (!els.date.value) return showError(hr ? 'Odaberite datum.' : 'Please choose a date.');
    if (!chosenSlot) return showError(hr ? 'Odaberite termin.' : 'Please choose a time.');

    const payload = {
      friend_id: chosenFriend,
      date: els.date.value,
      slot: chosenSlot,
      parent_name: document.getElementById('frParentName').value.trim(),
      parent_phone: document.getElementById('frPhone').value.trim(),
      parent_email: document.getElementById('frEmail').value.trim(),
      child_name: document.getElementById('frChildName').value.trim(),
      child_age: document.getElementById('frChildAge').value,
      notes: document.getElementById('frNotes').value.trim(),
    };

    if (!payload.parent_name || !payload.parent_phone || !payload.parent_email || !payload.child_name) {
      return showError(hr ? 'Ispunite sva obavezna polja.' : 'Please fill in all required fields.');
    }

    els.submit.disabled = true;
    els.submit.textContent = hr ? 'Šaljemo...' : 'Sending...';

    try {
      const csrf = await fetch('/api/csrf-token').then((r) => r.json());
      const res = await fetch('/api/friends/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.token },
        body: JSON.stringify(payload),
      });
      const result = await res.json();

      if (!res.ok || !result.success) {
        els.submit.disabled = false;
        els.submit.innerHTML = submitLabel;
        // Somebody may have taken the slot while the form was open.
        if (res.status === 409) await loadAvailability();
        return showError(result.error || (hr ? 'Nešto je pošlo po zlu. Pokušajte ponovno.' : 'Something went wrong. Please try again.'));
      }

      showCertificate(result.booking);
    } catch {
      els.submit.disabled = false;
      els.submit.innerHTML = submitLabel;
      showError(hr ? 'Greška u mreži — pokušajte ponovno.' : 'Network error — please try again.');
    }
  });

  function showCertificate(booking) {
    const friend = catalogue.friends.find((f) => f.id === booking.friend_id);
    const hr = lang() === 'hr';
    els.certFriend.textContent = hr ? booking.friendNameHr : booking.friendNameEn;
    if (friend) {
      els.certPhoto.src = 'images/friends/' + friend.photo;
      els.certPhoto.alt = friend.nameEn;
    }
    // Croatian would need the accusative after "za" (Luka -> Luku), and names cannot be
    // declined reliably, so the certificate shows the name on its own under a label.
    els.certChild.textContent = booking.child_name;
    els.certWhen.textContent = croDate(booking.booking_date) + (hr ? ' u ' : ' at ') + booking.slot;

    form.style.display = 'none';
    els.done.style.display = 'block';
    els.done.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  document.getElementById('frPrint').addEventListener('click', () => window.print());
  document.getElementById('frAgain').addEventListener('click', () => {
    form.reset();
    chosenFriend = null;
    chosenSlot = null;
    els.friends.querySelectorAll('.fr-friend').forEach((c) => c.classList.remove('is-chosen'));
    els.submit.disabled = false;
    els.submit.innerHTML = submitLabel;
    els.done.style.display = 'none';
    form.style.display = 'block';
    openFirstFreeDay();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const EMPTY_DAY = {
    closed: ['Taj dan smo zatvoreni. Odaberite drugi datum.', 'We are closed on that day. Choose another date.'],
    not_open_yet: ['Taj dan još nismo otvoreni. Odaberite kasniji datum.', 'We are not open yet on that day. Choose a later date.'],
    full: ['Za taj dan nema slobodnih termina. Odaberite drugi datum.', 'No free times left on this day. Choose another date.'],
  };

  function setDateLimits() {
    const today = new Date();
    const limit = new Date(today);
    limit.setMonth(limit.getMonth() + 6);
    els.date.min = catalogue.opensOn || isoDate(today);
    els.date.max = isoDate(limit);
  }

  /** Start on the first day that still has a free time, past closed days and the opening day. */
  async function openFirstFreeDay() {
    setDateLimits();
    els.date.value = '';
    await loadAvailability('first');
  }

  // ---------- start ----------
  (async () => {
    try {
      const res = await fetch('/api/friends/catalogue');
      catalogue = await res.json();
      if (!catalogue || !catalogue.success) throw new Error('catalogue unavailable');
      renderIncludes();
      OpeningNotice.show(els.opening, catalogue.opensOn);
      renderFriends();
      renderOutfits();
      renderTicket();
      await openFirstFreeDay();
    } catch {
      showError('Trenutno ne možemo učitati ponudu. Osvježite stranicu. / We cannot load the offer right now — please refresh.');
    }
  })();

  els.date.addEventListener('change', () => loadAvailability());
});
