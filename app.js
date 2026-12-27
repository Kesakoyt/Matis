'use strict';

/* ============================================================
   Matis — application PWA (vanilla JS, ES6+, pas de bundler)
   Tous les chemins relatifs "./" pour GitHub Pages.
   ============================================================ */

/* ------------------------- Constantes ------------------------- */
const ICONS = ['home', 'settings', 'group', 'help', 'check', 'error', 'battery', 'list', 'edit', 'trash', 'video', 'mail', 'phone', 'search', 'star', 'clock'];
const STATUSES = ['Ouvert', 'En cours', 'Résolu'];

const state = {
  user: null,
  profile: null,
  role: null,
  splashShown: false
};

/* ------------------------- Helpers DOM ------------------------- */
function $(id) { return document.getElementById(id); }

function iconUrl(name) { return 'https://img.icons8.com/fluency/200/' + name + '.png'; }

function ensureIconDatalist() {
  if (document.getElementById('icon-list')) return;
  const dl = document.createElement('datalist');
  dl.id = 'icon-list';
  ICONS.forEach(i => { const o = document.createElement('option'); o.value = i; dl.appendChild(o); });
  document.body.appendChild(dl);
}

/* ------------------------- Chargement Firebase ------------------------- */
async function loadFirebaseConfig() {
  const res = await fetch('./firebase-config.js');
  const src = await res.text();
  // src contient : var firebaseConfig = {...};
  const factory = new Function(src + '\n;return firebaseConfig;');
  const cfg = factory();
  if (!cfg || !cfg.apiKey) throw new Error('firebaseConfig introuvable');
  return cfg;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

async function initFirebase() {
  const config = await loadFirebaseConfig();
  await loadScript('https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js');
  await loadScript('https://www.gstatic.com/firebasejs/9.22.0/firebase-auth-compat.js');
  await loadScript('https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore-compat.js');
  const firebase = window.firebase;
  if (!firebase) throw new Error('SDK Firebase introuvable');
  firebase.initializeApp(config);
  const auth = firebase.auth();
  const db = firebase.firestore();
  window.__matis = { auth, db, firebase };
  return { auth, db };
}

/* ------------------------- Évènements analytics ------------------------- */
function logEvent(type, data) {
  const { db } = window.__matis || {};
  if (!db) return;
  db.collection('analytics').add({ type, data: data || {}, uid: state.user ? state.user.uid : null, at: new Date().toISOString() })
    .catch(err => console.warn('logEvent', err));
}

/* ------------------------- Affichage des écrans ------------------------- */
function showAuth() {
  $('auth-screen').classList.remove('hidden');
  $('main-screen').classList.add('hidden');
  const overlay = $('splash-overlay');
  overlay.classList.add('hidden');
}
function showMain() {
  $('auth-screen').classList.add('hidden');
  $('main-screen').classList.remove('hidden');
}

function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const v = document.getElementById('view-' + name);
  if (v) v.classList.add('active');
  document.querySelectorAll('[data-view]').forEach(b => {
    const isCurrent = b.dataset.view === name;
    if (b.classList.contains('nav-btn')) b.classList.toggle('active', isCurrent);
    if (isCurrent) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  refreshNavVisibility();
}

function refreshNavVisibility() {
  document.querySelectorAll('.admin-only').forEach(b => {
    b.style.display = (state.role === 'admin') ? '' : 'none';
  });
}

function hideBoot() {
  const boot = $('boot');
  if (boot) boot.classList.add('hidden');
}

function toast(message) {
  const region = $('toasts');
  if (!region) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  region.appendChild(el);
  setTimeout(() => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 220);
  }, 3400);
}

/* ------------------------- Thème clair / sombre ------------------------- */
function applyTheme(pref) {
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = pref === 'system' ? (prefersDark ? 'dark' : 'light') : pref;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.themePreference = pref;
  root.style.colorScheme = resolved;
  const meta = document.getElementById('theme-color');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0b0d14' : '#eef1f8');
  const btn = $('theme-toggle');
  if (btn) btn.innerHTML = '<img class="icon" src="' + iconUrl(resolved === 'dark' ? 'sun' : 'moon') + '" alt="">';
}

function bindTheme() {
  let pref = 'light';
  try { pref = localStorage.getItem('matis.theme') || 'light'; } catch (e) { /* ignore */ }
  applyTheme(pref);
  const btn = $('theme-toggle');
  if (btn) btn.addEventListener('click', () => {
    const cur = document.documentElement.dataset.themePreference || 'light';
    const next = cur === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('matis.theme', next); } catch (e) { /* ignore */ }
    applyTheme(next);
  });
}

/* ------------------------- Connexion / Déconnexion ------------------------- */
async function handleAuthState(user) {
  if (!user) {
    showAuth();
    return;
  }
  try {
    const { db } = window.__matis;
    const snap = await db.collection('users').doc(user.uid).get();
    state.user = user;
    state.profile = snap.exists ? snap.data() : { email: user.email, role: 'user' };
    state.role = state.profile.role || 'user';
    const email = state.profile.email || user.email || '';
    const displayName = email.split('@')[0];
    $('auth-error').textContent = '';
    $('auth-error').classList.add('hidden');
    $('user-chip').textContent = displayName;
    const rb = $('role-badge');
    if (rb) {
      rb.textContent = state.role === 'admin' ? 'Administrateur' : 'Utilisateur';
      rb.className = state.role === 'admin' ? 'badge badge--success' : 'badge';
    }
    const initial = email.charAt(0).toUpperCase() || '?';
    const avatar = $('user-avatar');
    if (avatar) avatar.textContent = initial;
    const menuAvatar = $('user-menu-avatar');
    if (menuAvatar) menuAvatar.textContent = initial;
    const menuName = $('user-menu-name');
    if (menuName) menuName.textContent = displayName;
    const menuEmail = $('user-menu-email');
    if (menuEmail) menuEmail.textContent = email;
    showMain();
    bindNav();
    refreshNavVisibility();
    logEvent('login', { email: state.profile.email || user.email, role: state.role });
    // splash de notification (une seule fois par chargement de page)
    await checkSplash();
    // charge les écouteurs temps réel
    loadNotificationsForCurrentUser();
    loadTutorials();
    if (state.role === 'admin') {
      loadIncidents();
      loadUsers();
      loadAnalytics();
      loadTutorialsAdmin();
    }
  } catch (e) {
    console.error(e);
    showAuth();
  }
}

async function signIn() {
  const email = $('auth-email').value.trim();
  const password = $('auth-password').value;
  if (!email || !password) { $('auth-error').textContent = 'Email et mot de passe requis.'; $('auth-error').classList.remove('hidden'); return; }
  try {
    await window.__matis.auth.signInWithEmailAndPassword(email, password);
  } catch (e) {
    $('auth-error').textContent = e.message;
    $('auth-error').classList.remove('hidden');
  }
}

/* ------------------------- Navigation ------------------------- */
let navBound = false;
function bindNav() {
  if (navBound) return;
  navBound = true;
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      const v = btn.dataset.view;
      if (v) showView(v);
    });
  });
  const logout = $('logout-btn');
  if (logout) logout.addEventListener('click', async () => {
    closeUserMenu();
    await window.__matis.auth.signOut();
    showAuth();
  });
  const chipToggle = $('user-chip-toggle');
  if (chipToggle) chipToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const menu = $('user-menu');
    const willOpen = menu.classList.contains('hidden');
    menu.classList.toggle('hidden', !willOpen);
    chipToggle.setAttribute('aria-expanded', String(willOpen));
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.user-menu-wrap')) closeUserMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeUserMenu();
  });
}

function closeUserMenu() {
  const menu = $('user-menu');
  if (menu) menu.classList.add('hidden');
  const chipToggle = $('user-chip-toggle');
  if (chipToggle) chipToggle.setAttribute('aria-expanded', 'false');
}

/* ------------------------- Notifications & Splash ------------------------- */
function matchesTarget(n, uid) {
  if (n.target === 'all') return true;
  if (n.target === uid) return true;
  if (n.target === 'user' && n.targetUser === uid) return true;
  return false;
}

async function getMatchingNotifications() {
  const { db } = window.__matis;
  const snap = await db.collection('notifications').where('active', '==', true).get();
  const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (state.role === 'admin') return list.filter(n => matchesTarget(n, state.user.uid));
  return list.filter(n => matchesTarget(n, state.user.uid));
}

async function acknowledgeNotification(notificationId, uid) {
  const { db } = window.__matis;
  await db.collection('acknowledgements').add({ notificationId, uid, at: new Date().toISOString() }).catch(err => console.warn(err));
}

/* ------------------------- Liste des notifications (temps réel) ------------------------- */
function loadNotificationsForCurrentUser() {
  const { db } = window.__matis;
  db.collection('notifications').where('active', '==', true).onSnapshot(snap => {
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(n => matchesTarget(n, state.user ? state.user.uid : null));
    const container = $('notifications-list');
    if (!container) return;
    if (!list.length) { container.innerHTML = '<p class="muted">Aucune notification active.</p>'; return; }
    container.innerHTML = '';
    list.forEach(n => {
      const card = document.createElement('div');
      card.className = 'card glass';
      const header = document.createElement('div'); header.className = 'card-header';
      const img = document.createElement('img');
      img.className = 'icon';
      img.src = iconUrl(n.icon || 'home');
      img.alt = '';
      const headText = document.createElement('div');
      const title = document.createElement('div'); title.className = 'card-title'; title.textContent = n.title;
      const desc = document.createElement('p'); desc.className = 'card-subtitle'; desc.textContent = n.description || '';
      headText.append(title, desc);
      header.append(img, headText);
      const target = document.createElement('p'); target.className = 'muted';
      target.textContent = 'Ciblage : ' + (n.target === 'all' ? 'Tous les utilisateurs' : (n.target === 'user' ? 'Utilisateur ' + (n.targetUser || '') : 'Utilisateur ' + n.target));
      const actions = document.createElement('div'); actions.className = 'card-actions';
      (n.buttons || []).slice(0, 2).forEach(b => {
        const btn = document.createElement('button');
        btn.className = 'btn btn-sm';
        btn.textContent = b.label;
        if (b.type === 'internal') btn.addEventListener('click', () => showView(String(b.target).split(':')[0]));
        else if (b.type === 'external') btn.addEventListener('click', () => window.open(b.target, '_blank', 'noopener'));
        else if (b.type === 'close') btn.addEventListener('click', () => acknowledgeNotification(n.id, state.user.uid));
        actions.appendChild(btn);
      });
      card.append(header, target, actions);
      container.appendChild(card);
    });
  });
}

async function checkSplash() {
  if (state.splashShown) return;
  const list = await getMatchingNotifications();
  if (!list.length) return;
  const n = list[0];
  showSplash(n, n.id);
}

function showSplash(notif, id) {
  $('splash-icon').src = iconUrl(notif.icon || 'home');
  $('splash-title').textContent = notif.title || '';
  $('splash-desc').textContent = notif.description || '';
  const wrap = $('splash-buttons');
  wrap.innerHTML = '';
  (notif.buttons || []).slice(0, 2).forEach((b, i) => {
    const btn = document.createElement('button');
    btn.className = i === 0 ? 'btn btn-primary' : 'btn';
    btn.textContent = b.label;
    if (b.type === 'internal') btn.addEventListener('click', () => { showView(String(b.target).split(':')[0]); hideSplash(); });
    else if (b.type === 'external') btn.addEventListener('click', () => { window.open(b.target, '_blank', 'noopener'); hideSplash(); });
    else if (b.type === 'close') btn.addEventListener('click', () => { acknowledgeNotification(id, state.user.uid); hideSplash(); });
    wrap.appendChild(btn);
  });
  const closeBtn = $('splash-close');
  if (closeBtn) closeBtn.addEventListener('click', () => { acknowledgeNotification(id, state.user.uid); hideSplash(); });
  $('splash-overlay').classList.remove('hidden');
}
function hideSplash() {
  $('splash-overlay').classList.add('hidden');
  state.splashShown = true;
}

/* ------------------------- Tutoriels ------------------------- */
function getVideoInfo(url) {
  if (!url) return null;
  if (url.includes('youtube.com/watch')) { const m = url.match(/[?&]v=([\w-]{6,})/); if (m) return { type: 'youtube', id: m[1] }; }
  if (url.includes('youtu.be/')) { const m = url.match(/youtu\.be\/([\w-]{6,})/); if (m) return { type: 'youtube', id: m[1] }; }
  if (url.includes('vimeo.com/')) { const m = url.match(/vimeo\.com\/(\d+)/); if (m) return { type: 'vimeo', id: m[1] }; }
  return null;
}

function videoEmbedUrl(url) {
  const v = getVideoInfo(url);
  if (!v) return null;
  if (v.type === 'youtube') return 'https://www.youtube.com/embed/' + v.id;
  if (v.type === 'vimeo') return 'https://player.vimeo.com/video/' + v.id;
  return null;
}

function loadTutorials() {
  const { db } = window.__matis;
  db.collection('tutorials').where('published', '==', true).onSnapshot(snap => {
    const container = $('tutorials-list');
    if (!container) return;
    if (!snap.docs.length) { container.innerHTML = '<p class="muted">Aucun tutoriel publié.</p>'; return; }
    const byCat = {};
    snap.docs.forEach(d => { const t = d.data(); (byCat[t.category || 'Divers'] = byCat[t.category || 'Divers'] || []).push(t); });
    container.innerHTML = '';
    Object.keys(byCat).forEach(cat => {
      const h = document.createElement('h3'); h.textContent = cat;
      container.appendChild(h);
      byCat[cat].forEach(t => container.appendChild(renderTutorialCard(t)));
    });
  });
}

function renderTutorialCard(t) {
  const card = document.createElement('div');
  card.className = 'card glass';
  const header = document.createElement('div'); header.className = 'card-header';
  const img = document.createElement('img');
  img.className = 'icon';
  img.src = iconUrl(t.icon || 'video');
  img.alt = '';
  const headText = document.createElement('div');
  const title = document.createElement('div'); title.className = 'card-title'; title.textContent = t.title;
  const desc = document.createElement('p'); desc.className = 'card-subtitle'; desc.textContent = t.description || '';
  headText.append(title, desc);
  header.append(img, headText);
  const badge = document.createElement('span'); badge.className = 'badge badge--accent'; badge.textContent = t.category || 'Divers';
  const embed = videoEmbedUrl(t.videoUrl || '');
  if (embed) {
    const iframe = document.createElement('iframe');
    iframe.src = embed;
    iframe.title = t.title;
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.style.width = '100%';
    iframe.style.aspectRatio = '16 / 9';
    iframe.style.border = 'none';
    iframe.style.borderRadius = '8px';
  }
  const linkBtn = document.createElement('button');
  linkBtn.className = 'btn btn-sm';
  linkBtn.textContent = 'Ouvrir la vidéo';
  linkBtn.addEventListener('click', () => window.open(t.videoUrl, '_blank', 'noopener'));
  const actions = document.createElement('div'); actions.className = 'card-actions';
  actions.appendChild(badge);
  actions.appendChild(linkBtn);
  if (embed) actions.appendChild(iframe);
  card.append(header, actions);
  return card;
}

/* ------------------------- Assistance (Shortcuts iOS) ------------------------- */
function buildShortcutUrl(name, input) {
  let url = 'shortcuts://run-shortcut?name=' + encodeURIComponent(name || '');
  if (input) url += '&input=' + encodeURIComponent(input);
  return url;
}
function bindAssist() {
  const btn = $('assist-run');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const name = $('assist-shortcut').value.trim();
    const input = $('assist-input').value.trim();
    if (!name) { toast('Nom du raccourci requis.'); return; }
    const url = buildShortcutUrl(name, input);
    $('assist-url').textContent = url;
    logEvent('assist_launch', { shortcut: name, input: input });
    // essayer d'ouvrir le schéma (iOS) et de copier l'URL
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    window.location.href = url;
  });
}

/* ------------------------- Rédacteur d'email (mailto) ------------------------- */
function bindMail() {
  const btn = $('mail-send');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const to = $('mail-to').value.trim();
    if (!to) { toast('Destinataire requis.'); return; }
    const subject = $('mail-subject').value;
    const body = $('mail-body').value;
    const url = 'mailto:' + encodeURIComponent(to) + '?subject=' + encodeURIComponent(subject || '') + '&body=' + encodeURIComponent(body || '');
    window.location.href = url;
    logEvent('mail_send', { to, subject: subject || '' });
  });
}

/* ------------------------- Espaces Administrateur ------------------------- */
function loadIncidents() {
  const { db } = window.__matis;
  db.collection('incidents').onSnapshot(snap => {
    const container = $('incidents-list');
    if (!container) return;
    if (!snap.docs.length) { container.innerHTML = '<p class="muted">Aucun incident remonté.</p>'; return; }
    const kpi = $('incidents-summary');
    if (kpi) {
      kpi.innerHTML = '';
      const counts = { 'Ouvert': 0, 'En cours': 0, 'Résolu': 0 };
      snap.docs.forEach(r => { if (counts[r.status]) counts[r.status]++; });
      ['Ouvert', 'En cours', 'Résolu'].forEach(s => {
        const div = document.createElement('div'); div.className = 'kpi';
        const v = document.createElement('div'); v.className = 'kpi-value'; v.textContent = counts[s];
        const l = document.createElement('div'); l.className = 'kpi-label'; l.textContent = s;
        div.append(v, l); kpi.appendChild(div);
      });
    }
    container.innerHTML = '';
    snap.docs.forEach(r => {
      const tr = document.createElement('tr');
      const tdModel = document.createElement('td'); tdModel.textContent = r.model || '—';
      const tdOs = document.createElement('td'); tdOs.textContent = r.osVersion || r.os || '—';
      const tdBat = document.createElement('td'); tdBat.textContent = r.battery != null ? r.battery + '%' : '—';
      const tdStore = document.createElement('td'); tdStore.textContent = r.storageFree || '—';
      const tdIp = document.createElement('td'); tdIp.textContent = r.ip || '—';
      const tdShot = document.createElement('td');
      if (r.screenshot) {
        if (r.screenshot.startsWith('data:') || r.screenshot.startsWith('http')) {
          const img = document.createElement('img'); img.src = r.screenshot; img.style.maxWidth = '100px'; img.alt = 'capture';
          tdShot.appendChild(img);
        }
      }
      const tdStatus = document.createElement('td');
      const sel = document.createElement('select');
      STATUSES.forEach(s => { const o = document.createElement('option'); o.value = s; o.textContent = s; if (s === r.status) o.selected = true; sel.appendChild(o); });
      sel.addEventListener('change', async () => {
        await window.__matis.db.collection('incidents').doc(r.id).update({ status: sel.value });
        logEvent('maintenance_status_change', { id: r.id, status: sel.value });
      });
      tdStatus.appendChild(sel);
      tr.append(tdModel, tdOs, tdBat, tdStore, tdIp, tdShot, tdStatus);
      container.appendChild(tr);
    });
  });
}

function loadUsers() {
  const { db } = window.__matis;
  db.collection('users').onSnapshot(snap => {
    const container = $('users-list');
    if (!container) return;
    if (!snap.docs.length) { container.innerHTML = '<p class="muted">Aucun utilisateur.</p>'; return; }
    container.innerHTML = '';
    snap.docs.forEach(d => {
      const card = document.createElement('div'); card.className = 'card glass';
      const title = document.createElement('h3'); title.textContent = d.data().email || d.id;
      const role = document.createElement('p'); role.className = 'muted'; role.textContent = 'Rôle : ' + (d.data().role || 'user');
      const del = document.createElement('button'); del.className = 'btn btn-sm btn-danger'; del.textContent = 'Supprimer';
      del.addEventListener('click', async () => { if (confirm("Supprimer l'utilisateur ?")) db.collection('users').doc(d.id).delete(); });
      card.append(title, role, del);
      container.appendChild(card);
    });
  });
}

/* ------------------------- Éditeur de notifications (admin) ------------------------- */
function collectNotificationForm() {
  const target = $('adm-notif-target').value;
  const user = target === 'user' ? $('adm-notif-user').value.trim() : null;
  const buttons = [];
  for (const p of ['b1', 'b2']) {
    const label = $('adm-notif-' + p + '-label').value.trim();
    const type = $('adm-notif-' + p + '-type').value;
    const targetVal = $('adm-notif-' + p + '-target').value.trim();
    if (!label) continue;
    if (type === 'close') { buttons.push({ id: p, label, type: 'close', target: 'close' }); continue; }
    if (!targetVal) continue;
    buttons.push({ id: p, label, type, target: targetVal });
  }
  return {
    title: $('adm-notif-title').value.trim(),
    description: $('adm-notif-desc').value.trim(),
    icon: $('adm-notif-icon').value.trim() || 'home',
    target: target,
    targetUser: user,
    buttons: buttons.slice(0, 2)
  };
}

async function saveNotification() {
  const n = collectNotificationForm();
  if (!n.title) { toast('Titre requis.'); return; }
  if (!n.buttons.length) { toast('Sélectionnez au moins un bouton.'); return; }
  const { db } = window.__matis;
  await db.collection('notifications').add({
    title: n.title,
    description: n.description,
    icon: n.icon,
    target: n.target,
    targetUser: n.targetUser,
    buttons: n.buttons,
    active: true,
    createdAt: new Date().toISOString()
  });
  loadNotificationsForCurrentUser();
  toast('Notification publiée.');
}

/* ------------------------- Gestionnaire de tutoriels (admin) ------------------------- */
function loadTutorialsAdmin() {
  const { db } = window.__matis;
  db.collection('tutorials').onSnapshot(snap => {
    const container = $('tutorials-admin-list');
    if (!container) return;
    if (!snap.docs.length) { container.innerHTML = '<p class="muted">Aucun tutoriel.</p>'; return; }
    container.innerHTML = '';
    snap.docs.forEach(d => {
      const t = d.data();
      const card = document.createElement('div'); card.className = 'card glass';
      const title = document.createElement('h3'); title.textContent = t.title;
      const del = document.createElement('button'); del.className = 'btn btn-sm btn-danger'; del.textContent = 'Supprimer';
      del.addEventListener('click', async () => { if (confirm("Supprimer le tutoriel ?")) db.collection('tutorials').doc(d.id).delete(); });
      card.append(title, del);
      container.appendChild(card);
    });
  });
}

function bindTutorialForm() {
  const btn = $('tut-save');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const data = {
      title: $('tut-title').value.trim(),
      description: $('tut-desc').value.trim(),
      category: $('tut-category').value.trim() || 'Divers',
      videoUrl: $('tut-video').value.trim(),
      icon: $('tut-icon').value.trim() || 'video'
    };
    if (!data.title || !data.videoUrl) { toast('Titre et URL de la vidéo requis.'); return; }
    const { db } = window.__matis;
    await db.collection('tutorials').add(data);
    $('tut-title').value = ''; $('tut-desc').value = ''; $('tut-category').value = ''; $('tut-video').value = ''; $('tut-icon').value = '';
    loadTutorialsAdmin();
    loadTutorials();
  });
}

/* ------------------------- Gestion des utilisateurs (admin) ------------------------- */
function bindUserForm() {
  const btn = $('user-save');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const uid = $('user-uid').value.trim();
    const email = $('user-email').value.trim();
    const role = $('user-role').value;
    if (!uid || !email) { toast('UID et email requis.'); return; }
    try {
      const { db } = window.__matis;
      const ref = db.collection('users').doc(uid);
      const snap = await ref.get();
      if (snap.exists) {
        await ref.update({ email, role });
      } else {
        await ref.set({ email, role, createdAt: new Date().toISOString() });
      }
      $('user-uid').value = ''; $('user-email').value = '';
    } catch (e) { toast('Erreur : ' + e.message); }
  });
}

/* ------------------------- Analytics (Chart.js via CDN) ------------------------- */
let chartInstance = null;
async function loadChartJs() {
  if (window.Chart) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

function renderAnalytics(snap) {
  const kpi = $('kpi-counters');
  if (kpi) {
    kpi.innerHTML = '';
    const counts = {};
    snap.docs.forEach(d => { const t = d.data().type; counts[t] = (counts[t] || 0) + 1; });
    Object.keys(counts).forEach(t => {
      const div = document.createElement('div'); div.className = 'kpi';
      const v = document.createElement('div'); v.className = 'kpi-value'; v.textContent = counts[t];
      const l = document.createElement('div'); l.className = 'kpi-label'; l.textContent = t;
      div.append(v, l); kpi.appendChild(div);
    });
  }
  const ctx = $('analytics-chart');
  if (!ctx || !window.Chart) return;
  if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
  const counts = {};
  snap.docs.forEach(d => { const t = d.data().type; counts[t] = (counts[t] || 0) + 1; });
  const labels = Object.keys(counts);
  const data = labels.map(l => counts[l]);
  chartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{ label: "Nombre d'événements", data: data, backgroundColor: "rgba(15,108,189,0.7)" }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
  });
}

function loadAnalytics() {
  const { db } = window.__matis;
  db.collection('analytics').onSnapshot(snap => {
    if (!window.Chart) { loadChartJs().then(() => renderAnalytics(snap)); return; }
    renderAnalytics(snap);
  });
}

/* ------------------------- Bootstrap ------------------------- */
ensureIconDatalist();

(async function bootstrap() {
  try {
    await initFirebase();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./service-worker.js').catch(err => console.warn('SW', err));
    }
    bindTheme();
    showView('dashboard');
    bindNav();
    bindAssist();
    bindMail();
    const btnUser = $('user-save');
    if (btnUser) bindUserForm();
    const btnTut = $('tut-save');
    if (btnTut) bindTutorialForm();
    const btnNotif = $('adm-notif-save');
    if (btnNotif) btnNotif.addEventListener('click', saveNotification);
    const btnAuth = $('auth-submit');
    if (btnAuth) btnAuth.addEventListener('click', signIn);
    window.__matis.auth.onAuthStateChanged(handleAuthState);
    // si déjà connecté (session persistante)
    if (window.__matis && window.__matis.auth.currentUser) {
      await handleAuthState(window.__matis.auth.currentUser);
    }
    setTimeout(hideBoot, 320);
  } catch (e) {
    console.error('Bootstrap error', e);
    hideBoot();
    showAuth();
  }
})();
