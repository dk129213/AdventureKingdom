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
  };

  let catalogue = null;
  let chosenFriend = null;
  let chosenSlot = null;

  const lang = () => document.documentElement.getAttribute('data-lang') || 'hr';
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };
  const money = (n) => Number(n).toFixed(2).replace('.', ',') + ' €';

  /** Local YYYY-MM-DD — never toISOString(), which shifts the date in our timezone. */
  function isoDate(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function croDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}.` : iso || '';
  }

  function showError(message) {
    els.error.textContent = message;
    els.error.style.display = 'block';
    els.error.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function clearError() { els.error.style.display = 'none'; }

  // ---------- render ----------
  function renderIncludes() {
    const items = catalogue.experience[lang()] || catalogue.experience.hr;
    els.includes.innerHTML = items.map((x) => `<li>${esc(x)}</li>`).join('');
    els.price.textContent = money(catalogue.price);
  }

  function renderFriends() {
    els.friends.innerHTML = catalogue.friends.map((f) => `
      <label class="fr-friend" data-friend-id="${esc(f.id)}">
        <input type="radio" name="friend_id" value="${esc(f.id)}">
        <span class="fr-seal" aria-hidden="true">&#10003;</span>
        <span class="fr-photo"><img src="images/friends/${esc(f.photo)}" alt="${esc(f.nameEn)}" loading="lazy" width="300" height="300"></span>
        <span class="fr-friend-name" data-hr>${esc(f.nameHr)}</span>
        <span class="fr-friend-name" data-en>${esc(f.nameEn)}</span>
        <span class="fr-friend-price">${money(catalogue.price)}</span>
      </label>`).join('');

    els.friends.querySelectorAll('.fr-friend').forEach((card) => {
      card.addEventListener('click', () => {
        chosenFriend = card.getAttribute('data-friend-id');
        els.friends.querySelectorAll('.fr-friend').forEach((c) => c.classList.toggle('is-chosen', c === card));
        clearError();
      });
    });
  }

  function renderOutfits() {
    els.outfits.innerHTML = catalogue.outfits.map((tier) => `
      <div class="fr-tier">
        <div class="fr-tier-head">
          <h3 data-hr>${esc(tier.titleHr)}</h3>
          <h3 data-en>${esc(tier.titleEn)}</h3>
          <span class="fr-tier-price">${money(tier.price)}</span>
        </div>
        <ul>
          ${tier.items.map((i) => `<li><span data-hr>${esc(i.nameHr)}</span><span data-en>${esc(i.nameEn)}</span></li>`).join('')}
        </ul>
      </div>`).join('');
  }

  function renderSlots(slots) {
    els.slots.innerHTML = slots.map((s) => `
      <button type="button" class="fr-slot" data-slot="${esc(s.slot)}" ${s.available ? '' : 'disabled'}
              aria-label="${esc(s.slot)}${s.available ? '' : ' — zauzeto'}">${esc(s.slot)}</button>`).join('');

    els.slots.querySelectorAll('.fr-slot').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenSlot = btn.getAttribute('data-slot');
        els.slots.querySelectorAll('.fr-slot').forEach((b) => b.classList.toggle('is-chosen', b === btn));
        clearError();
      });
    });
  }

  function placeholderSlots() {
    els.slots.innerHTML = (catalogue ? catalogue.slots : []).map(
      (s) => `<button type="button" class="fr-slot" disabled>${esc(s)}</button>`).join('');
  }

  // ---------- availability ----------
  async function loadAvailability() {
    const date = els.date.value;
    chosenSlot = null;
    if (!date) { placeholderSlots(); return; }
    try {
      const res = await fetch(`/api/friends/availability?date=${encodeURIComponent(date)}`);
      const data = await res.json();
      if (!res.ok || !data.success) { placeholderSlots(); return; }
      renderSlots(data.slots);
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
    const original = els.submit.innerHTML;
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
        els.submit.innerHTML = original;
        // Somebody may have taken the slot while the form was open.
        if (res.status === 409) await loadAvailability();
        return showError(result.error || (hr ? 'Nešto je pošlo po zlu. Pokušajte ponovno.' : 'Something went wrong. Please try again.'));
      }

      showCertificate(result.booking);
    } catch {
      els.submit.disabled = false;
      els.submit.innerHTML = original;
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
    els.done.style.display = 'none';
    form.style.display = 'block';
    setDefaultDate();
    loadAvailability();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function setDefaultDate() {
    const today = new Date();
    const limit = new Date(today);
    limit.setMonth(limit.getMonth() + 6);
    els.date.min = isoDate(today);
    els.date.max = isoDate(limit);
    els.date.value = isoDate(today);
  }

  // ---------- start ----------
  (async () => {
    try {
      const res = await fetch('/api/friends/catalogue');
      catalogue = await res.json();
      if (!catalogue || !catalogue.success) throw new Error('catalogue unavailable');
      renderIncludes();
      renderFriends();
      renderOutfits();
      setDefaultDate();
      await loadAvailability();
      // script.js hides the wrong language at load; anything rendered after that needs it again.
      if (lang() === 'en') {
        document.querySelectorAll('[data-hr]').forEach((el) => { el.style.display = 'none'; });
        document.querySelectorAll('[data-en]').forEach((el) => { el.style.display = ''; });
      }
    } catch {
      showError('Trenutno ne možemo učitati ponudu. Osvježite stranicu. / We cannot load the offer right now — please refresh.');
    }
  })();

  els.date.addEventListener('change', loadAvailability);
});
