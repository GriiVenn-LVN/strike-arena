# Cap — GPS personnel

Web app de navigation type Waze, installable sur iPhone depuis Safari. Aucun build, aucune clé d'API.

## Ce qu'elle fait

- Carte qui suit ta position, thème clair/sombre, couleur d'accent au choix
- Recherche d'adresses et de lieux, favoris Maison/Travail, historique
- Appui long sur la carte pour choisir un point
- Itinéraires voiture, moto, vélo, à pied, avec variantes, sans péage / sans autoroute
- Guidage pas à pas en français avec voix, vitesse, heure d'arrivée, recalcul automatique
- Signalements personnels (contrôle, accident, danger, bouchon, travaux) avec alerte à l'approche
- Mode démo pour simuler un trajet sans rouler

## Limites connues

- Pas de trafic en temps réel ni de limitations de vitesse
- Les signalements restent sur ton appareil, ils ne sont pas partagés
- L'écran doit rester allumé pendant le guidage (iOS coupe le GPS des web apps en arrière-plan)
- Connexion internet nécessaire pour les cartes, la recherche et les itinéraires

## Tester en local

```sh
python3 -m http.server 8000
```

Puis ouvre `http://localhost:8000/?pos=48.8566,2.3522&demo=10` : `pos` fixe une position de test, `demo` simule le trajet (le nombre est le facteur de vitesse).

## Mettre en ligne

Le GPS exige du HTTPS. N'importe quel hébergeur statique convient (GitHub Pages, Netlify, Cloudflare Pages) : publie ce dossier tel quel. Sur l'iPhone, ouvre l'adresse dans Safari, puis Partager › « Sur l'écran d'accueil ».

## Personnaliser

Tout est en haut de `app.js` : couleurs (`ACCENTS`), modes de transport (`PROFILES`), types de signalements (`REPORTS`), fonds de carte (`STYLES`). Les couleurs d'interface sont les variables CSS en tête de `style.css`.

## Services utilisés

- Cartes : [OpenFreeMap](https://openfreemap.org), données © OpenStreetMap
- Recherche : [Photon](https://photon.komoot.io)
- Itinéraires : [Valhalla](https://valhalla1.openstreetmap.de), serveur public FOSSGIS (usage personnel raisonnable)
- Affichage : [MapLibre GL JS](https://maplibre.org) 4.7.1 (licence BSD, dans `vendor/`)
