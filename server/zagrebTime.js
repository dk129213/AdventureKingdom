// The Kingdom's own clock. The host's clock may be set to another zone, and both the price
// list ("by 08:00") and the appointments depend on what time it is in Srebreno.

const formatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Zagreb',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** { date: "2026-12-16", time: "07:30" } */
function zagrebNow(when = new Date()) {
  const [date, time] = formatter.format(when).split(' ');
  return { date, time };
}

module.exports = { zagrebNow };
