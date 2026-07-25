// ============================================================
// DEEP SHARKS — рынок: выставить на продажу, купить, история цен
// ============================================================

import {
  db, doc, getDoc, updateDoc, addDoc, collection, runTransaction,
  serverTimestamp, increment,
} from './firebase.js';

// Выставить принадлежащий инстанс на продажу
export async function listForSale(uid, instance, price) {
  if (price <= 0) throw new Error('Цена должна быть больше нуля.');

  const instRef = doc(db, 'nftInstances', instance.id);
  const listingRef = await addDoc(collection(db, 'listings'), {
    instanceId: instance.id,
    typeId: instance.typeId,
    rarity: instance.rarity,
    sellerId: uid,
    price,
    active: true,
    listedAt: serverTimestamp(),
  });

  await updateDoc(instRef, { forSale: true, price, listingId: listingRef.id });
  return listingRef.id;
}

// Снять с продажи
export async function cancelListing(listing) {
  await updateDoc(doc(db, 'listings', listing.id), { active: false });
  await updateDoc(doc(db, 'nftInstances', listing.instanceId), { forSale: false, price: null, listingId: null });
}

// Купить лот: атомарно переносим жемчуг и владение, закрываем лот, пишем точку в историю цен
export async function buyListing(buyerUid, listing) {
  if (listing.sellerId === buyerUid) throw new Error('Нельзя купить собственный лот.');

  await runTransaction(db, async (tx) => {
    const buyerRef = doc(db, 'users', buyerUid);
    const sellerRef = doc(db, 'users', listing.sellerId);
    const listingRef = doc(db, 'listings', listing.id);
    const instRef = doc(db, 'nftInstances', listing.instanceId);

    const [buyerSnap, listingSnap] = await Promise.all([tx.get(buyerRef), tx.get(listingRef)]);
    if (!buyerSnap.exists()) throw new Error('Профиль не найден.');
    if (!listingSnap.exists() || !listingSnap.data().active) throw new Error('Этот лот уже продан или снят.');

    const buyer = buyerSnap.data();
    const price = listingSnap.data().price;
    if ((buyer.balance || 0) < price) throw new Error('Недостаточно жемчуга для покупки.');

    tx.update(buyerRef, { balance: increment(-price) });
    tx.update(sellerRef, { balance: increment(price) });
    tx.update(listingRef, { active: false });
    tx.update(instRef, { ownerId: buyerUid, forSale: false, price: null, listingId: null });
  });

  // Точка в историю цен по типу НФТ (для графика)
  await addDoc(collection(db, 'priceHistory', listing.typeId, 'points'), {
    price: listing.price,
    timestamp: Date.now(),
  });
}
