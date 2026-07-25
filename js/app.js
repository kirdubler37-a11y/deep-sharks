// ============================================================
// DEEP SHARKS — точка входа: роутинг, состояние, рендеринг
// ============================================================

import {
  watchAuth, registerUser, loginUser, logoutUser, translateAuthError,
  watchUserProfile, watchInventory, watchListings, getPriceHistory,
} from './firebase.js';
import { NFT_CATALOG, CATALOG_BY_ID, RARITY, RARITY_ORDER, CASES, fmtPearls } from './catalog.js';
import { openCase, calcPendingIncome, calcHourlyRate, claimIncome } from './economy.js';
import { listForSale, cancelListing, buyListing } from './market.js';

// ---------------- Глобальное состояние ----------------
const state = {
  user: null,        // firebase auth user
  profile: null,      // Firestore users/{uid}
  inventory: [],       // nftInstances принадлежащие пользователю
  listings: [],        // активные лоты рынка
  unsubProfile: null,
  unsubInventory: null,
  unsubListings: null,
};

let priceChart = null;
let pendingTickHandle = null;

// ---------------- Утилиты DOM ----------------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function toast(message, type = 'ok') {
  const stack = $('#toastStack');
  const el = document.createElement('div');
  el.className = `toast${type === 'error' ? ' error' : ''}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

// ================================================================
// РОУТИНГ
// ================================================================
const VIEWS = ['landing', 'cases', 'collection', 'profile', 'market'];

function currentRoute() {
  const hash = window.location.hash.replace('#', '') || '/';
  const name = hash.split('/')[1] || '';
  return VIEWS.includes(name) ? name : 'landing';
}

function render() {
  const route = currentRoute();
  const authed = !!state.user;

  // Гейт: неавторизованным доступны только landing
  const target = authed ? route : 'landing';

  VIEWS.forEach(v => {
    const el = $(`#view-${v}`);
    if (el) el.hidden = v !== target;
  });

  $$('.main-nav a').forEach(a => a.classList.toggle('active', a.dataset.nav === `/${target}`));

  if (!authed) return;
  if (target === 'cases') renderCases();
  if (target === 'collection') renderCollection();
  if (target === 'profile') renderProfile();
  if (target === 'market') renderMarket();
}

window.addEventListener('hashchange', render);

$$('[data-nav]').forEach(link => {
  link.addEventListener('click', (e) => {
    if (!state.user && link.dataset.nav !== '/') {
      e.preventDefault();
      openAuthModal('register');
    }
  });
});

// ================================================================
// АВТОРИЗАЦИЯ
// ================================================================

function openAuthModal(tab = 'login') {
  $('#authModal').hidden = false;
  setAuthTab(tab);
}
function closeAuthModal() {
  $('#authModal').hidden = true;
  $('#loginError').textContent = '';
  $('#registerError').textContent = '';
}
function setAuthTab(tab) {
  $$('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $('#loginForm').hidden = tab !== 'login';
  $('#registerForm').hidden = tab !== 'register';
}

$('#btnLoginOpen').addEventListener('click', () => openAuthModal('login'));
$('#btnRegisterOpen').addEventListener('click', () => openAuthModal('register'));
$('#btnHeroStart').addEventListener('click', () => openAuthModal('register'));
$('#authClose').addEventListener('click', closeAuthModal);
$('#authModal').addEventListener('click', (e) => { if (e.target.id === 'authModal') closeAuthModal(); });
$$('.auth-tab').forEach(b => b.addEventListener('click', () => setAuthTab(b.dataset.tab)));

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await loginUser(fd.get('email'), fd.get('password'));
    closeAuthModal();
  } catch (err) {
    $('#loginError').textContent = translateAuthError(err);
  }
});

$('#registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await registerUser(fd.get('email'), fd.get('password'), fd.get('name'));
    closeAuthModal();
    window.location.hash = '#/cases';
  } catch (err) {
    $('#registerError').textContent = translateAuthError(err);
  }
});

$('#userChip').addEventListener('click', () => {
  $('#userDropdown').hidden = !$('#userDropdown').hidden;
});
$('#btnLogout').addEventListener('click', async () => {
  await logoutUser();
  window.location.hash = '#/';
});

watchAuth((user) => {
  state.user = user;
  cleanupSubscriptions();

  if (user) {
    $('#mainNav').hidden = false;
    $('#pearlsPill').hidden = false;
    $('#btnLoginOpen').hidden = true;
    $('#btnRegisterOpen').hidden = true;
    $('#userMenu').hidden = false;
    $('#userChip').textContent = user.displayName || user.email.split('@')[0];

    state.unsubProfile = watchUserProfile(user.uid, (profile) => {
      state.profile = profile;
      $('#pearlsAmount').textContent = fmtPearls(profile.balance || 0);
      render();
    });
    state.unsubInventory = watchInventory(user.uid, (items) => {
      state.inventory = items;
      render();
    });
    state.unsubListings = watchListings((items) => {
      state.listings = items;
      render();
    });

    if (currentRoute() === 'landing') window.location.hash = '#/cases';
    startPendingTicker();
  } else {
    $('#mainNav').hidden = true;
    $('#pearlsPill').hidden = true;
    $('#btnLoginOpen').hidden = false;
    $('#btnRegisterOpen').hidden = false;
    $('#userMenu').hidden = true;
    window.location.hash = '#/';
    stopPendingTicker();
  }
  render();
});

function cleanupSubscriptions() {
  state.unsubProfile?.();
  state.unsubInventory?.();
  state.unsubListings?.();
}

// ================================================================
// ГЛУБИННЫЙ ИНДИКАТОР (сигнатурный элемент, переиспользуется)
// ================================================================
function depthGaugeHTML() {
  return RARITY_ORDER.map(key => {
    const r = RARITY[key];
    const widthPct = { common: 20, uncommon: 40, rare: 60, epic: 80, legendary: 100 }[key];
    return `
      <div class="depth-zone-row" style="border-left:3px solid ${r.color}">
        <span class="depth-zone-name" style="color:${r.color}">${r.zone}</span>
        <div class="depth-zone-bar-wrap"><div class="depth-zone-bar" style="width:${widthPct}%;background:${r.color}"></div></div>
        <span class="depth-zone-range">${r.depth}</span>
      </div>`;
  }).join('');
}
$('#depthGaugePreview').innerHTML = depthGaugeHTML();

// ================================================================
// КЕЙСЫ
// ================================================================
function oddsRowsHTML(caseKey) {
  const field = CASES[caseKey].weightsField;
  return RARITY_ORDER.map(key => {
    const r = RARITY[key];
    const pct = r[field];
    return `
      <div class="odds-row">
        <span class="odds-dot" style="background:${r.color}"></span>
        <span style="min-width:88px">${r.label}</span>
        <div class="odds-bar-track"><div class="odds-bar-fill" style="width:${pct}%;background:${r.color}"></div></div>
        <span class="odds-pct">${pct}%</span>
      </div>`;
  }).join('');
}

function renderCases() {
  const hasStarter = state.profile?.hasOpenedStarter;
  const balance = state.profile?.balance || 0;

  const cards = [
    !hasStarter ? cardHTML('starter', true, balance) : null,
    cardHTML('standard', false, balance),
    cardHTML('deep', false, balance),
  ].filter(Boolean);

  $('#casesGrid').innerHTML = cards.join('');

  function cardHTML(key, isStarter, balance) {
    const c = CASES[key];
    const affordable = isStarter || balance >= c.price;
    return `
      <div class="case-card ${affordable ? '' : 'locked'}">
        <h3>${c.title}</h3>
        <p>${c.desc}</p>
        <span class="case-price">${isStarter ? 'Бесплатно' : `${fmtPearls(c.price)} жемчуга`}</span>
        <div class="case-odds">${oddsRowsHTML(key)}</div>
        <button class="btn btn-primary" data-open-case="${key}" ${affordable ? '' : 'disabled'}>
          ${affordable ? 'Открыть' : 'Недостаточно жемчуга'}
        </button>
      </div>`;
  }

  $$('[data-open-case]').forEach(btn => {
    btn.addEventListener('click', () => runCaseOpening(btn.dataset.openCase));
  });
}

async function runCaseOpening(caseKey) {
  const overlay = $('#revealOverlay');
  const card = $('#revealCard');
  const depthValueEl = $('#depthValue');
  const resultEl = $('#revealResult');

  card.classList.remove('flipped');
  resultEl.hidden = true;
  overlay.hidden = false;

  // Анимация "погружения" — счётчик глубины бежит вверх, пока идёт запрос
  let depth = 0;
  const depthTimer = setInterval(() => {
    depth += Math.floor(50 + Math.random() * 250);
    depthValueEl.textContent = `${depth.toLocaleString('ru-RU')} м`;
  }, 90);

  try {
    const result = await openCase(state.user.uid, caseKey);
    clearInterval(depthTimer);
    depthValueEl.textContent = `${result.depth.split('–')[1] || result.depth}`;

    setTimeout(() => {
      $('#revealImg').src = result.nft.img;
      $('#revealImg').alt = result.nft.name;
      const badge = $('#revealBadge');
      badge.textContent = RARITY[result.rarity].label;
      badge.style.background = RARITY[result.rarity].color;

      card.classList.add('flipped');

      setTimeout(() => {
        $('#revealName').textContent = result.nft.name;
        $('#revealZone').textContent = `${result.zone} · ${result.depth}`;
        $('#revealIncome').textContent = `+${RARITY[result.rarity].income} жемчуга / час пассивно`;
        resultEl.hidden = false;
      }, 700);
    }, 400);

    window._lastOpenedCase = caseKey;
  } catch (err) {
    clearInterval(depthTimer);
    overlay.hidden = true;
    toast(err.message || 'Не удалось открыть кейс.', 'error');
  }
}

$('#btnRevealClose').addEventListener('click', () => {
  $('#revealOverlay').hidden = true;
  window.location.hash = '#/collection';
});
$('#btnRevealAgain').addEventListener('click', () => {
  $('#revealOverlay').hidden = true;
  renderCases();
});

// ================================================================
// КОЛЛЕКЦИЯ
// ================================================================
function ownedCounts() {
  const counts = {};
  state.inventory.forEach(i => { counts[i.typeId] = (counts[i.typeId] || 0) + 1; });
  return counts;
}

function renderCollection() {
  const counts = ownedCounts();
  const ownedTypes = Object.keys(counts).length;

  $('#collectionProgressFill').style.width = `${(ownedTypes / 40) * 100}%`;
  $('#collectionProgressText').textContent = `${ownedTypes} / 40 найдено`;

  const zonesHTML = RARITY_ORDER.map(key => {
    const r = RARITY[key];
    const items = NFT_CATALOG.filter(n => n.rarity === key);
    const cardsHTML = items.map(nft => {
      const qty = counts[nft.id] || 0;
      const locked = qty === 0;
      return `
        <div class="nft-card ${locked ? 'locked' : ''}" data-nft-id="${nft.id}">
          <img src="${nft.img}" alt="${locked ? 'Не найдено' : nft.name}" loading="lazy" />
          ${qty > 1 ? `<span class="nft-card-qty">×${qty}</span>` : ''}
          <div class="nft-card-name">${locked ? '???' : nft.name}</div>
        </div>`;
    }).join('');

    return `
      <div class="zone-block">
        <div class="zone-header" style="border-color:${r.color}">
          <span class="zone-title" style="color:${r.color}">${r.zone}</span>
          <span class="zone-depth">${r.depth} · ${r.label}</span>
        </div>
        <div class="nft-grid">${cardsHTML}</div>
      </div>`;
  }).join('');

  $('#collectionZones').innerHTML = zonesHTML;

  $$('#collectionZones .nft-card').forEach(el => {
    el.addEventListener('click', () => openNftModal(el.dataset.nftId, counts[el.dataset.nftId] || 0));
  });
}

// ================================================================
// МОДАЛКА ДЕТАЛЕЙ НФТ (с графиком цены)
// ================================================================
async function openNftModal(typeId, qty) {
  const nft = CATALOG_BY_ID[typeId];
  const r = RARITY[nft.rarity];
  const owned = qty > 0;

  $('#nftModalBody').innerHTML = `
    <div class="nft-modal-header">
      <img src="${nft.img}" alt="${nft.name}" />
      <div class="nft-modal-meta">
        <h3>${nft.name}</h3>
        <span class="rarity-badge" style="background:${r.color}">${r.label}</span>
      </div>
    </div>
    <div class="nft-modal-facts">
      <div class="fact"><span>Зона</span><strong>${r.zone}</strong></div>
      <div class="fact"><span>Глубина</span><strong>${r.depth}</strong></div>
      <div class="fact"><span>Базовая ценность</span><strong>${fmtPearls(r.baseValue)} жемчуга</strong></div>
      <div class="fact"><span>Доход</span><strong>${r.income} / час</strong></div>
    </div>
    ${owned
      ? `<p>У тебя в коллекции: <strong>${qty} шт.</strong> Управлять продажей можно в профиле.</p>`
      : `<p>Эта акула ещё не найдена. Попробуй кейсы или загляни на рынок.</p>`}
    <div style="display:flex;gap:10px;margin-top:8px">
      ${owned ? `<button class="btn btn-ghost" id="modalGoProfile">К моим акулам</button>` : `<button class="btn btn-ghost" id="modalGoMarket">Смотреть на рынке</button>`}
      <button class="btn btn-primary" id="modalGoCases">${owned ? 'Открыть ещё кейс' : 'Попробовать кейс'}</button>
    </div>
  `;
  $('#nftModal').hidden = false;

  $('#modalGoProfile')?.addEventListener('click', () => { closeNftModal(); window.location.hash = '#/profile'; });
  $('#modalGoMarket')?.addEventListener('click', () => { closeNftModal(); window.location.hash = '#/market'; setTimeout(() => selectChartType(typeId), 50); });
  $('#modalGoCases')?.addEventListener('click', () => { closeNftModal(); window.location.hash = '#/cases'; });
}
function closeNftModal() { $('#nftModal').hidden = true; }
$('#nftModalClose').addEventListener('click', closeNftModal);
$('#nftModal').addEventListener('click', (e) => { if (e.target.id === 'nftModal') closeNftModal(); });

// ================================================================
// ПРОФИЛЬ
// ================================================================
function renderProfile() {
  $('#profileGreeting').textContent = `С возвращением, ${state.profile?.displayName || 'ныряльщик'}. Вот твоя коллекция и доход.`;
  updateProfileStats();

  const counts = ownedCounts();
  $('#statCollection').textContent = `${Object.keys(counts).length} / 40`;

  if (state.inventory.length === 0) {
    $('#inventoryGrid').innerHTML = `<p class="empty-state">Пока пусто. Загляни в раздел «Кейсы» — и первая акула не заставит себя ждать.</p>`;
    return;
  }

  $('#inventoryGrid').innerHTML = state.inventory.map(item => {
    const nft = CATALOG_BY_ID[item.typeId];
    const r = RARITY[item.rarity];
    return `
      <div class="inv-card">
        <img src="${nft.img}" alt="${nft.name}" loading="lazy" />
        <div class="inv-card-body">
          <div class="name">${nft.name}</div>
          <span class="rarity-badge" style="background:${r.color};font-size:.62rem">${r.label}</span>
          <div class="income">+${r.income}/ч</div>
          ${item.forSale ? `<div class="tag-listed">На продаже за ${fmtPearls(item.price)}</div>` : ''}
        </div>
        <div class="inv-card-actions">
          ${item.forSale
            ? `<button class="btn btn-ghost btn-sm" data-cancel-listing="${item.listingId}" style="width:100%">Снять с продажи</button>`
            : `<button class="btn btn-primary btn-sm" data-sell-instance="${item.id}" style="width:100%">Продать</button>`}
        </div>
      </div>`;
  }).join('');

  $$('[data-sell-instance]').forEach(btn => {
    btn.addEventListener('click', () => openSellModal(btn.dataset.sellInstance));
  });
  $$('[data-cancel-listing]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const listing = state.listings.find(l => l.id === btn.dataset.cancelListing);
      if (!listing) return toast('Лот уже неактивен.', 'error');
      try { await cancelListing(listing); toast('Лот снят с продажи.'); }
      catch (e) { toast(e.message, 'error'); }
    });
  });
}

function updateProfileStats() {
  if (!state.profile) return;
  $('#statBalance').textContent = fmtPearls(state.profile.balance || 0);
  const hourly = calcHourlyRate(state.inventory);
  $('#statHourly').textContent = hourly.toFixed(1);
  const pending = calcPendingIncome(state.profile, state.inventory);
  $('#statPending').textContent = fmtPearls(pending);
}

function startPendingTicker() {
  stopPendingTicker();
  pendingTickHandle = setInterval(() => {
    if (state.profile && currentRoute() === 'profile') updateProfileStats();
  }, 1000);
}
function stopPendingTicker() {
  if (pendingTickHandle) clearInterval(pendingTickHandle);
  pendingTickHandle = null;
}

$('#btnClaim').addEventListener('click', async () => {
  try {
    const amount = await claimIncome(state.user.uid, state.inventory);
    toast(`Забрано ${fmtPearls(amount)} жемчуга.`);
  } catch (e) {
    toast(e.message, 'error');
  }
});

// ---------------- Модалка продажи ----------------
function openSellModal(instanceId) {
  const item = state.inventory.find(i => i.id === instanceId);
  if (!item) return;
  const nft = CATALOG_BY_ID[item.typeId];
  const r = RARITY[item.rarity];

  $('#sellModalBody').innerHTML = `
    <div class="nft-modal-header">
      <img src="${nft.img}" alt="${nft.name}" style="width:70px;height:70px;border-radius:10px" />
      <div><h3 style="font-size:1.05rem">${nft.name}</h3><span class="rarity-badge" style="background:${r.color}">${r.label}</span></div>
    </div>
    <form id="sellForm" class="auth-form">
      <label>Цена в жемчуге (базовая ценность: ${fmtPearls(r.baseValue)})
        <input type="number" name="price" min="1" value="${r.baseValue}" required />
      </label>
      <p class="form-error" id="sellError"></p>
      <button class="btn btn-primary btn-lg" type="submit">Выставить на рынок</button>
    </form>`;
  $('#sellModal').hidden = false;

  $('#sellForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const price = Number(new FormData(e.target).get('price'));
    try {
      await listForSale(state.user.uid, item, price);
      $('#sellModal').hidden = true;
      toast('Акула выставлена на рынок.');
    } catch (err) {
      $('#sellError').textContent = err.message;
    }
  });
}
$('#sellModalClose').addEventListener('click', () => $('#sellModal').hidden = true);
$('#sellModal').addEventListener('click', (e) => { if (e.target.id === 'sellModal') $('#sellModal').hidden = true; });

// ================================================================
// РЫНОК
// ================================================================
let activeFilter = 'all';
let selectedChartType = NFT_CATALOG[0].id;

function renderMarket() {
  renderMarketFilter();
  renderListings();
  renderChartSelect();
  loadChart(selectedChartType);
}

function renderMarketFilter() {
  const chips = ['all', ...RARITY_ORDER];
  $('#marketFilter').innerHTML = chips.map(key => {
    const label = key === 'all' ? 'Все' : RARITY[key].label;
    return `<button class="filter-chip ${activeFilter === key ? 'active' : ''}" data-filter="${key}">${label}</button>`;
  }).join('');
  $$('[data-filter]').forEach(btn => btn.addEventListener('click', () => {
    activeFilter = btn.dataset.filter;
    renderMarket();
  }));
}

function renderListings() {
  let listings = state.listings;
  if (activeFilter !== 'all') listings = listings.filter(l => l.rarity === activeFilter);

  if (listings.length === 0) {
    $('#listingsList').innerHTML = `<p class="empty-state">Пока нет активных лотов в этой категории. Стань первым — выставь акулу из профиля.</p>`;
    return;
  }

  $('#listingsList').innerHTML = listings.map(l => {
    const nft = CATALOG_BY_ID[l.typeId];
    const r = RARITY[l.rarity];
    const isMine = l.sellerId === state.user.uid;
    return `
      <div class="listing-row">
        <img src="${nft.img}" alt="${nft.name}" />
        <div>
          <div class="listing-name">${nft.name}</div>
          <span class="listing-rarity" style="color:${r.color}">${r.label}</span>
        </div>
        <span class="listing-price">${fmtPearls(l.price)} жемч.</span>
        ${isMine
          ? `<button class="btn btn-ghost btn-sm" data-cancel="${l.id}">Снять</button>`
          : `<button class="btn btn-primary btn-sm" data-buy="${l.id}">Купить</button>`}
      </div>`;
  }).join('');

  $$('[data-buy]').forEach(btn => btn.addEventListener('click', async () => {
    const listing = state.listings.find(l => l.id === btn.dataset.buy);
    if (!listing) return;
    btn.disabled = true;
    try {
      await buyListing(state.user.uid, listing);
      toast(`Куплено: ${CATALOG_BY_ID[listing.typeId].name}.`);
      loadChart(selectedChartType);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }));
  $$('[data-cancel]').forEach(btn => btn.addEventListener('click', async () => {
    const listing = state.listings.find(l => l.id === btn.dataset.cancel);
    if (!listing) return;
    try { await cancelListing(listing); toast('Лот снят с продажи.'); }
    catch (e) { toast(e.message, 'error'); }
  }));
}

function renderChartSelect() {
  const select = $('#chartTypeSelect');
  if (select.dataset.built) { select.value = selectedChartType; return; }
  select.innerHTML = RARITY_ORDER.map(rk => {
    const opts = NFT_CATALOG.filter(n => n.rarity === rk)
      .map(n => `<option value="${n.id}">${n.name} · ${RARITY[rk].label}</option>`).join('');
    return `<optgroup label="${RARITY[rk].zone}">${opts}</optgroup>`;
  }).join('');
  select.dataset.built = '1';
  select.value = selectedChartType;
  select.addEventListener('change', () => { selectedChartType = select.value; loadChart(selectedChartType); });
}

function selectChartType(typeId) {
  selectedChartType = typeId;
  $('#chartTypeSelect').value = typeId;
  loadChart(typeId);
}

async function loadChart(typeId) {
  const nft = CATALOG_BY_ID[typeId];
  const r = RARITY[nft.rarity];
  $('#chartBaseValue').textContent = `${fmtPearls(r.baseValue)} жемч.`;

  const points = await getPriceHistory(typeId);
  const canvas = $('#priceChart');

  if (points.length === 0) {
    $('#chartEmpty').hidden = false;
    canvas.style.display = 'none';
    $('#chartLastTrade').textContent = '—';
    priceChart?.destroy();
    return;
  }
  $('#chartEmpty').hidden = true;
  canvas.style.display = 'block';
  $('#chartLastTrade').textContent = `${fmtPearls(points[points.length - 1].price)} жемч.`;

  const labels = points.map(p => new Date(p.timestamp).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }));
  const data = points.map(p => p.price);

  priceChart?.destroy();
  priceChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: nft.name,
        data,
        borderColor: r.color,
        backgroundColor: `${r.color}22`,
        fill: true,
        tension: .3,
        pointRadius: 3,
      }],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#8FA9B8' }, grid: { color: 'rgba(255,255,255,.05)' } },
        y: { ticks: { color: '#8FA9B8' }, grid: { color: 'rgba(255,255,255,.05)' } },
      },
    },
  });
}

// ---------------- Первичный рендер ----------------
render();
