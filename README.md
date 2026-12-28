# Matis — PWA (GitHub Pages + Firebase)

Espace utilisateur (notifications plein écran, tutoriels vidéos externes, rédacteur d'email) + espace administrateur (maintenance/incidents, éditeur de notifications, CRUD tutoriels, gestion des utilisateurs et ajout d'admins, assistance & envoi de commandes aux appareils, analytics avec Chart.js).

L'assistance (diagnostic iOS Shortcuts et envoi de commandes) est **exclusivement accessible depuis le dashboard administrateur** : une promotion en `admin` dans `users/{uid}` débloque immédiatement le dashboard admin sans re-connexion (écoute temps réel du rôle), et une révocation le retire immédiatement.

## Arborescence

```
.
├── index.html            # UI (HTML5, sans build)
├── styles.css            # Design System Fluent (Mica/Acrylic, clair/sombre)
├── app.js                # Logique applicative (ES6+, vanilla)
├── service-worker.js     # PWA : pré-cache + cache de secours
├── manifest.json         # Manifest Web App
├── firebase-config.js    # Configuration Firebase (chargée dynamiquement)
└── firestore.rules       # Règles Firestore (à déployer)
```

Icônes : uniquement des icônes Fluent d'Icons8, au format `https://img.icons8.com/fluency/200/[icon-name].png` (voir `manifest.json` et la liste `ICONS` dans `app.js`).

## 1. Configuration Firebase

1. Créez un projet Firebase (ex. `matis`).
2. Activez **Authentication** (Email/Mot de passe) et **Firestore**.
3. Dans `firebase-config.js`, remplacez les valeurs `VOTRE_API_KEY`, `matis`, etc. par les vôtres (Firebase Console → Project settings → Your apps → SDK setup).
4. Déployez les règles :
   - Firebase Console → Firestore → Rules → **Modifier/éditer** puis **Publier**, **ou**
   - `firebase deploy --only firestore:rules`
5. (Optionnel) Dans la console Firebase, créez les collections/documents de référence :
   - `users/{uid}` : `{ email, role: 'admin' | 'user' }`
   - `notifications/{id}` : `{ title, description, icon, displayMode: 'splash'|'inbox', target: 'all' | 'user', targetUser, startAt, endAt, buttons: [{id, label, type: 'internal'|'external'|'close', target}], active, createdAt }`
   - `incidents/{id}` : `{ title, description, app, targetUid, battery, model, osVersion, storageFree, ip, screenshot, status: 'Ouvert'|'En cours'|'Résolu', notes, resolvedAt, createdBy, createdAt }`
   - `tutorials/{id}` : `{ title, description, category, videoUrl, icon, published: true|false }`
   - `analytics/{id}` : `{ type, data, uid, at }`
   - `acknowledgements/{id}` : `{ notificationId, uid, at }`
   - `shortcutPresets/{id}` : `{ name, shortcutName, input, description, icon, createdAt }`
   - `commands/{id}` : `{ type: 'shortcut'|'message'|'internal', targetUid: '<uid>'|'all', incidentId, shortcutName, input, message, view, status: 'pending'|'done'|'failed', createdBy, createdAt, doneAt, doneBy }`

### 1.1. Ajouter un administrateur

1. Le futur admin se connecte une première fois à l'app (Email/Mot de passe) : son document `users/{uid}` est créé automatiquement avec `role: 'user'`.
2. Dans le dashboard admin → **Utilisateurs & admins**, saisissez son email (ou son UID Firebase) et choisissez le rôle `admin`, puis cliquez sur **Ajouter / modifier le rôle** ; ou utilisez le bouton **Promouvoir admin** sur sa carte.
3. Le dashboard admin apparaît instantanément chez lui (mise à jour temps réel du document `users/{uid}`). Vous pouvez révoquer l'accès avec **Rétrograder en user** ; vous ne pouvez pas retirer votre propre accès admin.

Seul un compte déjà `admin` peut attribuer le rôle `admin` (`firestore.rules`).

### 1.2. Notifications, incidents et presets (dashboard admin)

- **Notifications** (`Notifications admin`) : liste en temps réel de **toutes** les notifications (recherche + filtre par mode), création/édition via une **popup** « Nouvelle notification », activation/désactivation et suppression. Le champ **Mode d'affichage** choisit :
  - `Au démarrage de la PWA` (`displayMode: 'splash'`) : overlay plein écran à l'ouverture + présent dans les notifications utilisateur ;
  - `Uniquement dans les notifications utilisateur` (`displayMode: 'inbox'`) : aucun overlay au démarrage, visible uniquement dans la vue « Notifications ».
  - Champs **Date de début** / **Date de fin** (optionnels) : la notification n'est ni affichée au démarrage ni visible dans les notifications utilisateur en dehors de sa plage (`startAt`, `endAt` en ISO).
- **Maintenance** : liste des incidents + bouton **Ajouter un incident** (popup). Il faut d'abord **créer un incident** pour débloquer les « Applications de diagnostic » (les presets Shortcuts sont alors envoyables en un clic vers l'appareil concerné). L'**historique complet** de tous les incidents est affiché avec recherche, filtre par statut, bouton **Ouvrir le poste**, changement de statut et suppression. Passer tous les incidents en `Résolu` reverrouille les diagnostics.
- **Poste de diagnostic plein écran (un incident)** : accessible depuis « Ouvrir le poste de diagnostic… » dans les applications de diagnostic, en cliquant un preset de diagnostic ou via « Ouvrir le poste » sur une ligne de l'historique. Ce panel unique regroupe :
  - les **applications de diagnostic / presets Shortcuts** (un clic envoie la commande à l'appareil de l'incident et l'ajoute à son historique), avec création rapide de preset et lancement direct sur cet appareil ;
  - le **formulaire d'envoi de commande** (raccourci, message ou ouverture de section) vers la cible de l'incident ;
  - la **fiche incident** (appareil, système, batterie, stockage, IP, capture, statut) et les **notes de diagnostic** enregistrées dans `incidents/{id}.notes` ;
  - l'**historique des commandes envoyées pour cet incident** (`commands/{id}.incidentId`), en temps réel, avec suppression ;
  - les actions **Marquer en cours / Ouvert**, **Modifier l'incident** et **Résoudre et fermer** (statut `Résolu` + `resolvedAt`, ce qui reverrouille les diagnostics).
- **Presets de liens Shortcuts** (`Assistance & commandes`) : liste des presets + bouton **Ajouter un preset…** (popup). Chaque preset s'enregistre dans `shortcutPresets` (`name`, `shortcutName`, `input`, `description`, `icon`). Ils sont utilisables depuis l'assistance (envoyer / copier le lien / charger dans le formulaire de commande) et depuis les applications de diagnostic de la maintenance.
- **Tutoriels admin** : liste des tutoriels + bouton **Ajouter un tutoriel…** (popup) ; chaque tutoriel peut être modifié depuis sa carte. La case **Publié** (cochée par défaut à la création) détermine s'il apparaît dans la vue utilisateur « Tutoriels » (`published: true`) ; un bouton **Publier / Dépublier** est disponible sur chaque carte. Le lecteur intégré 16:9 s'affiche dans les vues utilisateur et admin pour YouTube (`watch`, `youtu.be`, `shorts`, `live`, `embed`), Vimeo, Google Drive et les fichiers vidéo directs (`.mp4`, `.webm`, `.ogg`, `.mov`, Firebase Storage) ; les autres liens restent accessibles via « Ouvrir la vidéo ».
- **Utilisateurs & admins** : liste des profils + bouton **Ajouter un compte…** (popup) ; chaque compte non-admin peut être modifié.

## 2. Déploiement sur GitHub Pages

Le site doit être servi depuis la racine du dépôt (pas de sous-répertoire) pour que les chemins `./` fonctionnent. Dans `manifest.json`, `service-worker.js` et `app.js`, tous les chemins sont relatifs (`./`).

1. Committez ces fichiers dans le dépôt GitHub (branche `main` ou `gh-pages`).
2. Dans le repo GitHub : **Settings → Pages → Source : main branch / / (root)**.
3. L'application est disponible sur `https://<user>.github.io/matis/` (si le repo est `user/matis`).

## 3. Raccourci Apple (Shortcuts) sur iPhone

### 3.1. Schéma d'URL du raccourci iOS

Le raccourci s'exécute via le schéma `shortcuts://` :

```
shortcuts://run-shortcut?name=[NomDuRaccourci]&input=[Input optionnel]
```

Exemple concret (depuis la section « Assistance & commandes » du dashboard admin) :

```
shortcuts://run-shortcut?name=Diagnostic%20iPhone&input=battery%3D80
```

### 3.2. Structure exacte de la requête HTTP POST

Le raccourci collecte les données système de l'iPhone, puis effectue un **HTTP POST** vers un endpoint. Firestore (mode v1) ne permet pas d'écrire via son API REST public ; il faut passer par un **Cloud Function** (ex. `logIncident`) exposé en HTTP. La structure du corps JSON du POST est la suivante :

```
POST https://<region>-<project>.cloudfunctions.net/logIncident HTTP/1.1
Content-Type: application/json

{
  "device": {
    "model": "iPhone14,2",
    "osVersion": "iOS 17.4",
    "battery": 82,
    "storageFree": "45.2 GB",
    "ip": "192.168.1.5"
  },
  "screenshot": "<URL ou chaîne Base64 (data:image/png;base64,...)>",
  "source": "shortcut"
}
```

- `battery` : niveau de batterie (0–100).
- `model` : modèle de l'iPhone (ex. `iPhone14,2`).
- `osVersion` : version iOS.
- `storageFree` : espace de stockage libre.
- `ip` : adresse IP locale.
- `screenshot` : capture d'écran, encodée en Base64 (ou référence URL).

Le Cloud Function écrit le document correspondant dans la collection `incidents` (même schéma que ci-dessus), et l'admin peut changer le statut (Ouvert / En cours / Résolu) depuis la console Maintenance.

### 3.3. Étapes pour créer le raccourci sur iPhone

1. Ouvrez l'application **Shortcuts** sur iPhone.
2. **Créer un raccourci** nommé `Diagnostic iPhone`.
3. Ajoutez les actions :
   - *Get Device Info* (modèle, iOS version, batterie, stockage, IP) — ou utiliser des actions *Get Battery Level*, *Get iOS Version*, etc.
   - *Take Screenshot* (optionnel) puis *Get Details About Screenshot* pour obtenir l'image.
   - *Run JavaScript on Web* ou *URL* pour encoder le JSON (ou utiliser *Shortcuts* → *Get Contents of URL* avec un script serveur).
   - *URL* avec l'URL du Cloud Function (`https://<region>-<project>.cloudfunctions.net/logIncident`) et la méthode **POST** + header `Content-Type: application/json`.
4. Configurez le raccourci pour passer le JSON encodé dans le corps.
5. Testez avec une entrée vide : `shortcuts://run-shortcut?name=Diagnostic%20iPhone`.
6. Dans le dashboard admin (section « Assistance & commandes »), saisissez le même nom de raccourci et lancez le diagnostic via « Lancer le diagnostic », ou envoyez une commande **Raccourci iOS Shortcuts** à un utilisateur / à tous les utilisateurs (exécution temps réel via la collection `commands`).

## 3.4. Pas de téléchargement dans les navigateurs (PWA uniquement)

- Matis reste une **PWA** : `manifest.json` (`display: "standalone"`), `service-worker.js` (pré-cache hors ligne), icônes Apple et `apple-mobile-web-app-capable` / `mobile-web-app-capable`.
- La bannière automatique « Installer / Télécharger l'application » de Chrome/Edge est neutralisée via `beforeinstallprompt` (`e.preventDefault()`). L'installation manuelle reste possible depuis le menu du navigateur ou « Partager → Sur l'écran d'accueil » sur iOS.
- Le schéma `shortcuts://` n'est jamais ouvert par `window.location.href` sur un navigateur non iOS : cela provoquerait un téléchargement de fichier ou une erreur « schéma non pris en charge ». Sur desktop/Android, l'URL est simplement copiée dans le presse-papiers avec un message ; sur iPhone, le raccourci s'exécute normalement.

## 4. Sécurité des données

- Rôles `admin` / `user` : gérés dans la collection `users` (voir `firestore.rules`). Un compte peut créer son propre profil avec `role: 'user'` uniquement ; la promotion en `admin` est réservée aux admins existants.
- L'assistance et l'envoi de commandes sont masqués et bloqués côté UI **et** côté Firestore pour les non-admins (`#view-assist`, `.admin-only`).
- Toutes les écritures applicatives sensibles (notifications, incidents, tutoriels, commandes, promotion de rôles) sont limitées aux admins selon `firestore.rules`.
- Les événements d'usage (`analytics`) sont créés par l'utilisateur authentifié pour lui-même.
