/* =============================================
   Adventure Friends on the homepage
   =============================================
   Two things: the row of friends in the #adventure-friends section, read from the same
   catalogue as the booking page, and the lion who peeks in from the right edge.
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

  // Comes all the way out the first time he is on screen, then settles back.
  let greeted = false;
  function greet() {
    if (greeted) return;
    greeted = true;
    setTimeout(() => {
      peek.classList.add('is-out');
      setTimeout(() => peek.classList.remove('is-out'), 3500);
    }, 600);
  }

  // He steps aside where he would be in the way: over his own section, at the contact details
  // and footer, and on phones over the opening screen, where he would cover the two buttons.
  const spots = ['#adventure-friends', '#contact', '.footer'];
  if (window.matchMedia('(max-width: 768px)').matches) spots.push('#hero');

  const inView = new Set();
  const watcher = new IntersectionObserver((entries) => {
    entries.forEach((e) => (e.isIntersecting ? inView.add(e.target) : inView.delete(e.target)));
    peek.classList.toggle('is-hidden', inView.size > 0);
    if (inView.size === 0) greet();
  }, { rootMargin: '-35% 0px -10% 0px' });
  spots.forEach((sel) => {
    const el = document.querySelector(sel);
    if (el) watcher.observe(el);
  });
});
