# Contexte pour Claude

Ce dépôt contient deux projets indépendants :

- **Strike Arena** : le jeu (racine du dépôt, dossiers `src/`, `roblox/`, `models/`, `tools/`).
- **Cap** : un GPS personnel type Waze, dans `cap-gps/`. Ne touche pas au jeu quand tu travailles sur Cap, et inversement.

L'utilisateur parle français et pilote souvent depuis son iPhone : réponds en français, simplement, sans jargon inutile.

## Cap (`cap-gps/`)

Web app statique, sans build ni clé d'API. Détails et personnalisation dans `cap-gps/README.md`.

- `index.html`, `style.css`, `app.js` : toute l'app (JavaScript sans framework). La configuration est en haut de `app.js` (`ACCENTS`, `PROFILES`, `REPORTS`, `WIDGETS`, `STYLES`).
- `vendor/` : MapLibre GL JS 4.7.1, copié tel quel.
- Services publics utilisés : tuiles OpenFreeMap, recherche Photon, itinéraires Valhalla (FOSSGIS).

### Tester

```sh
cd cap-gps && python3 -m http.server 8000
```

Ouvrir `http://localhost:8000/?pos=48.8566,2.3522&demo=10` : `pos` fixe une position, `demo` simule le trajet. Dans un environnement cloud, les hôtes `tiles.openfreemap.org`, `photon.komoot.io` et `valhalla1.openstreetmap.de` doivent être autorisés (environnement « cap-gps »).

### État au 1er décembre 2026

- PR #70 ouverte vers `main` (branche `claude/dazzling-knuth-lcxpyl`). Une fois fusionnée, l'app devrait être servie par GitHub Pages à `https://griivenn-lvn.github.io/strike-arena/cap-gps/`. Cette adresse n'a pas encore été vérifiée.
- Testé dans Chromium au format iPhone (recherche, itinéraires, guidage en mode démo, recalcul, widgets, thèmes). Pas encore testé sur un vrai iPhone : GPS réel et voix restent à valider.

### Décisions prises

- Usage principal : **moto** (profil par défaut).
- L'app reste dans ce dépôt, pas de dépôt séparé.
- Version native iOS **en attente** : l'utilisateur veut à terme des widgets d'écran d'accueil et une Activité en direct (temps restant, prochaine manœuvre), impossibles en web app. Il a un Mac, donc Xcode avec un compte Apple gratuit est possible (réinstallation tous les 7 jours) ; le compte développeur à 99 $/an n'est pas décidé. Ne pas démarrer le natif sans son accord.

### Limites connues de la web app

- Pas de trafic en temps réel ni de limitations de vitesse.
- L'écran doit rester allumé pendant le guidage (iOS coupe le GPS des web apps en arrière-plan).
- Signalements stockés sur l'appareil uniquement.

## Demande en attente : personnaliser le Mac

L'utilisateur veut que Claude prenne la main sur son Mac pour le personnaliser : une très belle couleur d'accentuation, un fond d'écran assorti, et des widgets bien placés sur le bureau. Ce n'était pas possible depuis la session cloud (aucun ordinateur relié).

Si cette conversation tourne dans l'app Claude du Mac avec « Computer use » activé :

1. Demande d'abord l'ambiance voulue (sombre, colorée, pastel, couleur préférée) et les widgets souhaités, s'il ne l'a pas déjà dit.
2. Demande l'accès à Réglages Système, puis règle l'apparence, la couleur d'accentuation, le fond d'écran et les widgets.
3. Montre le résultat et propose des ajustements. Ne modifie rien d'autre sur le Mac sans le demander.

## Règles de travail

- Ne crée pas de pull request sans demande explicite ; ne pousse pas directement sur `main`.
- Dis clairement ce qui a été testé et ce qui ne l'a pas été.
