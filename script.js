(() => {
  'use strict';

  const STORAGE_KEY = 'mytravelmap_static_v1';
  const ROUTE_CACHE_KEY = 'mytravelmap_routes_v1';
  const CACHE_TTL_MS = 25 * 24 * 60 * 60 * 1000;
  const QUICK_CITIES = ['Madrid', 'París', 'Roma', 'Tokio', 'Ciudad de México', 'Buenos Aires'];

  // Opcional (gratis y sin tarjeta en developer.tomtom.com):
  const TOMTOM_KEY = '';

  const ESRI_TILE_URL = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
  const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const ESRI_TOPO_URL = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}';

  const TRANSPORT = {
    car:   { label: 'Carro', color: '#2563eb', weight: 4,   dashed: false, speed: 85,  icon: 'car' },
    plane: { label: 'Avión', color: '#4f46e5', weight: 3,   dashed: true,  speed: 820, icon: 'plane' },
    train: { label: 'Tren',  color: '#0d9488', weight: 4,   dashed: false, speed: 160, icon: 'train-front' },
    boat:  { label: 'Barco', color: '#0284c7', weight: 3.5, dashed: true,  speed: 42,  icon: 'ship' },
  };
  const TRANSPORT_ORDER = ['car', 'plane', 'train', 'boat'];

  const VEHICLE_SVG = {
    plane: (c) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="${c}"><path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg>`,
    car:   (c) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>`,
    train: (c) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect width="16" height="14" x="4" y="3" rx="2"/><path d="M4 11h16"/><path d="M12 3v8"/><path d="m8 19-2 3"/><path d="m18 22-2-3"/><path d="M8 15h.01"/><path d="M16 15h.01"/></svg>`,
    boat:  (c) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/><path d="M12 10v4"/><path d="M12 2v3"/></svg>`,
  };

  // === Utilidades seguras ===
  const $ = (id) => document.getElementById(id);
  const uid = (p = 'id') => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  function refreshIcons() {
    try {
      if (window.lucide && typeof window.lucide.createIcons === 'function') {
        window.lucide.createIcons();
      }
    } catch {}
  }

  function safeSetStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      console.warn('No se pudo guardar en localStorage:', err);
    }
  }

  function safeGetStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function haversine(a, b) {
    const R = 6371000;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  }

  function bearing(a, b) {
    const l1 = toRad(a.lat);
    const l2 = toRad(b.lat);
    const dl = toRad(b.lng - a.lng);
    const y = Math.sin(dl) * Math.cos(l2);
    const x = Math.cos(l1) * Math.sin(l2) - Math.sin(l1) * Math.cos(l2) * Math.cos(dl);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  function generateArc(a, b, mode, steps = 72) {
    const dist = haversine(a, b);
    if (!Number.isFinite(dist) || dist < 50) return [{ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }];

    const lat1 = toRad(a.lat), lng1 = toRad(a.lng);
    const lat2 = toRad(b.lat), lng2 = toRad(b.lng);
    const v1 = [Math.cos(lat1) * Math.cos(lng1), Math.cos(lat1) * Math.sin(lng1), Math.sin(lat1)];
    const v2 = [Math.cos(lat2) * Math.cos(lng2), Math.cos(lat2) * Math.sin(lng2), Math.sin(lat2)];
    const dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
    const omega = Math.acos(dot);
    const sinO = Math.sin(omega);

    const bias = mode === 'boat' ? 0.08 : mode === 'plane' ? 0 : 0.03;
    const pLat = -(b.lng - a.lng), pLng = b.lat - a.lat;
    const pLen = Math.hypot(pLat, pLng) || 1;
    const amp = bias > 0 ? Math.min(4, Math.max(0.05, (dist / 1e6) * bias * 2.5)) : 0;

    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      let lat, lng;
      if (sinO < 1e-6) {
        lat = a.lat + (b.lat - a.lat) * t;
        lng = a.lng + (b.lng - a.lng) * t;
      } else {
        const w1 = Math.sin((1 - t) * omega) / sinO;
        const w2 = Math.sin(t * omega) / sinO;
        const x = w1 * v1[0] + w2 * v2[0];
        const y = w1 * v1[1] + w2 * v2[1];
        const z = w1 * v1[2] + w2 * v2[2];
        lat = toDeg(Math.atan2(z, Math.hypot(x, y)));
        lng = toDeg(Math.atan2(y, x));
      }
      if (amp > 0) {
        const bulge = Math.sin(t * Math.PI) * amp;
        lat = Math.max(-85, Math.min(85, lat + (pLat / pLen) * bulge));
        lng += (pLng / pLen) * bulge;
      }
      pts.push({ lat, lng });
    }
    return pts;
  }

  function formatKm(km) {
    if (!Number.isFinite(km) || km < 0) return '0 km';
    return km < 10
      ? `${km.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`
      : `${Math.round(km).toLocaleString('es-ES')} km`;
  }

  function formatDur(hours) {
    if (!Number.isFinite(hours) || hours <= 0) return '1 min';
    const mins = Math.max(1, Math.round(hours * 60));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} min`;
    return m === 0 ? `${h} h` : `${h} h ${m} min`;
  }

  function formatDate(iso) {
    if (!iso) return '';
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  function formatTime(s) {
    const t = Math.max(0, Math.round(s));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  function toLatLngArray(path) {
    return path.map((p) => [p.lat, p.lng]);
  }

  // === Estado de la aplicación ===
  function createAdventure(title = 'Mi primera aventura') {
    const now = new Date().toISOString();
    return { id: uid('adv'), title, createdAt: now, updatedAt: now, destinations: [] };
  }

  function sanitizeAdventures(raw) {
    if (!Array.isArray(raw)) return null;
    const cleaned = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object' || typeof item.title !== 'string' || !Array.isArray(item.destinations)) continue;
      const validStops = item.destinations
        .filter((d) => d && typeof d.name === 'string' && Number.isFinite(Number(d.lat)) && Number.isFinite(Number(d.lng)))
        .map((d) => ({
          id: typeof d.id === 'string' ? d.id : uid('stop'),
          name: d.name,
          country: typeof d.country === 'string' ? d.country : '',
          lat: Number(d.lat),
          lng: Number(d.lng),
          arrivalDate: typeof d.arrivalDate === 'string' ? d.arrivalDate : '',
          departureDate: typeof d.departureDate === 'string' ? d.departureDate : '',
          transportFromPrev: TRANSPORT[d.transportFromPrev] ? d.transportFromPrev : 'plane',
          notes: typeof d.notes === 'string' ? d.notes : '',
        }));
      cleaned.push({
        id: typeof item.id === 'string' ? item.id : uid('adv'),
        title: item.title.trim() || 'Aventura',
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
        destinations: validStops,
      });
    }
    return cleaned.length > 0 ? cleaned : null;
  }

  function loadState() {
    const saved = safeGetStorage(STORAGE_KEY, null);
    if (saved) {
      const valid = sanitizeAdventures(saved.adventures);
      if (valid) {
        const exists = valid.some((a) => a.id === saved.activeId);
        return { adventures: valid, activeId: exists ? saved.activeId : valid[0].id };
      }
    }
    const first = createAdventure();
    return { adventures: [first], activeId: first.id };
  }

  function saveState() {
    safeSetStorage(STORAGE_KEY, state);
  }

  function loadRouteCache() {
    const raw = safeGetStorage(ROUTE_CACHE_KEY, {});
    const now = Date.now();
    const fresh = {};
    if (raw && typeof raw === 'object') {
      for (const [k, entry] of Object.entries(raw)) {
        if (entry && entry.cachedAt && now - entry.cachedAt < CACHE_TTL_MS && entry.leg && Array.isArray(entry.leg.path)) {
          fresh[k] = entry.leg;
        }
      }
    }
    return fresh;
  }

  function saveRouteCache() {
    const now = Date.now();
    const wrapped = {};
    const entries = Object.entries(routeCache).slice(-100);
    for (const [k, leg] of entries) {
      wrapped[k] = { cachedAt: now, leg };
    }
    safeSetStorage(ROUTE_CACHE_KEY, wrapped);
  }

  let state = loadState();
  let routeCache = loadRouteCache();
  let selectedStopId = null;
  let expandedStopId = null;
  let newTransport = 'plane';
  let legs = [];
  let computeRunId = 0;
  let searchRunId = 0;
  let searchTimer = null;
  let flyTimer = null;
  let cinemaHintTimer = null;
  let deferredInstallPrompt = null;
  let activeTileUrlTemplate = ESRI_TILE_URL;
  let exportCancelled = false;
  let lastExportUrl = null;
  let lastExportFilename = 'mi-aventura.mp4';

  let playback = {
    open: false,
    playing: false,
    cinema: false,
    progress: 0,
    speed: 1,
    followCamera: true,
    segments: [],
    totalSec: 0,
    rafId: null,
    lastTs: null,
    activeIdx: -1,
    markerKey: '',
    styledMode: null,
    vehicleMode: null,
    cam: null,
    zoom: null,
    holdSec: 0,
    dwellDoneIdx: -1,
    flying: false,
  };

  const activeAdv = () => state.adventures.find((a) => a.id === state.activeId) || state.adventures[0];

  function updateActive(fn) {
    const adv = activeAdv();
    fn(adv);
    adv.updatedAt = new Date().toISOString();
    saveState();
  }

  // === Utilidades de teselas (Precarga por tramo y exportación de video) ===
  function lng2tileX(lng, z) {
    return ((lng + 180) / 360) * Math.pow(2, z);
  }

  function lat2tileY(lat, z) {
    const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
    const r = toRad(clamped);
    return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * Math.pow(2, z);
  }

  function formatTileUrl(template, z, x, y) {
    return template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  }

  function targetZoom(distMeters, mode) {
    const km = distMeters / 1000;
    if (mode === 'plane') {
      if (km > 6000) return 3;
      if (km > 2800) return 4;
      if (km > 1200) return 5;
      if (km > 450)  return 6;
      if (km > 150)  return 7;
      return 9;
    }
    if (km > 2500) return 4;
    if (km > 1100) return 5;
    if (km > 500)  return 6;
    if (km > 220)  return 7;
    if (km > 90)   return 8;
    if (km > 40)   return 9;
    if (km > 18)   return 10;
    if (km > 8)    return 11;
    if (km > 3)    return 12;
    return 13;
  }

  function preloadPlaybackTiles(segments) {
    if (!segments.length) return;
    const keys = new Set();
    const urls = [];

    const addTile = (z, tx, ty) => {
      const n = Math.pow(2, z);
      const wx = ((tx % n) + n) % n;
      if (ty < 0 || ty >= n) return;
      const key = `${z}/${wx}/${ty}`;
      if (keys.has(key)) return;
      keys.add(key);
      urls.push(formatTileUrl(activeTileUrlTemplate, z, wx, ty));
    };

    for (const seg of segments) {
      const path = seg.leg.path;
      const z = targetZoom(seg.leg.distanceMeters, seg.leg.transport);
      const step = Math.max(1, Math.floor(path.length / 10));
      for (let i = 0; i < path.length; i += step) {
        const pt = path[i];
        const cx = Math.floor(lng2tileX(pt.lng, z));
        const cy = Math.floor(lat2tileY(pt.lat, z));
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            addTile(z, cx + dx, cy + dy);
          }
        }
      }
      if (urls.length >= 140) break;
    }

    let idx = 0;
    const pump = () => {
      if (!playback.open || idx >= urls.length) return;
      const batchEnd = Math.min(urls.length, idx + 4);
      for (; idx < batchEnd; idx++) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = urls[idx];
      }
      if (idx < urls.length) setTimeout(pump, 90);
    };
    pump();
  }

  // === Inicialización estable de Leaflet ===
  let map = null;
  let editLayerGroup = null;
  let playbackLayers = {
    ghosts: [],
    done: [],
    activeCasing: null,
    activeLine: null,
    vehicle: null,
    markers: [],
  };

  function initMap() {
    const mapEl = $('map');
    if (!mapEl) return;

    if (!window.L) {
      mapEl.innerHTML = `
        <div style="height:100%;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;background:#f1f5f9;color:#334155">
          <div style="max-width:340px;background:#fff;border:1px solid #cbd5e1;border-radius:14px;padding:18px;box-shadow:0 4px 16px rgba(15,23,42,0.08)">
            <strong style="display:block;font-size:15px;color:#0f172a">No se pudo cargar el mapa</strong>
            <p style="font-size:12px;margin:8px 0 0;line-height:1.5;color:#475569">
              Tu red o navegador bloqueó la librería <b>Leaflet</b> desde el CDN. Tus viajes siguen funcionando en el panel lateral.
            </p>
          </div>
        </div>`;
      return;
    }

    map = L.map('map', {
      zoomControl: true,
      zoomSnap: 1,
      zoomDelta: 1,
      minZoom: 2,
      maxZoom: 18,
      fadeAnimation: false,
      worldCopyJump: true,
    }).setView([24, -15], 3);

    const tileOpts = {
      minZoom: 2,
      maxZoom: 18,
      maxNativeZoom: 18,
      keepBuffer: 4,
      updateInterval: 80,
      updateWhenZooming: false,
      updateWhenIdle: false,
      crossOrigin: true,
    };

    const isHttp = location.protocol === 'http:' || location.protocol === 'https:';

    const primaryTiles = L.tileLayer(ESRI_TILE_URL, {
      ...tileOpts,
      attribution: 'Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ',
    });

    let tileErrors = 0;
    let switchedToFallback = false;
    primaryTiles.on('tileerror', () => {
      tileErrors += 1;
      if (switchedToFallback || tileErrors < 4) return;
      switchedToFallback = true;
      const fallbackUrl = isHttp ? OSM_TILE_URL : ESRI_TOPO_URL;
      activeTileUrlTemplate = fallbackUrl;
      L.tileLayer(fallbackUrl, {
        ...tileOpts,
        attribution: isHttp ? '&copy; OpenStreetMap contributors' : 'Tiles &copy; Esri',
      }).addTo(map);
    });

    primaryTiles.addTo(map);
    editLayerGroup = L.layerGroup().addTo(map);

    map.on('click', () => {
      if (playback.open && playback.cinema) {
        setCinemaMode(false);
      }
    });

    // Clic derecho (o toque largo en móvil) para agregar un destino nuevo en el mapa
    map.on('contextmenu', async (e) => {
      if (playback.open) return;
      const { lat, lng } = e.latlng;
      const stop = {
        id: uid('stop'),
        name: `Punto (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
        country: '',
        lat,
        lng,
        arrivalDate: '',
        departureDate: '',
        transportFromPrev: newTransport,
        notes: '',
      };

      updateActive((a) => a.destinations.push(stop));
      selectedStopId = stop.id;
      expandedStopId = stop.id;
      await computeAllLegs();

      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&accept-language=es`
        );
        if (res.ok) {
          const d = await res.json();
          const resolvedName =
            d.name ||
            d.address?.attraction ||
            d.address?.tourism ||
            d.address?.leisure ||
            d.address?.road ||
            d.address?.village ||
            d.address?.town ||
            d.address?.city;
          const resolvedCountry = d.address?.country || '';

          let updated = false;
          updateActive((a) => {
            const target = a.destinations.find((x) => x.id === stop.id);
            if (!target) return;
            if (resolvedName && target.name.startsWith('Punto (')) {
              target.name = resolvedName;
              updated = true;
            }
            if (resolvedCountry && !target.country) {
              target.country = resolvedCountry;
              updated = true;
            }
          });
          if (updated) {
            renderEditMap();
            renderAllPanels();
          }
        }
      } catch {}
    });
  }

  function safeRemoveLayer(layer) {
    if (map && layer && map.hasLayer(layer)) {
      map.removeLayer(layer);
    }
  }

  function clearFlyState() {
    if (flyTimer) {
      clearTimeout(flyTimer);
      flyTimer = null;
    }
    playback.flying = false;
    if (map) map.stop();
  }

  function setHeaderPlayState(isPlayingMode, disabled) {
    const btn = $('playHeaderBtn');
    if (!btn) return;
    btn.disabled = disabled;
    btn.innerHTML = isPlayingMode
      ? `<i data-lucide="x"></i><span>Salir del video</span>`
      : `<i data-lucide="play"></i><span>Reproducir</span>`;
    refreshIcons();
  }

  function setCinemaMode(enabled) {
    playback.cinema = Boolean(enabled);
    const appEl = $('app');
    if (appEl) appEl.classList.toggle('cinema-mode', playback.cinema);

    const hint = $('cinemaHint');
    if (cinemaHintTimer) {
      clearTimeout(cinemaHintTimer);
      cinemaHintTimer = null;
    }
    if (hint) {
      if (playback.cinema) {
        hint.classList.remove('hidden');
        cinemaHintTimer = setTimeout(() => {
          hint.classList.add('hidden');
          cinemaHintTimer = null;
        }, 2600);
      } else {
        hint.classList.add('hidden');
      }
    }
  }

  // === Cálculo de rutas ===
  function legCacheKey(a, b, mode) {
    return `${a.lat.toFixed(4)},${a.lng.toFixed(4)}->${b.lat.toFixed(4)},${b.lng.toFixed(4)}:${mode}`;
  }

  function buildEstimatedLeg(from, to, mode) {
    const raw = haversine(from, to);
    const mult = mode === 'car' ? 1.24 : mode === 'train' ? 1.18 : mode === 'boat' ? 1.12 : 1;
    const dist = Math.round(raw * mult);
    const overhead = mode === 'plane' ? 0.75 : mode === 'boat' ? 0.5 : mode === 'train' ? 0.25 : 0;
    const hours = dist / 1000 / TRANSPORT[mode].speed + overhead;
    return {
      key: legCacheKey(from, to, mode),
      fromName: from.name,
      toName: to.name,
      transport: mode,
      path: generateArc(from, to, mode, raw > 300000 ? 80 : 48),
      distanceMeters: dist,
      durationHours: hours,
      source: 'estimated',
    };
  }

  async function computeAllLegs() {
    const runId = ++computeRunId;
    const stops = activeAdv().destinations;

    if (stops.length < 2) {
      legs = [];
      renderEditMap();
      renderAllPanels();
      return;
    }

    legs = [];
    for (let i = 1; i < stops.length; i++) {
      const from = stops[i - 1];
      const to = stops[i];
      const mode = to.transportFromPrev;
      const key = legCacheKey(from, to, mode);
      legs.push(
        routeCache[key]
          ? { ...routeCache[key], fromName: from.name, toName: to.name, transport: mode }
          : buildEstimatedLeg(from, to, mode)
      );
    }
    renderEditMap();
    renderAllPanels();

    let changed = false;
    await Promise.all(
      stops.slice(1).map(async (to, idx) => {
        const from = stops[idx];
        const mode = to.transportFromPrev;
        if (mode !== 'car') return;
        const key = legCacheKey(from, to, mode);
        if (routeCache[key]?.source === 'osrm') return;

        try {
          const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
          const res = await fetch(url);
          if (!res.ok) return;
          const data = await res.json();
          const r = data.routes?.[0];
          if (!r || !Array.isArray(r.geometry?.coordinates) || r.geometry.coordinates.length < 2) return;

          const coords = r.geometry.coordinates;
          const step = coords.length > 260 ? Math.ceil(coords.length / 260) : 1;
          const path = [];
          for (let k = 0; k < coords.length; k += step) {
            path.push({ lat: coords[k][1], lng: coords[k][0] });
          }
          const last = coords[coords.length - 1];
          const tail = path[path.length - 1];
          if (!tail || tail.lat !== last[1] || tail.lng !== last[0]) {
            path.push({ lat: last[1], lng: last[0] });
          }

          routeCache[key] = {
            key,
            fromName: from.name,
            toName: to.name,
            transport: mode,
            path,
            distanceMeters: r.distance,
            durationHours: r.duration / 3600,
            source: 'osrm',
          };

          if (runId === computeRunId && legs[idx]) {
            legs[idx] = routeCache[key];
            changed = true;
          }
        } catch {}
      })
    );

    if (changed && runId === computeRunId) {
      saveRouteCache();
      if (!playback.open) renderEditMap();
      renderAllPanels();
    }
  }

  // === Estadísticas ===
  function computeStats() {
    const stops = activeAdv().destinations;
    const byTransport = {};
    TRANSPORT_ORDER.forEach((m) => (byTransport[m] = { km: 0, legs: 0, pct: 0 }));

    let totalMeters = 0;
    let totalHours = 0;
    let longest = null;

    for (const l of legs) {
      totalMeters += l.distanceMeters;
      totalHours += l.durationHours;
      byTransport[l.transport].km += l.distanceMeters / 1000;
      byTransport[l.transport].legs += 1;
      if (!longest || l.distanceMeters > longest.distanceMeters) longest = l;
    }

    const totalKm = totalMeters / 1000;
    TRANSPORT_ORDER.forEach((m) => {
      byTransport[m].pct = totalKm > 0 ? (byTransport[m].km / totalKm) * 100 : 0;
    });

    const countries = [...new Set(stops.map((s) => (s.country || '').trim()).filter(Boolean))];
    const dates = stops.flatMap((s) => [s.arrivalDate, s.departureDate]).filter(Boolean).sort();
    let days = null;
    if (dates.length >= 2) {
      const a = Date.parse(`${dates[0]}T00:00:00Z`);
      const b = Date.parse(`${dates[dates.length - 1]}T00:00:00Z`);
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        days = Math.max(1, Math.round((b - a) / 86400000) + 1);
      }
    }

    return { totalKm, totalHours, stopCount: stops.length, legCount: legs.length, countries, days, dates, byTransport, longest };
  }

  // === Mapa en modo edición ===
  function renderEditMap() {
    const stops = activeAdv().destinations;
    const emptyHint = $('emptyMapHint');
    const floating = $('mapFloatingControls');
    const legendEl = $('mapLegend');

    if (emptyHint) emptyHint.classList.toggle('hidden', stops.length > 0 || playback.open || !map);
    if (floating) floating.classList.toggle('hidden', stops.length === 0 || playback.open || !map);
    if (!playback.open) setHeaderPlayState(false, stops.length < 2 || !map);

    if (!map || !editLayerGroup || playback.open) return;

    editLayerGroup.clearLayers();

    for (const l of legs) {
      if (l.path.length < 2) continue;
      const cfg = TRANSPORT[l.transport];
      const latlngs = toLatLngArray(l.path);
      L.polyline(latlngs, { color: '#ffffff', weight: cfg.weight + 4, opacity: 0.85 }).addTo(editLayerGroup);
      L.polyline(latlngs, {
        color: cfg.color,
        weight: cfg.weight,
        opacity: 0.92,
        dashArray: cfg.dashed ? (l.transport === 'plane' ? '7, 9' : '5, 8') : null,
      }).addTo(editLayerGroup);
    }

    stops.forEach((s, idx) => {
      const bg =
        idx === 0
          ? '#0f172a'
          : idx === stops.length - 1 && stops.length > 1
            ? '#1d4ed8'
            : TRANSPORT[s.transportFromPrev].color;

      const icon = L.divIcon({
        className: '',
        html: `<div class="stop-pin ${selectedStopId === s.id ? 'highlight' : ''}" style="background:${bg}">${idx + 1}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const marker = L.marker([s.lat, s.lng], { icon }).addTo(editLayerGroup);
      marker.bindPopup(`
        <div style="font-family:var(--font-sans);min-width:160px">
          <div style="font-size:11px;color:#64748b">Parada ${idx + 1}${s.country ? ` · ${esc(s.country)}` : ''}</div>
          <div style="font-size:14px;font-weight:700;margin-top:2px">${esc(s.name)}</div>
          ${s.arrivalDate ? `<div style="font-size:11px;font-family:var(--font-mono);margin-top:4px">${formatDate(s.arrivalDate)}</div>` : ''}
          ${s.notes ? `<div style="font-size:12px;color:#475569;margin-top:6px">${esc(s.notes)}</div>` : ''}
        </div>
      `);
      marker.on('click', () => {
        selectedStopId = s.id;
      });
    });

    if (legendEl) {
      if (stops.length >= 2) {
        const stats = computeStats();
        const used = TRANSPORT_ORDER.filter((m) => stats.byTransport[m].legs > 0);
        legendEl.innerHTML = `
          <span><strong class="mono">${formatKm(stats.totalKm)}</strong> · ${stops.length} paradas${stats.countries.length ? ` · ${stats.countries.length} ${stats.countries.length === 1 ? 'país' : 'países'}` : ''}</span>
          ${used.map((m) => `<span class="legend-item"><span class="legend-swatch" style="background:${TRANSPORT[m].color}"></span>${TRANSPORT[m].label}</span>`).join('')}
        `;
        legendEl.classList.remove('hidden');
      } else {
        legendEl.classList.add('hidden');
      }
    }
  }

  function fitAllStops() {
    if (!map) return;
    const stops = activeAdv().destinations;
    if (stops.length === 0) return;
    if (stops.length === 1) {
      map.setView([stops[0].lat, stops[0].lng], 9, { animate: false });
      return;
    }
    const bounds = L.latLngBounds(stops.map((s) => [s.lat, s.lng]));
    map.fitBounds(bounds, { padding: [64, 64], maxZoom: 11, animate: false });
  }

  // === Reproducción de video animado con zoom dinámico por distancia ===
  function buildTimeline() {
    const rawDurs = legs.map((l) =>
      Math.min(5.6, Math.max(2.8, 2.2 + Math.log10(Math.max(10, l.distanceMeters / 1000)) * 0.85))
    );
    const totalSec = rawDurs.reduce((a, b) => a + b, 0);
    let elapsed = 0;
    let distBefore = 0;

    const segments = legs.map((leg, idx) => {
      const startT = elapsed / totalSec;
      elapsed += rawDurs[idx];
      const endT = elapsed / totalSec;
      const cum = [0];
      let sum = 0;
      for (let i = 1; i < leg.path.length; i++) {
        sum += haversine(leg.path[i - 1], leg.path[i]);
        cum.push(sum);
      }
      const seg = { legIndex: idx, leg, startT, endT, cum, distBeforeKm: distBefore };
      distBefore += leg.distanceMeters / 1000;
      return seg;
    });

    return { segments, totalSec };
  }

  function samplePath(path, cum, t) {
    if (path.length === 0) return { partial: [], pos: { lat: 0, lng: 0 }, deg: 0 };
    if (path.length === 1 || t <= 0) {
      return { partial: [path[0]], pos: path[0], deg: path[1] ? bearing(path[0], path[1]) : 0 };
    }
    const total = cum[cum.length - 1];
    if (t >= 1 || total <= 0) {
      const last = path[path.length - 1];
      const prev = path[path.length - 2] || last;
      return { partial: path, pos: last, deg: bearing(prev, last) };
    }

    const target = t * total;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= target) lo = mid;
      else hi = mid;
    }

    const segLen = cum[hi] - cum[lo];
    const lt = segLen > 0 ? (target - cum[lo]) / segLen : 0;
    const p1 = path[lo];
    const p2 = path[hi];
    const pos = {
      lat: p1.lat + (p2.lat - p1.lat) * lt,
      lng: p1.lng + (p2.lng - p1.lng) * lt,
    };

    const partial = path.slice(0, lo + 1);
    partial.push(pos);
    return { partial, pos, deg: bearing(p1, path[Math.min(path.length - 1, hi + 1)]) };
  }

  function getLegZoom(seg, speed = 1) {
    if (!seg) return 6;
    const z = targetZoom(seg.leg.distanceMeters, seg.leg.transport);
    return speed >= 4 ? Math.min(z, 11) : z;
  }

  function cleanupPlaybackLayers() {
    if (!map) return;
    playbackLayers.ghosts.forEach(safeRemoveLayer);
    playbackLayers.done.forEach(safeRemoveLayer);
    safeRemoveLayer(playbackLayers.activeCasing);
    safeRemoveLayer(playbackLayers.activeLine);
    safeRemoveLayer(playbackLayers.vehicle);
    playbackLayers.markers.forEach(safeRemoveLayer);
    playbackLayers = {
      ghosts: [],
      done: [],
      activeCasing: null,
      activeLine: null,
      vehicle: null,
      markers: [],
    };
  }

  function resetPlaybackToStart() {
    clearFlyState();
    const firstSeg = playback.segments[0];
    const p0 = firstSeg?.leg.path[0];
    const initialZoom = getLegZoom(firstSeg, playback.speed);
    playback.progress = 0;
    playback.playing = true;
    playback.lastTs = null;
    playback.activeIdx = -1;
    playback.markerKey = '';
    playback.cam = p0 ? { lat: p0.lat, lng: p0.lng } : null;
    playback.zoom = initialZoom;
    playback.holdSec = 0;
    playback.dwellDoneIdx = -1;
    if (p0 && map) {
      map.setView([p0.lat, p0.lng], initialZoom, { animate: false });
    }
    $('finaleCard').classList.add('hidden');
    updatePlaybackFrame(0);
    updatePlayIcon();
    startRaf();
  }

  function openPlayback(startInCinema = false) {
    if (!map || legs.length === 0) return;
    const cinemaOn = startInCinema === true;

    clearFlyState();
    editLayerGroup.clearLayers();
    cleanupPlaybackLayers();

    const { segments, totalSec } = buildTimeline();
    const initialZoom = getLegZoom(segments[0], playback.speed);

    playback = {
      ...playback,
      open: true,
      playing: true,
      cinema: cinemaOn,
      progress: 0,
      followCamera: true,
      segments,
      totalSec,
      lastTs: null,
      activeIdx: -1,
      markerKey: '',
      styledMode: null,
      vehicleMode: null,
      cam: null,
      zoom: initialZoom,
      holdSec: 0,
      dwellDoneIdx: -1,
      flying: false,
    };

    $('app').classList.add('playback-mode');
    setCinemaMode(cinemaOn);
    $('emptyMapHint').classList.add('hidden');
    $('mapFloatingControls').classList.add('hidden');
    $('mapLegend').classList.add('hidden');
    $('playbackCaption').classList.remove('hidden');
    $('playbackTopActions').classList.remove('hidden');
    $('playbackBar').classList.remove('hidden');
    $('finaleCard').classList.add('hidden');
    setHeaderPlayState(true, false);

    const camBtn = $('toggleCameraBtn');
    camBtn.classList.add('active');
    camBtn.innerHTML = `<i data-lucide="video"></i><span>Seguir cámara</span>`;
    const mBtn = $('mobileCamBtn');
    if (mBtn) mBtn.innerHTML = `<i data-lucide="video"></i>`;
    refreshIcons();

    $('scrubberTicks').innerHTML = segments
      .map((s) => `<span class="scrubber-tick" style="left:${s.startT * 100}%"></span>`)
      .join('');
    $('timeTotal').textContent = formatTime(totalSec);

    playbackLayers.ghosts = segments.map((s) =>
      L.polyline(toLatLngArray(s.leg.path), { color: '#94a3b8', weight: 2, opacity: 0.3 }).addTo(map)
    );

    playbackLayers.done = segments.map((s) => {
      const cfg = TRANSPORT[s.leg.transport];
      const latlngs = toLatLngArray(s.leg.path);
      return L.layerGroup([
        L.polyline(latlngs, { color: '#ffffff', weight: cfg.weight + 4, opacity: 0.9 }),
        L.polyline(latlngs, {
          color: cfg.color,
          weight: cfg.weight,
          opacity: 0.92,
          dashArray: cfg.dashed ? (s.leg.transport === 'plane' ? '7, 9' : '5, 8') : null,
        }),
      ]);
    });

    playbackLayers.activeCasing = L.polyline([], { color: '#ffffff', weight: 9, opacity: 0.95 }).addTo(map);
    const m0 = segments[0].leg.transport;
    playbackLayers.activeLine = L.polyline([], {
      color: TRANSPORT[m0].color,
      weight: TRANSPORT[m0].weight + 1.5,
      opacity: 1,
      dashArray: TRANSPORT[m0].dashed ? (m0 === 'plane' ? '7, 9' : '5, 8') : null,
    }).addTo(map);
    playback.styledMode = m0;

    const p0 = segments[0].leg.path[0];
    playbackLayers.vehicle = L.marker([p0.lat, p0.lng], {
      icon: L.divIcon({
        className: '',
        html: `<div class="vehicle-marker" style="border-color:${TRANSPORT[m0].color}">${VEHICLE_SVG[m0](TRANSPORT[m0].color)}</div>`,
        iconSize: [42, 42],
        iconAnchor: [21, 21],
      }),
      zIndexOffset: 1000,
    }).addTo(map);
    playback.vehicleMode = m0;

    map.invalidateSize({ animate: false });
    map.setView([p0.lat, p0.lng], initialZoom, { animate: false });
    playback.cam = { lat: p0.lat, lng: p0.lng };
    updatePlaybackFrame(0);
    preloadPlaybackTiles(segments);

    setTimeout(() => {
      if (map && playback.open) map.invalidateSize({ animate: false });
    }, 120);

    updatePlayIcon();
    startRaf();
  }

  function closePlayback() {
    if (playback.rafId) {
      cancelAnimationFrame(playback.rafId);
      playback.rafId = null;
    }
    clearFlyState();
    setCinemaMode(false);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    playback.open = false;
    playback.playing = false;
    playback.markerKey = '';
    playback.activeIdx = -1;
    playback.cam = null;
    playback.zoom = null;
    playback.holdSec = 0;
    playback.dwellDoneIdx = -1;
    cleanupPlaybackLayers();

    $('app').classList.remove('playback-mode');
    $('playbackCaption').classList.add('hidden');
    $('playbackTopActions').classList.add('hidden');
    $('playbackBar').classList.add('hidden');
    $('finaleCard').classList.add('hidden');

    if (map) {
      map.invalidateSize({ animate: false });
      setTimeout(() => {
        if (map && !playback.open) map.invalidateSize({ animate: false });
      }, 120);
    }
    renderEditMap();
  }

  function renderPlaybackMarkers(visibleCount, arrivalIdx) {
    if (!map) return;
    playbackLayers.markers.forEach(safeRemoveLayer);
    playbackLayers.markers = [];

    const stops = activeAdv().destinations;
    for (let i = 0; i < Math.min(visibleCount, stops.length); i++) {
      const s = stops[i];
      const isStart = i === 0;
      const isEnd = i === stops.length - 1 && stops.length > 1;
      const bg = isStart ? '#0f172a' : isEnd ? '#1d4ed8' : TRANSPORT[s.transportFromPrev].color;
      const isHL = i === arrivalIdx;

      const labelHtml = isHL
        ? `<div class="arrival-label"><div class="arrival-bubble"><small>${isStart ? 'Inicio del viaje' : `Destino ${i + 1}`}</small><strong>${esc(s.name)}${s.country ? ` · ${esc(s.country)}` : ''}</strong></div></div>`
        : `<div class="arrival-label"><div class="visited-tag">${esc(s.name)}</div></div>`;

      const marker = L.marker([s.lat, s.lng], {
        icon: L.divIcon({
          className: '',
          html: `<div class="stop-marker-wrap">${labelHtml}<div class="stop-pin ${isHL ? 'highlight' : ''}" style="background:${bg}">${i + 1}</div></div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
        zIndexOffset: isHL ? 900 : 500 + i,
      }).addTo(map);
      playbackLayers.markers.push(marker);
    }
  }

  function updatePlaybackFrame(p) {
    const segs = playback.segments;
    if (!map || !segs.length) return;

    const clamped = Math.max(0, Math.min(1, p));
    const active = segs.find((s) => clamped >= s.startT && clamped <= s.endT) || segs[segs.length - 1];
    const span = active.endT - active.startT;
    const rawLt = span > 0 ? Math.max(0, Math.min(1, (clamped - active.startT) / span)) : 1;
    const lt = easeInOut(rawLt);
    const sample = samplePath(active.leg.path, active.cum, lt);
    const mode = active.leg.transport;
    const cfg = TRANSPORT[mode];

    const legChanged = playback.activeIdx !== active.legIndex;
    if (legChanged) {
      segs.forEach((_, i) => {
        if (i < active.legIndex) {
          safeRemoveLayer(playbackLayers.ghosts[i]);
          if (!map.hasLayer(playbackLayers.done[i])) playbackLayers.done[i].addTo(map);
        } else if (i === active.legIndex) {
          safeRemoveLayer(playbackLayers.ghosts[i]);
          safeRemoveLayer(playbackLayers.done[i]);
        } else {
          safeRemoveLayer(playbackLayers.done[i]);
          if (!map.hasLayer(playbackLayers.ghosts[i])) playbackLayers.ghosts[i].addTo(map);
        }
      });
      playback.activeIdx = active.legIndex;

      // Zoom in automático en tramos cortos y zoom out en tramos largos
      if (active.legIndex > 0 && playback.followCamera && playback.playing) {
        const ideal = getLegZoom(active, playback.speed);
        if (playback.zoom !== null && Math.abs(ideal - playback.zoom) >= 1) {
          playback.zoom = ideal;
          playback.flying = true;
          const flyDur = playback.speed >= 3 ? 0.4 : 0.78;
          playback.holdSec = flyDur + 0.06;
          playback.cam = { lat: sample.pos.lat, lng: sample.pos.lng };
          map.flyTo([sample.pos.lat, sample.pos.lng], ideal, { duration: flyDur, easeLinearity: 0.35 });
          if (flyTimer) clearTimeout(flyTimer);
          flyTimer = setTimeout(() => {
            playback.flying = false;
            flyTimer = null;
          }, (flyDur + 0.04) * 1000);
        }
      }
    }

    if (playback.styledMode !== mode) {
      playbackLayers.activeLine.setStyle({
        color: cfg.color,
        weight: cfg.weight + 1.5,
        dashArray: cfg.dashed ? (mode === 'plane' ? '7, 9' : '5, 8') : null,
      });
      playbackLayers.activeCasing.setStyle({ weight: cfg.weight + 5 });
      playback.styledMode = mode;
    }

    playbackLayers.activeCasing.setLatLngs(toLatLngArray(sample.partial));
    playbackLayers.activeLine.setLatLngs(toLatLngArray(sample.partial));
    playbackLayers.vehicle.setLatLng([sample.pos.lat, sample.pos.lng]);

    const vehicleEl = playbackLayers.vehicle.getElement();
    if (playback.vehicleMode !== mode || !vehicleEl) {
      playbackLayers.vehicle.setIcon(
        L.divIcon({
          className: '',
          html: `<div class="vehicle-marker" style="border-color:${cfg.color}">${VEHICLE_SVG[mode](cfg.color)}</div>`,
          iconSize: [42, 42],
          iconAnchor: [21, 21],
        })
      );
      playback.vehicleMode = mode;
    }
    const innerMarker = playbackLayers.vehicle.getElement()?.querySelector('.vehicle-marker');
    if (innerMarker) {
      innerMarker.style.transform = `rotate(${mode === 'plane' ? sample.deg : 0}deg)`;
    }

    const stops = activeAdv().destinations;
    const arrived = rawLt >= 0.9 || clamped >= 1;
    const justLeftStart = active.legIndex === 0 && rawLt <= 0.12;
    const arrivalIdx = arrived ? active.legIndex + 1 : justLeftStart ? 0 : -1;
    const visibleCount = clamped >= 1 ? stops.length : active.legIndex + (arrived ? 2 : 1);
    const markerKey = `${visibleCount}:${arrivalIdx}`;
    if (playback.markerKey !== markerKey) {
      playback.markerKey = markerKey;
      renderPlaybackMarkers(visibleCount, arrivalIdx);
    }

    if (
      arrived &&
      playback.playing &&
      active.legIndex < segs.length - 1 &&
      playback.dwellDoneIdx !== active.legIndex
    ) {
      playback.dwellDoneIdx = active.legIndex;
      playback.holdSec = Math.max(playback.holdSec, 0.65 / Math.min(2.5, playback.speed));
    }

    if (playback.followCamera && !playback.flying) {
      const followRate = playback.speed >= 3 ? 0.35 : 0.25;
      if (!playback.cam) {
        playback.cam = { lat: sample.pos.lat, lng: sample.pos.lng };
      } else {
        playback.cam = {
          lat: playback.cam.lat + (sample.pos.lat - playback.cam.lat) * followRate,
          lng: playback.cam.lng + (sample.pos.lng - playback.cam.lng) * followRate,
        };
      }
      const curCenter = map.getCenter();
      if (
        Math.abs(curCenter.lat - playback.cam.lat) > 0.0001 ||
        Math.abs(curCenter.lng - playback.cam.lng) > 0.0001
      ) {
        map.panTo([playback.cam.lat, playback.cam.lng], { animate: false });
      }
    }

    const legKm = active.leg.distanceMeters / 1000;
    const traveled = active.distBeforeKm + legKm * lt;
    const fromStop = stops[active.legIndex];
    const toStop = stops[active.legIndex + 1];
    const focusStop = arrived ? toStop : fromStop;

    $('playbackCaption').innerHTML = `
      <div class="cap-top">
        <span>${arrived ? `Llegada a ${esc(toStop.name)}` : esc(activeAdv().title)}</span>
        <span class="cap-km">${formatKm(traveled)}</span>
      </div>
      <div class="cap-route">${esc(fromStop.name)} → ${esc(toStop.name)}</div>
      <div class="cap-meta">${cfg.label} · ${formatKm(legKm)} · ${formatDur(active.leg.durationHours)}${focusStop.arrivalDate ? ` · ${formatDate(focusStop.arrivalDate)}` : ''}</div>
      ${focusStop.notes ? `<div class="cap-note">${esc(focusStop.notes)}</div>` : ''}
    `;

    $('videoScrubber').value = clamped;
    $('timeElapsed').textContent = formatTime(clamped * playback.totalSec);
    $('legCounter').textContent = `Tramo ${active.legIndex + 1} / ${segs.length}`;
  }

  function showFinaleCard() {
    setCinemaMode(false);
    const stats = computeStats();
    const used = TRANSPORT_ORDER.filter((m) => stats.byTransport[m].legs > 0);
    const el = $('finaleCard');
    el.innerHTML = `
      <div style="font-size:11px;color:#7dd3fc;font-weight:600">Resumen de la aventura</div>
      <h3 style="margin:4px 0 0;font-size:19px">${esc(activeAdv().title)}</h3>
      <div class="finale-kpis">
        <div><strong>${Math.round(stats.totalKm).toLocaleString('es-ES')}</strong><span>km totales</span></div>
        <div><strong>${stats.stopCount}</strong><span>destinos</span></div>
        <div><strong>${stats.countries.length || '—'}</strong><span>${stats.countries.length === 1 ? 'país' : 'países'}</span></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:14px;font-size:12px">
        ${used.map((m) => `<div style="display:flex;justify-content:space-between"><span>${TRANSPORT[m].label}</span><span class="mono" style="color:#cbd5e1">${formatKm(stats.byTransport[m].km)} · ${Math.round(stats.byTransport[m].pct)}%</span></div>`).join('')}
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button id="finaleDownloadBtn" class="btn-primary full-width" type="button"><i data-lucide="download"></i>Descargar video</button>
        <div style="display:flex;gap:8px">
          <button id="replayBtn" class="btn-outline" style="flex:1;background:rgba(255,255,255,0.12);border-color:rgba(255,255,255,0.2);color:#fff" type="button">Ver de nuevo</button>
          <button id="exitFinaleBtn" class="btn-outline" style="flex:1;background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.2);color:#fff" type="button">Volver</button>
        </div>
      </div>
    `;
    el.classList.remove('hidden');

    $('finaleDownloadBtn').onclick = exportTripVideo;
    $('replayBtn').onclick = resetPlaybackToStart;
    $('exitFinaleBtn').onclick = closePlayback;
    refreshIcons();
  }

  function startRaf() {
    if (playback.rafId) cancelAnimationFrame(playback.rafId);
    const tick = (now) => {
      if (!playback.open || !playback.playing) return;
      if (playback.lastTs === null) playback.lastTs = now;
      const dt = Math.min(0.08, (now - playback.lastTs) / 1000);
      playback.lastTs = now;

      if (playback.holdSec > 0) {
        playback.holdSec = Math.max(0, playback.holdSec - dt);
        playback.rafId = requestAnimationFrame(tick);
        return;
      }

      playback.progress += (dt * playback.speed) / playback.totalSec;
      if (playback.progress >= 1) {
        playback.progress = 1;
        playback.playing = false;
        updatePlaybackFrame(1);
        updatePlayIcon();
        showFinaleCard();
        return;
      }
      updatePlaybackFrame(playback.progress);
      playback.rafId = requestAnimationFrame(tick);
    };
    playback.rafId = requestAnimationFrame(tick);
  }

  function updatePlayIcon() {
    const btn = $('playPauseBtn');
    if (!btn) return;
    const name = playback.playing ? 'pause' : playback.progress >= 1 ? 'rotate-ccw' : 'play';
    btn.innerHTML = `<i data-lucide="${name}"></i>`;
    refreshIcons();
  }

  // === Pantalla de carga y exportación real del video (Vertical móvil / Horizontal PC + Zoom dinámico) ===
  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCanvasVehicle(ctx, x, y, deg, mode, color) {
    ctx.save();
    ctx.translate(x, y);

    ctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = color;
    ctx.stroke();

    if (mode === 'plane') {
      ctx.rotate(toRad(deg));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(3, -3);
      ctx.lineTo(12, 3);
      ctx.lineTo(12, 6);
      ctx.lineTo(3, 3);
      ctx.lineTo(2, 9);
      ctx.lineTo(6, 12);
      ctx.lineTo(6, 14);
      ctx.lineTo(0, 12);
      ctx.lineTo(-6, 14);
      ctx.lineTo(-6, 12);
      ctx.lineTo(-2, 9);
      ctx.lineTo(-3, 3);
      ctx.lineTo(-12, 6);
      ctx.lineTo(-12, 3);
      ctx.lineTo(-3, -3);
      ctx.closePath();
      ctx.fill();
    } else if (mode === 'car') {
      ctx.fillStyle = color;
      roundRectPath(ctx, -10, -4, 20, 8, 3);
      ctx.fill();
      roundRectPath(ctx, -6, -9, 12, 6, 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-6, 5, 2.5, 0, Math.PI * 2);
      ctx.arc(6, 5, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (mode === 'train') {
      ctx.fillStyle = color;
      roundRectPath(ctx, -8, -10, 16, 18, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, -5, -7, 10, 5, 1.5);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-4, 4, 1.6, 0, Math.PI * 2);
      ctx.arc(4, 4, 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-11, 2);
      ctx.lineTo(11, 2);
      ctx.lineTo(8, 9);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-6, -5, 12, 6);
      ctx.fillRect(-2, -10, 4, 5);
    }

    ctx.restore();
  }

  function setExportUiState(mode, title, status, pct = 0) {
    const overlay = $('exportOverlay');
    const iconWrap = $('exportIconWrap');
    const titleEl = $('exportTitle');
    const statusEl = $('exportStatus');
    const barTrack = $('exportBarTrack');
    const barFill = $('exportBarFill');
    const metaEl = $('exportMeta');
    const pctEl = $('exportPct');
    const doneActions = $('exportDoneActions');
    const manualBtn = $('manualDownloadBtn');

    if (!overlay) return;
    overlay.classList.remove('hidden');

    if (titleEl) titleEl.textContent = title;
    if (statusEl) statusEl.textContent = status;

    if (mode === 'loading') {
      iconWrap.className = 'export-icon-wrap';
      iconWrap.innerHTML = `<div class="export-spinner"></div>`;
      barTrack.classList.remove('hidden');
      metaEl.classList.remove('hidden');
      doneActions.classList.add('hidden');
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      barFill.style.width = `${clamped}%`;
      pctEl.textContent = `${clamped}%`;
    } else if (mode === 'done') {
      iconWrap.className = 'export-icon-wrap done';
      iconWrap.innerHTML = `<i data-lucide="check"></i>`;
      barTrack.classList.add('hidden');
      metaEl.classList.add('hidden');
      doneActions.classList.remove('hidden');
      if (manualBtn) manualBtn.classList.remove('hidden');
      refreshIcons();
    } else if (mode === 'error') {
      iconWrap.className = 'export-icon-wrap error';
      iconWrap.innerHTML = `<i data-lucide="x"></i>`;
      barTrack.classList.add('hidden');
      metaEl.classList.add('hidden');
      doneActions.classList.remove('hidden');
      if (manualBtn) manualBtn.classList.add('hidden');
      refreshIcons();
    }
  }

  function triggerExportDownload() {
    if (!lastExportUrl) return;
    const a = document.createElement('a');
    a.href = lastExportUrl;
    a.download = lastExportFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function exportTripVideo() {
    if (!playback.segments.length) return;

    if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) {
      setExportUiState(
        'error',
        'Exportación no compatible',
        'Este navegador no permite generar el archivo directo. Puedes usar el botón «Solo mapa» y grabar tu pantalla.'
      );
      return;
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    });

    if (!mimeType) {
      setExportUiState(
        'error',
        'Formato no compatible',
        'Tu navegador no soporta grabación de video en Canvas. Usa «Solo mapa» para grabar pantalla.'
      );
      return;
    }

    if (lastExportUrl) {
      URL.revokeObjectURL(lastExportUrl);
      lastExportUrl = null;
    }

    playback.playing = false;
    updatePlayIcon();
    exportCancelled = false;

    // Vertical en celular (720x1280) / Horizontal en PC (1280x720)
    const isPortrait = window.innerHeight > window.innerWidth || window.innerWidth < 768;
    const W = isPortrait ? 720 : 1280;
    const H = isPortrait ? 1280 : 720;
    const formatLabel = isPortrait ? 'vertical (720×1280)' : 'horizontal (1280×720)';

    setExportUiState('loading', 'Creando tu video...', `Preparando formato ${formatLabel}...`, 2);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const segs = playback.segments;
    const stops = activeAdv().destinations;
    const exportSpeed = Math.max(1, playback.speed);

    // 1) Precargar teselas por tramo en su zoom correspondiente + zoom padre de respaldo
    const tileCache = new Map();
    const neededTiles = [];
    const seenTiles = new Set();

    const registerTile = (z, tx, ty) => {
      if (z < 2 || z > 18) return;
      const n = Math.pow(2, z);
      const wx = ((tx % n) + n) % n;
      if (ty < 0 || ty >= n) return;
      const key = `${z}/${wx}/${ty}`;
      if (seenTiles.has(key)) return;
      seenTiles.add(key);
      neededTiles.push({ key, url: formatTileUrl(activeTileUrlTemplate, z, wx, ty) });
    };

    const halfTilesX = Math.ceil(W / 512) + 1;
    const halfTilesY = Math.ceil(H / 512) + 1;

    for (let sIdx = 0; sIdx < segs.length; sIdx++) {
      const seg = segs[sIdx];
      const z = getLegZoom(seg, 1);
      const step = Math.max(1, Math.floor(seg.leg.path.length / 16));
      for (let i = 0; i < seg.leg.path.length; i += step) {
        const pt = seg.leg.path[i];
        const cx = Math.floor(lng2tileX(pt.lng, z));
        const cy = Math.floor(lat2tileY(pt.lat, z));
        for (let dx = -halfTilesX; dx <= halfTilesX; dx++) {
          for (let dy = -halfTilesY; dy <= halfTilesY; dy++) {
            registerTile(z, cx + dx, cy + dy);
          }
        }
        // Tesela padre (z - 1) para transiciones fluidas
        if (z > 3) {
          registerTile(z - 1, Math.floor(cx / 2), Math.floor(cy / 2));
        }
      }
    }

    const maxTiles = neededTiles.slice(0, 240);
    let loadedCount = 0;
    const loadOneTile = (item) =>
      new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const timer = setTimeout(() => {
          loadedCount++;
          resolve();
        }, 4500);
        img.onload = () => {
          clearTimeout(timer);
          tileCache.set(item.key, img);
          loadedCount++;
          resolve();
        };
        img.onerror = () => {
          clearTimeout(timer);
          loadedCount++;
          resolve();
        };
        img.src = item.url;
      });

    for (let i = 0; i < maxTiles.length; i += 8) {
      if (exportCancelled) {
        $('exportOverlay').classList.add('hidden');
        return;
      }
      await Promise.all(maxTiles.slice(i, i + 8).map(loadOneTile));
      setExportUiState(
        'loading',
        'Creando tu video...',
        `Cargando mapa ${formatLabel} (${loadedCount}/${maxTiles.length})...`,
        2 + (loadedCount / Math.max(1, maxTiles.length)) * 28
      );
    }

    if (exportCancelled) {
      $('exportOverlay').classList.add('hidden');
      return;
    }

    // 2) Iniciar MediaRecorder
    const stream = canvas.captureStream(30);
    const chunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4500000 });
    } catch {
      recorder = new MediaRecorder(stream, { mimeType });
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const recordingDone = new Promise((resolve) => {
      recorder.onstop = () => resolve();
    });

    const projectPt = (lat, lng, centerX, centerY, z) => ({
      x: W / 2 + (lng2tileX(lng, z) - centerX) * 256,
      y: H / 2 + (lat2tileY(lat, z) - centerY) * 256,
    });

    const drawStrokePath = (pts, centerX, centerY, z, mode, isGhost = false) => {
      if (pts.length < 2) return;
      const cfg = TRANSPORT[mode];

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const p = projectPt(pt.lat, pt.lng, centerX, centerY, z);
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });

      if (isGhost) {
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.3)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
        return;
      }

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = cfg.weight + 5;
      ctx.stroke();

      ctx.setLineDash(cfg.dashed ? (mode === 'plane' ? [12, 14] : [8, 12]) : []);
      ctx.strokeStyle = cfg.color;
      ctx.lineWidth = cfg.weight + 1;
      ctx.stroke();
      ctx.restore();
    };

    let exportZoom = getLegZoom(segs[0], 1);
    let exportCamLat = segs[0].leg.path[0].lat;
    let exportCamLng = segs[0].leg.path[0].lng;

    const renderCanvasFrame = (p, dt = 0.033) => {
      const clamped = Math.max(0, Math.min(1, p));
      const active = segs.find((s) => clamped >= s.startT && clamped <= s.endT) || segs[segs.length - 1];
      const span = active.endT - active.startT;
      const rawLt = span > 0 ? Math.max(0, Math.min(1, (clamped - active.startT) / span)) : 1;
      const lt = easeInOut(rawLt);
      const sample = samplePath(active.leg.path, active.cum, lt);
      const mode = active.leg.transport;
      const cfg = TRANSPORT[mode];

      // Interpolación suave de cámara y zoom dinámico por distancia
      const idealZ = getLegZoom(active, 1);
      exportZoom += (idealZ - exportZoom) * Math.min(1, dt * 2.8);
      exportCamLat += (sample.pos.lat - exportCamLat) * Math.min(1, dt * 7);
      exportCamLng += (sample.pos.lng - exportCamLng) * Math.min(1, dt * 7);

      const z = exportZoom;
      const zi = Math.max(2, Math.min(18, Math.round(z)));
      const scale = Math.pow(2, z - zi);
      const tilePx = 256 * scale;

      const centerX = lng2tileX(exportCamLng, z);
      const centerY = lat2tileY(exportCamLat, z);
      const centerX_zi = centerX / scale;
      const centerY_zi = centerY / scale;

      ctx.fillStyle = '#dbeafe';
      ctx.fillRect(0, 0, W, H);

      const n = Math.pow(2, zi);
      const minTx = Math.floor(centerX_zi - W / (2 * tilePx)) - 1;
      const maxTx = Math.floor(centerX_zi + W / (2 * tilePx)) + 1;
      const minTy = Math.floor(centerY_zi - H / (2 * tilePx)) - 1;
      const maxTy = Math.floor(centerY_zi + H / (2 * tilePx)) + 1;

      for (let tx = minTx; tx <= maxTx; tx++) {
        for (let ty = minTy; ty <= maxTy; ty++) {
          if (ty < 0 || ty >= n) continue;
          const wx = ((tx % n) + n) % n;
          const dx = W / 2 + (tx - centerX_zi) * tilePx;
          const dy = H / 2 + (ty - centerY_zi) * tilePx;

          const img = tileCache.get(`${zi}/${wx}/${ty}`);
          if (img) {
            ctx.drawImage(img, Math.floor(dx), Math.floor(dy), Math.ceil(tilePx) + 1, Math.ceil(tilePx) + 1);
          } else if (zi > 2) {
            const pwx = Math.floor(wx / 2);
            const pty = Math.floor(ty / 2);
            const parentImg = tileCache.get(`${zi - 1}/${pwx}/${pty}`);
            if (parentImg) {
              const sw = parentImg.width / 2;
              const sh = parentImg.height / 2;
              ctx.drawImage(
                parentImg,
                (wx % 2) * sw,
                (ty % 2) * sh,
                sw,
                sh,
                Math.floor(dx),
                Math.floor(dy),
                Math.ceil(tilePx) + 1,
                Math.ceil(tilePx) + 1
              );
            }
          }
        }
      }

      segs.forEach((s, i) => {
        if (i < active.legIndex) {
          drawStrokePath(s.leg.path, centerX, centerY, z, s.leg.transport, false);
        } else if (i > active.legIndex) {
          drawStrokePath(s.leg.path, centerX, centerY, z, s.leg.transport, true);
        }
      });
      drawStrokePath(sample.partial, centerX, centerY, z, mode, false);

      const arrived = rawLt >= 0.9 || clamped >= 1;
      const justLeftStart = active.legIndex === 0 && rawLt <= 0.12;
      const arrivalIdx = arrived ? active.legIndex + 1 : justLeftStart ? 0 : -1;
      const visibleCount = clamped >= 1 ? stops.length : active.legIndex + (arrived ? 2 : 1);

      for (let i = 0; i < Math.min(visibleCount, stops.length); i++) {
        const s = stops[i];
        const pt = projectPt(s.lat, s.lng, centerX, centerY, z);
        if (pt.x < -100 || pt.x > W + 100 || pt.y < -100 || pt.y > H + 100) continue;

        const isStart = i === 0;
        const isEnd = i === stops.length - 1 && stops.length > 1;
        const bg = isStart ? '#0f172a' : isEnd ? '#1d4ed8' : TRANSPORT[s.transportFromPrev].color;
        const isHL = i === arrivalIdx;

        ctx.save();
        ctx.font = isHL ? '700 14px "Plus Jakarta Sans", sans-serif' : '700 12px "Plus Jakarta Sans", sans-serif';
        const labelText = isHL && s.country ? `${s.name} · ${s.country}` : s.name;
        const tw = ctx.measureText(labelText).width;
        const bw = Math.min(W - 40, tw + 22);
        const bh = isHL ? 40 : 26;
        const bx = Math.max(16, Math.min(W - bw - 16, pt.x - bw / 2));
        const by = pt.y - 20 - bh;

        ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
        ctx.shadowBlur = 8;
        ctx.fillStyle = isHL ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.95)';
        roundRectPath(ctx, bx, by, bw, bh, 10);
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.textAlign = 'center';
        const labelCenterX = bx + bw / 2;
        if (isHL) {
          ctx.fillStyle = '#7dd3fc';
          ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(isStart ? 'Inicio del viaje' : `Destino ${i + 1}`, labelCenterX, by + 15, bw - 16);
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(labelText, labelCenterX, by + 31, bw - 16);
        } else {
          ctx.fillStyle = '#0f172a';
          ctx.fillText(labelText, labelCenterX, by + 17, bw - 16);
        }
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isHL ? 16 : 14, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '800 13px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), pt.x, pt.y + 1);
        ctx.restore();
      }

      const vp = projectPt(sample.pos.lat, sample.pos.lng, centerX, centerY, z);
      drawCanvasVehicle(ctx, vp.x, vp.y, sample.deg, mode, cfg.color);

      // HUD adaptable a formato horizontal o vertical
      const legKm = active.leg.distanceMeters / 1000;
      const traveled = active.distBeforeKm + legKm * lt;
      const fromStop = stops[active.legIndex];
      const toStop = stops[active.legIndex + 1];

      const hudW = isPortrait ? W - 40 : 440;
      const hudX = isPortrait ? 20 : 24;
      const hudY = isPortrait ? 40 : 24;

      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      roundRectPath(ctx, hudX, hudY, hudW, 84, 14);
      ctx.fill();

      ctx.fillStyle = '#7dd3fc';
      ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(activeAdv().title, hudX + 16, hudY + 24, hudW - 120);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.fillText(formatKm(traveled), hudX + hudW - 16, hudY + 24);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 17px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`${fromStop.name} → ${toStop.name}`, hudX + 16, hudY + 50, hudW - 32);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '500 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`${cfg.label} · ${formatKm(legKm)} · ${formatDur(active.leg.durationHours)}`, hudX + 16, hudY + 70, hudW - 32);

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
      ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('MyTravelMap', W - 24, H - 22);
      ctx.restore();
    };

    renderCanvasFrame(0, 0.033);
    recorder.start(250);

    let exportProgress = 0;
    let lastNow = null;
    let holdHold = 0;
    let doneDwell = -1;

    await new Promise((resolve) => {
      const stepFrame = (now) => {
        if (exportCancelled) {
          resolve();
          return;
        }
        if (lastNow === null) lastNow = now;
        const dt = Math.min(0.08, (now - lastNow) / 1000);
        lastNow = now;

        const curSeg = segs.find((s) => exportProgress >= s.startT && exportProgress <= s.endT) || segs[segs.length - 1];
        const span = curSeg.endT - curSeg.startT;
        const rawLt = span > 0 ? (exportProgress - curSeg.startT) / span : 1;

        if (rawLt >= 0.9 && curSeg.legIndex < segs.length - 1 && doneDwell !== curSeg.legIndex) {
          doneDwell = curSeg.legIndex;
          holdHold = 0.55 / Math.min(2, exportSpeed);
        }

        if (holdHold > 0) {
          holdHold = Math.max(0, holdHold - dt);
        } else {
          exportProgress += (dt * exportSpeed) / playback.totalSec;
        }

        const clampedP = Math.min(1, exportProgress);
        renderCanvasFrame(clampedP, dt);
        setExportUiState(
          'loading',
          'Creando tu video...',
          `Grabando tramo ${curSeg.legIndex + 1} de ${segs.length} (${formatLabel})...`,
          30 + clampedP * 68
        );

        if (clampedP >= 1) {
          setTimeout(resolve, 850);
          return;
        }
        requestAnimationFrame(stepFrame);
      };
      requestAnimationFrame(stepFrame);
    });

    setExportUiState('loading', 'Creando tu video...', 'Finalizando archivo de video...', 99);
    if (recorder.state !== 'inactive') recorder.stop();
    await recordingDone;
    stream.getTracks().forEach((t) => t.stop());

    if (exportCancelled || chunks.length === 0) {
      $('exportOverlay').classList.add('hidden');
      return;
    }

    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: mimeType });
    lastExportUrl = URL.createObjectURL(blob);
    const safeTitle =
      (activeAdv().title || 'mi-aventura')
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/gi, '-')
        .replace(/^-|-$/g, '') || 'mi-aventura';
    lastExportFilename = `${safeTitle}-${isPortrait ? 'vertical' : 'horizontal'}.${ext}`;

    triggerExportDownload();
    setExportUiState(
      'done',
      '¡Video listo!',
      `Formato ${formatLabel} · ${lastExportFilename}. Si no inició la descarga, pulsa «Guardar video».`
    );
  }

  // === Paneles de interfaz ===
  function renderItinerary() {
    const adv = activeAdv();
    const stats = computeStats();
    const container = $('panel-itinerary');
    if (!container) return;

    const stopsHtml =
      adv.destinations.length === 0
        ? `<div class="empty-state">
            <div class="empty-icon"><i data-lucide="map-pin"></i></div>
            <h3>Empieza tu itinerario</h3>
            <p>Busca una ciudad, lugar o pega un enlace de Google Maps arriba. También puedes hacer clic derecho en el mapa.</p>
          </div>`
        : adv.destinations
            .map((s, idx) => {
              const leg = idx > 0 ? legs[idx - 1] : null;
              const isExp = expandedStopId === s.id;
              const cfg = TRANSPORT[s.transportFromPrev];
              const bg =
                idx === 0
                  ? '#0f172a'
                  : idx === adv.destinations.length - 1 && adv.destinations.length > 1
                    ? '#1d4ed8'
                    : cfg.color;

              return `
                ${idx > 0 ? `
                  <div class="leg-connector">
                    <span class="leg-line" style="background:${cfg.color}"></span>
                    <select class="leg-select" data-mode-id="${s.id}" aria-label="Transporte hacia ${esc(s.name)}">
                      ${TRANSPORT_ORDER.map((m) => `<option value="${m}" ${m === s.transportFromPrev ? 'selected' : ''}>${TRANSPORT[m].label}</option>`).join('')}
                    </select>
                    ${leg ? `<span class="mono">· ${formatKm(leg.distanceMeters / 1000)} · ${formatDur(leg.durationHours)}</span>` : ''}
                  </div>
                ` : ''}
                <div class="stop-card ${selectedStopId === s.id ? 'selected' : ''}">
                  <div class="stop-head">
                    <button type="button" class="stop-num" style="background:${bg}" data-focus-id="${s.id}">${idx + 1}</button>
                    <button type="button" class="stop-info" data-toggle-id="${s.id}">
                      <div class="stop-title-row">
                        <span class="stop-name">${esc(s.name)}</span>
                        <i data-lucide="${isExp ? 'chevron-up' : 'chevron-down'}" style="width:16px;height:16px;color:#94a3b8;flex-shrink:0"></i>
                      </div>
                      <div class="stop-meta">${esc(s.country || 'Destino')}${s.arrivalDate ? ` · <span class="mono">${formatDate(s.arrivalDate)}</span>` : ''}</div>
                      ${s.notes && !isExp ? `<div class="stop-note-preview">${esc(s.notes)}</div>` : ''}
                    </button>
                  </div>
                  ${isExp ? `
                    <div class="stop-editor">
                      <div>
                        <label class="field-label">Nombre del lugar</label>
                        <input type="text" class="input-sm" data-name-id="${s.id}" value="${esc(s.name)}" placeholder="Nombre de la parada" />
                      </div>
                      <div class="date-grid">
                        <div>
                          <label class="field-label">Llegada</label>
                          <input type="date" class="input-sm mono" data-arr-id="${s.id}" value="${esc(s.arrivalDate)}" />
                        </div>
                        <div>
                          <label class="field-label">Salida</label>
                          <input type="date" class="input-sm mono" data-dep-id="${s.id}" value="${esc(s.departureDate)}" />
                        </div>
                      </div>
                      <div>
                        <label class="field-label">Notas del viaje</label>
                        <textarea class="textarea-sm" data-note-id="${s.id}" placeholder="Lugares favoritos, hotel, recuerdos...">${esc(s.notes)}</textarea>
                      </div>
                      <div class="stop-actions">
                        <div class="reorder-group">
                          <button class="mini-btn" type="button" data-move="${idx}:-1" ${idx === 0 ? 'disabled' : ''} aria-label="Subir"><i data-lucide="arrow-up"></i></button>
                          <button class="mini-btn" type="button" data-move="${idx}:1" ${idx === adv.destinations.length - 1 ? 'disabled' : ''} aria-label="Bajar"><i data-lucide="arrow-down"></i></button>
                        </div>
                        <button class="delete-btn" type="button" data-del-id="${s.id}"><i data-lucide="trash-2"></i>Eliminar</button>
                      </div>
                    </div>
                  ` : ''}
                </div>
              `;
            })
            .join('');

    container.innerHTML = `
      <div class="panel-head">
        <h2 id="advTitleDisplay" class="panel-title" title="Clic para renombrar">${esc(adv.title)}</h2>
        <div class="panel-sub"><span class="mono">${formatKm(stats.totalKm)}</span> · ${adv.destinations.length} ${adv.destinations.length === 1 ? 'destino' : 'destinos'}${stats.countries.length ? ` · ${stats.countries.length} ${stats.countries.length === 1 ? 'país' : 'países'}` : ''}</div>
      </div>

      <div class="search-section">
        <label class="field-label">${adv.destinations.length === 0 ? 'Añadir primer destino' : 'Añadir siguiente destino'}</label>
        <div class="search-wrap" id="searchContainer">
          <i data-lucide="search" class="search-icon"></i>
          <input id="placeSearch" class="search-input" type="text" placeholder="Ej. Madrid, Parque Fundidora o link de Maps..." autocomplete="off" />
          <button id="clearSearchBtn" class="search-clear hidden" type="button" aria-label="Limpiar"><i data-lucide="x"></i></button>
          <div id="searchResults" class="search-results hidden"></div>
        </div>
        ${adv.destinations.length === 0 ? `
          <div class="quick-prompts">
            <span>Buscar rápido:</span>
            ${QUICK_CITIES.map((c) => `<button type="button" class="prompt-btn" data-prompt="${c}">${c}</button>`).join('')}
          </div>
        ` : `
          <div class="transport-grid">
            ${TRANSPORT_ORDER.map((m) => `
              <button type="button" class="transport-btn ${newTransport === m ? 'active' : ''}" style="${newTransport === m ? `color:${TRANSPORT[m].color}` : ''}" data-new-mode="${m}">
                <i data-lucide="${TRANSPORT[m].icon}"></i><span>${TRANSPORT[m].label}</span>
              </button>
            `).join('')}
          </div>
        `}
      </div>

      <div class="panel-scroll">${stopsHtml}</div>

      ${legs.length > 0 && map ? `
        <div class="panel-footer">
          <div class="footer-btn-row">
            <button id="panelPlayBtn" class="btn-primary" style="flex:1" type="button"><i data-lucide="play"></i>Reproducir</button>
            <button id="panelCinemaBtn" class="btn-dark" style="flex:1" type="button" title="Solo mapa y animación sin botones"><i data-lucide="film"></i>Modo cine</button>
          </div>
        </div>
      ` : ''}
    `;

    $('advTitleDisplay').onclick = () => {
      const h = $('advTitleDisplay');
      const input = document.createElement('input');
      input.className = 'title-input';
      input.value = adv.title;
      h.replaceWith(input);
      input.focus();
      let done = false;
      const save = () => {
        if (done) return;
        done = true;
        if (input.value.trim()) updateActive((a) => (a.title = input.value.trim()));
        renderAllPanels();
      };
      input.onblur = save;
      input.onkeydown = (e) => {
        if (e.key === 'Enter') save();
        if (e.key === 'Escape') { done = true; renderAllPanels(); }
      };
    };

    const searchInput = $('placeSearch');
    const resultsBox = $('searchResults');
    const clearBtn = $('clearSearchBtn');

    searchInput.oninput = () => {
      const q = searchInput.value.trim();
      clearBtn.classList.toggle('hidden', q.length === 0);
      clearTimeout(searchTimer);
      if (q.length < 2) {
        searchRunId++;
        resultsBox.classList.add('hidden');
        return;
      }
      searchTimer = setTimeout(() => fetchPlaces(q, resultsBox, searchInput), 360);
    };

    searchInput.onkeydown = (e) => {
      if (e.key === 'Enter') {
        const first = resultsBox.querySelector('.search-item');
        if (first) {
          e.preventDefault();
          first.click();
        }
      } else if (e.key === 'Escape') {
        resultsBox.classList.add('hidden');
      }
    };

    clearBtn.onclick = () => {
      searchRunId++;
      searchInput.value = '';
      clearBtn.classList.add('hidden');
      resultsBox.classList.add('hidden');
      searchInput.focus();
    };

    container.querySelectorAll('[data-prompt]').forEach((btn) => {
      btn.onclick = () => {
        searchInput.value = btn.dataset.prompt;
        clearBtn.classList.remove('hidden');
        fetchPlaces(btn.dataset.prompt, resultsBox, searchInput);
      };
    });

    container.querySelectorAll('[data-new-mode]').forEach((btn) => {
      btn.onclick = () => {
        newTransport = btn.dataset.newMode;
        renderItinerary();
        refreshIcons();
      };
    });

    container.querySelectorAll('[data-mode-id]').forEach((sel) => {
      sel.onchange = () => {
        const id = sel.dataset.modeId;
        updateActive((a) => {
          const d = a.destinations.find((x) => x.id === id);
          if (d) d.transportFromPrev = sel.value;
        });
        computeAllLegs();
      };
    });

    container.querySelectorAll('[data-focus-id]').forEach((b) => {
      b.onclick = () => {
        selectedStopId = b.dataset.focusId;
        const s = adv.destinations.find((x) => x.id === selectedStopId);
        if (s && map) map.panTo([s.lat, s.lng], { animate: true });
        renderEditMap();
        renderItinerary();
        refreshIcons();
      };
    });

    container.querySelectorAll('[data-toggle-id]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.toggleId;
        selectedStopId = id;
        expandedStopId = expandedStopId === id ? null : id;
        const s = adv.destinations.find((x) => x.id === id);
        if (s && map) map.panTo([s.lat, s.lng], { animate: true });
        renderItinerary();
        refreshIcons();
      };
    });

    container.querySelectorAll('[data-name-id]').forEach((inp) => {
      inp.oninput = () => {
        const nextName = inp.value;
        updateActive((a) => {
          const d = a.destinations.find((x) => x.id === inp.dataset.nameId);
          if (d) d.name = nextName;
        });
        const cardTitle = inp.closest('.stop-card')?.querySelector('.stop-name');
        if (cardTitle) cardTitle.textContent = nextName || 'Destino';
      };
      inp.onchange = () => {
        if (!inp.value.trim()) {
          updateActive((a) => {
            const d = a.destinations.find((x) => x.id === inp.dataset.nameId);
            if (d) d.name = 'Destino';
          });
        }
        computeAllLegs();
      };
    });

    container.querySelectorAll('[data-arr-id]').forEach((inp) => {
      inp.onchange = () => {
        updateActive((a) => {
          const d = a.destinations.find((x) => x.id === inp.dataset.arrId);
          if (d) d.arrivalDate = inp.value;
        });
        renderStats();
        refreshIcons();
      };
    });

    container.querySelectorAll('[data-dep-id]').forEach((inp) => {
      inp.onchange = () => {
        updateActive((a) => {
          const d = a.destinations.find((x) => x.id === inp.dataset.depId);
          if (d) d.departureDate = inp.value;
        });
        renderStats();
        refreshIcons();
      };
    });

    container.querySelectorAll('[data-note-id]').forEach((ta) => {
      ta.oninput = () => {
        updateActive((a) => {
          const d = a.destinations.find((x) => x.id === ta.dataset.noteId);
          if (d) d.notes = ta.value;
        });
      };
    });

    container.querySelectorAll('[data-move]').forEach((b) => {
      b.onclick = () => {
        const [idx, dir] = b.dataset.move.split(':').map(Number);
        updateActive((a) => {
          const next = idx + dir;
          if (next < 0 || next >= a.destinations.length) return;
          const [moved] = a.destinations.splice(idx, 1);
          a.destinations.splice(next, 0, moved);
        });
        computeAllLegs();
      };
    });

    container.querySelectorAll('[data-del-id]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.delId;
        updateActive((a) => (a.destinations = a.destinations.filter((d) => d.id !== id)));
        if (expandedStopId === id) expandedStopId = null;
        if (selectedStopId === id) selectedStopId = null;
        computeAllLegs();
      };
    });

    const pBtn = $('panelPlayBtn');
    if (pBtn) pBtn.onclick = () => openPlayback(false);
    const cBtn = $('panelCinemaBtn');
    if (cBtn) cBtn.onclick = () => openPlayback(true);
  }

  function renderSearchSuggestions(items, box, input) {
    box.innerHTML = items
      .map(
        (it, idx) =>
          `<button type="button" class="search-item" data-res-idx="${idx}"><i data-lucide="map-pin"></i><div><div class="search-item-main">${esc(it.name)}</div><div class="search-item-sub">${esc(it.sub)}</div></div></button>`
      )
      .join('');
    refreshIcons();

    box.querySelectorAll('[data-res-idx]').forEach((btn) => {
      btn.onclick = () => {
        const it = items[Number(btn.dataset.resIdx)];
        if (!it) return;
        const stop = {
          id: uid('stop'),
          name: it.name,
          country: it.country || '',
          lat: it.lat,
          lng: it.lng,
          arrivalDate: '',
          departureDate: '',
          transportFromPrev: newTransport,
          notes: '',
        };
        updateActive((a) => a.destinations.push(stop));
        selectedStopId = stop.id;
        if (it.openEditor) expandedStopId = stop.id;
        input.value = '';
        const clearBtn = $('clearSearchBtn');
        if (clearBtn) clearBtn.classList.add('hidden');
        box.classList.add('hidden');
        computeAllLegs().then(fitAllStops);
      };
    });
  }

  async function fetchPlaces(query, box, input) {
    const currentRun = ++searchRunId;
    box.innerHTML = `<div style="padding:10px 12px;font-size:12px;color:#64748b">Buscando...</div>`;
    box.classList.remove('hidden');

    const gmapsPinMatch = query.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    const gmapsAtMatch = query.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    const gmapsQMatch = query.match(/[?&](?:q|ll)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    const coordMatch = query.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/);

    const matchedCoords = gmapsPinMatch || gmapsAtMatch || gmapsQMatch || coordMatch;
    if (matchedCoords) {
      const lat = parseFloat(matchedCoords[1]);
      const lng = parseFloat(matchedCoords[2]);
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        const nameMatch = query.match(/\/maps\/place\/([^/@?]+)/);
        let parsedName = `Ubicación (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        if (nameMatch) {
          try {
            parsedName = decodeURIComponent(nameMatch[1].replace(/\+/g, ' ')).trim() || parsedName;
          } catch {}
        }

        renderSearchSuggestions(
          [
            {
              name: parsedName,
              sub: 'Coordenadas / enlace de Google Maps — clic para añadir',
              country: '',
              lat,
              lng,
              openEditor: !nameMatch,
            },
          ],
          box,
          input
        );
        return;
      }
    }

    const useBias = map && map.getZoom() >= 6;
    const center = useBias ? map.getCenter() : null;
    const photonBias = center ? `&lat=${center.lat.toFixed(4)}&lon=${center.lng.toFixed(4)}` : '';

    const photonUrl = `https://photon.komoot.io/api/?limit=6${photonBias}&q=${encodeURIComponent(query)}`;
    const wikiUrl = `https://es.wikipedia.org/w/api.php?action=query&origin=*&format=json&generator=search&gsrnamespace=0&gsrlimit=5&gsrsearch=${encodeURIComponent(query)}&prop=coordinates|description`;
    const openMeteoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=5&language=es&format=json`;
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&accept-language=es&q=${encodeURIComponent(query)}`;

    const requests = [
      fetch(photonUrl).then((r) => (r.ok ? r.json() : null)),
      fetch(wikiUrl).then((r) => (r.ok ? r.json() : null)),
      fetch(openMeteoUrl).then((r) => (r.ok ? r.json() : null)),
      fetch(nomUrl).then((r) => (r.ok ? r.json() : null)),
    ];

    if (TOMTOM_KEY) {
      const ttBias = center ? `&lat=${center.lat.toFixed(4)}&lon=${center.lng.toFixed(4)}` : '';
      const ttUrl = `https://api.tomtom.com/search/2/search/${encodeURIComponent(query)}.json?key=${encodeURIComponent(TOMTOM_KEY)}&limit=6&language=es-ES${ttBias}`;
      requests.push(fetch(ttUrl).then((r) => (r.ok ? r.json() : null)));
    }

    try {
      const [pRes, wRes, omRes, nRes, ttRes] = await Promise.allSettled(requests);
      if (currentRun !== searchRunId) return;

      const merged = [];
      const seen = new Set();

      const normalizeName = (str) =>
        str
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim();

      const addItem = (name, sub, country, lat, lng) => {
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
        const key = `${normalizeName(name)}|${lat.toFixed(2)}|${lng.toFixed(2)}`;
        if (seen.has(key)) return;
        seen.add(key);
        merged.push({ name: name.trim(), sub: sub || name, country: country || '', lat, lng });
      };

      if (ttRes && ttRes.status === 'fulfilled' && Array.isArray(ttRes.value?.results)) {
        for (const r of ttRes.value.results) {
          const name = r.poi?.name || r.address?.freeformAddress;
          addItem(name, r.address?.freeformAddress, r.address?.country, r.position?.lat, r.position?.lon);
        }
      }

      if (pRes.status === 'fulfilled' && Array.isArray(pRes.value?.features)) {
        for (const f of pRes.value.features) {
          const pr = f.properties || {};
          const [lng, lat] = f.geometry?.coordinates || [];
          const name = pr.name || pr.city || pr.state || pr.country;
          const parts = [pr.city, pr.state, pr.country].filter(Boolean);
          addItem(name, parts.join(', '), pr.country, Number(lat), Number(lng));
        }
      }

      if (wRes.status === 'fulfilled' && wRes.value?.query?.pages) {
        const pages = Object.values(wRes.value.query.pages).sort((a, b) => (a.index || 99) - (b.index || 99));
        for (const p of pages) {
          const c = p.coordinates?.[0];
          if (!c) continue;
          addItem(p.title, p.description ? `${p.description} · Wikipedia` : 'Wikipedia', '', Number(c.lat), Number(c.lon));
        }
      }

      if (omRes.status === 'fulfilled' && Array.isArray(omRes.value?.results)) {
        for (const r of omRes.value.results) {
          const sub = [r.admin1, r.country].filter(Boolean).join(', ');
          addItem(r.name, sub, r.country, Number(r.latitude), Number(r.longitude));
        }
      }

      if (nRes.status === 'fulfilled' && Array.isArray(nRes.value)) {
        for (const it of nRes.value) {
          const name = it.name || String(it.display_name || '').split(',')[0];
          addItem(name, it.display_name || name, it.address?.country, parseFloat(it.lat), parseFloat(it.lon));
        }
      }

      const items = merged.slice(0, 9);
      if (items.length === 0) {
        box.innerHTML = `<div style="padding:10px 12px;font-size:12px;color:#64748b">No se encontraron resultados. Puedes pegar un enlace de Google Maps, coordenadas (<code>25.68, -100.31</code>) o hacer <b>clic derecho en el mapa</b>.</div>`;
        return;
      }

      renderSearchSuggestions(items, box, input);
    } catch {
      if (currentRun !== searchRunId) return;
      box.innerHTML = `<div style="padding:10px 12px;font-size:12px;color:#e11d48">No se pudo conectar con la búsqueda. Revisa tu conexión.</div>`;
    }
  }

  function renderStats() {
    const stats = computeStats();
    const el = $('panel-stats');
    if (!el) return;

    if (stats.stopCount === 0) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon"><i data-lucide="bar-chart-3"></i></div><h3>Sin estadísticas todavía</h3><p>Añade al menos dos destinos para ver kilómetros totales, países y desglose por transporte.</p></div>`;
      return;
    }

    const used = TRANSPORT_ORDER.filter((m) => stats.byTransport[m].legs > 0);
    el.innerHTML = `
      <div class="panel-scroll">
        <h2 class="panel-title">Estadísticas de la aventura</h2>
        <div class="panel-sub" style="margin-bottom:14px">${esc(activeAdv().title)}${stats.dates.length >= 2 ? ` · ${formatDate(stats.dates[0])} – ${formatDate(stats.dates[stats.dates.length - 1])}` : ''}</div>

        <div class="kpi-grid">
          <div class="kpi-card"><div class="kpi-label">Distancia total</div><div class="kpi-val">${formatKm(stats.totalKm)}</div><div class="kpi-sub mono">~${formatDur(stats.totalHours)} en ruta</div></div>
          <div class="kpi-card"><div class="kpi-label">Destinos</div><div class="kpi-val">${stats.stopCount}</div><div class="kpi-sub">${stats.legCount} ${stats.legCount === 1 ? 'tramo' : 'tramos'}</div></div>
          <div class="kpi-card"><div class="kpi-label">Países</div><div class="kpi-val">${stats.countries.length}</div><div class="kpi-sub">${esc(stats.countries.join(', ') || 'Sin dato')}</div></div>
          <div class="kpi-card"><div class="kpi-label">Duración</div><div class="kpi-val">${stats.days ? `${stats.days} d` : '—'}</div><div class="kpi-sub">${stats.days ? 'Entre fechas' : 'Agrega fechas'}</div></div>
        </div>

        ${used.length ? `
          <div class="stats-section">
            <h3>Kilómetros por transporte</h3>
            <div class="stacked-bar">${used.map((m) => `<div style="width:${stats.byTransport[m].pct}%;background:${TRANSPORT[m].color}"></div>`).join('')}</div>
            ${used.map((m) => `
              <div class="bar-row">
                <div class="bar-row-top">
                  <strong>${TRANSPORT[m].label}</strong>
                  <span class="mono">${formatKm(stats.byTransport[m].km)} · ${Math.round(stats.byTransport[m].pct)}%</span>
                </div>
                <div class="bar-track"><div class="bar-fill" style="width:${stats.byTransport[m].pct}%;background:${TRANSPORT[m].color}"></div></div>
              </div>
            `).join('')}
          </div>
        ` : ''}

        ${legs.length ? `
          <div class="stats-section">
            <h3>Detalle por tramo</h3>
            ${legs.map((l) => `
              <div class="leg-table-row">
                <div style="display:flex;align-items:center;gap:8px;min-width:0">
                  <span class="mode-badge-sq" style="background:${TRANSPORT[l.transport].color}"><i data-lucide="${TRANSPORT[l.transport].icon}"></i></span>
                  <div style="min-width:0">
                    <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(l.fromName)} → ${esc(l.toName)}</div>
                    <div style="font-size:11px;color:#64748b">${TRANSPORT[l.transport].label} · ${l.source === 'osrm' ? 'Ruta real' : 'Estimado'}</div>
                  </div>
                </div>
                <div class="mono text-right" style="flex-shrink:0">
                  <div style="font-weight:600">${formatKm(l.distanceMeters / 1000)}</div>
                  <div style="font-size:11px;color:#64748b">${formatDur(l.durationHours)}</div>
                </div>
              </div>
            `).join('')}
            ${map ? `<button id="statsPlayBtn" class="btn-dark full-width" style="margin-top:16px" type="button">Reproducir video de esta aventura</button>` : ''}
          </div>
        ` : ''}
      </div>
    `;

    const sp = $('statsPlayBtn');
    if (sp) sp.onclick = () => openPlayback(false);
  }

  function renderAdventures() {
    const el = $('panel-adventures');
    if (!el) return;

    el.innerHTML = `
      <div class="panel-scroll">
        <h2 class="panel-title">Tus aventuras</h2>
        <div class="panel-sub" style="margin-bottom:14px">Se guardan directamente en tu dispositivo. Sin cuentas ni login.</div>

        <form id="createAdvForm" class="create-form">
          <input id="newAdvTitle" class="input-sm" type="text" placeholder="Nombre de nueva aventura..." />
          <button class="btn-primary btn-sm" type="submit"><i data-lucide="plus"></i>Crear</button>
        </form>

        ${state.adventures.map((a) => `
          <div class="adv-card ${a.id === state.activeId ? 'active' : ''}">
            <button class="adv-select-btn" data-sel-adv="${a.id}" type="button">
              <div class="adv-title">${esc(a.title)} ${a.id === state.activeId ? '<i data-lucide="check" style="width:15px;height:15px;color:#1d4ed8"></i>' : ''}</div>
              <div class="adv-meta">${a.destinations.length} ${a.destinations.length === 1 ? 'destino' : 'destinos'}</div>
            </button>
            <div class="adv-actions">
              <button class="btn-outline btn-sm" data-dup-adv="${a.id}" type="button"><i data-lucide="copy"></i>Duplicar</button>
              ${state.adventures.length > 1 ? `<button class="delete-btn" data-del-adv="${a.id}" type="button"><i data-lucide="trash-2"></i>Eliminar</button>` : ''}
            </div>
          </div>
        `).join('')}

        <div class="stats-section">
          <h3>Respaldo local</h3>
          <div class="backup-grid">
            <button id="exportJsonBtn" class="btn-outline btn-sm" type="button"><i data-lucide="download"></i>Exportar JSON</button>
            <button id="importJsonBtn" class="btn-outline btn-sm" type="button"><i data-lucide="upload"></i>Importar JSON</button>
            <input id="importFileInput" type="file" accept=".json,application/json" class="hidden" />
          </div>
          <div id="backupStatus" class="status-msg"></div>
        </div>

        <div class="stats-section">
          <h3>Instalar MyTravelMap</h3>
          <p style="font-size:12px;color:#64748b;margin:0 0 10px;line-height:1.45">Úsala como app en iPhone, Android o PC.</p>
          <button id="installAppBtn" class="btn-outline full-width" type="button"><i data-lucide="smartphone"></i>${deferredInstallPrompt ? 'Instalar aplicación' : 'Cómo instalar en tu dispositivo'}</button>
        </div>
      </div>
    `;

    $('createAdvForm').onsubmit = (e) => {
      e.preventDefault();
      const val = $('newAdvTitle').value.trim();
      if (!val) return;
      const adv = createAdventure(val);
      state.adventures.unshift(adv);
      state.activeId = adv.id;
      saveState();
      selectedStopId = null;
      expandedStopId = null;
      switchView('itinerary');
      computeAllLegs();
    };

    el.querySelectorAll('[data-sel-adv]').forEach((b) => {
      b.onclick = () => {
        state.activeId = b.dataset.selAdv;
        saveState();
        selectedStopId = null;
        expandedStopId = null;
        switchView('itinerary');
        computeAllLegs().then(fitAllStops);
      };
    });

    el.querySelectorAll('[data-dup-adv]').forEach((b) => {
      b.onclick = () => {
        const src = state.adventures.find((a) => a.id === b.dataset.dupAdv);
        if (!src) return;
        const copy = JSON.parse(JSON.stringify(src));
        copy.id = uid('adv');
        copy.title = `${src.title} (copia)`;
        copy.destinations.forEach((d) => (d.id = uid('stop')));
        state.adventures.unshift(copy);
        state.activeId = copy.id;
        saveState();
        renderAdventures();
        refreshIcons();
      };
    });

    el.querySelectorAll('[data-del-adv]').forEach((b) => {
      b.onclick = () => {
        if (state.adventures.length <= 1) return;
        state.adventures = state.adventures.filter((a) => a.id !== b.dataset.delAdv);
        if (state.activeId === b.dataset.delAdv) state.activeId = state.adventures[0].id;
        saveState();
        computeAllLegs();
      };
    });

    $('exportJsonBtn').onclick = () => {
      const blob = new Blob([JSON.stringify(state.adventures, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mytravelmap-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      $('backupStatus').textContent = 'Respaldo descargado.';
    };

    $('importJsonBtn').onclick = () => $('importFileInput').click();
    $('importFileInput').onchange = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = sanitizeAdventures(JSON.parse(String(reader.result || '')));
          if (!parsed) throw new Error('invalid');
          state.adventures = [...parsed, ...state.adventures];
          state.activeId = parsed[0].id;
          saveState();
          computeAllLegs().then(fitAllStops);
          $('backupStatus').textContent = `Se importaron ${parsed.length} aventura(s).`;
        } catch {
          $('backupStatus').textContent = 'El archivo JSON no tiene un formato válido.';
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    };

    $('installAppBtn').onclick = async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        renderAdventures();
        refreshIcons();
      } else {
        $('installModal').classList.remove('hidden');
      }
    };
  }

  function renderAllPanels() {
    renderItinerary();
    renderStats();
    renderAdventures();
    refreshIcons();
  }

  function switchView(view) {
    document.querySelectorAll('.nav-link').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    document.querySelectorAll('.mob-tab').forEach((b) => b.classList.toggle('active', b.dataset.mobTab === view));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${view}`));
    $('sidebar').style.display = '';
    $('mapStage').classList.remove('active');
    if (map) setTimeout(() => map.invalidateSize({ animate: false }), 60);
  }

  function bindGlobalEvents() {
    document.querySelectorAll('.nav-link').forEach((b) => {
      b.onclick = () => {
        if (playback.open) closePlayback();
        switchView(b.dataset.view);
      };
    });

    document.querySelectorAll('.mob-tab').forEach((b) => {
      b.onclick = () => {
        const tab = b.dataset.mobTab;
        document.querySelectorAll('.mob-tab').forEach((x) => x.classList.toggle('active', x.dataset.mobTab === tab));
        if (tab === 'map') {
          $('sidebar').style.display = 'none';
          $('mapStage').classList.add('active');
          if (map) {
            setTimeout(() => {
              map.invalidateSize({ animate: false });
              fitAllStops();
            }, 60);
          }
        } else {
          switchView(tab);
        }
      };
    });

    document.addEventListener('click', (e) => {
      const container = $('searchContainer');
      const box = $('searchResults');
      if (container && box && !container.contains(e.target)) {
        box.classList.add('hidden');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (!playback.open) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        if (playback.cinema) setCinemaMode(false);
        else closePlayback();
      } else if (e.key === 'h' || e.key === 'H') {
        setCinemaMode(!playback.cinema);
      } else if (e.key === ' ') {
        e.preventDefault();
        $('playPauseBtn')?.click();
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth >= 1024 && !playback.open) {
        $('sidebar').style.display = '';
        $('mapStage').classList.remove('active');
      }
      if (map) map.invalidateSize({ animate: false });
    });

    $('brandBtn').onclick = () => { if (playback.open) closePlayback(); switchView('itinerary'); };
    $('playHeaderBtn').onclick = () => (playback.open ? closePlayback() : openPlayback(false));
    $('mobileVideoBtn').onclick = () => openPlayback(false);
    $('fitRouteBtn').onclick = fitAllStops;
    $('closePlaybackTopBtn').onclick = closePlayback;
    $('mobileExitPbBtn').onclick = closePlayback;

    const dlBtn = $('downloadVideoBtn');
    if (dlBtn) dlBtn.onclick = exportTripVideo;
    const mdlBtn = $('mobileDownloadBtn');
    if (mdlBtn) mdlBtn.onclick = exportTripVideo;

    const cancelExp = $('cancelExportBtn');
    if (cancelExp) {
      cancelExp.onclick = () => {
        exportCancelled = true;
      };
    }
    const manualDlBtn = $('manualDownloadBtn');
    if (manualDlBtn) manualDlBtn.onclick = triggerExportDownload;
    const closeExpBtn = $('closeExportBtn');
    if (closeExpBtn) {
      closeExpBtn.onclick = () => {
        $('exportOverlay').classList.add('hidden');
      };
    }

    const cinemaBtn = $('cinemaBtn');
    if (cinemaBtn) cinemaBtn.onclick = () => setCinemaMode(true);
    const mobileCinemaBtn = $('mobileCinemaBtn');
    if (mobileCinemaBtn) mobileCinemaBtn.onclick = () => setCinemaMode(true);

    const fsBtn = $('fullscreenBtn');
    if (fsBtn) {
      if (!document.documentElement.requestFullscreen) {
        fsBtn.classList.add('hidden');
      } else {
        fsBtn.onclick = async () => {
          try {
            if (!document.fullscreenElement) {
              await $('app').requestFullscreen();
            } else {
              await document.exitFullscreen();
            }
          } catch {}
        };
        document.addEventListener('fullscreenchange', () => {
          const isFs = Boolean(document.fullscreenElement);
          fsBtn.classList.toggle('active', isFs);
          fsBtn.innerHTML = isFs
            ? `<i data-lucide="minimize-2"></i><span>Salir pantalla</span>`
            : `<i data-lucide="maximize-2"></i><span>Pantalla completa</span>`;
          refreshIcons();
          if (map) setTimeout(() => map.invalidateSize({ animate: false }), 100);
        });
      }
    }

    $('playPauseBtn').onclick = () => {
      if (playback.progress >= 1) {
        resetPlaybackToStart();
      } else {
        playback.playing = !playback.playing;
        playback.lastTs = null;
        if (playback.playing) startRaf();
        updatePlayIcon();
      }
    };

    $('videoScrubber').oninput = (e) => {
      clearFlyState();
      playback.progress = parseFloat(e.target.value);
      playback.holdSec = 0;
      playback.dwellDoneIdx = -1;
      playback.cam = null;
      $('finaleCard').classList.add('hidden');
      updatePlaybackFrame(playback.progress);
    };

    document.querySelectorAll('.speed-btn').forEach((b) => {
      b.onclick = () => {
        playback.speed = Number(b.dataset.speed);
        document.querySelectorAll('.speed-btn').forEach((x) => x.classList.toggle('active', x === b));
      };
    });

    const jumpLeg = (delta) => {
      const segs = playback.segments;
      if (!segs.length) return;
      clearFlyState();
      const cur = segs.findIndex((s) => playback.progress >= s.startT && playback.progress <= s.endT);
      const next = Math.max(0, Math.min(segs.length - 1, (cur >= 0 ? cur : segs.length - 1) + delta));
      playback.progress = segs[next].startT + 0.001;
      playback.holdSec = 0;
      playback.dwellDoneIdx = -1;
      playback.cam = null;
      $('finaleCard').classList.add('hidden');
      updatePlaybackFrame(playback.progress);
    };

    $('prevLegBtn').onclick = () => jumpLeg(-1);
    $('nextLegBtn').onclick = () => jumpLeg(1);

    const toggleCamera = () => {
      clearFlyState();
      playback.followCamera = !playback.followCamera;
      const btn = $('toggleCameraBtn');
      btn.classList.toggle('active', playback.followCamera);
      btn.innerHTML = `<i data-lucide="${playback.followCamera ? 'video' : 'eye'}"></i><span>${playback.followCamera ? 'Seguir cámara' : 'Vista completa'}</span>`;
      const mBtn = $('mobileCamBtn');
      if (mBtn) mBtn.innerHTML = `<i data-lucide="${playback.followCamera ? 'video' : 'eye'}"></i>`;
      refreshIcons();
      playback.cam = null;
      if (!playback.followCamera) {
        fitAllStops();
      } else if (playback.open && map) {
        const curSeg = playback.segments[Math.max(0, playback.activeIdx)] || playback.segments[0];
        playback.zoom = getLegZoom(curSeg, playback.speed);
        map.setZoom(playback.zoom, { animate: false });
        updatePlaybackFrame(playback.progress);
      }
    };

    $('toggleCameraBtn').onclick = toggleCamera;
    $('mobileCamBtn').onclick = toggleCamera;

    $('closeInstallModal').onclick = () => $('installModal').classList.add('hidden');
    $('okInstallModal').onclick = () => $('installModal').classList.add('hidden');

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      renderAdventures();
      refreshIcons();
    });

    const syncOnline = () => $('offlineToast').classList.toggle('hidden', navigator.onLine);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    syncOnline();
  }

  // === Arranque ===
  function boot() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    initMap();
    bindGlobalEvents();
    switchView('itinerary');
    computeAllLegs().then(() => {
      if (map) {
        setTimeout(() => {
          map.invalidateSize({ animate: false });
          if (activeAdv().destinations.length > 0) fitAllStops();
        }, 120);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();