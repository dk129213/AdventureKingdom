/* =============================================
   Adventure Friends on the homepage
   =============================================
   Two things: the row of friends in the #adventure-friends section, read from the same
   catalogue as the booking page, and the lion who peeks in from the left edge.
   ============================================= */

document.addEventListener('DOMContentLoaded', () => {
  // ---------- the row of friends ----------
  const row = document.getElementById('friendsPromoRow');
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };

  if (row) {
    fetch('/api/friends/catalogue')
      .then((r) => r.json())
      .then((c) => {
        OpeningNotice.show(document.getElementById('friendsPromoOpening'), c.opensOn);
        row.innerHTML = c.friends.map((f) => `
          <li><a href="/adventure-friends?friend=${encodeURIComponent(f.id)}">
            <span class="friends-promo-window"><img src="images/friends/${esc(f.photo)}" alt="" loading="lazy" width="600" height="600"></span>
            <span data-hr>${esc(f.nameHr)}</span><span data-en>${esc(f.nameEn)}</span>
          </a></li>`).join('');
      })
      .catch(() => { /* the section reads fine without the row */ });
  }

  // ---------- the peeking lion ----------
  const peek = document.getElementById('friendsPeek');
  if (!peek) return;

  // He comes all the way out, with his words, and then settles back. The words only show while
  // he is out, so he comes out again every few seconds (also with "reduce motion" on: the slide
  // is switched off in the styles, but the words still have to be seen). He waits while he is
  // hidden, while the tab is in the background, while the storage notice is up (on phones it
  // covers his corner), and while somebody is already pointing at him.
  const OUT_FOR = 4000;
  const REST_FOR = 8000;
  const banner = () => document.getElementById('cookieBanner');
  const covered = () => { const b = banner(); return !!b && !b.classList.contains('cookie-hidden'); };

  let nextAt = null;                 // when he should next come out; null = not yet on screen
  function greet() { if (nextAt === null) nextAt = Date.now() + 600; }
  setInterval(() => {
    if (nextAt === null || Date.now() < nextAt) return;
    if (peek.classList.contains('is-hidden') || peek.classList.contains('is-out') || document.hidden || covered()) return;
    if (peek.matches(':hover')) { nextAt = Date.now() + REST_FOR; return; }
    peek.classList.add('is-out');
    setTimeout(() => peek.classList.remove('is-out'), OUT_FOR);
    nextAt = Date.now() + OUT_FOR + REST_FOR;
  }, 250);

  // He steps aside where he would be in the way: over his own section, at the contact details
  // and footer, and on phones over the opening screen, where he would cover the two buttons.
  const spots = ['#adventure-friends', '#contact', '.footer'];
  if (window.matchMedia('(max-width: 768px)').matches) spots.push('#hero');

  const inView = new Set();
  const watcher = new IntersectionObserver((entries) => {
    entries.forEach((e) => (e.isIntersecting ? inView.add(e.target) : inView.delete(e.target)));
    const wasAside = peek.classList.contains('is-hidden');
    peek.classList.toggle('is-hidden', inView.size > 0);
    if (inView.size > 0) return;
    greet();
    // Back from stepping aside: say hello again straight away instead of finishing his rest.
    if (wasAside && nextAt !== null) nextAt = Math.min(nextAt, Date.now() + 600);
  }, { rootMargin: '-35% 0px -10% 0px' });
  spots.forEach((sel) => {
    const el = document.querySelector(sel);
    if (el) watcher.observe(el);
  });
});
