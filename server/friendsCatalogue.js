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
// these in the shop, not when booking -- but they still have to be published in the
// cjenik, so they live here with their prices.
const OUTFIT_TIERS = [
  {
    id: 'tier_hats', price: 4.5,
    titleHr: 'Kape', titleEn: 'Hats',
    items: [
      { nameHr: 'Plavo-siva bejzbolska kapa', nameEn: 'Blue & grey baseball cap' },
      { nameHr: 'Rozo-siva bejzbolska kapa', nameEn: 'Pink & grey baseball cap' },
    ],
  },
  {
    id: 'tier_tshirts', price: 5.0,
    titleHr: 'Osnovne majice', titleEn: 'Basic T-shirts',
    items: [
      { nameHr: 'Bijela osnovna majica', nameEn: 'White basic T-shirt' },
      { nameHr: 'Roza osnovna majica', nameEn: 'Pink basic T-shirt' },
    ],
  },
  {
    id: 'tier_shorts', price: 8.0,
    titleHr: 'Kratke hlače', titleEn: 'Shorts',
    items: [
      { nameHr: 'Plave traper kratke hlače', nameEn: 'Blue jean shorts' },
      { nameHr: 'Cargo kratke hlače', nameEn: 'Cargo shorts' },
    ],
  },
  {
    id: 'tier_recorder', price: 10.0,
    titleHr: 'Snimač glasa', titleEn: 'Voice recorder',
    items: [
      { nameHr: 'Snimač glasa (60 sekundi)', nameEn: 'Voice recorder (60 seconds)' },
    ],
  },
  {
    id: 'tier_standard', price: 15.0,
    titleHr: 'Standardne odjevne kombinacije', titleEn: 'Standard outfits',
    items: [
      { nameHr: 'Rođendanska majica s kariranim hlačicama', nameEn: 'Birthday boy T-shirt with plaid shorts' },
      { nameHr: 'Crveni nogometni dres', nameEn: 'Red football outfit' },
      { nameHr: 'Flanelska pidžama', nameEn: 'Flannel pajamas' },
      { nameHr: 'Roza leopard kombinacija', nameEn: 'Pink leopard outfit' },
      { nameHr: 'Ogrtač patka s papučama', nameEn: 'Duck robe with slippers' },
      { nameHr: 'Rođendanska princeza s mašnom', nameEn: 'Birthday princess outfit with bow' },
      { nameHr: 'Roza satenska pidžama', nameEn: 'Pink satin pajamas' },
    ],
  },
  {
    id: 'tier_premium', price: 17.0,
    titleHr: 'Premium odjevne kombinacije', titleEn: 'Premium outfits',
    items: [
      { nameHr: 'Dino hoodie i kratke hlače', nameEn: 'Dino hoodie & shorts' },
      { nameHr: 'Jednorog hoodie s traper hlačicama', nameEn: 'Unicorn hoodie with jean shorts' },
      { nameHr: 'Kaubojka s crvenim šeširom', nameEn: 'Cowgirl outfit with red hat' },
      { nameHr: 'Svjetlucava haljina sa snježnom pahuljom', nameEn: 'Sparkle and snowflake gown' },
      { nameHr: 'Djed Mraz kostim', nameEn: 'Santa costume' },
    ],
  },
];

// --- Appointments ---
// 15:00 to 20:00 in quarter hours. The last appointment starts at 19:45, so there are 20
// of them, not 21: five hours divided by fifteen minutes.
const SLOT_MINUTES = 15;
const FIRST_SLOT = '15:00';
const LAST_SLOT = '19:45';
// One child builds at a time, as the owner asked.
const SLOT_CAPACITY = 1;

/** Every bookable start time, as "HH:MM", in order. */
function allSlots() {
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const pad = (n) => String(n).padStart(2, '0');
  const out = [];
  for (let m = toMin(FIRST_SLOT); m <= toMin(LAST_SLOT); m += SLOT_MINUTES) {
    out.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
  }
  return out;
}

const SLOTS = allSlots();
const friendsById = Object.fromEntries(FRIENDS.map((f) => [f.id, f]));

module.exports = {
  FRIEND_PRICE, EXPERIENCE, FRIENDS, OUTFIT_TIERS,
  SLOT_MINUTES, FIRST_SLOT, LAST_SLOT, SLOT_CAPACITY, SLOTS, allSlots, friendsById,
};
