/* Netflav 主程式（需搭配 index.html、styles.css；離線快取見 sw.js） */
const STORAGE_KEY = 'NF_MOBILE_VAULT_FINAL';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $ = id => document.getElementById(id);

function loadCollections() {
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(d) ? d : [];
  } catch (e) { return []; }
}
function persist() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(collections)); scheduleBackup(); return true; }
  catch (e) { showToast("儲存失敗：空間不足或被禁用"); return false; }
}

let collections = loadCollections();
const PAGE_SIZES = [6, 12, 24, 48];
let currentId = null, currentPage = 1, drawerFav = false;
let pageSize = (n => PAGE_SIZES.includes(n) ? n : 12)(parseInt(localStorage.getItem('NF_PAGE_SIZE')));
function updatePageSize(n) {
  pageSize = n; currentPage = 1;
  try { localStorage.setItem('NF_PAGE_SIZE', n); } catch (e) {}
  PAGE_SIZES.forEach(s => { const b = $(`sizeBtn${s}`); if (b) b.classList.toggle('active', s === n); });
  renderGallery();
}
let actorCurrentPage = 1, actorPageSize = 18;
let tagCurrentPage = 1, tagPageSize = 20;
let currentLayout = parseInt(localStorage.getItem('NF_LAYOUT_SETTING')) || 2;
let lastRandomId = null, activeTab = 0;
let favOnly = false, selectedTags = [], actorFilter = '';
const HEART = '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>';
const heartSvg = (filled, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${HEART}</svg>`;
const hasTag = (i, t) => (i.tags || []).some(x => String(x).toLowerCase() === t.toLowerCase());
const matchTags = i => selectedTags.every(t => hasTag(i, t));

/* 外觀：深色 / 淺色 */
function currentTheme() { return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }
function applyAccent() { // 深色 = Netflix 紅，淺色 = YouTube 紅
  document.documentElement.style.setProperty('--nf-red', currentTheme() === 'light' ? '#FF0000' : '#E50914');
}
function updateAppearanceUI() {
  applyAccent();
  const t = currentTheme();
  const gr = $('glassRange'); if (gr) gr.value = glassLevel();
  const tb = $('themeToggle'); // 深色時顯示太陽（點了換淺色），淺色時顯示月亮（點了換深色）
  if (tb) tb.innerHTML = t === 'dark'
    ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><line x1="12" y1="2" x2="12" y2="4"></line><line x1="12" y1="20" x2="12" y2="22"></line><line x1="4.93" y1="4.93" x2="6.34" y2="6.34"></line><line x1="17.66" y1="17.66" x2="19.07" y2="19.07"></line><line x1="2" y1="12" x2="4" y2="12"></line><line x1="20" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="19.07" x2="6.34" y2="17.66"></line><line x1="17.66" y1="6.34" x2="19.07" y2="4.93"></line></svg>'
    : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', t === 'light' ? '#ffffff' : '#141414');
}
function toggleTheme() { setTheme(currentTheme() === 'light' ? 'dark' : 'light'); }
function setTheme(t) {
  document.documentElement.setAttribute('data-theme', t === 'light' ? 'light' : 'dark');
  try { localStorage.setItem('NF_THEME', t === 'light' ? 'light' : 'dark'); } catch (e) {}
  updateAppearanceUI();
}

function updateContainerHeight() {
  setTimeout(() => {
    const p = document.querySelector('.page-content.active-page');
    const w = $('appContent');
    if (p && w) w.style.height = p.scrollHeight + 'px';
  }, 50);
}

function checkDuplicate(el) {
  if (!el) return false;
  const val = el.value.trim();
  if (!val) { el.style.color = ''; return false; }
  const others = collections.filter(i => String(i.id) !== String(currentId));
  let dup = false;
  if (el.id === 'codeInput') { const u = val.toUpperCase(); dup = others.some(i => i.code && i.code.toUpperCase() === u); }
  else if (el.id === 'urlInput') dup = others.some(i => i.url === val);
  else if (el.id === 'imgInput') dup = others.some(i => i.img === val);
  el.style.color = dup ? 'var(--nf-red)' : '';
  return dup;
}

function handleSearchInput() {
  $('clearSearchBtn').style.display = $('searchInput').value.length > 0 ? 'block' : 'none';
  currentPage = 1;
  debouncedRender();
}
function clearSearch() {
  $('searchInput').value = "";
  $('clearSearchBtn').style.display = 'none';
  currentPage = 1;
  renderGallery();
}

/* 效能：內容沒變就不重畫（避免閃爍、重新解碼封面、按到一半的按鈕被換掉） */
function setHtml(el, html) { if (el._h === html) return; el._h = html; el.innerHTML = html; }

/* 搜尋用的文字整理好快取起來（項目或別名沒變就不重算），不用每打一個字都重新轉小寫比對 */
const hayCache = new WeakMap();
function searchHay(i, am, avSig) {
  const c = hayCache.get(i);
  if (c && c.s === avSig) return c.t;
  const t = [i.name, i.actor, i.code, ...(i.tags || []), aliasText(i, am)].map(x => String(x || '').toLowerCase()).join('\u0001');
  hayCache.set(i, { s: avSig, t });
  return t;
}

/* 卡片：用 id 對照，只新增 / 刪除 / 更新有變的，沒變的卡片（含已載入的封面）原封不動 */
const cardSig = i => [i.img || '', i.code || '', i.name || ''].join('\u0001');
/* 封面：有網址就載入；沒有網址、或載入失敗，改顯示依 id 固定畫出的原創場景插畫（不是黑塊） */
const coverSeed = item => nameHash(String(item.id || item.code || item.name || '')) % 100000 + 1;
function coverHtml(item, lazy) {
  const seed = coverSeed(item);
  if (!item.img) return fakeArt(seed % 10, seed);
  return `<img src="${esc(item.img)}" data-seed="${seed}" ${lazy ? 'loading="lazy" decoding="async" ' : ''}referrerpolicy="no-referrer" onerror="coverFallback(this)">`;
}
function coverFallback(img) {
  // 載入失敗先自動重試：http 改 https（https 頁面會擋 http 圖片）、加參數避開可能存壞的離線快取；都失敗才換插畫
  const src = img.getAttribute('src') || '';
  if (/^http:\/\//i.test(src)) { img.src = src.replace(/^http:/i, 'https:'); return; }
  if (!img.dataset.retried && /^https?:\/\//i.test(src)) {
    img.dataset.retried = '1';
    const [base, frag] = src.split('#');
    img.src = base + (base.includes('?') ? '&' : '?') + '_r=' + Date.now() + (frag ? '#' + frag : '');
    return;
  }
  const seed = +img.dataset.seed || 1; img.outerHTML = fakeArt(seed % 10, seed);
}
function cardHtml(item) {
  return `<div class="poster-card" data-card="${esc(item.id)}">
      ${coverHtml(item, true)}
      <div class="card-overlay">
        <p class="code text-[8px] font-black text-red-600 mb-0.5 tracking-wider uppercase">${esc(item.code) || 'SERIES'}</p>
        <p class="title text-[13px] font-bold truncate">${esc(item.name)}</p>
      </div>
    </div>`;
}
function reconcileCards(container, items) {
  if (container.firstElementChild && !container.firstElementChild.hasAttribute('data-card')) container.textContent = ''; // 剛從「找不到內容」畫面回來
  const old = new Map();
  [...container.children].forEach(el => old.set(el.dataset.card, el));
  const tpl = document.createElement('template');
  items.forEach((item, idx) => {
    const id = String(item.id), sig = cardSig(item);
    let el = old.get(id);
    if (el && el.dataset.sig === sig) old.delete(id);
    else {
      tpl.innerHTML = cardHtml(item);
      const fresh = tpl.content.firstElementChild;
      fresh.dataset.sig = sig;
      if (el) { old.delete(id); el.replaceWith(fresh); }
      el = fresh;
    }
    const cur = container.children[idx];
    if (cur !== el) container.insertBefore(el, cur || null);
  });
  old.forEach(el => el.remove());
}

function renderGallery() {
  const gallery = $('gallery');
  const q = $('searchInput').value.trim().toLowerCase();
  const am = aliasMap();
  const avSig = canonAv(actorAvatars);
  const addedAt = i => { const n = Number(i.id); return n > 0 ? n : (Number(i.m) || 0); };
  const filtered = collections.filter(i =>
    (!favOnly || i.fav) && matchTags(i) && (!actorFilter || canonActors(i, am).includes(actorFilter)) &&
    (!q || searchHay(i, am, avSig).includes(q)))
    .sort((a, b) => addedAt(b) - addedAt(a)); // 最新新增的排最前面（雲端同步/匯入進來的也一樣）
  renderFilterRow();
  $('itemCount').innerText = `${filtered.length} ITEMS`;

  if (filtered.length === 0) {
    gallery.className = "flex flex-col items-center justify-center py-12 text-center";
    gallery.innerHTML = `<div class="empty-state-icon mb-6"><svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg></div><p class="text-zinc-500 font-bold text-lg mb-4">找不到相關內容</p>`;
    setHtml($('paginationContainer'), "");
    updateContainerHeight();
    return;
  }

  gallery.className = `grid gap-3 layout-cols-${currentLayout}`;
  const total = Math.ceil(filtered.length / pageSize);
  if (currentPage > total) currentPage = total;
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  reconcileCards(gallery, paginated);
  renderPagination(total, currentPage, 'changePage', 'paginationContainer');
  updateContainerHeight();
}

const CHEV = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';
function renderFilterRow() {
  const row = $('filterRow'); if (!row) return;
  const favN = collections.filter(i => i.fav).length;
  const label = favOnly ? `${heartSvg(true, 14)}<span>最愛(${favN})</span>` : '<span>全部</span>';
  setHtml(row,
    `<button class="chip chip-select${favOnly ? ' active' : ''}" data-chip="menu" aria-haspopup="menu" aria-expanded="false">${label}${CHEV}</button>` +
    (actorFilter ? `<button class="chip active" data-chip-actor><span>${esc(actorFilter)}</span><span aria-label="移除">✕</span></button>` : '') +
    selectedTags.map(t => `<button class="chip active" data-chip-tag="${esc(t)}"><span>${esc(t)}</span><span aria-label="移除">✕</span></button>`).join(''));
}
/* 下拉選單：全部 / 最愛。選單用 fixed 定位，才不會被橫向捲動的篩選列裁掉 */
const CHECK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';
function closeFilterMenu() {
  const m = $('filterMenu'); if (!m) return;
  m.classList.remove('show');
  const t = document.querySelector('[data-chip="menu"]'); if (t) t.setAttribute('aria-expanded', 'false');
}
function openFilterMenu(trigger) {
  const favN = collections.filter(i => i.fav).length, m = $('filterMenu');
  m.innerHTML =
    `<button class="fm-item${favOnly ? '' : ' on'}" data-menu="all" role="menuitem"><span>全部</span>${favOnly ? '' : CHECK}</button>` +
    `<button class="fm-item${favOnly ? ' on' : ''}" data-menu="fav" role="menuitem"><span class="fm-l">${heartSvg(true, 16)}最愛(${favN})</span>${favOnly ? CHECK : ''}</button>`;
  m.classList.add('show');
  const r = trigger.getBoundingClientRect(), w = m.offsetWidth || 190;
  m.style.left = Math.max(12, Math.min(r.left, innerWidth - w - 12)) + 'px';
  m.style.top = (r.bottom + 8) + 'px';
  trigger.setAttribute('aria-expanded', 'true');
}
function resetFilters() { favOnly = false; selectedTags = []; actorFilter = ''; updateTagBar(); markStale(); }
function toggleTag(tag) {
  const i = selectedTags.findIndex(t => t.toLowerCase() === tag.toLowerCase());
  if (i >= 0) selectedTags.splice(i, 1); else selectedTags.push(tag);
  markStale(); updateTagBar();
}
function updateTagBar() {
  const bar = $('tagBar'); if (!bar) return;
  const show = activeTab === 1 && selectedTags.length > 0;
  bar.classList.toggle('show', show);
  if (show) $('tagBarText').textContent = `已選 ${selectedTags.length} 個標籤・${collections.filter(matchTags).length} 部符合`;
}
function clearTags() { selectedTags = []; markStale(); updateTagBar(); }
function applyTags() { $('searchInput').value = ''; $('clearSearchBtn').style.display = 'none'; currentPage = 1; switchTab(0, true); renderGallery(); }

function renderPagination(total, cur, fn, containerId) {
  const container = $(containerId);
  if (total <= 1) { setHtml(container, ""); return; }
  const ico = (...polys) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${polys.map(p => `<polyline points="${p}"></polyline>`).join('')}</svg>`;
  const btn = (off, page, label, icon) => `<button class="page-nav-btn" ${off ? 'disabled' : `onclick="${fn}(${page})"`} aria-label="${label}">${icon}</button>`;
  const atStart = cur <= 1, atEnd = cur >= total;
  setHtml(container, `<div class="page-nav-row">
    ${btn(atStart, 1, '第一頁', ico('18 17 12 12 18 7', '11 17 5 12 11 7'))}
    ${btn(atStart, cur - 1, '上一頁', ico('15 18 9 12 15 6'))}
    <button class="page-nav-info" onclick="openPagePicker(${total},${cur},'${fn}')" aria-label="跳到指定頁"><b>${cur}</b> / ${total}</button>
    ${btn(atEnd, cur + 1, '下一頁', ico('9 18 15 12 9 6'))}
    ${btn(atEnd, total, '最後一頁', ico('6 17 12 12 6 7', '13 17 19 12 13 7'))}
  </div>`);
}

/* 點頁碼 → 跳頁滾輪：上下滑動選頁，停在中間紅框的就是選到的頁，按確定跳過去 */
let pagePickerState = null;
function openPagePicker(total, cur, fn) {
  pagePickerState = { total, cur, fn, sel: cur };
  const wheel = $('pageWheel');
  wheel.innerHTML = Array.from({ length: total }, (_, i) => i + 1)
    .map(p => `<div class="page-wheel-item${p === cur ? ' active' : ''}" data-page="${p}">${p}</div>`).join('');
  const m = $('pageModal'); m.classList.remove('hidden'); m.classList.add('flex');
  wheel.scrollTop = (cur - 1) * 44;
  wheel.onscroll = () => {
    const sel = Math.min(total, Math.max(1, Math.round(wheel.scrollTop / 44) + 1));
    if (sel !== pagePickerState.sel) {
      pagePickerState.sel = sel;
      wheel.querySelectorAll('.page-wheel-item').forEach(el => el.classList.toggle('active', +el.dataset.page === sel));
    }
  };
  wheel.querySelectorAll('.page-wheel-item').forEach(el => el.onclick = () => {
    wheel.scrollTo({ top: (+el.dataset.page - 1) * 44, behavior: 'smooth' });
  });
}
function closePagePicker() { const m = $('pageModal'); m.classList.add('hidden'); m.classList.remove('flex'); }
function confirmPagePicker() { if (pagePickerState) pickPage(pagePickerState.fn, pagePickerState.sel); }
function pickPage(fn, p) { closePagePicker(); window[fn](p); }

function updateLayout(cols) {
  currentLayout = cols;
  try { localStorage.setItem('NF_LAYOUT_SETTING', cols); } catch (e) {}
  for (let i = 1; i <= 4; i++) { const b = $(`layoutBtn${i}`); if (b) b.classList.toggle('active', i === cols); }
  renderGallery();
}

function renderTagCloud() {
  const map = {};
  collections.forEach(i => (i.tags || []).forEach(t => map[t] = (map[t] || 0) + 1));
  const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]);
  const total = Math.ceil(sorted.length / tagPageSize);
  if (tagCurrentPage > total) tagCurrentPage = Math.max(total, 1);
  const paginated = sorted.slice((tagCurrentPage - 1) * tagPageSize, tagCurrentPage * tagPageSize);
  setHtml($('tagCloud'), paginated.map(([tag, count]) => `
    <div data-tag="${esc(tag)}" class="tag-pill${selectedTags.some(t => t.toLowerCase() === tag.toLowerCase()) ? ' selected' : ''}"><span class="truncate pr-2">${esc(tag)}</span>
    <span class="tag-count">${count}</span></div>`).join(''));
  renderPagination(total, tagCurrentPage, 'changeTagPage', 'tagPaginationContainer');
  updateContainerHeight();
}

function actorsOf(i) {
  const list = typeof i.actor === 'string'
    ? i.actor.split(/[\s,，、\/／]+/).map(n => n.trim()).filter(Boolean)
    : String(i.name || '').split(/[\s,\[\]【】，、\/]+/).filter(n => n.trim() && n.length > 1); // 舊資料
  return [...new Set(list)];
}
/* 虛擬頭像：依名字挑固定的髮型剪影（單色、不是真人照片，同一個名字永遠長一樣） */
function nameHash(name) { let h = 2166136261; for (const c of String(name)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; }
const AVATAR_KEY = 'NF_ACTOR_AVATARS';
let actorAvatars = {};
try { actorAvatars = sanitizeAvatars(JSON.parse(localStorage.getItem(AVATAR_KEY))) || {}; } catch (e) { actorAvatars = {}; }
/* 只留下合法欄位：{ 名字: { img?: http(s)/data:image 網址, style?: 0–3 } }；格式不對回傳 null */
function sanitizeAvatars(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const out = {};
  Object.keys(obj).forEach(k => {
    const v = obj[k]; if (!v || typeof v !== 'object') return;
    const e = {};
    if (typeof v.img === 'string' && /^(https?:\/\/|data:image\/)/i.test(v.img.trim())) e.img = v.img.trim();
    if (Number.isInteger(v.style) && v.style >= 0 && v.style < 4) e.style = v.style;
    if (Array.isArray(v.aliases)) {
      const al = [...new Set(v.aliases.map(a => String(a).trim()).filter(a => a && a.length <= 40 && a !== k))].slice(0, 30);
      if (al.length) e.aliases = al;
    }
    if (Object.keys(e).length) out[k] = e;
  });
  return out;
}
const canonAv = o => JSON.stringify(Object.keys(o || {}).sort().map(k => [k, o[k].img || '', Number.isInteger(o[k].style) ? o[k].style : -1, (o[k].aliases || []).join('\u0001')]));
function saveAvatars() { try { localStorage.setItem(AVATAR_KEY, JSON.stringify(actorAvatars)); scheduleBackup(); return true; } catch (e) { showToast('儲存失敗：空間不足或被禁用'); return false; } }
const defaultStyle = name => (nameHash(name) >>> 4) % 4;
function avatarSvgFor(style) {
  const hair = '#4a4a50';
  const back = [
    `<path d="M24 36c0-17 7-25 16-25s16 8 16 25v22c-4-7-9-9-16-9s-12 2-16 9z" fill="${hair}"/>`,                                  // 長髮
    `<path d="M25 33c0-14 6-21 15-21s15 7 15 21c0 6-1 11-3 14H28c-2-3-3-8-3-14z" fill="${hair}"/>`,                               // 鮑伯頭
    `<circle cx="40" cy="11" r="8" fill="${hair}"/><path d="M26 34c0-13 6-20 14-20s14 7 14 20z" fill="${hair}"/>`,                // 丸子頭
    `<path d="M26 34c0-14 6-21 14-21s14 7 14 21v6c0 6 4 10 8 12-8 4-14 0-16-6H34c-2 6-8 10-16 6 4-2 8-6 8-12z" fill="${hair}"/>`   // 雙馬尾
  ][style];
  return `<svg viewBox="0 0 80 80" width="100%" height="100%" aria-hidden="true">${back}<path d="M12 82c0-16 12-24 28-24s28 8 28 24z" fill="#8e8e93"/><rect x="35" y="44" width="10" height="16" rx="4" fill="#c7c7cc"/><ellipse cx="40" cy="34" rx="12.5" ry="14" fill="#d1d1d6"/><path d="M26 33c1-10 8-15 14-15s13 5 14 15c-5-5-9-7-14-7s-9 2-14 7z" fill="${hair}"/></svg>`;
}
/* 頭像內容：自訂圖片蓋在剪影上，圖片載入失敗就自動露出剪影 */
function avatarInner(name, img, style) {
  const st = Number.isInteger(style) && style >= 0 && style < 4 ? style : defaultStyle(name);
  return avatarSvgFor(st) + (img ? `<img src="${esc(img)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display='none'">` : '');
}
const avatarOf = name => { const a = actorAvatars[name] || {}; return avatarInner(name, a.img, a.style); };

/* 長按頭像 → 編輯 */
let avName = '', avStyle = null, avDupAsked = '';
function openAvatarEditor(name) {
  const a = actorAvatars[name] || {};
  avName = name; avStyle = Number.isInteger(a.style) ? a.style : null; avDupAsked = '';
  $('avatarTitle').textContent = '編輯女優・' + name;
  $('avatarAliases').value = (a.aliases || []).join(' ');
  $('avatarUrl').value = a.img || '';
  renderAvatarEditor();
  const m = $('avatarModal'); m.classList.remove('hidden'); m.classList.add('flex');
}
function closeAvatarEditor() { const m = $('avatarModal'); m.classList.add('hidden'); m.classList.remove('flex'); }
function renderAvatarEditor() {
  const url = $('avatarUrl').value.trim();
  $('avatarPreview').innerHTML = avatarInner(avName, /^(https?:\/\/|data:image\/)/i.test(url) ? url : '', avStyle);
  const cur = avStyle === null ? defaultStyle(avName) : avStyle;
  $('avatarStyles').innerHTML = [0, 1, 2, 3].map(i => `<button class="style-opt${i === cur ? ' active' : ''}" onclick="pickAvatarStyle(${i})" aria-label="造型 ${i + 1}">${avatarSvgFor(i)}</button>`).join('');
}
function updateAvatarPreview() { renderAvatarEditor(); }
function pickAvatarStyle(i) { avStyle = i; renderAvatarEditor(); }
function saveAvatar() {
  const url = $('avatarUrl').value.trim();
  if (url && !/^(https?:\/\/|data:image\/)/i.test(url)) { showToast('圖片網址要以 http 或 https 開頭'); return; }
  const entry = {};
  const aliases = [...new Set($('avatarAliases').value.split(/[\s,，、\/／]+/).map(a => a.trim()).filter(a => a && a !== avName))].slice(0, 30);
  const am = aliasMap();
  const inList = new Set(aliases);
  for (const a of aliases) {
    const owner = am.get(normName(a));
    if (owner && owner !== avName && !inList.has(owner)) { showToast(`「${a}」已經是「${owner}」的別名`); return; }
    const sub = actorAvatars[a] && actorAvatars[a].aliases || [];
    if (sub.some(x => !inList.has(x))) { showToast(`「${a}」本身已有別名，請先到它那邊清除，或一併填進別名`); return; }
  }
  if (url && avDupAsked !== url) {
    const key = normImg(url), am2 = aliasMap();
    const hit = Object.keys(actorAvatars).find(k => k !== avName && !am2.has(normName(k)) && !aliases.includes(k) && actorAvatars[k].img && normImg(actorAvatars[k].img) === key);
    if (hit) {
      avDupAsked = url;
      openConfirm(`這張圖片已經被「${hit}」使用，可能是同一位女優。\n要把「${hit}」併進「${avName}」當別名嗎？\n（取消的話，再按一次儲存就會照原樣存成兩位）`, () => {
        const sub = (actorAvatars[hit] && actorAvatars[hit].aliases) || [];
        $('avatarAliases').value = [...new Set([...$('avatarAliases').value.split(/[\s,，、\/／]+/).filter(Boolean), hit, ...sub])].join(' ');
        saveAvatar();
      });
      return;
    }
  }
  if (aliases.length) entry.aliases = aliases;
  if (url) entry.img = url;
  if (avStyle !== null && avStyle !== defaultStyle(avName)) entry.style = avStyle;
  const prevAll = JSON.stringify(actorAvatars);
  // 被併進來的名字不再需要自己的設定：頭像沒填就沿用對方的，然後清掉
  aliases.forEach(a => { const e = actorAvatars[a]; if (e) { if (!entry.img && e.img) entry.img = e.img; delete actorAvatars[a]; } });
  if (Object.keys(entry).length) actorAvatars[avName] = entry; else delete actorAvatars[avName];
  if (!saveAvatars()) { actorAvatars = JSON.parse(prevAll); return; }
  closeAvatarEditor(); markStale(); renderGallery(); showToast('已儲存');
}
function resetAvatar() {
  const prev = actorAvatars[avName]; delete actorAvatars[avName];
  if (!saveAvatars()) { if (prev) actorAvatars[avName] = prev; return; }
  closeAvatarEditor(); markStale(); renderGallery(); showToast('已清除設定');
}
/* 別名合併：{ 標準名字: { aliases: [別名…] } } → 別名對照表；同一個別名被多人佔用時，依名字排序先到先得 */
const normName = n => String(n).normalize('NFKC').trim().toLowerCase();
function aliasMap() {
  const m = new Map();
  Object.keys(actorAvatars).sort().forEach(k => (actorAvatars[k].aliases || []).forEach(a => {
    const n = normName(a); if (n && n !== normName(k) && !m.has(n)) m.set(n, k);
  }));
  return m;
}
const canonActors = (i, am) => [...new Set(actorsOf(i).map(n => am.get(normName(n)) || n))];
const aliasText = (i, am) => canonActors(i, am).map(c => [c, ...((actorAvatars[c] && actorAvatars[c].aliases) || [])].join(' ')).join(' ').toLowerCase();
/* 重複頭像偵測：兩位以上的女優用了同一張圖片，多半是同一個人（例如日文名與中文名） */
const normImg = u => {
  const t = String(u || '').trim();
  if (!t || /^data:/i.test(t)) return t;
  try { const x = new URL(t); return x.protocol.toLowerCase() + '//' + x.host.toLowerCase() + x.pathname + x.search; } catch (e) { return t; }
};
function presentActors() { const am = aliasMap(), set = new Set(); collections.forEach(i => canonActors(i, am).forEach(n => set.add(n))); return set; }
function findDupAvatars() {
  const am = aliasMap(), present = presentActors(), by = new Map();
  Object.keys(actorAvatars).sort().forEach(k => {
    const e = actorAvatars[k];
    if (!e.img || am.has(normName(k)) || !present.has(k)) return; // 已被合併成別名的、資料裡已經沒有的不算
    const key = normImg(e.img);
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(k);
  });
  return [...by.values()].filter(g => g.length > 1);
}
function renderDupBanner() {
  const el = $('dupBanner'); if (!el) return;
  const n = findDupAvatars().length;
  setHtml(el, n ? `<button class="dup-banner" onclick="openDupModal()"><span>⚠ 有 ${n} 組女優使用同一張頭像，可能是同一個人</span><b>查看</b></button>` : '');
}
function openDupModal() {
  const groups = findDupAvatars();
  if (!groups.length) { closeDupModal(); return; }
  $('dupList').innerHTML = groups.map((g, gi) => `<div class="dup-group">
      <div class="dup-names">${g.map(esc).join('　＝　')}</div>
      <div class="dup-actions">${g.map((n, ni) => `<button class="dup-keep" data-g="${gi}" data-n="${ni}">以「${esc(n)}」為主</button>`).join('')}</div>
    </div>`).join('');
  $('dupList')._groups = groups;
  const m = $('dupModal'); m.classList.remove('hidden'); m.classList.add('flex');
}
function closeDupModal() { const m = $('dupModal'); m.classList.add('hidden'); m.classList.remove('flex'); }
/* 把 others 全部併進 keep：名字與它們的別名都變成 keep 的別名，keep 沒有頭像就沿用對方的 */
function mergeActors(keep, others) {
  const k = Object.assign({}, actorAvatars[keep] || {});
  const aliases = new Set(k.aliases || []);
  others.forEach(o => {
    aliases.add(o);
    const e = actorAvatars[o];
    if (e) { (e.aliases || []).forEach(a => aliases.add(a)); if (!k.img && e.img) k.img = e.img; delete actorAvatars[o]; }
  });
  aliases.delete(keep);
  if (aliases.size) k.aliases = [...aliases].slice(0, 30);
  actorAvatars[keep] = k;
}
function mergeDupGroup(gi, ni) {
  const g = ($('dupList')._groups || [])[gi]; if (!g) return;
  const keep = g[ni], others = g.filter((_, i) => i !== ni);
  const backup = JSON.stringify(actorAvatars);
  mergeActors(keep, others);
  if (!saveAvatars()) { actorAvatars = JSON.parse(backup); return; }
  markStale(); renderGallery(); renderDupBanner();
  showToast(`已合併到「${keep}」`);
  openDupModal(); // 還有其他組就留在清單，沒有就自動關閉
}

function renderActorList() {
  const map = {};
  const am = aliasMap();
  collections.forEach(i => canonActors(i, am).forEach(n => map[n] = (map[n] || 0) + 1));
  const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]);
  const total = Math.ceil(sorted.length / actorPageSize);
  if (actorCurrentPage > total) actorCurrentPage = Math.max(total, 1);
  const paginated = sorted.slice((actorCurrentPage - 1) * actorPageSize, actorCurrentPage * actorPageSize);
  setHtml($('actorList'), paginated.map(([name, count]) => `<div data-q="${esc(name)}" data-actor="${esc(name)}" class="active:opacity-70 flex flex-col items-center"><div class="actor-badge overflow-hidden">${avatarOf(name)}</div><span class="text-xs font-bold block truncate px-2 mt-2 w-full text-center">${esc(name)}</span><span class="block text-[11px] text-zinc-400 mt-0.5">${count} 作品</span></div>`).join(''));
  renderDupBanner();
  renderPagination(total, actorCurrentPage, 'changeActorPage', 'actorPaginationContainer');
  updateContainerHeight();
}

/* 標籤管理：長按標籤 → 改名 / 合併 / 刪除（影片本身不會被刪，只是標籤被改掉或拿掉）。
   改完會換成新的影片物件（搜尋快取才不會用到舊的標籤），並提供 7 秒內復原 */
let tagSheetTag = '';
const sameTag = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const tagCount = t => collections.filter(i => hasTag(i, t)).length;
function openTagSheet(tag) {
  tagSheetTag = tag;
  $('tagSheetTitle').textContent = '標籤・' + tag;
  $('tagSheetSub').textContent = `${tagCount(tag)} 部影片使用這個標籤`;
  $('tagRenameInput').value = tag;
  const counts = {}; collections.forEach(i => (i.tags || []).forEach(t => { if (!sameTag(t, tag)) counts[t] = (counts[t] || 0) + 1; }));
  const others = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  $('tagMergeSelect').innerHTML = others.length ? others.map(([t, n]) => `<option value="${esc(t)}">${esc(t)}（${n}）</option>`).join('') : '<option value="">沒有其他標籤</option>';
  $('tagMergeBtn').disabled = !others.length;
  const m = $('tagSheet'); m.classList.remove('hidden'); m.classList.add('flex'); document.body.classList.add('sheet-open');
}
function closeTagSheet() { const m = $('tagSheet'); m.classList.add('hidden'); m.classList.remove('flex'); document.body.classList.remove('sheet-open'); }
/* 把 from 改成 to（to 為空字串 = 刪除）；同一部影片若已有 to，不會重複 */
function rewriteTag(from, to, doneMsg) {
  const prev = collections;
  const affected = prev.filter(i => hasTag(i, from)).length;
  if (!affected) { showToast('沒有影片使用這個標籤'); return false; }
  const next = prev.map(i => {
    if (!hasTag(i, from)) return i;
    const out = []; (i.tags || []).forEach(t => { const nt = sameTag(t, from) ? to : t; if (nt && !out.some(x => sameTag(x, nt))) out.push(nt); });
    return { ...i, tags: out, m: Date.now() };
  });
  collections = next;
  if (!persist()) { collections = prev; return false; }
  const wasSelected = selectedTags.some(t => sameTag(t, from));
  selectedTags = selectedTags.filter(t => !sameTag(t, from));
  if (wasSelected && to && !selectedTags.some(t => sameTag(t, to))) selectedTags.push(to);
  updateTagBar(); markStale(); renderGallery();
  showUndo(`${doneMsg}（${affected} 部）`, () => {
    if (collections !== next) { showToast('資料已有其他變動，無法復原'); return; } // 復原後會蓋掉之後的修改，所以有改過就不給復原
    collections = prev;
    if (!persist()) { collections = next; return; }
    markStale(); renderGallery(); showToast('已復原');
  });
  return true;
}
function applyTagRename() {
  const to = $('tagRenameInput').value.trim();
  if (!to) { showToast('請輸入標籤名稱'); return; }
  if (/\s/.test(to)) { showToast('標籤不能有空白'); return; }
  if (to.length > 30) { showToast('標籤太長了（最多 30 字）'); return; }
  if (to === tagSheetTag) { showToast('名稱沒有變'); return; }
  const merging = collections.some(i => hasTag(i, to)) && !sameTag(to, tagSheetTag);
  closeTagSheet();
  rewriteTag(tagSheetTag, to, merging ? `已併入「${to}」` : `已改名為「${to}」`);
}
function applyTagMerge() {
  const to = $('tagMergeSelect').value;
  if (!to) { showToast('沒有可以併入的標籤'); return; }
  closeTagSheet();
  rewriteTag(tagSheetTag, to, `已併入「${to}」`);
}
function requestTagDelete() {
  const tag = tagSheetTag, n = tagCount(tag);
  closeTagSheet();
  openConfirm(`從 ${n} 部影片移除標籤「${tag}」？\n（影片不會被刪除）`, () => rewriteTag(tag, '', `已刪除標籤「${tag}」`));
}

/* 標籤頁、女優頁只有切過去才需要畫；資料有變時先標記，切過去再更新 */
const staleTabs = { 1: true, 2: true };
function renderTab(i) {
  if (i === 1) renderTagCloud(); else if (i === 2) renderActorList(); else return;
  staleTabs[i] = false;
}
function markStale() { staleTabs[1] = staleTabs[2] = true; if (staleTabs[activeTab] !== undefined) renderTab(activeTab); }
function refreshAll() { renderGallery(); markStale(); }

function changePage(p) { currentPage = p; window.scrollTo({ top: 0, behavior: 'smooth' }); renderGallery(); }
function changeTagPage(p) { tagCurrentPage = p; window.scrollTo({ top: 0, behavior: 'smooth' }); renderTagCloud(); }
function changeActorPage(p) { actorCurrentPage = p; window.scrollTo({ top: 0, behavior: 'smooth' }); renderActorList(); }

/* 事件委派：點擊封面跳轉，長按封面編輯 */
let lpTimer = null, lpFired = false, lpX = 0, lpY = 0;
const LONG_PRESS_MS = 500, MOVE_TOL = 10;
function cancelLongPress() { clearTimeout(lpTimer); lpTimer = null; }

document.addEventListener('pointerdown', e => {
  const card = e.target.closest('[data-card]'), actor = card ? null : e.target.closest('[data-actor]'), tagEl = (card || actor) ? null : e.target.closest('[data-tag]');
  if (!card && !actor && !tagEl) return;
  lpFired = false; lpX = e.clientX; lpY = e.clientY;
  cancelLongPress();
  lpTimer = setTimeout(() => {
    lpTimer = null; lpFired = true;
    if (navigator.vibrate) navigator.vibrate(15);
    if (card) openDrawer(card.dataset.card); else if (actor) openAvatarEditor(actor.dataset.actor); else openTagSheet(tagEl.dataset.tag);
  }, LONG_PRESS_MS);
});
document.addEventListener('pointermove', e => {
  if (lpTimer && (Math.abs(e.clientX - lpX) > MOVE_TOL || Math.abs(e.clientY - lpY) > MOVE_TOL)) cancelLongPress();
});
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => {
  cancelLongPress();
  if (lpFired) setTimeout(() => { lpFired = false; }, 400); // 吃掉長按放開後的 click
}));
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-card],[data-actor],[data-tag]')) e.preventDefault(); });

document.addEventListener('click', e => { if (!e.target.closest('#filterMenu') && !e.target.closest('[data-chip="menu"]')) closeFilterMenu(); }, true);
window.addEventListener('scroll', closeFilterMenu, { passive: true });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeFilterMenu(); });
document.addEventListener('click', e => {
  if (e.target.closest('[data-chip-actor]')) { actorFilter = ''; currentPage = 1; renderGallery(); return; }
  const chipTag = e.target.closest('[data-chip-tag]');
  if (chipTag) { toggleTag(chipTag.dataset.chipTag); currentPage = 1; renderGallery(); return; }
  const chip = e.target.closest('[data-chip]');
  if (chip) { if ($('filterMenu').classList.contains('show')) closeFilterMenu(); else openFilterMenu(chip); return; }
  const mi = e.target.closest('[data-menu]');
  if (mi) {
    closeFilterMenu();
    if (mi.dataset.menu === 'all') resetFilters(); else favOnly = true;   // 「全部」會一併清掉標籤和女優篩選
    currentPage = 1; renderGallery(); return;
  }
  const tagEl = e.target.closest('[data-tag]');
  if (tagEl) { if (lpFired) return; toggleTag(tagEl.dataset.tag); return; }
  const card = e.target.closest('[data-card]');
  if (card) {
    if (lpFired) return;
    const it = collections.find(i => String(i.id) === card.dataset.card);
    if (!it) return;
    if (it.url) openExternalUrl(it.url, e); else openDrawer(it.id); // 沒有連結就直接開編輯
    return;
  }
  const q = e.target.closest('[data-q]');
  if (q) { if (lpFired) return; setActorFilter(q.dataset.q); }
});

/* 隨機推薦：像洗牌一樣，抽過的這一輪不會再抽到，全部抽完才開始新的一輪；新一輪的第一部也不會是剛抽的那部。
   抽過的紀錄存在手機上，重開 app 也接著這一輪 */
const RAND_KEY = 'NF_RANDOM_SEEN';
let randomSeen = (() => { try { const a = JSON.parse(localStorage.getItem(RAND_KEY)); return new Set(Array.isArray(a) ? a.map(String) : []); } catch (e) { return new Set(); } })();
function pickRandomItem() {
  const ids = new Set(collections.map(i => String(i.id)));
  [...randomSeen].forEach(id => { if (!ids.has(id)) randomSeen.delete(id); }); // 已刪除的影片不算
  let pool = collections.filter(i => !randomSeen.has(String(i.id))), newRound = false;
  if (!pool.length) {
    randomSeen.clear(); newRound = true;
    pool = collections.filter(i => String(i.id) !== String(lastRandomId));
    if (!pool.length) pool = collections;
  }
  const item = pool[Math.floor(Math.random() * pool.length)];
  randomSeen.add(String(item.id));
  try { localStorage.setItem(RAND_KEY, JSON.stringify([...randomSeen])); } catch (e) {}
  lastRandomId = item.id;
  return { item, newRound };
}
function openRandomRecommendation() {
  if (collections.length === 0) { showToast("目前尚無收藏內容可推薦"); return; }
  const { item } = pickRandomItem();
  $('randomCardPreview').innerHTML = `
    ${coverHtml(item, false)}
    <div class="card-overlay"><p class="code text-[8px] font-black text-red-600 mb-0.5 tracking-wider uppercase">${esc(item.code) || 'SERIES'}</p></div>`;
  $('randomCardTitle').innerText = item.name;
  const btn = $('randomPlayBtn');
  if (item.url) { btn.style.display = 'block'; btn.onclick = () => { openExternalUrl(item.url); closeRandomModal(); }; }
  else btn.style.display = 'none';
  const m = $('randomModal'); m.classList.remove('hidden'); m.classList.add('flex');
}
function closeRandomModal() { const m = $('randomModal'); m.classList.add('hidden'); m.classList.remove('flex'); }

function renderFavToggle() {
  const b = $('favToggle'); if (!b) return;
  b.innerHTML = heartSvg(drawerFav, 18) + `<span>${drawerFav ? '已加入最愛' : '加入最愛'}</span>`;
  b.style.color = drawerFav ? 'var(--nf-red)' : '';
}
function toggleDrawerFav() { drawerFav = !drawerFav; renderFavToggle(); }
function openDrawer(id = null) {
  currentId = id;
  $('drawer').classList.add('open');
  const f = { name: $('nameInput'), actor: $('actorInput'), code: $('codeInput'), url: $('urlInput'), tags: $('tagsInput'), img: $('imgInput') };
  const item = id ? collections.find(i => String(i.id) === String(id)) : null;
  if (item) {
    f.name.value = item.name || ""; f.actor.value = item.actor || ""; f.code.value = item.code || ""; f.url.value = item.url || "";
    f.tags.value = (item.tags || []).join(' '); f.img.value = item.img || "";
    $('drawerDeleteBtn').classList.remove('hidden');
    drawerFav = !!item.fav;
  } else {
    currentId = null;
    Object.values(f).forEach(x => { x.value = ""; x.style.color = ""; });
    $('drawerDeleteBtn').classList.add('hidden');
    drawerFav = false;
  }
  renderFavToggle();
  $('pasteBtn').classList.toggle('hidden', !!item);
  ['codeInput', 'urlInput', 'imgInput'].forEach(fid => checkDuplicate($(fid)));
}

function saveItem() {
  const name = $('nameInput').value.trim();
  if (!name) { showToast("請輸入名稱"); return; }
  if (['codeInput', 'urlInput', 'imgInput'].some(id => checkDuplicate($(id)))) { showToast("請修正重複的資料"); return; }
  const data = {
    id: currentId || Date.now().toString(), name,
    actor: $('actorInput').value.trim(),
    code: $('codeInput').value.trim().toUpperCase(),
    url: $('urlInput').value.trim(),
    tags: $('tagsInput').value.trim().split(/\s+/).filter(Boolean),
    img: $('imgInput').value.trim(),
    fav: drawerFav,
    m: Date.now() // 最後修改時間：雲端合併時，同一部影片以較新的為準
  };
  const backup = collections.slice();
  const idx = currentId ? collections.findIndex(i => String(i.id) === String(currentId)) : -1;
  if (idx >= 0) collections[idx] = data; else collections.unshift(data);
  if (!persist()) { collections = backup; return; }
  refreshAll(); closeDrawer(); showToast("已儲存");
}

/* 各頁籤各自記住捲動位置：切走再回來會回到原本看到的地方。
   點目前所在的頁籤 = 捲回頂端（和 iOS 習慣一致）；從篩選、進入 app 等程式切換時 top = true，一律從頂端開始 */
const tabScroll = [0, 0, 0];
function switchTab(index, top) {
  const same = index === activeTab;
  tabScroll[activeTab] = window.scrollY;      // 離開前記住這一頁看到哪
  activeTab = index;
  document.body.classList.toggle('undo-top', index === 1); // 標籤頁的復原條放在上方，才不會擋到下面的標籤
  $('fabBtn').style.display = index === 0 ? 'flex' : 'none';
  $('pageContainer').style.transform = `translateX(-${index * (100 / 3)}%)`;
  document.querySelectorAll('.nav-item').forEach((el, i) => { if (i < 3) el.classList.toggle('active', i === index); });
  document.querySelectorAll('.page-content').forEach((p, i) => p.classList.toggle('active-page', i === index));
  const y = (top || same) ? 0 : (tabScroll[index] || 0);
  if (y === 0) tabScroll[index] = 0;
  if (same && !top && window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'smooth' }); else window.scrollTo(0, y);
  if (index === 1 || index === 2) { if (staleTabs[index]) renderTab(index); }
  updateTagBar();
  updateContainerHeight();
  if (y) setTimeout(() => window.scrollTo(0, y), 120); // 頁面高度在稍後才更新，之後再對一次位置
}
/* 重新載入（例如按「立即更新」）也維持原本的頁籤、頁碼和捲動位置；只在同一次開啟內有效 */
function saveView() {
  try { tabScroll[activeTab] = window.scrollY; sessionStorage.setItem('NF_VIEW', JSON.stringify({ tab: activeTab, scroll: tabScroll, pages: [currentPage, tagCurrentPage, actorCurrentPage] })); } catch (e) {}
}
function restoreView() {
  let v = null; try { v = JSON.parse(sessionStorage.getItem('NF_VIEW')); } catch (e) {}
  if (!v) return;
  const num = x => (Number.isInteger(x) && x >= 1 ? x : 1);
  currentPage = num(v.pages && v.pages[0]); tagCurrentPage = num(v.pages && v.pages[1]); actorCurrentPage = num(v.pages && v.pages[2]);
  renderGallery(); staleTabs[1] = staleTabs[2] = true;
  const tab = [0, 1, 2].includes(v.tab) ? v.tab : 0;
  if (tab) switchTab(tab, true);
  [0, 1, 2].forEach(i => { tabScroll[i] = Number(v.scroll && v.scroll[i]) || 0; });
  const y = tabScroll[tab];
  if (y) { setTimeout(() => window.scrollTo(0, y), 150); setTimeout(() => window.scrollTo(0, y), 700); }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveView(); });
window.addEventListener('pagehide', saveView);

function setActorFilter(name) {
  favOnly = false; selectedTags = []; actorFilter = name;
  $('searchInput').value = ''; $('clearSearchBtn').style.display = 'none';
  currentPage = 1;
  switchTab(0, true);
  renderGallery();
}

function openExternalUrl(url, e) {
  if (e) e.stopPropagation();
  const u = String(url || '').trim();
  if (!u) return;
  const full = /^https?:\/\//i.test(u) ? u : (/^[a-z][a-z0-9+.-]*:/i.test(u) ? '' : 'https://' + u);
  if (!full) { showToast("不支援的連結格式"); return; }
  window.open(full, '_blank', 'noopener,noreferrer');
}

function debouncedRender() { clearTimeout(window.timer); window.timer = setTimeout(renderGallery, 300); }
function showToast(msg) { const t = $('toast'); t.innerText = msg; t.style.opacity = "1"; clearTimeout(window.toastTimer); window.toastTimer = setTimeout(() => { t.style.opacity = "0"; }, 2000); }

/* 復原：刪除後 7 秒內可以還原 */
let undoFn = null, undoTimer = null, undoRemain = 0, undoStart = 0;
const UNDO_MS = 7000;
function showUndo(msg, fn) {
  clearTimeout(undoTimer);
  undoFn = fn;
  $('undoMsg').textContent = msg;
  $('undoBar').classList.add('show'); document.body.classList.add('undo-open');
  // 倒數條：從滿慢慢縮短到 0，按住提示條時暫停，放開再繼續
  undoRemain = UNDO_MS; undoStart = Date.now(); undoTimer = setTimeout(hideUndo, UNDO_MS);
  const t = $('undoTimer'); t.style.animation = 'none'; void t.offsetWidth; t.style.animation = `undoShrink ${UNDO_MS}ms linear forwards`;
}
function pauseUndo() { if (!undoFn) return; clearTimeout(undoTimer); undoRemain -= Date.now() - undoStart; $('undoTimer').style.animationPlayState = 'paused'; }
function resumeUndo() { if (!undoFn) return; undoStart = Date.now(); undoTimer = setTimeout(hideUndo, Math.max(undoRemain, 400)); $('undoTimer').style.animationPlayState = 'running'; }
function hideUndo() { clearTimeout(undoTimer); undoFn = null; $('undoBar').classList.remove('show'); document.body.classList.remove('undo-open'); }
(() => { const b = $('undoBar'); b.addEventListener('pointerdown', pauseUndo); ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => b.addEventListener(t, resumeUndo)); })();
function doUndo() { const f = undoFn; hideUndo(); if (f) f(); }

function openConfirm(title, fn) {
  $('confirmTitle').innerText = title;
  $('confirmOkBtn').onclick = () => { closeConfirm(); fn(); };
  const m = $('confirmModal'); m.classList.remove('hidden'); m.classList.add('flex'); document.body.classList.add('sheet-open');
}
function closeConfirm() { const m = $('confirmModal'); m.classList.add('hidden'); m.classList.remove('flex'); if ($('tagSheet').classList.contains('hidden')) document.body.classList.remove('sheet-open'); }
function requestDelete() { openConfirm("確定要刪除嗎？", executeDelete); }
function executeDelete() {
  const idx = collections.findIndex(i => String(i.id) === String(currentId));
  if (idx < 0) { closeDrawer(); return; }
  const item = collections[idx];
  const backup = collections.slice();
  collections = collections.filter(i => String(i.id) !== String(item.id));
  if (!persist()) { collections = backup; return; }
  closeDrawer(); refreshAll();
  showUndo(`已刪除「${item.name}」`, () => {
    if (collections.some(i => String(i.id) === String(item.id))) return;
    const prev = collections.slice();
    collections.splice(Math.min(idx, collections.length), 0, item);
    if (!persist()) { collections = prev; return; }
    refreshAll(); showToast("已復原");
  });
}
function closeDrawer() { $('drawer').classList.remove('open'); setTimeout(() => checkCloud(), 800); }
function toggleFilterDrawer(open) {
  $('filterDrawer').classList.toggle('open', open);
  if (open) { updateCloudUI(); renderDiag(); }
  else { $('cloudBox').classList.add('hidden'); $('diagDetails').open = false; } // 關閉設定時，隱藏的雲端備份區和診斷資訊都收起
}

async function exportData() {
  const EXPORT_NAME = 'netflav.json';
  const text = JSON.stringify({ version: 2, items: collections, avatars: actorAvatars }, null, 2);
  try {
    const file = new File([text], EXPORT_NAME, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return; // 使用者取消分享
  }
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = EXPORT_NAME; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* 匯入備份：先看檔案和現有資料的重複情況，再選「合併」（只加新的）或「覆蓋」（整份取代）。兩種都能在 7 秒內復原。
   重複的判斷：id 相同、番號相同（不分大小寫）或連結相同，只要有一項就算同一部 */
let importPending = null;
function planMerge(data) {
  const ids = new Set(collections.map(i => String(i.id))), codes = new Set(collections.map(i => (i.code || '').toUpperCase()).filter(Boolean)), urls = new Set(collections.map(i => (i.url || '').trim()).filter(Boolean));
  const add = []; let dup = 0;
  data.forEach(i => {
    const code = (i.code || '').toUpperCase(), url = (i.url || '').trim();
    if (ids.has(String(i.id)) || (code && codes.has(code)) || (url && urls.has(url))) { dup++; return; }
    add.push(i); ids.add(String(i.id)); if (code) codes.add(code); if (url) urls.add(url); // 檔案裡自己重複的也只算一次
  });
  return { add, dup };
}
function mergeAvatarSets(local, imported) {
  if (!imported) return local;
  const out = { ...local };
  Object.keys(imported).forEach(k => {
    const a = imported[k], b = out[k];
    if (!b) { out[k] = a; return; }
    const m = { ...b };
    if (!m.img && a.img) m.img = a.img;
    if (m.style === undefined && a.style !== undefined) m.style = a.style;
    const al = [...new Set([...(b.aliases || []), ...(a.aliases || [])])].slice(0, 30);
    if (al.length) m.aliases = al;
    out[k] = m;
  });
  return out;
}
function openImportSheet(data, av) {
  const plan = planMerge(data);
  importPending = { data, av, plan };
  $('importSummary').textContent = `檔案共 ${data.length} 筆・與現有重複 ${plan.dup} 筆・新的 ${plan.add.length} 筆`;
  const mb = $('importMergeBtn');
  mb.disabled = !plan.add.length;
  mb.querySelector('b').textContent = plan.add.length ? `合併匯入（新增 ${plan.add.length} 筆）` : '沒有新的資料可以合併';
  $('importOverwriteBtn').querySelector('small').textContent = `用檔案的 ${data.length} 筆取代現有的 ${collections.length} 筆`;
  const m = $('importSheet'); m.classList.remove('hidden'); m.classList.add('flex');
}
function closeImportSheet() { const m = $('importSheet'); m.classList.add('hidden'); m.classList.remove('flex'); }
function commitImport(nextItems, nextAv, doneMsg) {
  const prevC = collections, prevA = actorAvatars;
  collections = nextItems; actorAvatars = nextAv;
  let ok = persist();
  if (ok) { try { localStorage.setItem(AVATAR_KEY, JSON.stringify(actorAvatars)); } catch (e) { ok = false; showToast('儲存失敗：空間不足或被禁用'); } }
  if (!ok) { collections = prevC; actorAvatars = prevA; try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prevC)); localStorage.setItem(AVATAR_KEY, JSON.stringify(prevA)); } catch (e) {} return false; }
  currentPage = 1; actorCurrentPage = 1; tagCurrentPage = 1;
  toggleFilterDrawer(false); refreshAll();
  const after = collections;
  showUndo(doneMsg, () => {
    if (collections !== after) { showToast('資料已有其他變動，無法復原'); return; } // 復原會蓋掉之後的修改，所以有改過就不給復原
    collections = prevC; actorAvatars = prevA;
    persist(); try { localStorage.setItem(AVATAR_KEY, JSON.stringify(prevA)); } catch (e) {}
    refreshAll(); showToast('已復原匯入');
  });
  return true;
}
function applyImportMerge() {
  if (!importPending) return;
  const { av, plan } = importPending; importPending = null; closeImportSheet();
  if (!plan.add.length) return;
  commitImport([...plan.add, ...collections], mergeAvatarSets(actorAvatars, av), // 合併匯入的新資料排最前面，和手動新增一致
     `已合併匯入 ${plan.add.length} 筆（略過 ${plan.dup} 筆重複）`);
}
function applyImportOverwrite() {
  if (!importPending) return;
  const { data, av } = importPending; closeImportSheet();
  openConfirm(`用檔案的 ${data.length} 筆取代現有的 ${collections.length} 筆？\n（匯入後 7 秒內可以復原）`, () => {
    commitImport(data, av || actorAvatars, `已覆蓋匯入 ${data.length} 筆`); importPending = null;
  });
}

function importData(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const parsed = JSON.parse(ev.target.result);
      // 新格式 { items, avatars }；舊格式是單純的陣列
      const raw = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.items) ? parsed.items : null);
      if (!raw) throw new Error('bad format');
      const importedAv = Array.isArray(parsed) ? null : sanitizeAvatars(parsed.avatars);
      const seen = new Set();
      const data = raw.filter(i => i && typeof i === 'object' && i.name).map((i, n) => {
        let id = String(i.id ?? (Date.now() + '_' + n));
        while (seen.has(id)) id += '_';
        seen.add(id);
        return {
          id, name: String(i.name), code: String(i.code || ''), url: String(i.url || ''), img: String(i.img || ''),
          tags: Array.isArray(i.tags) ? i.tags.map(String) : [],
          actor: typeof i.actor === 'string' ? i.actor : undefined,
          fav: i.fav === true,
          m: Number(i.m) || 0
        };
      });
      if (data.length === 0) throw new Error('empty');
      openImportSheet(data, importedAv);
    } catch (err) { showToast("格式錯誤"); }
    e.target.value = '';
  };
  reader.readAsText(file);
}

/* 從連結 / 剪貼簿帶入資料（供 iPhone 捷徑使用）
   格式：#add?name=標題&url=網址&img=封面網址 */
function parseAddParams(str) {
  const i = str.indexOf('add?');
  const p = new URLSearchParams(i >= 0 ? str.slice(i + 4) : str.replace(/^[#?]/, ''));
  return { name: p.get('name') || '', actor: p.get('actor') || '', code: p.get('code') || '', tags: p.get('tags') || '', url: p.get('url') || '', img: p.get('img') || '' };
}
function setFields(d) {
  let name = String(d.name || '').trim(), code = String(d.code || '').trim().toUpperCase();
  const m = code ? null : name.match(/^([A-Za-z]{2,6})-?(\d{2,5})\b[\s:：\-]*/);
  if (m) { code = (m[1] + '-' + m[2]).toUpperCase(); name = name.slice(m[0].length).trim() || name; }
  $('nameInput').value = name;
  if (d.actor) $('actorInput').value = d.actor;
  if (d.tags) $('tagsInput').value = d.tags;
  if (code) $('codeInput').value = code;
  $('urlInput').value = d.url || '';
  $('imgInput').value = d.img || '';
  const dup = ['codeInput', 'urlInput', 'imgInput'].map(id => checkDuplicate($(id))).some(Boolean);
  if (dup) showToast("這部可能已經加過了");
  if (d.url && !d.img) autoFillCover(d.url);
}

/* 自動帶入封面：貼上影片網址後，抓該頁的 og:image（分享預覽圖）填進封面欄位，標題空白時也順便帶入。
   瀏覽器不能直接跨站讀別人的網頁，所以透過公開的代抓服務（microlink / allorigins）取得頁面資訊 */
let coverFetchToken = 0;
function parseMetaImage(html, base) {
  const pick = re => { const m = html.match(re); return m ? m[1].replace(/&amp;/g, '&') : ''; };
  const img = pick(/<meta[^>]+(?:property|name)=["']og:image(?::url)?["'][^>]+content=["']([^"']+)["']/i)
    || pick(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image(?::url)?["']/i)
    || pick(/<meta[^>]+(?:property|name)=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)
    || pick(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']twitter:image["']/i);
  const title = pick(/<meta[^>]+(?:property|name)=["']og:title["'][^>]+content=["']([^"']+)["']/i)
    || pick(/<title[^>]*>([^<]+)<\/title>/i);
  let abs = '';
  if (img) { try { abs = new URL(img, base).href; } catch (e) { abs = img; } }
  return { img: abs, title: title.trim() };
}
async function fetchPageMeta(url) {
  // 1) microlink：直接回傳解析好的封面與標題
  try {
    const r = await fetch('https://api.microlink.io/?url=' + encodeURIComponent(url));
    if (r.ok) {
      const j = await r.json(), d = j && j.data;
      if (d && d.image && d.image.url) return { img: d.image.url, title: (d.title || '').trim() };
    }
  } catch (e) {}
  // 2) allorigins：抓回整頁 HTML，自己找 og:image
  const r2 = await fetch('https://api.allorigins.win/raw?url=' + encodeURIComponent(url));
  if (!r2.ok) throw new Error('fetch failed');
  return parseMetaImage(await r2.text(), url);
}
async function autoFillCover(url) {
  url = String(url || '').trim();
  if (!/^https?:\/\//i.test(url) || $('imgInput').value.trim()) return; // 已有封面就不覆蓋
  const token = ++coverFetchToken;
  showToast('抓取封面中…');
  try {
    const meta = await fetchPageMeta(url);
    if (token !== coverFetchToken || $('urlInput').value.trim() !== url) return; // 網址已改，丟掉舊結果
    if (meta.img && !$('imgInput').value.trim()) {
      $('imgInput').value = meta.img; checkDuplicate($('imgInput'));
      if (meta.title && !$('nameInput').value.trim()) $('nameInput').value = meta.title;
      showToast('已自動帶入封面');
    } else showToast('這個網址抓不到封面，請手動貼上');
  } catch (e) {
    if (token === coverFetchToken) showToast('抓不到封面，請手動貼上');
  }
}
async function pasteFromClipboard() {
  try {
    const t = (await navigator.clipboard.readText()).trim();
    if (!t) { showToast("剪貼簿是空的"); return; }
    if (/^https?:\/\//i.test(t) && !t.includes('add?')) setFields({ url: t });
    else setFields(parseAddParams(t));
  } catch (e) { showToast("無法讀取剪貼簿"); }
}
function handleHash() {
  if (!location.hash.startsWith('#add?')) return;
  const d = parseAddParams(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  openDrawer(); setFields(d);
}
window.addEventListener('hashchange', handleHash);

/* 雲端自動備份：GitHub Gist（私人） */
const GIST_FILE = 'netflav.json', AVATAR_FILE = 'avatars.json', GIST_DESC = 'Netflav backup';
const K_TOKEN = 'NF_GIST_TOKEN', K_ID = 'NF_GIST_ID', K_LAST = 'NF_GIST_LAST';
const K_TS = 'NF_GIST_TS';        // 本機最後一次看到的雲端 updated_at
const K_DIRTY = 'NF_GIST_DIRTY';  // 本機有尚未同步到雲端的變更
const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const lsSet = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} };
let backupBusy = false, backupPending = false, backupTimer = null;

async function gh(path, opts = {}) {
  const headers = { 'Authorization': 'Bearer ' + lsGet(K_TOKEN), 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (opts.body) headers['Content-Type'] = 'application/json';
  const r = await fetch('https://api.github.com' + path, Object.assign({}, opts, { headers }));
  if (!r.ok) {
    const e = new Error('HTTP ' + r.status); e.status = r.status;
    e.scopes = r.headers.get('x-oauth-scopes') || '';
    e.reset = Number(r.headers.get('x-ratelimit-reset')) * 1000 || 0;
    try { e.msg = (await r.json()).message || ''; } catch (err) { e.msg = ''; }
    throw e;
  }
  return r.json();
}
function ghErrMsg(e) {
  if (e && e.status === 401) return '權杖無效或已過期';
  if (e && e.status === 403 && /rate limit/i.test(e.msg || '')) {
    const until = e.reset && e.reset > Date.now() ? e.reset : Date.now() + 15 * 60 * 1000;
    lsSet('NF_GH_COOLDOWN', String(until));
    return 'GitHub 請求太頻繁被暫時擋下，' + new Date(until).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false }) + ' 後自動恢復';
  }
  if (e && (e.status === 403 || e.status === 404)) {
    // 把 GitHub 回的真正原因和權杖實際權限顯示出來，才知道是沒勾 gist、帳號不同還是其他問題
    return `權杖權限不足（HTTP ${e.status}${e.msg ? '：' + e.msg : ''}${e.scopes ? '；權杖權限：' + e.scopes : '；權杖沒有任何權限'}）`;
  }
  return '連線失敗，請檢查網路';
}
async function findCloudGist() {
  for (let page = 1; page <= 5; page++) {
    const list = await gh(`/gists?per_page=100&page=${page}`);
    const g = list.find(x => x.description === GIST_DESC && x.files && x.files[GIST_FILE]);
    if (g) return g;
    if (list.length < 100) break;
  }
  return null;
}
async function readCloud(id) {
  const g = await gh('/gists/' + id);
  const f = g.files && g.files[GIST_FILE];
  if (!f) throw new Error('no file');
  const text = f.truncated ? await (await fetch(f.raw_url)).text() : f.content;
  const arr = JSON.parse(text);
  if (!Array.isArray(arr)) throw new Error('bad format');
  const items = arr.filter(i => i && typeof i === 'object' && i.name).map((i, n) => ({
    id: String(i.id ?? (Date.now() + '_' + n)), name: String(i.name), code: String(i.code || ''),
    url: String(i.url || ''), img: String(i.img || ''),
    tags: Array.isArray(i.tags) ? i.tags.map(String) : [],
    actor: typeof i.actor === 'string' ? i.actor : undefined,
    fav: i.fav === true,
    m: Number(i.m) || 0
  }));
  // 頭像放在同一個 Gist 的另一個檔案；舊備份沒有這個檔案時是 null（還原時不動本機頭像）
  let avatars = null;
  const af = g.files && g.files[AVATAR_FILE];
  if (af) {
    try { avatars = sanitizeAvatars(JSON.parse(af.truncated ? await (await fetch(af.raw_url)).text() : af.content)); } catch (e) { avatars = null; }
  }
  return { items, avatars, ts: g.updated_at || '' };
}
function writeCloud(id) {
  const files = { [GIST_FILE]: { content: JSON.stringify(collections) }, [AVATAR_FILE]: { content: JSON.stringify(actorAvatars) } };
  return id
    ? gh('/gists/' + id, { method: 'PATCH', body: JSON.stringify({ description: GIST_DESC, files }) })
    : gh('/gists', { method: 'POST', body: JSON.stringify({ description: GIST_DESC, public: false, files }) });
}
/* 通知用的時間，例如 14:32:05 */
const clockTime = () => new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
const BACKUP_DELAY = 1200;      // 最後一次修改後多久開始備份（毫秒）
let lastCloudSync = 0;          // 最近一次確認雲端內容的時間（讀取或寫入成功）
function scheduleBackup() {
  if (!lsGet(K_TOKEN) || !lsGet(K_ID)) return;
  lsSet(K_DIRTY, '1');
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => { backupTimer = null; runBackup(); }, BACKUP_DELAY);
}
/* 備份前先看雲端有沒有另一台裝置的新內容，有的話不直接覆蓋，改問使用者
   overwrite = true：使用者已確認要用本機覆蓋雲端；manual = 使用者手動按「立即備份」 */
/* 雲端衝突時自動合併（取代以前的「用雲端覆蓋 / 保留本機」二選一）。
   做法是「三方合併」：拿上次同步成功時的清單（base）當基準，分別看本機和雲端各改了什麼：
   - 兩邊都有、內容不同 → 看每部影片的最後修改時間 m，較新的贏
   - 只有一邊有 → 如果基準裡有，代表另一邊把它刪了：刪除生效，除非這一邊刪除之後又改過它
   - 只有一邊有、基準裡沒有 → 是新增，兩邊都留
   沒有基準時（第一次連結）只取聯集，不會刪任何東西。 */
const K_BASE = 'NF_SYNC_BASE';
function loadBase() { try { const o = JSON.parse(localStorage.getItem(K_BASE)); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch (e) { return null; } }
function saveBase() { const o = {}; collections.forEach(i => { o[String(i.id)] = Number(i.m) || 0; }); try { localStorage.setItem(K_BASE, JSON.stringify(o)); } catch (e) {} }
function mergeItems(local, cloudItems, base) {
  const L = new Map(local.map(i => [String(i.id), i])), C = new Map(cloudItems.map(i => [String(i.id), i]));
  const inBase = id => !!base && Object.prototype.hasOwnProperty.call(base, id);
  const mt = x => Number(x && x.m) || 0, out = [], stat = { added: 0, updated: 0, removed: 0 };
  local.forEach(l => {
    const id = String(l.id), c = C.get(id);
    if (c) {
      if (canon([l]) === canon([c])) out.push(l);
      else if (mt(c) > mt(l)) { out.push(c); stat.updated++; }   // 雲端那份較新
      else out.push(l);                                           // 本機較新（或一樣新）：留本機，之後會上傳
    } else if (inBase(id)) {
      if (mt(l) > base[id]) out.push(l);                          // 雲端刪了，但本機之後又改過它：保留
      else stat.removed++;                                        // 雲端刪了、本機沒動：跟著刪
    } else out.push(l);                                           // 本機新增
  });
  const added = [];
  cloudItems.forEach(c => {
    const id = String(c.id); if (L.has(id)) return;
    if (inBase(id)) { if (mt(c) > base[id]) { added.push(c); stat.added++; } } // 本機刪了：除非雲端之後又改過它
    else { added.push(c); stat.added++; }                                       // 雲端新增（另一台裝置加的）
  });
  // 雲端同步進來的新資料排最前面（保持雲端那邊的順序，也就是新的在前），和手動新增一致
  return { items: [...added, ...out], stat };
}
function mergeWithCloud(cloud) {
  const res = mergeItems(collections, cloud.items, loadBase());
  const nextAv = cloud.avatars ? mergeAvatarSets(actorAvatars, cloud.avatars) : actorAvatars;
  const prevC = collections, prevA = actorAvatars;
  collections = res.items; actorAvatars = nextAv;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(collections)); localStorage.setItem(AVATAR_KEY, JSON.stringify(actorAvatars)); }
  catch (e) { collections = prevC; actorAvatars = prevA; throw new Error('storage'); }
  hideUndo(); refreshAll();
  return res;
}
function mergeNote(stat) {
  if (!stat) return '';
  const p = []; if (stat.added) p.push(`新增 ${stat.added}`); if (stat.updated) p.push(`更新 ${stat.updated}`); if (stat.removed) p.push(`刪除 ${stat.removed}`);
  return p.length ? `已合併雲端的變更（${p.join('、')}）` : '';
}

async function runBackup(forceId, overwrite, manual) {
  if (!manual && Date.now() < Number(lsGet('NF_GH_COOLDOWN') || 0)) return false;
  if (!lsGet(K_TOKEN)) return false;
  if (backupBusy) { backupPending = true; return false; }
  backupBusy = true;
  let ok = false, mergedStat = null, skipWrite = false;
  try {
    const id = forceId || lsGet(K_ID);
    if (id && !forceId && !overwrite && lsGet(K_TS) && Date.now() - lastCloudSync > 120000) {
      let cloud = null;
      try { cloud = await readCloud(id); } catch (e) { if (e && e.status) throw e; }
      if (cloud && cloud.ts && cloud.ts !== lsGet(K_TS) && !sameContent(cloud)) {
        mergedStat = mergeWithCloud(cloud).stat;   // 另一台裝置也改過：先合併，再把合併後的結果寫回雲端
        lsSet(K_TS, cloud.ts);
        if (sameContent(cloud)) skipWrite = true;  // 合併後和雲端一模一樣，不用再寫
      }
    }
    if (skipWrite) { lastCloudSync = Date.now(); lsSet(K_LAST, new Date().toISOString()); }
    else {
      const g = await writeCloud(id);
      lsSet(K_ID, g.id); lsSet(K_LAST, new Date().toISOString());
      lsSet(K_TS, g.updated_at || '');
      lastCloudSync = Date.now();
    }
    if (!backupPending) lsSet(K_DIRTY, '');
    saveBase();
    ok = true;
    const note = mergeNote(mergedStat);
    if (manual) showToast(`已備份 ${collections.length} 筆・${clockTime()}` + (note ? '\n' + note : '')); // 手動備份才通知備份結果；自動備份靜悄悄
    else if (note) showToast(note);                                                                       // 但有合併到別台裝置的變更時，要讓你知道
  } catch (e) {
    let msg = ghErrMsg(e);
    if (e && e.status === 404 && lsGet(K_ID)) { lsSet(K_ID, ''); msg = '找不到雲端備份，請重新連結'; }
    showToast('雲端備份失敗：' + msg);
  } finally {
    backupBusy = false;
    if (backupPending) { backupPending = false; scheduleBackup(); }
    updateCloudUI();
  }
  return ok;
}
function updateCloudUI() {
  const el = $('cloudStatus'); if (!el) return;
  const last = lsGet(K_LAST);
  if (!lsGet(K_TOKEN)) el.textContent = '尚未設定。貼上權杖後，每次儲存都會自動備份。';
  else if (!lsGet(K_ID)) el.textContent = '已有權杖，但尚未連結雲端備份。';
  else el.textContent = '已開啟自動備份' + (last ? '・上次同步 ' + new Date(last).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '') + (lsGet(K_DIRTY) ? '・有尚未同步的變更' : '');
}
function applyCloud(cloud, id) {
  const prev = collections, prevAv = actorAvatars;
  collections = cloud.items;
  if (cloud.avatars) actorAvatars = cloud.avatars;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(collections));
    if (cloud.avatars) localStorage.setItem(AVATAR_KEY, JSON.stringify(actorAvatars));
  } catch (e) { collections = prev; actorAvatars = prevAv; showToast('儲存失敗：空間不足或被禁用'); return; }
  lsSet(K_ID, id); lsSet(K_LAST, new Date().toISOString());
  lsSet(K_TS, cloud.ts || ''); lsSet(K_DIRTY, ''); saveBase();
  hideUndo(); $('drawer').classList.remove('open');
  currentPage = 1; actorCurrentPage = 1; tagCurrentPage = 1;
  refreshAll(); updateCloudUI(); showToast(`已從雲端還原 ${cloud.items.length} 筆`);
}
async function saveToken() {
  const t = $('tokenInput').value.replace(/\s+/g, '');
  if (!t) { showToast('請先貼上權杖'); return; }
  const old = lsGet(K_TOKEN);
  lsSet(K_TOKEN, t);
  try {
    showToast('連線中…');
    const g = await findCloudGist();
    $('tokenInput').value = '';
    if (lsGet(K_ID)) showToast('權杖已更新');
    else if (g) {
      const cloud = await readCloud(g.id);
      openConfirm(`雲端已有 ${cloud.items.length} 筆備份，本機有 ${collections.length} 筆。\n要用雲端覆蓋本機嗎？`, () => applyCloud(cloud, g.id));
    } else if (collections.length) {
      if (await runBackup()) showToast(`已建立雲端備份，之後會自動備份・${clockTime()}`);
    } else showToast('權杖已儲存，雲端還沒有備份');
  } catch (e) { lsSet(K_TOKEN, old); showToast('無法連線：' + ghErrMsg(e)); }
  updateCloudUI();
}
async function restoreFromCloud() {
  if (!lsGet(K_TOKEN)) { showToast('請先儲存權杖'); return; }
  try {
    showToast('讀取中…');
    let id = lsGet(K_ID);
    if (!id) { const g = await findCloudGist(); if (!g) { showToast('雲端還沒有備份'); return; } id = g.id; }
    const cloud = await readCloud(id);
    openConfirm(`用雲端的 ${cloud.items.length} 筆覆蓋本機的 ${collections.length} 筆？`, () => applyCloud(cloud, id));
  } catch (e) { showToast('還原失敗：' + ghErrMsg(e)); }
}
async function backupToCloudNow() {
  if (!lsGet(K_TOKEN)) { showToast('請先儲存權杖'); return; }
  try {
    if (!lsGet(K_ID)) {
      const g = await findCloudGist();
      if (g) {
        const cloud = await readCloud(g.id);
        openConfirm(`雲端已有 ${cloud.items.length} 筆備份。\n要用本機的 ${collections.length} 筆覆蓋雲端嗎？`, async () => { await runBackup(g.id, false, true); });
        return;
      }
    }
    clearTimeout(backupTimer); backupTimer = null;
    await runBackup(undefined, false, true);
  } catch (e) { showToast('備份失敗：' + ghErrMsg(e)); }
}
function removeToken() {
  openConfirm('移除權杖並停止自動備份？\n（雲端的備份不會被刪除）', () => {
    lsSet(K_TOKEN, ''); lsSet(K_ID, ''); lsSet(K_LAST, ''); lsSet(K_TS, ''); lsSet(K_DIRTY, ''); lsSet(K_BASE, '');
    clearTimeout(backupTimer); backupTimer = null; updateCloudUI(); showToast('已移除');
  });
}

/* 開啟 app / 回到前景時，比對雲端是否有另一台裝置的較新備份 */
let lastCloudCheck = 0, cloudChecking = false;
const sameContent = c => canon(c.items) === canon(collections) && (c.avatars === null || canonAv(c.avatars) === canonAv(actorAvatars));
const canon = arr => JSON.stringify([...arr].sort((a, b) => String(a.id) < String(b.id) ? -1 : 1).map(i => [i.id, i.name, i.actor || '', i.code || '', i.url || '', i.img || '', (i.tags || []).join('\u0001'), i.fav ? 1 : 0])); // 排序不影響比對，避免兩台裝置因順序不同互相寫回
async function checkCloud(force) {
  const id = lsGet(K_ID);
  if (Date.now() < Number(lsGet('NF_GH_COOLDOWN') || 0)) return; // 被 GitHub 限流中：先不發請求，免得越擋越久
  if (!lsGet(K_TOKEN) || !id || cloudChecking || backupBusy || backupTimer || navigator.onLine === false) return;
  if ($('drawer').classList.contains('open')) return; // 正在編輯：等關閉後再檢查
  if (!force && Date.now() - lastCloudCheck < 60000) return;
  if (!$('confirmModal').classList.contains('hidden')) return;
  lastCloudCheck = Date.now(); cloudChecking = true;
  try {
    const cloud = await readCloud(id);
    lastCloudSync = Date.now();
    const dirty = !!lsGet(K_DIRTY);
    if (cloud.ts && cloud.ts === lsGet(K_TS)) { if (dirty) runBackup(); return; }
    if (sameContent(cloud)) { lsSet(K_TS, cloud.ts); lsSet(K_DIRTY, ''); saveBase(); updateCloudUI(); return; }
    const res = mergeWithCloud(cloud);   // 雲端有別台裝置的變更：自動合併，不再跳出二選一
    lsSet(K_TS, cloud.ts);
    if (sameContent(cloud)) { lsSet(K_DIRTY, ''); saveBase(); }
    else { lsSet(K_DIRTY, '1'); runBackup(); } // 本機也有雲端沒有的內容：把合併後的結果寫回雲端
    const note = mergeNote(res.stat); if (note) showToast(note);
    updateCloudUI();
  } catch (e) { /* 靜默：背景檢查失敗不打擾使用者 */ }
  finally { cloudChecking = false; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkCloud();
  else if (backupTimer) { clearTimeout(backupTimer); backupTimer = null; runBackup(); } // 切走時馬上備份，不等倒數
});
window.addEventListener('pagehide', () => { if (backupTimer) { clearTimeout(backupTimer); backupTimer = null; runBackup(); } });
window.addEventListener('online', () => checkCloud(true));

/* 長按「帳戶設定」標題 1 秒，顯示 / 隱藏雲端備份區塊 */
(function () {
  const t = $('settingsTitle'); let timer = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  t.addEventListener('pointerdown', () => {
    cancel();
    timer = setTimeout(() => {
      timer = null;
      const box = $('cloudBox');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) { updateCloudUI(); box.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    }, 1000);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => t.addEventListener(ev, cancel));
  t.addEventListener('contextmenu', e => e.preventDefault());
})();

function refreshAndHome() {
  // 點上方 Netflav 標誌 = 回到首頁：切回首頁籤、回第一頁最上方、清掉搜尋、標籤、女優和最愛篩選，並順便檢查雲端有沒有新同步
  const si = $('searchInput'); if (si) si.value = '';
  const cs = $('clearSearchBtn'); if (cs) cs.style.display = 'none';
  resetFilters(); // 標籤、女優、最愛篩選全部清掉，回到全部收藏
  currentPage = 1;
  toggleFilterDrawer(false);
  renderGallery();
  switchTab(0, true);
  window.scrollTo(0, 0);
  checkCloud(true);
}
['codeInput', 'urlInput', 'imgInput'].forEach(id => { const el = $(id); el.addEventListener('input', () => checkDuplicate(el)); });
$('urlInput').addEventListener('change', e => autoFillCover(e.target.value));
$('urlInput').addEventListener('paste', e => setTimeout(() => autoFillCover(e.target.value), 50));

/* 離線與封面快取（需要同資料夾的 sw.js，並以 http(s) 開啟） */
if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data && e.data.type === 'precache-done') showToast(`封面和頭像已存好 ${e.data.ok} / ${e.data.total} 張`);
  });
}
async function clearCoverCache() {
  const KEY = 'netflav-img-v1';
  let n = 0;
  try { if ('caches' in window && await caches.has(KEY)) n = (await (await caches.open(KEY)).keys()).length; } catch (e) {}
  if (!n) { showToast('目前沒有已存的封面或頭像'); return; }
  openConfirm(`清除已存的 ${n} 張封面和頭像？\n（收藏資料不會刪除，之後會重新載入）`, async () => {
    try { await caches.delete(KEY); showToast('已清除封面和頭像快取'); } catch (e) { showToast('清除失敗'); }
  });
}
function precacheCovers() {
  const sw = 'serviceWorker' in navigator && navigator.serviceWorker.controller;
  if (!sw) { showToast('離線功能尚未啟用，請重新開啟 app 再試'); return; }
  // 影片封面 + 女優自訂頭像（預設的卡通頭像是程式畫的，不用下載；data: 圖片本來就在資料裡）
  const imgs = [...collections.map(i => i.img), ...Object.values(actorAvatars).map(a => a && a.img)];
  const urls = [...new Set(imgs.filter(u => /^https?:\/\//i.test(u || '')))];
  if (!urls.length) { showToast('沒有封面或頭像可以下載'); return; }
  showToast(`開始下載 ${urls.length} 張封面和頭像…`);
  sw.postMessage({ type: 'precache', urls });
}
/* 禁止雙指縮放（iOS）；雙擊放大由 CSS touch-action: manipulation 處理 */
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault()));
window.addEventListener('resize', updateContainerHeight);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(updateContainerHeight);

/* 沒有封面時用的原創插圖（原啟動畫面的假封面，封面備援還在用）：全部由程式即時畫出（城市夜景、山脈、燈塔、森林、沙漠、霓虹、星球、雨夜、幾何、雪松）。
   同一個編號永遠畫出同一張，不使用任何現成圖片或角色 */
const artRng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
function fakeArt(kind, seed) {
  const R = artRng(seed * 977 + kind * 131 + 7), id = 'fa' + seed, hue = (kind * 47 + seed * 29) % 360;
  const c = (dh, s, l, a = 1) => `hsla(${(hue + dh + 720) % 360},${s}%,${l}%,${a})`;
  const lin = (name, stops, x2 = 0, y2 = 1) => `<linearGradient id="${id}${name}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, col]) => `<stop offset="${o}" stop-color="${col}"/>`).join('')}</linearGradient>`;
  const r1 = (a, b) => a + R() * (b - a);
  let d = '', b = '';
  switch (kind % 10) {
    case 0: { // 城市夜景
      d = lin('s', [[0, c(0, 55, 12)], [0.7, c(20, 60, 32)], [1, c(35, 80, 52)]]);
      b = `<rect width="100" height="150" fill="url(#${id}s)"/><circle cx="72" cy="34" r="22" fill="${c(40, 80, 80, .16)}"/><circle cx="72" cy="34" r="10.5" fill="${c(42, 70, 92)}"/>`;
      for (let layer = 0; layer < 2; layer++) {
        let x = -2;
        while (x < 100) {
          const w = r1(6, 12), h = layer ? r1(22, 48) : r1(34, 78), top = 150 - h;
          b += `<rect x="${x}" y="${top}" width="${w}" height="${h}" fill="${c(0, 35, layer ? 6 : 13)}"/>`;
          if (layer === 0) for (let wy = top + 4; wy < 146; wy += 5) for (let wx = x + 1.5; wx < x + w - 2; wx += 3.2) if (R() > .62) b += `<rect x="${wx}" y="${wy}" width="1.3" height="1.9" fill="${c(45, 90, 72, .9)}"/>`;
          x += w + r1(.5, 2);
        }
      }
      d += lin('f', [[0, 'rgba(255,255,255,0)'], [1, c(30, 40, 80, .28)]]);
      b += `<rect y="95" width="100" height="55" fill="url(#${id}f)"/>`; break; }
    case 1: { // 夕陽山脈
      d = lin('s', [[0, c(300, 45, 22)], [0.55, c(350, 60, 45)], [1, c(25, 90, 62)]]);
      b = `<rect width="100" height="150" fill="url(#${id}s)"/><circle cx="50" cy="82" r="24" fill="${c(30, 95, 80, .2)}"/><circle cx="50" cy="82" r="13" fill="${c(38, 95, 82)}"/>`;
      [[96, 30, 46, 0], [112, 22, 30, 1], [128, 16, 16, 2]].forEach(([base, amp, l, k]) => {
        let p = `M0 150 L0 ${base}`; for (let x = 0; x <= 100; x += r1(9, 16)) p += ` L${x.toFixed(1)} ${(base - R() * amp).toFixed(1)}`;
        b += `<path d="${p} L100 ${base} L100 150Z" fill="${c(280 - k * 6, 38 - k * 4, l)}"/>`;
      });
      d += lin('m', [[0, 'rgba(255,255,255,0)'], [1, c(20, 50, 80, .22)]]);
      b += `<rect y="80" width="100" height="60" fill="url(#${id}m)"/>`; break; }
    case 2: { // 海與燈塔
      d = lin('s', [[0, c(190, 55, 10)], [1, c(175, 50, 40)]]);
      b = `<rect width="100" height="150" fill="url(#${id}s)"/><circle cx="26" cy="30" r="8" fill="${c(60, 40, 92)}"/><rect y="98" width="100" height="52" fill="${c(190, 55, 14)}"/>`;
      for (let k = 0; k < 4; k++) { const y = 104 + k * 11; let p = `M0 ${y}`; for (let x = 0; x < 100; x += 20) p += ` q5 ${-3 - k} 10 0 t10 0`; b += `<path d="${p}" fill="none" stroke="${c(180, 50, 55 - k * 6, .55)}" stroke-width="1.1"/>`; }
      b += `<polygon points="60,150 66,102 100,96 100,150" fill="${c(0, 20, 6)}"/><polygon points="76,98 79,66 85,66 88,98" fill="${c(0, 0, 92)}"/><rect x="77.2" y="76" width="9.6" height="4" fill="${c(5, 75, 45)}"/><rect x="77.2" y="86" width="9.6" height="4" fill="${c(5, 75, 45)}"/><rect x="78.5" y="60" width="7" height="6" fill="${c(45, 95, 70)}"/><polygon points="78,63 0,45 0,78" fill="${c(48, 95, 75, .2)}"/>`; break; }
    case 3: { // 霧森
      d = lin('s', [[0, c(130, 45, 10)], [1, c(150, 40, 36)]]) + lin('f', [[0, 'rgba(255,255,255,0)'], [0.5, c(150, 30, 85, .22)], [1, 'rgba(255,255,255,0)']]);
      b = `<rect width="100" height="150" fill="url(#${id}s)"/><circle cx="70" cy="28" r="7" fill="${c(70, 35, 90)}"/>`;
      for (let row = 0; row < 4; row++) {
        const base = 78 + row * 19;
        for (let x = -4; x < 104; x += r1(6, 9)) { const h = r1(26, 38) + row * 6, w = h * .42; b += `<polygon points="${x},${base} ${x + w / 2},${base - h} ${x + w},${base}" fill="${c(120, 36, 30 - row * 7)}"/>`; }
        b += `<rect y="${base - 24}" width="100" height="30" fill="url(#${id}f)"/>`;
      }
      b += `<rect y="140" width="100" height="10" fill="${c(120, 30, 6)}"/>`; break; }
    case 4: { // 沙漠
      d = lin('s', [[0, c(10, 65, 34)], [1, c(40, 90, 72)]]);
      b = `<rect width="100" height="150" fill="url(#${id}s)"/><circle cx="68" cy="52" r="16" fill="${c(45, 95, 85, .28)}"/><circle cx="68" cy="52" r="9" fill="${c(50, 95, 90)}"/>`;
      [[92, 12, 52], [108, 14, 40], [126, 12, 26]].forEach(([y, amp, l], k) => { b += `<path d="M0 150 L0 ${y} C25 ${y - amp} 40 ${y + amp / 2} 62 ${y - amp / 2} S90 ${y - amp} 100 ${y} L100 150Z" fill="${c(10 - k * 4, 60 - k * 6, l)}"/>`; });
      b += `<circle cx="33" cy="104" r="1.7" fill="${c(0, 30, 10)}"/><polygon points="31.3,106 34.7,106 36,116 29,116" fill="${c(0, 30, 10)}"/>`; break; }
    case 5: { // 霓虹
      d = lin('s', [[0, c(280, 70, 9)], [1, c(320, 75, 30)]]) + lin('u', [[0, c(50, 100, 70)], [1, c(330, 90, 55)]]);
      b = `<rect width="100" height="150" fill="url(#${id}s)"/><circle cx="50" cy="72" r="22" fill="url(#${id}u)"/>`;
      for (let k = 0; k < 6; k++) b += `<rect x="26" y="${72 + k * 4.2}" width="48" height="${0.6 + k * .45}" fill="${c(280, 70, 9)}"/>`;
      b += `<rect y="96" width="100" height="54" fill="${c(270, 65, 8)}"/>`;
      for (let k = -9; k <= 9; k++) b += `<line x1="50" y1="96" x2="${50 + k * 14}" y2="150" stroke="${c(320, 95, 60, .7)}" stroke-width=".4"/>`;
      [0, 2, 6, 13, 24].forEach(y => { b += `<line x1="0" y1="${100 + y}" x2="100" y2="${100 + y}" stroke="${c(320, 95, 60, .7)}" stroke-width=".4"/>`; }); break; }
    case 6: { // 星球
      d = lin('s', [[0, c(240, 60, 5)], [1, c(265, 55, 18)]]) + lin('p', [[0, c(20, 85, 62)], [1, c(340, 70, 26)]], 1, 1);
      b = `<rect width="100" height="150" fill="url(#${id}s)"/>`;
      for (let k = 0; k < 46; k++) b += `<circle cx="${r1(0, 100).toFixed(1)}" cy="${r1(0, 150).toFixed(1)}" r="${r1(.25, .9).toFixed(2)}" fill="#fff" opacity="${r1(.3, .95).toFixed(2)}"/>`;
      b += `<circle cx="62" cy="88" r="27" fill="url(#${id}p)"/><ellipse cx="62" cy="90" rx="44" ry="8" fill="none" stroke="${c(40, 70, 82, .75)}" stroke-width="1.4" transform="rotate(-18 62 90)"/><circle cx="22" cy="40" r="6" fill="${c(190, 40, 70)}"/><circle cx="20" cy="38" r="5.2" fill="${c(240, 60, 8, .55)}"/>`; break; }
    case 7: { // 雨夜散景
      d = lin('s', [[0, c(215, 55, 8)], [1, c(235, 50, 22)]]) + `<filter id="${id}b"><feGaussianBlur stdDeviation="1.3"/></filter>`;
      b = `<rect width="100" height="150" fill="url(#${id}s)"/><g filter="url(#${id}b)">`;
      for (let k = 0; k < 26; k++) b += `<circle cx="${r1(0, 100).toFixed(1)}" cy="${r1(45, 150).toFixed(1)}" r="${r1(3, 9).toFixed(1)}" fill="${c(r1(-60, 90), 90, r1(50, 66), r1(.25, .55).toFixed(2))}"/>`;
      b += '</g>';
      for (let k = 0; k < 18; k++) { const x = r1(0, 100); b += `<line x1="${x.toFixed(1)}" y1="${r1(0, 60).toFixed(1)}" x2="${(x - 1.4).toFixed(1)}" y2="${r1(70, 150).toFixed(1)}" stroke="#fff" stroke-opacity=".09" stroke-width=".35"/>`; } break; }
    case 8: { // 幾何
      d = lin('s', [[0, c(0, 15, 8)], [1, c(0, 20, 20)]]);
      b = `<rect width="100" height="150" fill="url(#${id}s)"/><circle cx="36" cy="58" r="30" fill="${c(0, 85, 52, .92)}"/><circle cx="68" cy="86" r="24" fill="${c(200, 75, 48, .85)}"/><rect x="18" y="92" width="34" height="34" fill="${c(50, 90, 60, .82)}" transform="rotate(18 35 109)"/><path d="M8 140 A40 40 0 0 1 92 140" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width=".8"/><polygon points="66,22 84,52 48,52" fill="${c(300, 60, 60, .75)}"/>`; break; }
    default: { // 雪松黃昏
      d = lin('s', [[0, c(255, 45, 18)], [0.6, c(330, 55, 46)], [1, c(15, 75, 72)]]);
      b = `<rect width="100" height="150" fill="url(#${id}s)"/><circle cx="76" cy="40" r="5" fill="${c(60, 40, 92)}"/><path d="M0 150 L0 112 C30 102 60 118 100 106 L100 150Z" fill="${c(210, 25, 84)}"/>`;
      for (let k = 0; k < 7; k++) { const x = r1(4, 96), s = r1(.8, 1.5), y = 118 + r1(0, 22); for (let t = 0; t < 3; t++) b += `<polygon points="${x - 6 * s + t * 1.2},${y - t * 9 * s} ${x},${y - 14 * s - t * 9 * s} ${x + 6 * s - t * 1.2},${y - t * 9 * s}" fill="${c(210, 30, 10 + k)}"/>`; }
      b += `<rect x="18" y="124" width="14" height="9" fill="${c(10, 30, 8)}"/><polygon points="16,124 25,117 34,124" fill="${c(10, 25, 6)}"/><rect x="23" y="127" width="3.2" height="3.6" fill="${c(48, 95, 70)}"/>`; }
  }
  return `<svg class="fh-art" viewBox="0 0 100 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>${d}</defs>${b}</svg>`;
}
/* 新版本提示：偵測網站檔案（index.html / styles.css / app.js）有沒有更新，有的話跳出「立即更新」 */
let buildId = '', buildCheckedAt = 0, lastUpdateCheck = 0;
const fnvHex = str => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0'); };
async function fetchBuildId() {
  const texts = await Promise.all(['index.html', 'styles.css', 'app.js'].map(f => fetch(f, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })));
  return fnvHex(texts.join('\u0000'));
}
async function checkUpdate(manual) {
  if (navigator.onLine === false) { if (manual) showToast('目前離線，無法檢查更新'); return; }
  lastUpdateCheck = Date.now();
  try {
    const id = await fetchBuildId(); buildCheckedAt = Date.now();
    let known = ''; try { known = localStorage.getItem('NF_BUILD_ID') || ''; } catch (e) {}
    if (!buildId) buildId = known || id;              // 上次開啟記下的版本（沒有就用這次抓到的）
    if (id !== buildId) { showUpdateBar(); return; }
    try { localStorage.setItem('NF_BUILD_ID', id); } catch (e) {}
    if (manual) showToast('目前已是最新版');
  } catch (e) { if (manual) showToast('檢查更新失敗'); }
  renderDiag();
}
function showUpdateBar() { $('updateBar').classList.add('show'); renderDiag(); }
function dismissUpdate() { $('updateBar').classList.remove('show'); }
async function applyUpdate() {
  try { const id = await fetchBuildId(); localStorage.setItem('NF_BUILD_ID', id); } catch (e) {}
  try {
    const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration(); if (reg) await reg.update();
    const keys = await caches.keys(); await Promise.all(keys.filter(k => k.startsWith('netflav-v')).map(k => caches.delete(k))); // 只清頁面快取，封面快取留著
  } catch (e) {}
  location.reload();
}
setTimeout(() => checkUpdate(), 2500);
setInterval(() => { if (document.visibilityState === 'visible') checkUpdate(); }, 10 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastUpdateCheck > 5 * 60 * 1000) checkUpdate(); });

/* 診斷資訊 */
async function renderDiag() {
  const el = $('diagRows'); if (!el) return;
  const rows = [];
  rows.push(['版本', buildId || '檢查中…']);
  rows.push(['最後檢查更新', buildCheckedAt ? new Date(buildCheckedAt).toLocaleTimeString('zh-TW', { hour12: false }) : '尚未']);
  rows.push(['收藏筆數', collections.length]);
  rows.push(['女優設定', Object.keys(actorAvatars).length + ' 位']);
  let bytes = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); bytes += (k.length + (localStorage.getItem(k) || '').length) * 2; } } catch (e) {}
  rows.push(['資料大小', (bytes / 1024).toFixed(0) + ' KB（上限約 5 MB）']);
  try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); rows.push(['瀏覽器儲存用量', (e.usage / 1048576).toFixed(1) + ' MB']); } } catch (e) {}
  let sw = '未啟用'; try { sw = 'serviceWorker' in navigator ? (navigator.serviceWorker.controller ? '已啟用' : '尚未接管（重開 app 後啟用）') : '不支援'; } catch (e) {}
  rows.push(['離線功能', sw]);
  try { const names = await caches.keys(); for (const n of names) rows.push(['快取 ' + n.replace('netflav-', ''), (await (await caches.open(n)).keys()).length + ' 項']); } catch (e) {}
  rows.push(['雲端備份', lsGet(K_TOKEN) ? (lsGet(K_ID) ? '已連結' + (lsGet(K_LAST) ? '・上次 ' + new Date(lsGet(K_LAST)).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '') + (lsGet(K_DIRTY) ? '・有未同步變更' : '') : '有權杖、尚未連結') : '未設定']);
  el.innerHTML = rows.map(([k, v]) => `<div class="diag-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
}

/* 檢查失效封面：逐張載入看看，失敗的列出來，可以清除封面或去編輯 */
let scanningCovers = false, brokenIds = [];
function probeImage(url) {
  return new Promise(res => {
    const [base, frag] = url.split('#');
    const im = new Image(); im.referrerPolicy = 'no-referrer';
    const t = setTimeout(() => { im.src = ''; res(false); }, 12000);
    im.onload = () => { clearTimeout(t); res(im.naturalWidth > 0); };
    im.onerror = () => { clearTimeout(t); res(false); };
    im.src = base + (base.includes('?') ? '&' : '?') + '_chk=' + Date.now() + (frag ? '#' + frag : ''); // 加參數避開離線快取，才測得到來源是不是真的還在
  });
}
async function scanCovers() {
  if (scanningCovers) return;
  if (navigator.onLine === false) { showToast('目前離線，無法檢查'); return; }
  const items = collections.filter(i => /^https?:\/\//i.test(i.img || ''));
  if (!items.length) { showToast('沒有可檢查的封面'); return; }
  scanningCovers = true; toggleFilterDrawer(false);
  const failed = []; let done = 0, idx = 0;
  async function worker() {
    while (idx < items.length) {
      const it = items[idx++];
      if (!(await probeImage(it.img))) failed.push(it);
      done++; if (done % 4 === 0 || done === items.length) showToast(`檢查封面 ${done} / ${items.length}`);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  scanningCovers = false;
  if (!failed.length) { showToast(`${items.length} 張封面都能正常載入`); return; }
  brokenIds = failed.map(i => String(i.id)); openBrokenModal();
}
function openBrokenModal() {
  const list = brokenIds.map(id => collections.find(i => String(i.id) === id)).filter(i => i && i.img);
  brokenIds = list.map(i => String(i.id));
  if (!list.length) { closeBrokenModal(); return; }
  $('brokenCount').textContent = `${list.length} 張封面載入失敗`;
  $('brokenList').innerHTML = list.map(i => {
    let host = ''; try { host = new URL(i.img).host; } catch (e) {}
    return `<div class="bk-row"><div class="bk-info"><p class="bk-name">${esc(i.code ? i.code + ' ' : '')}${esc(i.name)}</p><p class="bk-host">${esc(host)}</p></div><button class="bk-btn" data-bk-edit="${esc(i.id)}">編輯</button><button class="bk-btn bk-danger" data-bk-clear="${esc(i.id)}">清除封面</button></div>`;
  }).join('');
  const m = $('brokenModal'); m.classList.remove('hidden'); m.classList.add('flex');
}
function closeBrokenModal() { const m = $('brokenModal'); m.classList.add('hidden'); m.classList.remove('flex'); }
function clearBrokenCover(id) {
  const it = collections.find(i => String(i.id) === String(id)); if (!it) return;
  const prev = it.img, prevM = it.m; it.img = ''; it.m = Date.now();
  if (!persist()) { it.img = prev; it.m = prevM; return; }
  brokenIds = brokenIds.filter(x => x !== String(id));
  renderGallery(); openBrokenModal(); showToast('已清除封面網址');
}
function clearAllBroken() {
  openConfirm(`清除 ${brokenIds.length} 筆失效封面的網址？\n（影片本身不會刪除，之後可以再補封面）`, () => {
    const prev = collections.map(i => [i.img, i.m]), now = Date.now();
    brokenIds.forEach(id => { const it = collections.find(i => String(i.id) === id); if (it) { it.img = ''; it.m = now; } });
    if (!persist()) { collections.forEach((i, k) => { i.img = prev[k][0]; i.m = prev[k][1]; }); return; }
    brokenIds = []; renderGallery(); closeBrokenModal(); showToast('已清除失效封面');
  });
}
$('brokenList').addEventListener('click', e => {
  const clr = e.target.closest('[data-bk-clear]'), ed = e.target.closest('[data-bk-edit]');
  if (clr) clearBrokenCover(clr.dataset.bkClear);
  else if (ed) { const id = ed.dataset.bkEdit; closeBrokenModal(); openDrawer(id); }
});

/* 不等 window.onload（封面圖等資源全載完才觸發）：DOM 好了就先渲染，開啟快很多 */
function initApp() {
  updateAppearanceUI();
  updateLayout(currentLayout);
  updatePageSize(pageSize);
  handleHash();
  updateCloudUI();
  restoreView();
  const boot = $('bootSplash');
  if (boot) { boot.classList.add('done'); setTimeout(() => boot.remove(), 350); }
  setTimeout(() => checkCloud(true), 2500);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initApp);
else initApp();
