// --- Adventure Friends: e-mails ---
//
// The same three messages a birthday reservation gets, kept in their own file with their own
// transporter so the two features cannot break each other:
//
//   1. to the owners, when a request arrives      -> notifyFriendOwner
//   2. to the customer, when a request arrives    -> notifyFriendCustomer
//   3. to the customer, when it is confirmed or
//      rejected in the dashboard                  -> notifyFriendStatus
//
// They use the mailbox the birthday e-mails use (SMTP_EMAIL / SMTP_PASSWORD) and reach the
// owners at NOTIFY_EMAIL, so there is nothing new to set up on the server. When SMTP is not
// configured (the development copy leaves it blank on purpose) nothing is sent and nothing
// throws -- the booking still succeeds.

const nodemailer = require('nodemailer');
const dns = require('dns');
const { FRIEND_PRICE, EXPERIENCE } = require('./friendsCatalogue');

dns.setDefaultResultOrder('ipv4first');

const configured = Boolean(process.env.SMTP_EMAIL && process.env.SMTP_PASSWORD);

const transporter = configured
  ? nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: process.env.SMTP_EMAIL, pass: process.env.SMTP_PASSWORD },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
      family: 4,
    })
  : null;

const SITE = 'https://adventurekingdom.hr';
const ADDRESS = 'Šetalište dr. Franje Tuđmana 4a, 20207 Srebreno';
const PHONE = '+385 91 532 8953';

const NAVY = '#0B1D36';
const RED = '#C8102E';
const GOLD = '#FFC72C';
const SOFT = '#45556F';

function esc(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const DAYS_HR = ['nedjelja', 'ponedjeljak', 'utorak', 'srijeda', 'četvrtak', 'petak', 'subota'];
const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12-20" -> { short: "20.12.2026.", hr: "nedjelja, 20.12.2026.", en: "Sunday, 20 December 2026" } */
function dates(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return { short: String(iso || ''), hr: String(iso || ''), en: String(iso || '') };
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const short = `${d}.${mo}.${y}.`;
  return { short, hr: `${DAYS_HR[day]}, ${short}`, en: `${DAYS_EN[day]}, ${d} ${MONTHS_EN[mo - 1]} ${y}` };
}

function money(value) {
  return Number(value).toFixed(2).replace('.', ',') + ' €';
}

// ---------- building blocks ----------
const p = (html, extra = '') => `<p style="margin:0 0 14px;color:${SOFT};font-size:16px;line-height:1.55;${extra}">${html}</p>`;

/** Label/value rows. Values are HTML, so escape them before they get here. */
function rows(list) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:16px;">${
    list.filter(Boolean).map(([label, value]) => `
      <tr>
        <td style="padding:8px 14px 8px 0;color:${SOFT};vertical-align:top;width:34%;border-bottom:1px solid #E3E8F0;">${label}</td>
        <td style="padding:8px 0;color:${NAVY};font-weight:bold;vertical-align:top;border-bottom:1px solid #E3E8F0;">${value}</td>
      </tr>`).join('')}
    </table>`;
}

function layout({ band, bandColour = RED, body }) {
  return `
  <div style="background:#F2F5FA;padding:20px 10px;font-family:Arial,Helvetica,sans-serif;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;">
      <div style="background:${GOLD};padding:22px;text-align:center;">
        <img src="${SITE}/images/friends/adventure-friends-email.png" width="160" alt="Adventure Friends" style="display:inline-block;border:0;width:160px;height:auto;color:${NAVY};font-size:24px;font-weight:bold;">
      </div>
      <div style="background:${bandColour};color:#ffffff;padding:16px 24px;text-align:center;font-size:20px;line-height:1.35;font-weight:bold;">${band}</div>
      <div style="padding:28px 24px;">${body}</div>
      <div style="background:${NAVY};padding:20px 24px;text-align:center;color:#ffffff;font-size:14px;line-height:1.6;">
        <strong style="color:${GOLD};">Adventure Kingdom</strong><br>${ADDRESS}<br>${PHONE} &nbsp; Instagram @adventure_kingdom
      </div>
    </div>
  </div>`;
}

const divider = '<div style="border-top:2px dashed #CBD4E1;margin:28px 0;"></div>';
const heading = (text) => `<h2 style="margin:0 0 12px;color:${NAVY};font-size:20px;line-height:1.3;">${text}</h2>`;
const bullets = (items) => `<ul style="margin:0 0 4px;padding-left:20px;color:${SOFT};font-size:16px;line-height:1.6;">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;

function bookingRows(b, lang) {
  const hr = lang === 'hr';
  const d = dates(b.booking_date);
  return rows([
    [hr ? 'Prijatelj' : 'Friend', esc(hr ? b.friendNameHr : b.friendNameEn)],
    [hr ? 'Dijete' : 'Child', esc(b.child_name)],
    [hr ? 'Dan' : 'Day', esc(hr ? d.hr : d.en)],
    [hr ? 'Vrijeme' : 'Time', esc(b.slot)],
    [hr ? 'Cijena' : 'Price', esc(money(b.price ?? FRIEND_PRICE))],
  ]);
}

// ---------- the three messages ----------
function ownerMail(b) {
  const d = dates(b.booking_date);
  return {
    to: process.env.NOTIFY_EMAIL || process.env.SMTP_EMAIL,
    replyTo: b.parent_email,
    subject: `Adventure Friends #${b.id}: ${b.child_name}, ${d.short} u ${b.slot}`,
    html: layout({
      band: 'Nova Adventure Friends rezervacija',
      body: `
        ${rows([
          ['Broj', `#${esc(b.id)}`],
          ['Termin', `${esc(d.hr)} u ${esc(b.slot)}`],
          ['Prijatelj', esc(b.friendNameHr)],
          ['Dijete', esc(b.child_name) + (b.child_age ? ` (${esc(b.child_age)} god.)` : '')],
          ['Roditelj', esc(b.parent_name)],
          ['Telefon', `<a href="tel:${esc(String(b.parent_phone).replace(/[^\d+]/g, ''))}" style="color:${RED};">${esc(b.parent_phone)}</a>`],
          ['E-mail', `<a href="mailto:${esc(b.parent_email)}" style="color:${RED};">${esc(b.parent_email)}</a>`],
          b.notes ? ['Napomena', esc(b.notes)] : null,
          ['Cijena', esc(money(b.price ?? FRIEND_PRICE))],
        ])}
        <p style="margin:24px 0 0;text-align:center;">
          <a href="${SITE}/admin" style="display:inline-block;background:${RED};color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:14px 26px;border-radius:999px;">Potvrdi ili odbij u admin panelu</a>
        </p>
        ${p('Otvorite karticu Adventure Friends. Kupac automatski dobiva e-mail kad rezervaciju potvrdite ili odbijete.', 'margin:16px 0 0;text-align:center;font-size:14px;')}`,
    }),
  };
}

function customerMail(b) {
  return {
    to: b.parent_email,
    subject: `Zaprimili smo vaš zahtjev / We have your request - Adventure Friends #${b.id}`,
    html: layout({
      band: 'Zahtjev zaprimljen / Request received',
      body: `
        ${heading(`Hvala vam, ${esc(b.parent_name)}!`)}
        ${p('Zaprimili smo vaš zahtjev za Adventure Friends. Termin još <strong>nije potvrđen</strong>: pregledat ćemo ga i javiti vam se u najkraćem roku.')}
        ${bookingRows(b, 'hr')}
        ${p('U cijenu je uključeno:', 'margin:20px 0 6px;')}
        ${bullets(EXPERIENCE.hr)}
        ${p('Plaćanje je isključivo osobno, na licu mjesta.', 'margin:14px 0 0;')}
        ${divider}
        ${heading(`Thank you, ${esc(b.parent_name)}!`)}
        ${p('We have received your Adventure Friends request. The time is <strong>not confirmed yet</strong>: we will check it and get back to you as soon as possible.')}
        ${bookingRows(b, 'en')}
        ${p('The price includes:', 'margin:20px 0 6px;')}
        ${bullets(EXPERIENCE.en)}
        ${p('Payment is made in person only, at the venue.', 'margin:14px 0 0;')}`,
    }),
  };
}

function statusMail(b) {
  const ok = b.status === 'confirmed';
  const d = dates(b.booking_date);
  const reason = b.rejection_reason ? esc(b.rejection_reason) : '';
  const again = `${SITE}/adventure-friends`;
  return {
    to: b.parent_email,
    subject: ok
      ? `Termin potvrđen / Booking confirmed - Adventure Friends #${b.id}`
      : `Termin nije potvrđen / Booking declined - Adventure Friends #${b.id}`,
    html: layout({
      band: ok ? 'Vaš termin je potvrđen! / Your booking is confirmed!' : 'Termin nije potvrđen / Booking declined',
      bandColour: ok ? '#1E7F4F' : NAVY,
      body: ok ? `
        ${heading(`Vidimo se, ${esc(b.child_name)}!`)}
        ${p('Vaš Adventure Friends termin je <strong>potvrđen</strong>.')}
        ${bookingRows(b, 'hr')}
        ${p(`Čekamo vas na adresi ${ADDRESS}. Izrada traje 15 minuta, a zatim slijedi sat vremena igre. Plaćanje je osobno, na licu mjesta.`, 'margin:20px 0 14px;')}
        ${p(`Ako ne možete doći, javite nam se na ${PHONE}.`, 'margin:0;')}
        ${divider}
        ${heading(`See you soon, ${esc(b.child_name)}!`)}
        ${p('Your Adventure Friends booking is <strong>confirmed</strong>.')}
        ${bookingRows(b, 'en')}
        ${p(`You will find us at ${ADDRESS}. Making your friend takes 15 minutes, then an hour of play follows. Payment is in person, at the venue.`, 'margin:20px 0 14px;')}
        ${p(`If you cannot come, please call us on ${PHONE}.`, 'margin:0;')}` : `
        ${heading(`Poštovani/a ${esc(b.parent_name)},`)}
        ${p(`nažalost, ne možemo potvrditi vaš Adventure Friends termin: <strong>${esc(d.hr)} u ${esc(b.slot)}</strong>.`)}
        ${reason ? p(`<strong>Razlog:</strong> ${reason}`) : ''}
        ${p(`Rado ćemo vas ugostiti u drugom terminu. <a href="${again}" style="color:${RED};font-weight:bold;">Odaberite novi termin</a> ili nas nazovite na ${PHONE}.`, 'margin:0;')}
        ${divider}
        ${heading(`Dear ${esc(b.parent_name)},`)}
        ${p(`unfortunately we cannot confirm your Adventure Friends booking for <strong>${esc(d.en)} at ${esc(b.slot)}</strong>.`)}
        ${reason ? p(`<strong>Reason:</strong> ${reason}`) : ''}
        ${p(`We would love to see you at another time. <a href="${again}" style="color:${RED};font-weight:bold;">Choose a new time</a> or call us on ${PHONE}.`, 'margin:0;')}`,
    }),
  };
}

// ---------- sending ----------
async function send(mail, label) {
  if (!transporter) {
    console.log(`Adventure Friends: SMTP not configured, ${label} not sent.`);
    return;
  }
  try {
    await transporter.sendMail({ from: `"Adventure Kingdom" <${process.env.SMTP_EMAIL}>`, ...mail });
    console.log(`Adventure Friends: ${label} sent.`);
  } catch (err) {
    console.error(`Adventure Friends: ${label} failed:`, err.message);
  }
}

async function notifyFriendOwner(b) {
  if (b) await send(ownerMail(b), `owner notification for #${b.id}`);
}

async function notifyFriendCustomer(b) {
  if (b && b.parent_email) await send(customerMail(b), `customer receipt for #${b.id}`);
}

async function notifyFriendStatus(b) {
  if (b && b.parent_email) await send(statusMail(b), `${b.status} e-mail for #${b.id}`);
}

module.exports = { notifyFriendOwner, notifyFriendCustomer, notifyFriendStatus, ownerMail, customerMail, statusMail };
