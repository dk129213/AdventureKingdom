// --- Adventure Friends: e-mails ---
//
// Its own transporter, built the same way as server/email.js, so the two features cannot
// break each other. When SMTP is not configured (the development copy leaves it blank on
// purpose) nothing is sent and nothing throws -- the booking still succeeds.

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

function esc(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** "2026-12-20" -> "20.12.2026." */
function croDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}.` : String(iso || '');
}

function money(value) {
  return Number(value).toFixed(2).replace('.', ',');
}

async function send(options, label) {
  if (!transporter) {
    console.log(`Adventure Friends: SMTP not configured, ${label} not sent.`);
    return;
  }
  await transporter.sendMail({ from: `"Adventure Kingdom" <${process.env.SMTP_EMAIL}>`, ...options });
  console.log(`Adventure Friends: ${label} sent.`);
}

// --- to the owner: a new appointment has come in ---
async function notifyFriendOwner(booking) {
  const b = booking;
  if (!b) return;
  try {
    await send({
      to: process.env.NOTIFY_EMAIL || process.env.SMTP_EMAIL,
      subject: `Adventure Friends #${b.id} — ${croDate(b.booking_date)} u ${b.slot}`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
          <div style="background:#1A3A8F;color:#FFD700;padding:20px;border-radius:12px 12px 0 0;">
            <h2 style="margin:0;font-size:20px;">Nova Adventure Friends rezervacija</h2>
          </div>
          <div style="background:white;padding:24px;border:1px solid #e0e0e0;border-top:none;">
            <table style="width:100%;border-collapse:collapse;font-size:15px;">
              <tr><td style="padding:8px 0;font-weight:bold;color:#555;">Termin:</td><td style="padding:8px 0;"><strong>${esc(croDate(b.booking_date))} u ${esc(b.slot)}</strong></td></tr>
              <tr><td style="padding:8px 0;font-weight:bold;color:#555;">Prijatelj:</td><td style="padding:8px 0;">${esc(b.friendNameHr)} / ${esc(b.friendNameEn)}</td></tr>
              <tr><td colspan="2" style="border-top:1px solid #e0e0e0;padding:4px 0;"></td></tr>
              <tr><td style="padding:8px 0;font-weight:bold;color:#555;">Dijete:</td><td style="padding:8px 0;">${esc(b.child_name)}${b.child_age ? ` (${esc(b.child_age)} god.)` : ''}</td></tr>
              <tr><td style="padding:8px 0;font-weight:bold;color:#555;">Roditelj:</td><td style="padding:8px 0;">${esc(b.parent_name)}</td></tr>
              <tr><td style="padding:8px 0;font-weight:bold;color:#555;">Telefon:</td><td style="padding:8px 0;"><a href="tel:${esc(b.parent_phone)}">${esc(b.parent_phone)}</a></td></tr>
              <tr><td style="padding:8px 0;font-weight:bold;color:#555;">E-mail:</td><td style="padding:8px 0;"><a href="mailto:${esc(b.parent_email)}">${esc(b.parent_email)}</a></td></tr>
              ${b.notes ? `<tr><td style="padding:8px 0;font-weight:bold;color:#555;">Napomena:</td><td style="padding:8px 0;">${esc(b.notes)}</td></tr>` : ''}
              <tr><td colspan="2" style="border-top:1px solid #e0e0e0;padding:4px 0;"></td></tr>
              <tr><td style="padding:8px 0;font-weight:bold;color:#555;">Iznos:</td><td style="padding:8px 0;font-size:18px;font-weight:bold;color:#27AE60;">${esc(money(b.price ?? FRIEND_PRICE))}&#8364;</td></tr>
            </table>
            <p style="color:#888;font-size:13px;margin-top:20px;">Obitelj čeka vaš poziv — javite im se u najkraćem roku.</p>
          </div>
        </div>`,
    }, `owner notification for #${b.id}`);
  } catch (err) {
    console.error('Adventure Friends owner e-mail failed:', err.message);
  }
}

// --- to the customer: the certificate, and the promise of a call ---
async function notifyFriendCustomer(booking) {
  const b = booking;
  if (!b || !b.parent_email) return;
  const listHr = EXPERIENCE.hr.map((x) => `<li style="margin:4px 0;">${esc(x)}</li>`).join('');
  const listEn = EXPERIENCE.en.map((x) => `<li style="margin:4px 0;">${esc(x)}</li>`).join('');
  try {
    await send({
      to: b.parent_email,
      subject: `Vaš Adventure Friend čeka / Your Adventure Friend is waiting — #${b.id}`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
          <div style="background:#1A3A8F;padding:24px;border-radius:12px 12px 0 0;text-align:center;">
            <h1 style="margin:0;color:#FFD700;font-size:24px;">Adventure Kingdom</h1>
            <p style="margin:8px 0 0;color:#fff;opacity:0.9;">Adventure Friends</p>
          </div>
          <div style="background:#FFF8EE;padding:28px;border:1px solid #e8dcc8;border-top:none;">

            <div style="background:white;border:2px dashed #E8A33D;border-radius:12px;padding:22px;text-align:center;">
              <p style="margin:0 0 6px;letter-spacing:2px;font-size:12px;color:#9a8b74;">REZERVACIJA ZAPRIMLJENA</p>
              <h2 style="margin:4px 0 14px;color:#1A3A8F;font-size:22px;">${esc(b.friendNameHr)}</h2>
              <p style="margin:2px 0;color:#333;font-size:16px;">za <strong>${esc(b.child_name)}</strong></p>
              <p style="margin:10px 0 0;color:#333;font-size:17px;"><strong>${esc(croDate(b.booking_date))}</strong> u <strong>${esc(b.slot)}</strong></p>
              <p style="margin:12px 0 0;color:#27AE60;font-weight:bold;font-size:18px;">${esc(money(b.price ?? FRIEND_PRICE))}&#8364;</p>
            </div>

            <p style="color:#555;line-height:1.6;margin-top:22px;">
              Hvala vam! Zaprimili smo vašu rezervaciju i <strong>javit ćemo vam se u najkraćem roku</strong> kako bismo je potvrdili.
            </p>
            <p style="color:#555;line-height:1.6;margin:0;">U cijenu je uključeno:</p>
            <ul style="color:#555;line-height:1.6;">${listHr}</ul>

            <div style="border-top:2px solid #e8dcc8;margin:24px 0;"></div>

            <p style="color:#555;line-height:1.6;">
              Thank you! We have received your booking and <strong>we will get back to you as soon as possible</strong> to confirm it.
            </p>
            <p style="color:#555;line-height:1.6;margin:0;">The price includes:</p>
            <ul style="color:#555;line-height:1.6;">${listEn}</ul>

            <p style="color:#333;margin-top:22px;">
              <strong>Telefon:</strong> +385 91 532 8953<br>
              <strong>Instagram:</strong> @adventure_kingdom
            </p>
          </div>
        </div>`,
    }, `customer confirmation for #${b.id}`);
  } catch (err) {
    console.error('Adventure Friends customer e-mail failed:', err.message);
  }
}

module.exports = { notifyFriendOwner, notifyFriendCustomer };
