/* =============================================
   "We open on Friday" — shown on the homepage and the booking page until the opening day
   the owner picked in the admin. The server sends no date once we are open, so the notice
   disappears by itself.
   ============================================= */

const OpeningNotice = (() => {
  const DAYS_HR = ['u nedjelju', 'u ponedjeljak', 'u utorak', 'u srijedu', 'u četvrtak', 'u petak', 'u subotu'];
  const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function show(el, date) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
    if (!el || !m) return;
    const weekday = new Date(+m[1], +m[2] - 1, +m[3]).getDay();
    el.innerHTML = `<span data-hr>Otvaramo ${DAYS_HR[weekday]}, ${+m[3]}.${+m[2]}.${m[1]}. Termin možeš rezervirati već sada.</span>`
      + `<span data-en>We open on ${DAYS_EN[weekday]}, ${+m[3]} ${MONTHS_EN[m[2] - 1]} ${m[1]}. You can book your time now.</span>`;
    el.hidden = false;
  }
  return { show };
})();
