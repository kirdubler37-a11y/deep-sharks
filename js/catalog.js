// ============================================================
// DEEP SHARKS — каталог и справочные данные
// Вся "витрина" статична: 40 типов акул фиксированы навсегда.
// Владение (кто чем владеет) и рынок — уже динамика в Firestore.
// ============================================================

export const RARITY = {
  common: {
    key: 'common', label: 'Обычная', zone: 'Мелководье',
    depth: '0–200 м', color: '#9CA8B4', glow: '#D7E1E8',
    baseValue: 50, income: 0.4, weightStandard: 55, weightDeep: 20,
  },
  uncommon: {
    key: 'uncommon', label: 'Необычная', zone: 'Сумеречная зона',
    depth: '200–1000 м', color: '#3FBF6A', glow: '#8CF0B4',
    baseValue: 150, income: 1.2, weightStandard: 27, weightDeep: 30,
  },
  rare: {
    key: 'rare', label: 'Редкая', zone: 'Полночная зона',
    depth: '1000–4000 м', color: '#3E8EF7', glow: '#8FC2FF',
    baseValue: 450, income: 3.5, weightStandard: 13, weightDeep: 30,
  },
  epic: {
    key: 'epic', label: 'Эпическая', zone: 'Бездна',
    depth: '4000–6000 м', color: '#9B5CF0', glow: '#D2B3FF',
    baseValue: 1400, income: 9, weightStandard: 4, weightDeep: 15,
  },
  legendary: {
    key: 'legendary', label: 'Легендарная', zone: 'Хадальная зона',
    depth: '6000–11000 м', color: '#FFC857', glow: '#FFE7AE',
    baseValue: 5000, income: 22, weightStandard: 1, weightDeep: 5,
  },
};

export const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

// id, имя (как на арте карточки), редкость
const RAW = [
  ['0001', 'Default Shark', 'common'], ['0002', 'Beanie Shark', 'uncommon'],
  ['0003', 'Sunglasses Shark', 'uncommon'], ['0004', 'Captain Shark', 'rare'],
  ['0005', 'Hawaiian Shark', 'rare'], ['0006', 'Samurai Shark', 'epic'],
  ['0007', 'Astronaut Shark', 'epic'], ['0008', 'Golden Shark', 'legendary'],
  ['0009', 'Bubble Shark', 'common'], ['0010', 'Headband Shark', 'uncommon'],
  ['0011', 'Scarf Shark', 'uncommon'], ['0012', 'DJ Shark', 'rare'],
  ['0013', 'Punk Shark', 'rare'], ['0014', 'Viking Shark', 'epic'],
  ['0015', 'Ninja Shark', 'epic'], ['0016', 'King Shark', 'legendary'],
  ['0017', 'Simple Shark', 'common'], ['0018', 'Cap Shark', 'uncommon'],
  ['0019', 'Glasses Shark', 'uncommon'], ['0020', 'Detective Shark', 'rare'],
  ['0021', 'Surfer Shark', 'rare'], ['0022', 'Robot Shark', 'epic'],
  ['0023', 'Pirate Shark', 'epic'], ['0024', 'Diamond Shark', 'legendary'],
  ['0025', 'Fisherman Shark', 'common'], ['0026', 'Tank Top Shark', 'uncommon'],
  ['0027', 'Mustache Shark', 'uncommon'], ['0028', 'Business Shark', 'rare'],
  ['0029', 'Chill Shark', 'rare'], ['0030', 'Wizard Shark', 'epic'],
  ['0031', 'Skull Shark', 'epic'], ['0032', 'Lava Shark', 'legendary'],
  ['0033', 'Baby Shark', 'common'], ['0034', 'Backpack Shark', 'uncommon'],
  ['0035', 'Earphones Shark', 'uncommon'], ['0036', 'Gamer Shark', 'rare'],
  ['0037', 'Biker Shark', 'rare'], ['0038', 'Alien Shark', 'epic'],
  ['0039', 'Ghost Shark', 'epic'], ['0040', 'Mecha Shark', 'legendary'],
];

export const NFT_CATALOG = RAW.map(([id, name, rarity]) => ({
  id, name, rarity,
  img: `assets/nft/${id}.png`,
  baseValue: RARITY[rarity].baseValue,
  income: RARITY[rarity].income,
}));

export const CATALOG_BY_ID = Object.fromEntries(NFT_CATALOG.map(n => [n.id, n]));

// Кейсы
export const CASES = {
  starter: { key: 'starter', title: 'Стартовый кейс', price: 0, weightsField: 'weightStandard',
    desc: 'Один бесплатный кейс достаётся каждому новому ныряльщику.' },
  standard: { key: 'standard', title: 'Кейс ныряльщика', price: 250, weightsField: 'weightStandard',
    desc: 'Стандартные шансы — акулы всех зон, но чаще мелководье.' },
  deep: { key: 'deep', title: 'Глубоководный кейс', price: 750, weightsField: 'weightDeep',
    desc: 'Шансы смещены в сторону редких и глубинных находок.' },
};

// Взвешенный случайный выбор редкости по конкретному кейсу
export function rollRarity(caseKey) {
  const field = CASES[caseKey].weightsField;
  const entries = RARITY_ORDER.map(k => [k, RARITY[k][field]]);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let roll = Math.random() * total;
  for (const [key, w] of entries) {
    if (roll < w) return key;
    roll -= w;
  }
  return entries[entries.length - 1][0];
}

export function rollNftOfRarity(rarity) {
  const pool = NFT_CATALOG.filter(n => n.rarity === rarity);
  return pool[Math.floor(Math.random() * pool.length)];
}

export function fmtPearls(n) {
  return Math.floor(n).toLocaleString('ru-RU');
}
