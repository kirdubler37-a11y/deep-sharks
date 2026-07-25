// ============================================================
// DEEP SHARKS — инициализация Firebase, авторизация, доступ к данным
// Все прогрессы игрока хранятся в Firestore — ничего в localStorage.
// ============================================================

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, updateProfile,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc,
  collection, query, where, orderBy, limit, onSnapshot, getDocs,
  runTransaction, serverTimestamp, increment,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

import { firebaseConfig } from './config.js';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export {
  doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc,
  collection, query, where, orderBy, limit, onSnapshot, getDocs,
  runTransaction, serverTimestamp, increment,
};

// ---------- Авторизация ----------

export function watchAuth(cb) {
  return onAuthStateChanged(auth, cb);
}

export async function registerUser(email, password, displayName) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(cred.user, { displayName });

  // Создаём профиль игрока в Firestore
  await setDoc(doc(db, 'users', cred.user.uid), {
    displayName,
    email,
    balance: 0,
    lastClaim: Date.now(),
    hasOpenedStarter: false,
    createdAt: serverTimestamp(),
  });
  return cred.user;
}

export async function loginUser(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export function logoutUser() {
  return signOut(auth);
}

export function translateAuthError(err) {
  const code = err?.code || '';
  const map = {
    'auth/email-already-in-use': 'Этот email уже зарегистрирован.',
    'auth/invalid-email': 'Некорректный email.',
    'auth/weak-password': 'Пароль слишком короткий (минимум 6 символов).',
    'auth/user-not-found': 'Аккаунт с таким email не найден.',
    'auth/wrong-password': 'Неверный пароль.',
    'auth/invalid-credential': 'Неверный email или пароль.',
    'auth/too-many-requests': 'Слишком много попыток. Попробуйте позже.',
  };
  return map[code] || 'Что-то пошло не так. Попробуйте ещё раз.';
}

// ---------- Профиль игрока ----------

export async function getUserProfile(uid) {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? snap.data() : null;
}

export function watchUserProfile(uid, cb) {
  return onSnapshot(doc(db, 'users', uid), (snap) => {
    if (snap.exists()) cb(snap.data());
  });
}

// ---------- Инвентарь (инстансы НФТ, принадлежащие игроку) ----------

export function watchInventory(uid, cb) {
  const q = query(collection(db, 'nftInstances'), where('ownerId', '==', uid));
  return onSnapshot(q, (snap) => {
    const items = [];
    snap.forEach(d => items.push({ id: d.id, ...d.data() }));
    cb(items);
  });
}

// ---------- Рынок ----------

export function watchListings(cb) {
  const q = query(collection(db, 'listings'), where('active', '==', true), orderBy('listedAt', 'desc'));
  return onSnapshot(q, (snap) => {
    const items = [];
    snap.forEach(d => items.push({ id: d.id, ...d.data() }));
    cb(items);
  });
}

export async function getPriceHistory(typeId) {
  const q = query(
    collection(db, 'priceHistory', typeId, 'points'),
    orderBy('timestamp', 'asc'),
    limit(200),
  );
  const snap = await getDocs(q);
  const points = [];
  snap.forEach(d => points.push(d.data()));
  return points;
}
