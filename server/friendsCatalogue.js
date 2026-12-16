// --- Adventure Friends catalogue ---
//
// The single list of plush friends a parent can book, and the clothing they can buy in
// the shop. Everything reads from here: the booking page renders it, the server prices
// against it, the dashboard resolves names from it, and the published price list is
// generated from it.
//
// Prices come from Adventure_Friends_Price_List_Hats_First.pdf (supplied 15.12.2026).
// The PDF's own "Example customer purchases" table was used to verify them: every one of
// its seven totals equals the tier prices added together, so these figures are confirmed
// rather than read off a misaligned column.

// Every friend costs the same, and the price includes the whole experience.
const FRIEND_PRICE = 30.0;

// The anchor price (sidrena cijena, NN 101/2026) and the day it was set. Adventure Friends did
// not exist on the statutory reference date, 10.9.2026, so -- as with the other services added
// since -- the anchor is the first price, stated as of the day it was set. When a price changes,
// change `price` only: the anchors below stay as they are.
const FRIEND_ANCHOR = 30.0;
const ANCHOR_DATE = '2026-12-15';

// What the €30 buys, spelled out. Shown on the page, because the price only makes sense
// once a parent knows an hour of free play is part of it.
const EXPERIENCE = {
  hr: [
    'Plišani prijatelj po izboru',
    'Posebno srce',
    'Adventure Friends vrećica',
    'Rodni list',
    '1 sat besplatne igre u Adventure Kingdomu',
  ],
  en: [
    'A stuffed animal of your choice',
    'A special heart',
    'An Adventure Friends bag',
    'A birth certificate',
    '1 hour of free play at Adventure Kingdom',
  ],
};

// `photo` is the file under public/images/friends/.
const FRIENDS = [
  { id: 'friend_leo',      nameHr: 'Lav Leo',             nameEn: 'Leo the Lion',          photo: 'friend-leo.jpg' },
  { id: 'friend_rhodes',   nameHr: 'Medo Rhodes',         nameEn: 'Rhodes the Bear',       photo: 'friend-rhodes.jpg' },
  { id: 'friend_koda',     nameHr: 'Haski Koda',          nameEn: 'Koda the Husky',        photo: 'friend-koda.jpg' },
  { id: 'friend_storm',    nameHr: 'Zmaj Storm',          nameEn: 'Storm the Dragon',      photo: 'friend-storm.jpg' },
  { id: 'friend_stardust', nameHr: 'Jednorog Stardust',   nameEn: 'Stardust the Unicorn',  photo: 'friend-stardust.jpg' },
  { id: 'friend_kitkai',   nameHr: 'Klokani Kit i Kai',   nameEn: 'Kit and Kai Kangaroos', photo: 'friend-kitkai.jpg' },
  { id: 'friend_honey',    nameHr: 'Labradorka Honey',    nameEn: 'Honey the Yellow Lab',  photo: 'friend-honey.jpg' },
  { id: 'friend_midnight', nameHr: 'Vuk Midnight',        nameEn: 'Midnight the Wolf',     photo: 'friend-midnight.jpg' },
];

// Clothing and accessories. Shown on the page for information only -- a parent chooses
// these in the shop, not when booking. They are goods rather than services, so they are
// published in their own price list (see server/priceList.js). The `id` ties an item to its
// code, brand, barcode and stock, kept in the database; never change or reuse one.
const OUTFIT_TIERS = [
  {
    id: 'tier_hats', price: 4.5, anchor: 4.5,
    titleHr: 'Kape', titleEn: 'Hats',
    items: [
      { id: 'cap_blue_grey', nameHr: 'Plavo-siva bejzbolska kapa', nameEn: 'Blue & grey baseball cap' },
      { id: 'cap_pink_grey', nameHr: 'Rozo-siva bejzbolska kapa', nameEn: 'Pink & grey baseball cap' },
    ],
  },
  {
    id: 'tier_tshirts', price: 5.0, anchor: 5.0,
    titleHr: 'Osnovne majice', titleEn: 'Basic T-shirts',
    items: [
      { id: 'tshirt_white', nameHr: 'Bijela osnovna majica', nameEn: 'White basic T-shirt' },
      { id: 'tshirt_pink', nameHr: 'Roza osnovna majica', nameEn: 'Pink basic T-shirt' },
    ],
  },
  {
    id: 'tier_shorts', price: 8.0, anchor: 8.0,
    titleHr: 'Kratke hlače', titleEn: 'Shorts',
    items: [
      { id: 'shorts_jean', nameHr: 'Plave traper kratke hlače', nameEn: 'Blue jean shorts' },
      { id: 'shorts_cargo', nameHr: 'Cargo kratke hlače', nameEn: 'Cargo shorts' },
    ],
  },
  {
    id: 'tier_recorder', price: 10.0, anchor: 10.0,
    titleHr: 'Snimač glasa', titleEn: 'Voice recorder',
    items: [
      { id: 'voice_recorder', nameHr: 'Snimač glasa (60 sekundi)', nameEn: 'Voice recorder (60 seconds)' },
    ],
  },
  {
    id: 'tier_standard', price: 15.0, anchor: 15.0,
    titleHr: 'Standardne odjevne kombinacije', titleEn: 'Standard outfits',
    items: [
      { id: 'birthday_boy', nameHr: 'Rođendanska majica s kariranim hlačicama', nameEn: 'Birthday boy T-shirt with plaid shorts' },
      { id: 'football_red', nameHr: 'Crveni nogometni dres', nameEn: 'Red football outfit' },
      { id: 'pajamas_flannel', nameHr: 'Flanelska pidžama', nameEn: 'Flannel pajamas' },
      { id: 'pink_leopard', nameHr: 'Roza leopard kombinacija', nameEn: 'Pink leopard outfit' },
      { id: 'duck_robe', nameHr: 'Ogrtač patka s papučama', nameEn: 'Duck robe with slippers' },
      { id: 'birthday_princess', nameHr: 'Rođendanska princeza s mašnom', nameEn: 'Birthday princess outfit with bow' },
      { id: 'pajamas_satin', nameHr: 'Roza satenska pidžama', nameEn: 'Pink satin pajamas' },
    ],
  },
  {
    id: 'tier_premium', price: 17.0, anchor: 17.0,
    titleHr: 'Premium odjevne kombinacije', titleEn: 'Premium outfits',
    items: [
      { id: 'dino_hoodie', nameHr: 'Dino hoodie i kratke hlače', nameEn: 'Dino hoodie & shorts' },
      { id: 'unicorn_hoodie', nameHr: 'Jednorog hoodie s traper hlačicama', nameEn: 'Unicorn hoodie with jean shorts' },
      { id: 'cowgirl', nameHr: 'Kaubojka s crvenim šeširom', nameEn: 'Cowgirl outfit with red hat' },
      { id: 'snowflake_gown', nameHr: 'Svjetlucava haljina sa snježnom pahuljom', nameEn: 'Sparkle and snowflake gown' },
      { id: 'santa', nameHr: 'Djed Mraz kostim', nameEn: 'Santa costume' },
    ],
  },
];

// --- Appointments ---
// Quarter hours, on the owner's hours. The last appointment ends at closing time, so it starts
// fifteen minutes before: 17:45 on weekdays, 19:15 at the weekend. The hours are also written
// out on the booking page (public/adventure-friends.html); change both together.
const SLOT_MINUTES = 15;
const HOURS = {
  weekday: { open: '15:00', close: '18:00' },
  weekend: { open: '09:00', close: '19:30' },
};
// One child builds at a time, as the owner asked.
const SLOT_CAPACITY = 1;

/** Every start time between opening and closing, as "HH:MM", in order. */
function slotsBetween({ open, close }) {
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const pad = (n) => String(n).padStart(2, '0');
  const out = [];
  for (let m = toMin(open); m + SLOT_MINUTES <= toMin(close); m += SLOT_MINUTES) {
    out.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
  }
  return out;
}

const WEEKDAY_SLOTS = slotsBetween(HOURS.weekday);
const WEEKEND_SLOTS = slotsBetween(HOURS.weekend);

/** The start times on offer on a "YYYY-MM-DD" day. */
function slotsFor(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6 ? WEEKEND_SLOTS : WEEKDAY_SLOTS;
}

const friendsById = Object.fromEntries(FRIENDS.map((f) => [f.id, f]));

/** Every clothing item on its own, carrying its tier's price. */
const OUTFIT_ITEMS = OUTFIT_TIERS.flatMap((t) => t.items.map((i) => ({ ...i, price: t.price, anchor: t.anchor, tierId: t.id })));

module.exports = {
  FRIEND_PRICE, FRIEND_ANCHOR, ANCHOR_DATE, EXPERIENCE, FRIENDS, OUTFIT_TIERS, OUTFIT_ITEMS,
  SLOT_MINUTES, HOURS, SLOT_CAPACITY, WEEKDAY_SLOTS, WEEKEND_SLOTS, slotsFor, friendsById,
};
