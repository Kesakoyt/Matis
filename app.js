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
  currentView: 'dashboard',
  splashShown: false
};

let ownRoleUnsub = null;
let commandsUnsub = null;
let adminUnsubs = [];
const processedCommands = new Set();
const knownEmails = {};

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
  const v = document.getElementById('view-' + name);
  if (v && v.classList.contains('admin-only') && state.role !== 'admin') {
    toast('Accès réservé aux administrateurs.');
    logEvent('access_denied', { view: name });
    name = 'dashboard';
  }
  state.currentView = name;
  document.querySelectorAll('.view').forEach(view => view.classList.remove('active'));
  const target = document.getElementById('view-' + name);
  if (target) target.classList.add('active');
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

/* ------------------------- PWA : aucun téléchargement imposé par le navigateur ------------------------- */
function suppressBrowserInstallPrompts() {
  // Bloque la bannière automatique « Installer / Télécharger » de Chrome/Edge.
  // Le manifeste, le Service Worker et le mode standalone restent actifs :
  // Matis demeure une PWA, installable manuellement via le menu du navigateur
  // ou « Partager > Sur l'écran d'accueil » sur iOS.
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
  });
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
function renderUserIdentity() {
  const email = (state.profile && state.profile.email) || (state.user && state.user.email) || '';
  const displayName = email.split('@')[0];
  const initial = email.charAt(0).toUpperCase() || '?';
  $('auth-error').textContent = '';
  $('auth-error').classList.add('hidden');
  $('user-chip').textContent = displayName;
  const rb = $('role-badge');
  if (rb) {
    rb.textContent = state.role === 'admin' ? 'Administrateur' : 'Utilisateur';
    rb.className = state.role === 'admin' ? 'badge badge--success' : 'badge';
  }
  const avatar = $('user-avatar');
  if (avatar) avatar.textContent = initial;
  const menuAvatar = $('user-menu-avatar');
  if (menuAvatar) menuAvatar.textContent = initial;
  const menuName = $('user-menu-name');
  if (menuName) menuName.textContent = displayName;
  const menuEmail = $('user-menu-email');
  if (menuEmail) menuEmail.textContent = email;
}

function cleanupSession() {
  if (ownRoleUnsub) { ownRoleUnsub(); ownRoleUnsub = null; }
  if (commandsUnsub) { commandsUnsub(); commandsUnsub = null; }
  stopAdminListeners();
  processedCommands.clear();
}

function stopAdminListeners() {
  adminUnsubs.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
  adminUnsubs = [];
}

function startAdminListeners() {
  if (adminUnsubs.length) return;
  adminUnsubs = [
    loadIncidents(),
    loadUsers(),
    loadAnalytics(),
    loadTutorialsAdmin(),
    loadCommandsHistory()
  ].filter(Boolean);
}

function watchOwnRole(uid) {
  if (ownRoleUnsub) ownRoleUnsub();
  const prevRole = state.role;
  ownRoleUnsub = window.__matis.db.collection('users').doc(uid).onSnapshot(snap => {
    const data = snap.exists ? snap.data() : null;
    state.profile = data || state.profile || { email: state.user.email, role: 'user' };
    state.role = data && data.role === 'admin' ? 'admin' : 'user';
    renderUserIdentity();
    refreshNavVisibility();
    if (state.role === 'admin') {
      startAdminListeners();
    } else {
      stopAdminListeners();
      const current = document.getElementById('view-' + state.currentView);
      if (current && current.classList.contains('admin-only')) showView('dashboard');
    }
    if (prevRole && prevRole !== state.role) {
      toast(state.role === 'admin' ? 'Accès administrateur activé.' : 'Accès administrateur retiré.');
    }
  }, err => console.warn('watchOwnRole', err));
}

async function handleAuthState(user) {
  if (!user) {
    cleanupSession();
    state.user = null;
    state.role = null;
    state.profile = null;
    showAuth();
    return;
  }
  try {
    const { db } = window.__matis;
    cleanupSession();
    state.user = user;
    const ref = db.collection('users').doc(user.uid);
    const snap = await ref.get();
    if (!snap.exists) {
      // Profil minimal créé à la première connexion ; seul un admin peut
      // attribuer le rôle 'admin' (voir firestore.rules).
      await ref.set({ email: user.email || '', role: 'user', createdAt: new Date().toISOString() });
    }
    state.profile = snap.exists ? snap.data() : { email: user.email, role: 'user' };
    state.role = state.profile.role === 'admin' ? 'admin' : 'user';
    renderUserIdentity();
    showMain();
    bindNav();
    refreshNavVisibility();
    logEvent('login', { email: state.profile.email || user.email, role: state.role });
    // Mise à jour temps réel du rôle (promotion / révocation sans re-login)
    watchOwnRole(user.uid);
    // Réception des commandes envoyées par les admins
    watchCommands();
    // splash de notification (une seule fois par chargement de page)
    await checkSplash();
    // écouteurs temps réel communs
    loadNotificationsForCurrentUser();
    loadTutorials();
    if (state.role === 'admin') startAdminListeners();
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
  return db.collection('notifications').where('active', '==', true).onSnapshot(snap => {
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
  return db.collection('tutorials').where('published', '==', true).onSnapshot(snap => {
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

/* ------------------------- Assistance & commandes (admin uniquement) ------------------------- */
function buildShortcutUrl(name, input) {
  let url = 'shortcuts://run-shortcut?name=' + encodeURIComponent(name || '');
  if (input) url += '&input=' + encodeURIComponent(input);
  return url;
}

function isIOSDevice() {
  return /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* ignore */ }
  return false;
}

// Sur un navigateur de bureau / Android, navigateur vers `shortcuts://`
// déclenche un téléchargement de fichier ou une erreur « schéma inconnu ».
// On n'ouvre ce schéma QUE sur iOS ; ailleurs on copie simplement l'URL.
async function launchShortcutScheme(url, label) {
  if (!isIOSDevice()) {
    const copied = await copyToClipboard(url);
    toast('Raccourci iOS « ' + (label || 'Shortcuts') + ' » : ' +
      (copied ? 'URL copiée, à coller sur iPhone.' : 'à exécuter depuis un iPhone.'));
    return false;
  }
  window.location.href = url;
  return true;
}

function bindAssist() {
  const btn = $('assist-run');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    if (state.role !== 'admin') { toast('Accès réservé aux administrateurs.'); return; }
    const name = $('assist-shortcut').value.trim();
    const input = $('assist-input').value.trim();
    if (!name) { toast('Nom du raccourci requis.'); return; }
    const url = buildShortcutUrl(name, input);
    $('assist-url').textContent = url;
    logEvent('assist_launch', { shortcut: name, input: input });
    await launchShortcutScheme(url, name);
  });

  const typeSelect = $('cmd-type');
  const updateCommandFields = () => {
    const type = typeSelect ? typeSelect.value : 'shortcut';
    document.querySelectorAll('[data-cmd-for]').forEach(field => {
      field.classList.toggle('hidden', field.dataset.cmdFor !== type);
    });
  };
  if (typeSelect) {
    typeSelect.addEventListener('change', updateCommandFields);
    updateCommandFields();
  }

  const sendBtn = $('cmd-send');
  if (sendBtn) sendBtn.addEventListener('click', async () => {
    if (state.role !== 'admin') { toast('Accès réservé aux administrateurs.'); return; }
    const type = $('cmd-type').value;
    const targetUid = $('cmd-target').value || 'all';
    const command = {
      type,
      targetUid,
      status: 'pending',
      createdBy: state.user.uid,
      createdAt: new Date().toISOString()
    };
    if (type === 'shortcut') {
      command.shortcutName = $('cmd-shortcut').value.trim();
      command.input = $('cmd-input').value.trim();
      if (!command.shortcutName) { toast('Nom du raccourci requis.'); return; }
    } else if (type === 'message') {
      command.message = $('cmd-message').value.trim();
      if (!command.message) { toast('Message requis.'); return; }
    } else if (type === 'internal') {
      command.view = $('cmd-view').value;
    }
    try {
      await window.__matis.db.collection('commands').add(command);
      logEvent('command_sent', { type, targetUid });
      toast('Commande envoyée à ' + (targetUid === 'all' ? 'tous les utilisateurs' : (knownEmails[targetUid] || targetUid)) + '.');
      if (type === 'shortcut') $('cmd-input').value = '';
      if (type === 'message') $('cmd-message').value = '';
    } catch (e) { toast('Erreur : ' + e.message); }
  });
}

function loadCommandsHistory() {
  const { db } = window.__matis;
  return db.collection('commands').orderBy('createdAt', 'desc').limit(50).onSnapshot(snap => {
    const container = $('commands-list');
    if (!container) return;
    if (!snap.docs.length) { container.innerHTML = '<p class="muted" style="padding:18px">Aucune commande envoyée.</p>'; return; }
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const th = ['Cible', 'Type', 'Détail', 'Statut', 'Date', 'Action'];
    let html = '<table><thead><tr>' + th.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>';
    rows.forEach(r => {
      const target = r.targetUid === 'all' ? 'Tous' : (knownEmails[r.targetUid] || r.targetUid || '—');
      const detail = r.type === 'shortcut'
        ? (r.shortcutName || '') + (r.input ? ' · ' + r.input : '')
        : (r.type === 'message' ? (r.message || '') : (r.view || ''));
      const statusClass = r.status === 'pending' ? 'badge--accent' : (r.status === 'failed' ? 'badge--danger' : 'badge--success');
      const when = r.createdAt ? new Date(r.createdAt).toLocaleString('fr-FR') : '—';
      html += '<tr><td>' + escapeHtml(target) + '</td><td>' + escapeHtml(r.type || '') + '</td><td>' + escapeHtml(detail) +
        '</td><td><span class="badge ' + statusClass + '">' + escapeHtml(r.status || 'pending') + '</span></td><td>' + escapeHtml(when) +
        '</td><td><button class="btn btn-sm btn-danger" data-del-cmd="' + escapeHtml(r.id) + '">Supprimer</button></td></tr>';
    });
    html += '</tbody></table>';
    container.innerHTML = html;
    container.querySelectorAll('[data-del-cmd]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (confirm('Supprimer cette commande ?')) await db.collection('commands').doc(btn.dataset.delCmd).delete();
      });
    });
  }, err => console.warn('loadCommandsHistory', err));
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function watchCommands() {
  if (commandsUnsub) commandsUnsub();
  processedCommands.clear();
  const uid = state.user.uid;
  const { db } = window.__matis;
  commandsUnsub = db.collection('commands')
    .where('targetUid', 'in', [uid, 'all'])
    .onSnapshot(snap => {
      snap.docChanges().forEach(change => {
        if (change.type !== 'added' && change.type !== 'modified') return;
        const command = { id: change.doc.id, ...change.doc.data() };
        if (command.status !== 'pending' || processedCommands.has(command.id)) return;
        if (command.createdBy === uid) return; // l'expéditeur n'exécute pas sa propre commande
        processedCommands.add(command.id);
        executeCommand(command);
      });
    }, err => console.warn('watchCommands', err));
}

async function executeCommand(command) {
  const { db } = window.__matis;
  try {
    if (command.type === 'shortcut') {
      const url = buildShortcutUrl(command.shortcutName, command.input);
      logEvent('command_received', { id: command.id, type: 'shortcut' });
      await launchShortcutScheme(url, command.shortcutName);
    } else if (command.type === 'message') {
      toast(command.message || 'Message de l’administration');
      logEvent('command_received', { id: command.id, type: 'message' });
    } else if (command.type === 'internal') {
      showView(command.view || 'dashboard');
      toast('Commande admin : ouverture de « ' + (command.view || 'dashboard') + ' ».');
      logEvent('command_received', { id: command.id, type: 'internal' });
    }
    if (command.targetUid === state.user.uid) {
      await db.collection('commands').doc(command.id).update({
        status: 'done', doneAt: new Date().toISOString(), doneBy: state.user.uid
      });
    }
  } catch (e) {
    console.warn('executeCommand', e);
    if (command.targetUid === state.user.uid) {
      await db.collection('commands').doc(command.id).update({ status: 'failed' }).catch(() => {});
    }
  }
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
  return db.collection('incidents').onSnapshot(snap => {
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

function refreshCommandTargets() {
  const select = $('cmd-target');
  if (!select) return;
  const previous = select.value;
  select.innerHTML = '<option value="all">Tous les utilisateurs</option>';
  Object.keys(knownEmails).sort().forEach(uid => {
    const opt = document.createElement('option');
    opt.value = uid;
    opt.textContent = knownEmails[uid];
    select.appendChild(opt);
  });
  if (previous && [...select.options].some(o => o.value === previous)) select.value = previous;
}

async function setUserRole(uid, role) {
  if (!state.user || uid === state.user.uid && role !== 'admin') {
    toast('Vous ne pouvez pas retirer votre propre accès admin.');
    return;
  }
  try {
    await window.__matis.db.collection('users').doc(uid).update({ role, updatedAt: new Date().toISOString() });
    logEvent('role_change', { uid, role });
    toast(role === 'admin' ? 'Compte promu administrateur.' : 'Compte rétrogradé utilisateur.');
  } catch (e) { toast('Erreur : ' + e.message); }
}

function loadUsers() {
  const { db } = window.__matis;
  return db.collection('users').onSnapshot(snap => {
    const container = $('users-list');
    Object.keys(knownEmails).forEach(k => delete knownEmails[k]);
    snap.docs.forEach(d => {
      const data = d.data();
      knownEmails[d.id] = data.email || d.id;
    });
    refreshCommandTargets();
    if (!container) return;
    if (!snap.docs.length) { container.innerHTML = '<p class="muted">Aucun utilisateur.</p>'; return; }
    container.innerHTML = '';
    snap.docs.forEach(d => {
      const data = d.data();
      const role = data.role === 'admin' ? 'admin' : 'user';
      const isSelf = state.user && d.id === state.user.uid;
      const card = document.createElement('div'); card.className = 'card glass';
      const header = document.createElement('div'); header.className = 'card-header';
      const img = document.createElement('img'); img.className = 'icon'; img.src = iconUrl('group'); img.alt = '';
      const headText = document.createElement('div');
      const title = document.createElement('div'); title.className = 'card-title'; title.textContent = data.email || d.id;
      const sub = document.createElement('p'); sub.className = 'card-subtitle'; sub.textContent = 'UID : ' + d.id;
      headText.append(title, sub);
      header.append(img, headText);
      const badge = document.createElement('span');
      badge.className = role === 'admin' ? 'badge badge--success' : 'badge';
      badge.textContent = role === 'admin' ? 'Administrateur' : 'Utilisateur';
      const actions = document.createElement('div'); actions.className = 'card-actions';
      actions.appendChild(badge);
      if (isSelf) {
        const selfBadge = document.createElement('span'); selfBadge.className = 'badge badge--accent'; selfBadge.textContent = 'Vous';
        actions.appendChild(selfBadge);
      } else {
        const toggle = document.createElement('button');
        toggle.className = role === 'admin' ? 'btn btn-sm' : 'btn btn-sm btn-primary';
        toggle.textContent = role === 'admin' ? 'Rétrograder en user' : 'Promouvoir admin';
        toggle.addEventListener('click', () => setUserRole(d.id, role === 'admin' ? 'user' : 'admin'));
        const del = document.createElement('button'); del.className = 'btn btn-sm btn-danger'; del.textContent = 'Supprimer';
        del.addEventListener('click', async () => {
          if (confirm("Supprimer ce profil utilisateur ?")) {
            await db.collection('users').doc(d.id).delete();
            logEvent('user_delete', { uid: d.id });
          }
        });
        actions.append(toggle, del);
      }
      card.append(header, actions);
      container.appendChild(card);
    });
  }, err => console.warn('loadUsers', err));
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
  return db.collection('tutorials').onSnapshot(snap => {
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
function setUserHint(message) {
  const hint = $('user-hint');
  if (hint) hint.textContent = message || '';
}

function bindUserForm() {
  const btn = $('user-save');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const uidInput = $('user-uid').value.trim();
    const email = $('user-email').value.trim().toLowerCase();
    const role = $('user-role').value === 'admin' ? 'admin' : 'user';
    if (!uidInput && !email) { setUserHint('Saisissez un email ou un UID Firebase.'); return; }
    if (uidInput && state.user && uidInput === state.user.uid && role !== 'admin') {
      setUserHint('Vous ne pouvez pas retirer votre propre accès admin.');
      return;
    }
    try {
      const { db } = window.__matis;
      let ref;
      if (uidInput) {
        ref = db.collection('users').doc(uidInput);
      } else {
        const q = await db.collection('users').where('email', '==', email).limit(1).get();
        if (!q.empty) {
          ref = q.docs[0].ref;
        } else {
          setUserHint('Aucun profil trouvé pour cet email. Demandez à la personne de se connecter une fois, ou renseignez son UID Firebase (Authentication).');
          toast('Profil introuvable pour cet email.');
          return;
        }
      }
      const snap = await ref.get();
      const finalEmail = email || (snap.exists && snap.data().email) || '';
      await ref.set({ email: finalEmail, role, updatedAt: new Date().toISOString() }, { merge: true });
      logEvent('role_change', { uid: ref.id, email: finalEmail, role });
      $('user-uid').value = ''; $('user-email').value = '';
      setUserHint(finalEmail + ' est maintenant ' + (role === 'admin' ? 'administrateur' : 'utilisateur') + '. Son dashboard se met à jour en temps réel.');
      toast(role === 'admin' ? 'Administrateur ajouté : ' + finalEmail : 'Rôle mis à jour.');
    } catch (e) {
      setUserHint('Erreur : ' + e.message);
      toast('Erreur : ' + e.message);
    }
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
  return db.collection('analytics').onSnapshot(snap => {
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
    suppressBrowserInstallPrompts();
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
