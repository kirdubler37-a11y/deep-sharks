// ============================================================
// DEEP SHARKS — экономика: открытие кейсов и пассивный доход
//
// ВАЖНО (честно, по-инженерному): рулетка кейса крутится в браузере
// игрока. Для хобби-проекта / прототипа это нормально, но если вы
// понесёте это в продакшен с реальными деньгами — перенесите rollRarity
// и начисление баланса в Cloud Function (callable), чтобы клиент не мог
// подделать результат. Правила Firestore ниже закрывают часть дыр
// (нельзя просто дописать себе баланс напрямую), но не все.
// ============================================================

import {
  db, doc, runTransaction, addDoc, collection, serverTimestamp, increment,
} from './firebase.js';
import { CASES, rollRarity, rollNftOfRarity, RARITY } from './catalog.js';

// Открыть кейс: списывает цену (если не стартовый), создаёт новый инстанс НФТ
export async function openCase(uid, caseKey) {
  const config = CASES[caseKey];
  const rarity = rollRarity(caseKey);
  const nft = rollNftOfRarity(rarity);

  await runTransaction(db, async (tx) => {
    const userRef = doc(db, 'users', uid);
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) throw new Error('Профиль не найден.');
    const user = userSnap.data();

    if (caseKey === 'starter') {
      if (user.hasOpenedStarter) throw new Error('Стартовый кейс уже открыт.');
      tx.update(userRef, { hasOpenedStarter: true });
    } else {
      if ((user.balance || 0) < config.price) throw new Error('Недостаточно жемчуга.');
      tx.update(userRef, { balance: increment(-config.price) });
    }
  });

  // Инстанс создаём отдельным вызовом (Firestore transaction не умеет addDoc с auto-id внутри)
  const instanceRef = await addDoc(collection(db, 'nftInstances'), {
    ownerId: uid,
    typeId: nft.id,
    rarity: nft.rarity,
    forSale: false,
    price: null,
    mintedAt: serverTimestamp(),
    mintedVia: caseKey,
  });

  return { nft, rarity, instanceId: instanceRef.id, zone: RARITY[rarity].zone, depth: RARITY[rarity].depth };
}

// Посчитать текущий необработанный доход с момента последнего сбора
export function calcPendingIncome(user, inventory) {
  if (!user?.lastClaim) return 0;
  const hourlyRate = inventory.reduce((sum, item) => sum + (RARITY[item.rarity]?.income || 0), 0);
  const hoursElapsed = (Date.now() - user.lastClaim) / (1000 * 60 * 60);
  return Math.max(0, hourlyRate * hoursElapsed);
}

export function calcHourlyRate(inventory) {
  return inventory.reduce((sum, item) => sum + (RARITY[item.rarity]?.income || 0), 0);
}

// Забрать накопленный пассивный доход
export async function claimIncome(uid, inventory) {
  return runTransaction(db, async (tx) => {
    const userRef = doc(db, 'users', uid);
    const snap = await tx.get(userRef);
    if (!snap.exists()) throw new Error('Профиль не найден.');
    const user = snap.data();

    const pending = calcPendingIncome(user, inventory);
    const rounded = Math.floor(pending);
    if (rounded <= 0) throw new Error('Пока нечего забирать — доход ещё не накопился.');

    tx.update(userRef, {
      balance: increment(rounded),
      lastClaim: Date.now(),
    });
    return rounded;
  });
}
