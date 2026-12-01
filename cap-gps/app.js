'use strict';
/* Cap — GPS personnel. Vanilla JS, pas de build.
   Carte : MapLibre + OpenFreeMap · Recherche : Photon · Itinéraires : Valhalla (FOSSGIS). */

// ───────────────────────── Config (à personnaliser) ─────────────────────────
const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/fiord',
};
const VALHALLA = 'https://valhalla1.openstreetmap.de/route';
const PHOTON = 'https://photon.komoot.io';

const ACCENTS = {
  bleu: ['#2f5bff', '#ffffff'],
  menthe: ['#0b8f63', '#ffffff'],
  ambre: ['#f2a400', '#1c1500'],
  corail: ['#e8472f', '#ffffff'],
  violet: ['#7a4fe0', '#ffffff'],
  rose: ['#d93a86', '#ffffff'],
};
const PROFILES = {
  auto: { label: 'Voiture', costing: 'auto' },
  moto: { label: 'Moto', costing: 'motorcycle' },
  velo: { label: 'Vélo', costing: 'bicycle' },
  pied: { label: 'À pied', costing: 'pedestrian' },
};
const REPORTS = {
  police: { label: 'Contrôle', icon: '👮', say: 'Contrôle signalé' },
  accident: { label: 'Accident', icon: '💥', say: 'Accident signalé' },
  danger: { label: 'Danger', icon: '⚠️', say: 'Danger signalé' },
  bouchon: { label: 'Bouchon', icon: '🚗', say: 'Bouchon signalé' },
  travaux: { label: 'Travaux', icon: '🚧', say: 'Travaux signalés' },
};
// Widgets affichables pendant le guidage (choix dans Réglages).
const WIDGETS = {
  eta: { label: 'arrivée', get: () => (nav.info ? fmtClock(new Date(Date.now() + nav.info.time * 1000)) : '--:--') },
  time: { label: 'restant', get: () => (nav.info ? fmtDur(nav.info.time) : '—') },
  dist: { label: 'distance', get: () => (nav.info ? fmtDist(nav.info.dist) : '—') },
  clock: { label: 'heure', get: () => fmtClock(new Date()) },
  alt: { label: 'altitude', get: () => (pos && pos.alt != null ? Math.round(pos.alt) + ' m' : '—') },
  cap: { label: 'cap', get: () => ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(disp.b / 45) % 8] },
  vmax: { label: 'vitesse max', get: () => Math.round((nav.vmax || 0) * 3.6) + ' km/h' },
  done: { label: 'parcouru', get: () => fmtDist(nav.done || 0) },
};
const OFF_ROUTE_M = 45; // écart toléré avant recalcul
const REPORT_ALERT_M = 500;

// ───────────────────────── Utilitaires ─────────────────────────
const $ = (s) => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = localStorage.getItem('cap.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cap.' + k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const RAD = Math.PI / 180;
function dist(a, b) {
  const x = (b[0] - a[0]) * RAD * Math.cos(((a[1] + b[1]) / 2) * RAD);
  const y = (b[1] - a[1]) * RAD;
  return Math.hypot(x, y) * 6371000;
}
function bearing(a, b) {
  const dl = (b[0] - a[0]) * RAD;
  const y = Math.sin(dl) * Math.cos(b[1] * RAD);
  const x = Math.cos(a[1] * RAD) * Math.sin(b[1] * RAD) - Math.sin(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.cos(dl);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
const angDiff = (a, b) => ((b - a + 540) % 360) - 180;
const lerpAngle = (a, b, k) => (a + angDiff(a, b) * k + 360) % 360;

function decodePolyline6(str) {
  const out = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 31) << shift; shift += 5; } while (b >= 32);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d; else lng += d;
    }
    out.push([lng / 1e6, lat / 1e6]);
  }
  return out;
}

function fmtDist(m) {
  if (m < 95) return Math.max(10, Math.round(m / 10) * 10) + ' m';
  if (m < 950) return Math.round(m / 50) * 50 + ' m';
  if (m < 9950) return (m / 1000).toFixed(1).replace('.', ',') + ' km';
  return Math.round(m / 1000) + ' km';
}
function fmtDur(s) {
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return min + ' min';
  return Math.floor(min / 60) + ' h ' + String(min % 60).padStart(2, '0');
}
const fmtClock = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
function spokenDist(m) {
  if (m >= 950) { const km = Math.round(m / 1000); return km + (km > 1 ? ' kilomètres' : ' kilomètre'); }
  return Math.max(50, Math.round(m / 50) * 50) + ' mètres';
}
const lcFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);

let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ───────────────────────── État ─────────────────────────
const settings = Object.assign(
  { theme: 'auto', accent: 'bleu', voice: true, profile: 'moto', widgets: ['eta', 'time', 'dist'], avoidTolls: false, avoidHighways: false, demo: false },
  LS.get('settings', {})
);
const saveSettings = () => LS.set('settings', settings);
let favs = LS.get('favs', {}); // { home: place, work: place }
let recents = LS.get('recents', []);
let reports = LS.get('reports', []); // { id, type, ll, t }

const params = new URLSearchParams(location.search);
const demoFactor = Number(params.get('demo')) || 3;
if (params.has('demo')) settings.demo = true;

let state = 'idle'; // idle | preview | nav
let pos = null; // { ll, speed, heading, acc }
let dest = null; // { name, sub, ll }
let routes = [];
let routeIdx = 0;
let following = true;
let nav = null;
let sim = null;
let routeAbort = null;
let map = null;

// ───────────────────────── Thème ─────────────────────────
const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
const resolvedTheme = () => (settings.theme === 'auto' ? (darkMq.matches ? 'dark' : 'light') : settings.theme);
let appliedTheme = null;
function applyTheme() {
  const th = resolvedTheme();
  const root = document.documentElement;
  root.dataset.theme = th;
  const [acc, on] = ACCENTS[settings.accent] || ACCENTS.bleu;
  root.style.setProperty('--accent', acc);
  root.style.setProperty('--on-accent', on);
  document.querySelector('meta[name=theme-color]').content = th === 'dark' ? '#0d1014' : '#f3f4f7';
  if (map && appliedTheme && appliedTheme !== th) map.setStyle(STYLES[th]);
  else if (map) paintRoute();
  appliedTheme = th;
}
darkMq.addEventListener('change', applyTheme);
applyTheme();

// ───────────────────────── Carte ─────────────────────────
const lastPos = LS.get('lastpos', null);
map = new maplibregl.Map({
  container: 'map',
  style: STYLES[resolvedTheme()],
  center: lastPos || [2.4, 46.7],
  zoom: lastPos ? 15 : 4.8,
  maxPitch: 60,
  attributionControl: false,
});
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');
map.once('load', () => { const a = document.querySelector('.maplibregl-ctrl-attrib'); if (a) a.classList.remove('maplibregl-compact-show'); a && a.removeAttribute('open'); });

const fc = (features) => ({ type: 'FeatureCollection', features });
const lineFeature = (coords, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } });
const widthExpr = (k) => ['interpolate', ['exponential', 1.5], ['zoom'], 6, 2 * k, 13, 5 * k, 18, 13 * k];

function addRouteLayers() {
  if (map.getSource('route')) return;
  // Le tracé passe au-dessus des routes mais sous les noms de rues et les bâtiments 3D.
  const layers = map.getStyle().layers;
  let last = -1;
  layers.forEach((l, i) => { if (l.type === 'line' || l.type === 'fill') last = i; });
  const before = layers[last + 1] ? layers[last + 1].id : undefined;
  for (const l of layers) { // noms en français quand ils existent
    if (l.type === 'symbol' && l.layout && l.layout['text-field'] && l['source-layer'] !== 'transportation_name') {
      map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:fr'], ['get', 'name']]);
    }
  }
  map.addSource('alts', { type: 'geojson', data: fc([]) });
  map.addSource('route', { type: 'geojson', data: fc([]) });
  const layout = { 'line-cap': 'round', 'line-join': 'round' };
  map.addLayer({ id: 'alts', type: 'line', source: 'alts', layout, paint: { 'line-color': '#8d96a8', 'line-width': widthExpr(1), 'line-opacity': 0.75 } }, before);
  map.addLayer({ id: 'route-case', type: 'line', source: 'route', layout, paint: { 'line-color': '#ffffff', 'line-width': widthExpr(1.5) } }, before);
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout, paint: { 'line-color': '#2f5bff', 'line-width': widthExpr(1) } }, before);
  paintRoute();
  drawRoutes();
}
function paintRoute() {
  if (!map.getLayer('route')) return;
  map.setPaintProperty('route', 'line-color', (ACCENTS[settings.accent] || ACCENTS.bleu)[0]);
}
map.on('style.load', addRouteLayers);

function drawRoutes(fromSeg, fromPoint) {
  const src = map.getSource('route');
  if (!src) return;
  if (state === 'nav' && nav) {
    let coords = nav.route.coords;
    if (fromSeg != null) coords = [fromPoint, ...coords.slice(fromSeg + 1)];
    src.setData(fc(coords.length > 1 ? [lineFeature(coords)] : []));
    map.getSource('alts').setData(fc([]));
  } else if (state === 'preview' && routes.length) {
    src.setData(fc([lineFeature(routes[routeIdx].coords)]));
    map.getSource('alts').setData(fc(routes.map((r, i) => lineFeature(r.coords, { i })).filter((_, i) => i !== routeIdx)));
  } else {
    src.setData(fc([]));
    map.getSource('alts').setData(fc([]));
  }
}
map.on('click', 'alts', (e) => {
  if (state !== 'preview' || !e.features[0]) return;
  selectRoute(e.features[0].properties.i);
});

// Marqueurs
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }
const puckEl = el('div', 'puck dot', '<svg viewBox="0 0 44 44"><path d="M22 5 37 38 22 30 7 38Z"/></svg>');
const puck = new maplibregl.Marker({ element: puckEl, rotationAlignment: 'map', pitchAlignment: 'map' });
const destMarker = new maplibregl.Marker({
  element: el('div', 'destPin', '<svg viewBox="0 0 34 44"><path d="M17 42C17 42 31 27 31 16A14 14 0 0 0 3 16C3 27 17 42 17 42Z"/><circle cx="17" cy="16" r="5" fill="#fff" stroke="none"/></svg>'),
  anchor: 'bottom',
});

// Suivi caméra : tout geste de l'utilisateur sur la carte désactive le suivi.
function userMoved(e) {
  if (!e.originalEvent || !following) return;
  following = false;
  refreshChrome();
}
['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'].forEach((ev) => map.on(ev, userMoved));

// Appui long (ou clic droit) = choisir un point sur la carte.
let pressTimer = null;
const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; };
map.on('touchstart', (e) => {
  cancelPress();
  if (state === 'nav' || e.points.length !== 1) return;
  const ll = [e.lngLat.lng, e.lngLat.lat];
  pressTimer = setTimeout(() => pickOnMap(ll), 600);
});
['touchmove', 'touchend', 'touchcancel', 'dragstart', 'zoomstart'].forEach((ev) => map.on(ev, cancelPress));
map.on('contextmenu', (e) => { if (state !== 'nav') pickOnMap([e.lngLat.lng, e.lngLat.lat]); });

async function pickOnMap(ll) {
  if (navigator.vibrate) navigator.vibrate(15);
  let place = { name: 'Point sur la carte', sub: ll[1].toFixed(5) + ', ' + ll[0].toFixed(5), ll };
  setDestination(place);
  try {
    const r = await fetch(`${PHOTON}/reverse?lat=${ll[1]}&lon=${ll[0]}&lang=fr`);
    const f = (await r.json()).features[0];
    if (f && dest && dest.ll === ll) {
      const p = placeFromFeature(f);
      dest.name = p.name; dest.sub = p.sub;
      renderPreviewHead();
    }
  } catch { /* le nom reste générique */ }
}

// ───────────────────────── Position ─────────────────────────
const anim = { fromLL: null, toLL: null, fromB: 0, toB: 0, t0: 0, dur: 1000 };
const disp = { ll: null, b: 0 };
let lastFixAt = 0;
let lastSaved = 0;

function onFix(ll, speed, heading, acc, alt) {
  const now = performance.now();
  const first = !pos;
  pos = { ll, speed: speed > 0 ? speed : 0, heading: Number.isFinite(heading) ? heading : null, acc: acc || 0, alt: Number.isFinite(alt) ? alt : null };
  if (Date.now() - lastSaved > 15000) { lastSaved = Date.now(); LS.set('lastpos', ll); }

  let target = ll;
  let brg = pos.heading != null && pos.speed > 1 ? pos.heading : anim.toB;
  if (state === 'nav' && nav) {
    nav.vmax = Math.max(nav.vmax || 0, pos.speed);
    if (nav.prev) { const step = dist(nav.prev, ll); if (step < 500) nav.done = (nav.done || 0) + step; }
    nav.prev = ll;
    const snapped = navUpdate();
    if (snapped) { target = snapped.point; brg = snapped.bearing; }
  }
  anim.fromLL = disp.ll || target;
  anim.fromB = disp.b;
  anim.toLL = target;
  anim.toB = brg;
  anim.t0 = now;
  anim.dur = clamp(now - lastFixAt, 250, 1500);
  lastFixAt = now;

  puckEl.classList.toggle('dot', state !== 'nav' && pos.speed < 1.5);
  if (first) {
    disp.ll = target;
    puck.setLngLat(target).addTo(map);
    if (state === 'idle') map.jumpTo({ center: target, zoom: 16 });
    $('#gpsHint').hidden = true;
    renderShortcuts();
  }
  $('#speedVal').textContent = Math.round(pos.speed * 3.6);
  if (state === 'nav' && nav) updateWidgets();
  checkReports();
}

function navZoom() {
  if (settings.profile === 'pied' || settings.profile === 'velo') return 17.8;
  const v = pos ? pos.speed : 0;
  return v < 5 ? 17.5 : v < 14 ? 17 : v < 25 ? 16.2 : 15.4;
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!anim.toLL) return;
  const k = clamp((now - anim.t0) / anim.dur, 0, 1);
  disp.ll = [anim.fromLL[0] + (anim.toLL[0] - anim.fromLL[0]) * k, anim.fromLL[1] + (anim.toLL[1] - anim.fromLL[1]) * k];
  disp.b = lerpAngle(anim.fromB, anim.toB, k);
  puck.setLngLat(disp.ll).setRotation(disp.b);
  if (!following || state === 'preview') return;

  const c = map.getCenter();
  const cur = [c.lng, c.lat];
  const gap = dist(cur, disp.ll);
  const a = gap > 3000 ? 1 : 0.2;
  const inNav = state === 'nav';
  const tb = inNav ? disp.b : 0, tp = inNav ? 55 : 0;
  const cb = map.getBearing(), cp = map.getPitch(), cz = map.getZoom();
  const db = angDiff(cb, tb), dp = tp - cp, dz = inNav ? navZoom() - cz : 0;
  if (gap < 0.05 && Math.abs(db) < 0.1 && Math.abs(dp) < 0.1 && Math.abs(dz) < 0.01) return;
  map.jumpTo({
    center: [cur[0] + (disp.ll[0] - cur[0]) * a, cur[1] + (disp.ll[1] - cur[1]) * a],
    bearing: cb + db * 0.08,
    pitch: cp + dp * 0.08,
    zoom: cz + dz * 0.05,
  });
}
requestAnimationFrame(frame);

function startGeolocation() {
  if (params.has('pos')) { // position fixe pour tester sur ordinateur : ?pos=48.8566,2.3522
    const [la, lo] = params.get('pos').split(',').map(Number);
    onFix([lo, la], 0, null, 5);
    return;
  }
  const hint = $('#gpsHint');
  if (!('geolocation' in navigator)) { hint.textContent = 'La localisation n\'est pas disponible sur cet appareil.'; hint.hidden = false; return; }
  hint.textContent = 'Recherche de ta position…';
  hint.hidden = false;
  navigator.geolocation.watchPosition(
    (p) => { if (!sim) onFix([p.coords.longitude, p.coords.latitude], p.coords.speed, p.coords.heading, p.coords.accuracy, p.coords.altitude); },
    (err) => {
      if (pos) return;
      hint.textContent = err.code === 1
        ? 'Localisation refusée. Autorise-la dans Réglages › Confidentialité › Service de localisation › Safari.'
        : 'Position introuvable pour l\'instant. Vérifie que le GPS est activé.';
      hint.hidden = false;
    },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 }
  );
}

// ───────────────────────── Voix ─────────────────────────
const voice = {
  v: null,
  pick() {
    if (!('speechSynthesis' in window)) return;
    const vs = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('fr'));
    this.v = vs.find((v) => v.lang === 'fr-FR' && v.localService) || vs.find((v) => v.lang === 'fr-FR') || vs[0] || null;
  },
  say(text, interrupt) {
    if (!settings.voice || !text || !('speechSynthesis' in window)) return;
    if (interrupt) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR';
    if (this.v) u.voice = this.v;
    u.rate = 1.02;
    speechSynthesis.speak(u);
  },
};
if ('speechSynthesis' in window) {
  voice.pick();
  speechSynthesis.addEventListener('voiceschanged', () => voice.pick());
}

// ───────────────────────── Recherche ─────────────────────────
function placeFromFeature(f) {
  const p = f.properties;
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const name = p.name || street || p.city || 'Lieu';
  const town = [p.postcode, p.city || p.district || p.county].filter(Boolean).join(' ');
  const parts = [];
  if (p.name && street) parts.push(street);
  if (town && town !== name) parts.push(town);
  if (p.country && p.countrycode !== 'FR') parts.push(p.country);
  return { name, sub: parts.join(' · '), ll: f.geometry.coordinates };
}

let searchMode = 'go'; // go | home | work
let searchAbort = null;
let searchTimer = null;

function openSearch(mode = 'go') {
  searchMode = mode;
  const m = $('#searchMode');
  m.hidden = mode === 'go';
  m.textContent = mode === 'home' ? 'Choisis l\'adresse de ta maison.' : 'Choisis l\'adresse de ton travail.';
  $('#search').hidden = false;
  const input = $('#searchInput');
  input.value = '';
  renderResults(null);
  input.focus();
}
function closeSearch() {
  $('#search').hidden = true;
  $('#searchInput').blur();
  if (searchAbort) searchAbort.abort();
}

function renderResults(places, query) {
  const ul = $('#results');
  ul.textContent = '';
  let list = places;
  if (!list) {
    list = [];
    if (searchMode === 'go') {
      if (favs.home) list.push({ ...favs.home, name: 'Maison', sub: favs.home.name });
      if (favs.work) list.push({ ...favs.work, name: 'Travail', sub: favs.work.name });
    }
    list = list.concat(recents);
  }
  if (!list.length) {
    const li = el('li', 'empty');
    li.textContent = query ? 'Aucun résultat pour « ' + query + ' ».' : 'Tape une adresse ou un nom de lieu. Astuce : un appui long sur la carte choisit un point.';
    ul.append(li);
    return;
  }
  for (const p of list) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    const t = document.createElement('b'); t.textContent = p.name;
    const s = document.createElement('span'); s.textContent = p.sub || '';
    b.append(t, s);
    b.addEventListener('click', () => choosePlace({ name: p.name, sub: p.sub, ll: p.ll }));
    li.append(b);
    ul.append(li);
  }
}

async function runSearch(q) {
  if (searchAbort) searchAbort.abort();
  searchAbort = new AbortController();
  let url = `${PHOTON}/api/?q=${encodeURIComponent(q)}&lang=fr&limit=8`;
  const bias = pos ? pos.ll : lastPos;
  if (bias) url += `&lat=${bias[1]}&lon=${bias[0]}`;
  try {
    const r = await fetch(url, { signal: searchAbort.signal });
    if (!r.ok) throw new Error('http');
    const data = await r.json();
    renderResults(data.features.map(placeFromFeature), q);
  } catch (e) {
    if (e.name === 'AbortError') return;
    const ul = $('#results');
    ul.textContent = '';
    const li = el('li', 'empty');
    li.textContent = 'Recherche impossible. Vérifie ta connexion.';
    ul.append(li);
  }
}

function choosePlace(place) {
  const mode = searchMode;
  closeSearch();
  if (mode === 'home' || mode === 'work') {
    favs[mode] = place;
    LS.set('favs', favs);
    renderShortcuts();
    renderSettings();
    toast(mode === 'home' ? 'Maison enregistrée' : 'Travail enregistré');
    return;
  }
  setDestination(place);
}

// ───────────────────────── Itinéraire ─────────────────────────
function parseTrip(trip) {
  const leg = trip.legs[0];
  const coords = decodePolyline6(leg.shape);
  const cum = new Float64Array(coords.length);
  for (let i = 1; i < coords.length; i++) cum[i] = cum[i - 1] + dist(coords[i - 1], coords[i]);
  const man = leg.maneuvers.map((m) => ({
    type: m.type,
    text: (m.instruction || '').replace(/\.$/, ''),
    pre: m.verbal_pre_transition_instruction || m.instruction,
    alert: m.verbal_transition_alert_instruction || m.verbal_succinct_transition_instruction || m.instruction,
    post: m.verbal_post_transition_instruction || '',
    begin: m.begin_shape_index,
    time: m.time || 0,
    exit: m.roundabout_exit_count || null,
  }));
  const suffix = new Float64Array(man.length + 1);
  for (let i = man.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + man[i].time;
  return {
    coords, cum, man, suffix,
    total: cum[cum.length - 1],
    time: trip.summary.time,
    toll: !!trip.summary.has_toll,
    highway: !!trip.summary.has_highway,
    ferry: !!trip.summary.has_ferry,
    bounds: [[trip.summary.min_lon, trip.summary.min_lat], [trip.summary.max_lon, trip.summary.max_lat]],
  };
}

async function fetchRoutes(from, to, heading) {
  if (routeAbort) routeAbort.abort();
  routeAbort = new AbortController();
  const costing = PROFILES[settings.profile].costing;
  const start = { lat: from[1], lon: from[0] };
  if (heading != null) { start.heading = Math.round(heading); start.heading_tolerance = 60; }
  const body = {
    locations: [start, { lat: to[1], lon: to[0] }],
    costing,
    units: 'kilometers',
    language: 'fr-FR',
    alternates: heading != null ? 0 : 2,
  };
  if (costing === 'auto' || costing === 'motorcycle') {
    body.costing_options = { [costing]: { use_tolls: settings.avoidTolls ? 0 : 0.5, use_highways: settings.avoidHighways ? 0 : 1 } };
  }
  const r = await fetch(VALHALLA + '?json=' + encodeURIComponent(JSON.stringify(body)), { signal: routeAbort.signal });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    const err = new Error(e.error_code === 171 || e.error_code === 170 ? 'Aucune route trouvée près de ce point.' : e.error_code === 154 ? 'Trajet trop long pour ce mode de transport.' : 'Aucun itinéraire trouvé.');
    throw err;
  }
  const d = await r.json();
  return [d.trip, ...(d.alternates || []).map((a) => a.trip)].map(parseTrip);
}

function pointAt(route, along) {
  const { cum, coords } = route;
  let lo = 0, hi = cum.length - 1;
  along = clamp(along, 0, route.total);
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= along) lo = mid; else hi = mid; }
  const len = cum[hi] - cum[lo];
  const t = len > 0 ? (along - cum[lo]) / len : 0;
  const a = coords[lo], b = coords[hi];
  return { seg: lo, point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
}

// Projette p sur la polyligne ; cherche d'abord près du dernier segment connu.
function snap(route, p, hint) {
  const { coords, cum } = route;
  const kx = Math.cos(p[1] * RAD) * RAD * 6371000, ky = RAD * 6371000;
  const scan = (from, to) => {
    let best = { d: Infinity, seg: from, t: 0 };
    for (let i = Math.max(0, from); i < Math.min(coords.length - 1, to); i++) {
      const ax = (coords[i][0] - p[0]) * kx, ay = (coords[i][1] - p[1]) * ky;
      const bx = (coords[i + 1][0] - p[0]) * kx, by = (coords[i + 1][1] - p[1]) * ky;
      const dx = bx - ax, dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? clamp(-(ax * dx + ay * dy) / l2, 0, 1) : 0;
      const d = Math.hypot(ax + dx * t, ay + dy * t);
      if (d < best.d) best = { d, seg: i, t };
    }
    return best;
  };
  let best = hint != null ? scan(hint - 3, hint + 80) : scan(0, coords.length);
  if (hint != null && best.d > OFF_ROUTE_M) {
    const all = scan(0, coords.length);
    if (all.d < best.d) best = all;
  }
  const a = coords[best.seg], b = coords[best.seg + 1];
  best.point = [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t];
  best.along = cum[best.seg] + (cum[best.seg + 1] - cum[best.seg]) * best.t;
  return best;
}

// ───────────────────────── Aperçu ─────────────────────────
function setDestination(place) {
  dest = place;
  if (place.name !== 'Point sur la carte') {
    recents = [place, ...recents.filter((r) => dist(r.ll, place.ll) > 30)].slice(0, 8);
    LS.set('recents', recents);
  }
  state = 'preview';
  following = false;
  routes = [];
  routeIdx = 0;
  destMarker.setLngLat(place.ll).addTo(map);
  renderPreviewHead();
  refreshChrome();
  computePreview();
}

function renderPreviewHead() {
  if (!dest) return;
  $('#pvName').textContent = dest.name;
  $('#pvSub').textContent = dest.sub || '';
}

async function computePreview() {
  const box = $('#pvRoutes');
  const go = $('#goBtn');
  go.disabled = true;
  drawRoutes();
  const msg = (t) => { box.textContent = ''; const p = el('p', 'routeMsg'); p.textContent = t; box.append(p); };
  if (!pos) { msg('En attente de ta position GPS…'); map.easeTo({ center: dest.ll, zoom: 14 }); return; }
  msg('Calcul de l\'itinéraire…');
  try {
    routes = await fetchRoutes(pos.ll, dest.ll);
    if (state !== 'preview') return;
    routeIdx = 0;
    renderRouteOptions();
    go.disabled = false;
    drawRoutes();
    fitRoute();
  } catch (e) {
    if (e.name === 'AbortError') return;
    routes = [];
    msg(e instanceof TypeError ? 'Connexion impossible au service d\'itinéraire.' : e.message);
  }
}

function fitRoute() {
  const r = routes[routeIdx];
  if (!r) return;
  map.fitBounds(r.bounds, {
    padding: { top: $('#top').offsetHeight + 60, bottom: $('#bottom').offsetHeight + 50, left: 50, right: 50 },
    bearing: 0, pitch: 0, duration: 700, maxZoom: 16,
  });
}

function renderRouteOptions() {
  const box = $('#pvRoutes');
  box.textContent = '';
  const fastest = Math.min(...routes.map((r) => r.time));
  routes.forEach((r, i) => {
    const b = el('button', 'routeOpt');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(i === routeIdx));
    const t = document.createElement('b'); t.textContent = fmtDur(r.time);
    const d = document.createElement('span'); d.textContent = fmtDist(r.total) + ' · arrivée ' + fmtClock(new Date(Date.now() + r.time * 1000));
    const tag = document.createElement('em');
    tag.textContent = [r.time === fastest && routes.length > 1 ? 'Rapide' : '', r.toll ? 'Péage' : '', r.ferry ? 'Ferry' : ''].filter(Boolean).join(' · ');
    b.append(t, d, tag);
    b.addEventListener('click', () => selectRoute(i));
    box.append(b);
  });
}
function selectRoute(i) {
  if (!routes[i]) return;
  routeIdx = i;
  renderRouteOptions();
  drawRoutes();
}

function closePreview() {
  if (routeAbort) routeAbort.abort();
  state = 'idle';
  dest = null;
  routes = [];
  destMarker.remove();
  following = true;
  drawRoutes();
  refreshChrome();
}

// ───────────────────────── Navigation ─────────────────────────
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* refusé : l'écran suivra le réglage du téléphone */ }
}
document.addEventListener('visibilitychange', () => { if (state === 'nav' && document.visibilityState === 'visible') keepAwake(true); });

function startNav() {
  const r = routes[routeIdx];
  if (!r || !pos) return;
  state = 'nav';
  following = true;
  nav = { route: r, seg: 0, k: 0, said: {}, off: 0, lastReroute: 0, rerouting: false, arrived: false };
  puckEl.classList.remove('dot');
  map.setPadding({ top: Math.round(window.innerHeight * 0.32), bottom: 0, left: 0, right: 0 });
  keepAwake(true);
  refreshChrome();
  drawRoutes();
  renderBanner(r.man[1], r.cum[r.man[1].begin], null, 0);
  // Premier énoncé déclenché par le toucher : c'est ce qui débloque la voix sur iPhone.
  voice.say(`C'est parti. ${fmtDurSpoken(r.time)} de trajet. ${r.man[0].pre}`, true);
  if (settings.demo) startSim();
  else onFix(pos.ll, pos.speed, pos.heading, pos.acc, pos.alt);
}
function fmtDurSpoken(s) {
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return min + (min > 1 ? ' minutes' : ' minute');
  const h = Math.floor(min / 60), m = min % 60;
  return h + (h > 1 ? ' heures' : ' heure') + (m ? ' ' + m : '');
}

function stopNav() {
  if (sim) { clearInterval(sim.timer); sim = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  nav = null;
  state = 'idle';
  dest = null;
  routes = [];
  destMarker.remove();
  following = true;
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  keepAwake(false);
  drawRoutes();
  refreshChrome();
}

function navUpdate() {
  const r = nav.route;
  if (nav.arrived) return null;
  const s = snap(r, pos.ll, nav.seg);
  // Tant qu'on n'a pas rejoint la route (départ depuis un parking, une cour…), on tolère un écart plus large.
  if (s.d > (nav.locked ? Math.max(OFF_ROUTE_M, pos.acc) : 150)) {
    nav.off++;
    if (nav.off >= 4 && !nav.rerouting && Date.now() - nav.lastReroute > 8000) reroute();
    return null;
  }
  nav.off = 0;
  nav.seg = s.seg;
  if (s.d <= OFF_ROUTE_M) nav.locked = true;

  let k = nav.k;
  while (k + 1 < r.man.length - 1 && r.cum[r.man[k + 1].begin] <= s.along + 2) k++;
  if (k !== nav.k) {
    nav.k = k;
    const len = r.cum[r.man[k + 1].begin] - r.cum[r.man[k].begin];
    if (len > 1500 && r.man[k].post) voice.say(r.man[k].post);
  }
  const next = r.man[k + 1];
  const dNext = Math.max(0, r.cum[next.begin] - s.along);
  const remain = r.total - s.along;
  const segLen = r.cum[next.begin] - r.cum[r.man[k].begin];
  const tRemain = r.man[k].time * (segLen > 0 ? dNext / segLen : 0) + r.suffix[k + 1];

  renderBanner(next, dNext, r.man[k + 2], r.man[k + 2] ? r.cum[r.man[k + 2].begin] - r.cum[next.begin] : 0);
  nav.info = { time: tRemain, dist: remain };
  announce(next, k + 1, dNext);
  drawRoutes(s.seg, s.point);

  if (remain < 25) arrive(next);
  const a = r.coords[s.seg], b = r.coords[s.seg + 1];
  return { point: s.point, bearing: dist(a, b) > 0.5 ? bearing(a, b) : anim.toB };
}

const isDest = (m) => m.type >= 4 && m.type <= 6;
function announce(m, i, d) {
  const f = nav.said[i] || (nav.said[i] = {});
  const v = pos.speed;
  const far = v > 22 ? 1000 : v > 12 ? 500 : 250;
  const near = Math.max(35, v * 5);
  if (d <= near) {
    if (!f.near) { f.near = f.far = true; voice.say(isDest(m) ? m.alert : m.pre, true); }
  } else if (d <= far && d > near * 1.6 && !f.far) {
    f.far = true;
    voice.say(`Dans ${spokenDist(d)}, ${lcFirst(m.alert)}`);
  }
}

function arrive(m) {
  nav.arrived = true;
  voice.say(m.pre, true);
  $('#banDist').textContent = 'Arrivée';
  $('#banInstr').textContent = dest ? dest.name : '';
  toast('Tu es arrivé', 4000);
  if (sim) { clearInterval(sim.timer); sim = null; }
  setTimeout(() => { if (nav && nav.arrived) stopNav(); }, 6000);
}

async function reroute() {
  nav.rerouting = true;
  nav.lastReroute = Date.now();
  $('#banner').classList.add('off');
  $('#banIcon').innerHTML = manIcon(8);
  $('#banDist').textContent = 'Recalcul…';
  $('#banInstr').textContent = 'Nouvel itinéraire en cours';
  $('#banNext').hidden = true;
  voice.say('Recalcul de l\'itinéraire', true);
  try {
    const rs = await fetchRoutes(pos.ll, dest.ll, pos.speed > 2 ? pos.heading : null);
    if (state !== 'nav' || !nav) return;
    Object.assign(nav, { route: rs[0], seg: 0, k: 0, said: {}, off: 0, locked: false });
    drawRoutes();
  } catch (e) {
    if (e.name !== 'AbortError') toast('Recalcul impossible, nouvel essai bientôt');
  } finally {
    if (nav) nav.rerouting = false;
    $('#banner').classList.remove('off');
  }
}

// Icônes de manœuvre (types Valhalla).
function manIcon(type) {
  const P = {
    straight: '<path d="M24 42V9M12 21 24 9l12 12"/>',
    right: '<path d="M15 42V25a7 7 0 0 1 7-7h17M30 9l9 9-9 9"/>',
    slight: '<path d="M17 42V30L35 12M22 11h14v14"/>',
    sharp: '<path d="M15 42V12l19 19M35 18v14H21"/>',
    uturn: '<path d="M33 42V19a9 9 0 0 0-18 0v13M6 24l9 9 9-9"/>',
    round: '<circle cx="22" cy="23" r="8"/><path d="M22 42V31M28 17 38 8M29 8h9v9"/>',
    arrive: '<path d="M14 42V8M14 10h21l-6 7 6 7H14"/>',
  };
  let n = 'straight', flip = false;
  if ([10, 18, 2].includes(type)) n = 'right';
  else if ([15, 19, 3].includes(type)) { n = 'right'; flip = true; }
  else if ([9, 20, 23, 37].includes(type)) n = 'slight';
  else if ([16, 21, 24, 38].includes(type)) { n = 'slight'; flip = true; }
  else if (type === 11) n = 'sharp';
  else if (type === 14) { n = 'sharp'; flip = true; }
  else if (type === 13) n = 'uturn';
  else if (type === 12) { n = 'uturn'; flip = true; }
  else if (type === 26 || type === 27) n = 'round';
  else if (type >= 4 && type <= 6) n = 'arrive';
  return `<svg viewBox="0 0 48 48" stroke-width="5"${flip ? ' style="transform:scaleX(-1)"' : ''}>${P[n]}</svg>`;
}

let bannerKey = '';
function renderBanner(next, dNext, after, gapAfter) {
  $('#banDist').textContent = fmtDist(dNext);
  const key = next.begin + '|' + next.type + '|' + (after && gapAfter < 350 ? after.begin : '');
  if (key === bannerKey) return;
  bannerKey = key;
  $('#banIcon').innerHTML = manIcon(next.type);
  $('#banInstr').textContent = isDest(next) ? (dest ? dest.name : 'Arrivée') : next.text;
  const showAfter = after && gapAfter < 350 && !isDest(next);
  $('#banNext').hidden = !showAfter;
  if (showAfter) {
    $('#banNextIcon').innerHTML = manIcon(after.type);
    $('#banNextText').textContent = isDest(after) ? 'Arrivée' : after.text;
  }
}

// Mode démo : rejoue le trajet à la vitesse prévue par l'itinéraire.
function startSim() {
  const r = nav.route;
  sim = { along: 0, last: performance.now(), timer: setInterval(tick, 400) };
  function tick() {
    if (!nav || nav.route !== r) { clearInterval(sim.timer); sim = null; return; }
    const now = performance.now();
    const dt = (now - sim.last) / 1000;
    sim.last = now;
    let k = 0;
    while (k + 1 < r.man.length - 1 && r.cum[r.man[k + 1].begin] <= sim.along) k++;
    const len = r.cum[r.man[k + 1].begin] - r.cum[r.man[k].begin];
    const v = clamp(r.man[k].time > 0 ? len / r.man[k].time : 8, 2, 36);
    sim.along = Math.min(r.total, sim.along + v * dt * demoFactor);
    const p = pointAt(r, sim.along);
    const a = r.coords[p.seg], b = r.coords[p.seg + 1];
    onFix(p.point, v, dist(a, b) > 0.5 ? bearing(a, b) : anim.toB, 5);
  }
  tick();
}

// ───────────────────────── Signalements (personnels, stockés sur l'appareil) ─────────────────────────
const reportMarkers = new Map();
function renderReports() {
  for (const m of reportMarkers.values()) m.remove();
  reportMarkers.clear();
  for (const rp of reports) {
    const def = REPORTS[rp.type];
    if (!def) continue;
    const e = el('div', 'reportPin');
    e.textContent = def.icon;
    e.setAttribute('role', 'button');
    e.setAttribute('aria-label', def.label);
    e.addEventListener('click', (ev) => { ev.stopPropagation(); openReportMenu(rp); });
    reportMarkers.set(rp.id, new maplibregl.Marker({ element: e }).setLngLat(rp.ll).addTo(map));
  }
  $('#reportCount').textContent = reports.length ? reports.length + ' enregistré' + (reports.length > 1 ? 's' : '') : 'Aucun';
}

function openReportMenu(existing) {
  const box = $('#reportTypes');
  box.textContent = '';
  box.classList.toggle('single', !!existing);
  if (existing) {
    $('#reportTitle').textContent = REPORTS[existing.type].label + ' signalé ici';
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Supprimer ce signalement';
    b.addEventListener('click', () => {
      reports = reports.filter((r) => r.id !== existing.id);
      LS.set('reports', reports);
      renderReports();
      $('#reportMenu').hidden = true;
    });
    box.append(b);
  } else {
    $('#reportTitle').textContent = pos ? 'Signaler à ma position' : 'Signaler au centre de la carte';
    for (const [type, def] of Object.entries(REPORTS)) {
      const b = document.createElement('button');
      b.type = 'button';
      const i = document.createElement('i'); i.textContent = def.icon;
      b.append(i, def.label);
      b.addEventListener('click', () => {
        const c = map.getCenter();
        reports.push({ id: Date.now().toString(36), type, ll: pos ? pos.ll.slice() : [c.lng, c.lat], t: Date.now(), alerted: Date.now() });
        LS.set('reports', reports);
        renderReports();
        $('#reportMenu').hidden = true;
        toast(def.label + ' enregistré');
      });
      box.append(b);
    }
  }
  $('#reportMenu').hidden = false;
}

function checkReports() {
  if (!pos || pos.speed < 2 || pos.heading == null) return;
  const now = Date.now();
  for (const rp of reports) {
    if (rp.alerted && now - rp.alerted < 300000) continue;
    const d = dist(pos.ll, rp.ll);
    if (d > REPORT_ALERT_M || d < 30) continue;
    if (Math.abs(angDiff(pos.heading, bearing(pos.ll, rp.ll))) > 45) continue;
    rp.alerted = now;
    const def = REPORTS[rp.type];
    toast(def.icon + ' ' + def.label + ' dans ' + fmtDist(d), 5000);
    voice.say(def.say + ' dans ' + spokenDist(d));
  }
}

// ───────────────────────── Widgets ─────────────────────────
function buildWidgets() {
  const box = $('#navStats');
  box.textContent = '';
  const list = settings.widgets.filter((w) => WIDGETS[w]);
  box.dataset.n = list.length;
  for (const w of list) {
    const d = el('div', 'widget');
    const b = document.createElement('b'); b.id = 'w-' + w; b.textContent = '—';
    const s = document.createElement('span'); s.textContent = WIDGETS[w].label;
    d.append(b, s);
    box.append(d);
  }
  if (nav) updateWidgets();
}
function updateWidgets() {
  for (const w of settings.widgets) {
    const e = document.getElementById('w-' + w);
    if (e && WIDGETS[w]) e.textContent = WIDGETS[w].get();
  }
}

// ───────────────────────── Interface ─────────────────────────
function refreshChrome() {
  const inNav = state === 'nav';
  $('#searchRow').hidden = inNav;
  $('#banner').hidden = !inNav;
  $('#idleSheet').hidden = state !== 'idle';
  $('#previewSheet').hidden = state !== 'preview';
  $('#navBar').hidden = !inNav;
  $('#speed').hidden = !inNav;
  $('#muteBtn').hidden = !inNav;
  $('#reportBtn').hidden = state === 'preview';
  $('#recenterBtn').hidden = following || !pos || state === 'preview';
  if (!inNav) bannerKey = '';
  renderMute();
  if (state === 'preview') renderPreviewControls();
}

function renderMute() {
  $('#muteBtn').innerHTML = settings.voice
    ? '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4ZM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4ZM17 9.5l5 5M22 9.5l-5 5"/></svg>';
}

function segmented(container, options, current, onPick) {
  container.textContent = '';
  for (const [value, label] of options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-pressed', String(value === current));
    b.addEventListener('click', () => onPick(value));
    container.append(b);
  }
}

function renderPreviewControls() {
  segmented($('#pvProfiles'), Object.entries(PROFILES).map(([k, p]) => [k, p.label]), settings.profile, (v) => {
    settings.profile = v; saveSettings(); renderPreviewControls(); computePreview();
  });
  const motor = settings.profile === 'auto' || settings.profile === 'moto';
  $('#optTolls').hidden = $('#optHighways').hidden = !motor;
  $('#optTolls').setAttribute('aria-pressed', String(settings.avoidTolls));
  $('#optHighways').setAttribute('aria-pressed', String(settings.avoidHighways));
}

function renderShortcuts() {
  const box = $('#shortcuts');
  box.textContent = '';
  const add = (label, cls, fn) => {
    const b = el('button', 'chip ' + cls);
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', fn);
    box.append(b);
  };
  for (const [key, label] of [['home', 'Maison'], ['work', 'Travail']]) {
    if (favs[key]) add(label, 'fav', () => setDestination({ ...favs[key] }));
    else add('+ ' + label, 'ghost', () => openSearch(key));
  }
  for (const r of recents.slice(0, 6)) add(r.name, '', () => setDestination({ ...r }));
}

function renderSettings() {
  segmented($('#setTheme'), [['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']], settings.theme, (v) => {
    settings.theme = v; saveSettings(); applyTheme(); renderSettings();
  });
  const sw = $('#setAccent');
  sw.textContent = '';
  for (const [name, [color]] of Object.entries(ACCENTS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.style.setProperty('--sw', color);
    b.setAttribute('aria-label', name);
    b.setAttribute('aria-pressed', String(name === settings.accent));
    b.addEventListener('click', () => { settings.accent = name; saveSettings(); applyTheme(); renderSettings(); });
    sw.append(b);
  }
  const wb = $('#setWidgets');
  wb.textContent = '';
  for (const [key, def] of Object.entries(WIDGETS)) {
    const b = el('button', 'chip toggle');
    b.type = 'button';
    b.textContent = def.label[0].toUpperCase() + def.label.slice(1);
    b.setAttribute('aria-pressed', String(settings.widgets.includes(key)));
    b.addEventListener('click', () => {
      const on = settings.widgets.includes(key);
      if (!on && settings.widgets.length >= 6) return toast('6 widgets maximum');
      settings.widgets = Object.keys(WIDGETS).filter((k) => (k === key ? !on : settings.widgets.includes(k)));
      saveSettings(); buildWidgets(); renderSettings();
    });
    wb.append(b);
  }
  $('#setVoice').checked = settings.voice;
  $('#setDemo').checked = settings.demo;
  $('#setTolls').checked = settings.avoidTolls;
  $('#setHighways').checked = settings.avoidHighways;
  $('#homeAddr').textContent = favs.home ? favs.home.name : 'Non définie';
  $('#workAddr').textContent = favs.work ? favs.work.name : 'Non défini';
  $('#installHint').hidden = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function bindUI() {
  $('#searchPill').addEventListener('click', () => openSearch('go'));
  $('#searchCancel').addEventListener('click', closeSearch);
  $('#searchInput').addEventListener('input', (e) => {
    const q = e.target.value.trim();
    clearTimeout(searchTimer);
    if (q.length < 2) { if (searchAbort) searchAbort.abort(); renderResults(null); return; }
    searchTimer = setTimeout(() => runSearch(q), 250);
  });

  $('#settingsBtn').addEventListener('click', () => { renderSettings(); $('#settings').hidden = false; });
  $('#settingsClose').addEventListener('click', () => { $('#settings').hidden = true; });
  const bindSwitch = (id, key, after) => $(id).addEventListener('change', (e) => { settings[key] = e.target.checked; saveSettings(); if (after) after(); });
  bindSwitch('#setVoice', 'voice', renderMute);
  bindSwitch('#setDemo', 'demo');
  bindSwitch('#setTolls', 'avoidTolls');
  bindSwitch('#setHighways', 'avoidHighways');
  $('#testVoice').addEventListener('click', () => {
    if (!('speechSynthesis' in window)) return toast('Voix indisponible sur ce navigateur');
    const was = settings.voice; settings.voice = true;
    voice.say('Dans 300 mètres, tournez à droite.', true);
    settings.voice = was;
  });
  $('#editHome').addEventListener('click', () => { $('#settings').hidden = true; openSearch('home'); });
  $('#editWork').addEventListener('click', () => { $('#settings').hidden = true; openSearch('work'); });
  $('#clearRecents').addEventListener('click', () => { recents = []; LS.set('recents', recents); renderShortcuts(); toast('Historique effacé'); });
  $('#clearReports').addEventListener('click', () => { reports = []; LS.set('reports', reports); renderReports(); toast('Signalements supprimés'); });

  $('#pvClose').addEventListener('click', closePreview);
  $('#goBtn').addEventListener('click', startNav);
  $('#optTolls').addEventListener('click', () => { settings.avoidTolls = !settings.avoidTolls; saveSettings(); renderPreviewControls(); computePreview(); });
  $('#optHighways').addEventListener('click', () => { settings.avoidHighways = !settings.avoidHighways; saveSettings(); renderPreviewControls(); computePreview(); });
  const saveFav = (key, msg) => () => { if (!dest) return; favs[key] = { ...dest }; LS.set('favs', favs); renderShortcuts(); toast(msg); };
  $('#saveHome').addEventListener('click', saveFav('home', 'Maison enregistrée'));
  $('#saveWork').addEventListener('click', saveFav('work', 'Travail enregistré'));

  $('#stopBtn').addEventListener('click', stopNav);
  $('#muteBtn').addEventListener('click', () => {
    settings.voice = !settings.voice; saveSettings(); renderMute();
    if (!settings.voice && 'speechSynthesis' in window) speechSynthesis.cancel();
    toast(settings.voice ? 'Voix activée' : 'Voix coupée', 1500);
  });
  $('#recenterBtn').addEventListener('click', () => { following = true; if (state !== 'nav') map.easeTo({ zoom: Math.max(map.getZoom(), 15), duration: 300 }); refreshChrome(); });
  $('#reportBtn').addEventListener('click', () => openReportMenu(null));
  $('#reportCancel').addEventListener('click', () => { $('#reportMenu').hidden = true; });

  // Les hauteurs réelles du haut et du bas pilotent la position des boutons flottants.
  const ro = new ResizeObserver(() => {
    document.documentElement.style.setProperty('--top-h', $('#top').offsetHeight + 'px');
    document.documentElement.style.setProperty('--bottom-h', $('#bottom').offsetHeight + 'px');
  });
  ro.observe($('#top'));
  ro.observe($('#bottom'));
}

bindUI();
buildWidgets();
renderShortcuts();
renderReports();
refreshChrome();
startGeolocation();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* hors ligne non disponible */ });
}
