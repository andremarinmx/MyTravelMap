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
  const normalizeLng = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;
  const shortestLngDelta = (fromLng, toLng) => ((toLng - fromLng + 540) % 360) - 180;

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
    const dLng = toRad(shortestLngDelta(a.lng, b.lng));
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  }

  function bearing(a, b) {
    const l1 = toRad(a.lat);
    const l2 = toRad(b.lat);
    const dl = toRad(shortestLngDelta(a.lng, b.lng));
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

    const dLngShortest = shortestLngDelta(a.lng, b.lng);
    const bias = mode === 'boat' ? 0.08 : mode === 'plane' ? 0 : 0.03;
    const pLat = -dLngShortest, pLng = b.lat - a.lat;
    const pLen = Math.hypot(pLat, pLng) || 1;
    const amp = bias > 0 ? Math.min(4, Math.max(0.05, (dist / 1e6) * bias * 2.5)) : 0;

    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      let lat, lng;
      if (sinO < 1e-6) {
        lat = a.lat + (b.lat - a.lat) * t;
        lng = a.lng + dLngShortest * t;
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
      pts.push({ lat, lng: normalizeLng(lng) });
    }
    return pts;
  }

  // Divide rutas que cruzan el antimeridiano (+180° / -180°) para evitar líneas horizontales en Leaflet
  function toLatLngChunks(path) {
    if (!path || path.length === 0) return [];
    const chunks = [];
    let cur = [[path[0].lat, path[0].lng]];

    for (let i = 1; i < path.length; i++) {
      const prev = path[i - 1];
      const pt = path[i];
      const rawDiff = pt.lng - prev.lng;

      if (Math.abs(rawDiff) > 180) {
        const delta = shortestLngDelta(prev.lng, pt.lng);
        const edgeExit = prev.lng >= 0 ? 180 : -180;
        const edgeEnter = -edgeExit;
        const frac = Math.abs(delta) > 1e-6 ? Math.abs(edgeExit - prev.lng) / Math.abs(delta) : 0.5;
        const crossLat = prev.lat + (pt.lat - prev.lat) * Math.max(0, Math.min(1, frac));
        cur.push([crossLat, edgeExit]);
        chunks.push(cur);
        cur = [[crossLat, edgeEnter], [pt.lat, pt.lng]];
      } else {
        cur.push([pt.lat, pt.lng]);
      }
    }
    chunks.push(cur);
    return chunks;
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
  let relocatingStopId = null;
  let renamingAdvId = null;
  let newTransport = 'plane';
  let legs = [];
  let computeRunId = 0;
  let searchRunId = 0;
  let relocSearchRunId = 0;
  let searchTimer = null;
  let relocSearchTimer = null;
  let flyTimer = null;
  let cinemaHintTimer = null;
  let countdownTimer = null;
  let deferredInstallPrompt = null;
  let activeTileUrlTemplate = ESRI_TILE_URL;
  const preloadedTileUrls = new Set();
  let preloadRunId = 0;

  // Estado de reordenado por pulsación larga
  let dragState = null;
  let suppressClickUntil = 0;

  let playback = {
    open: false,
    playing: false,
    cinema: false,
    keepCaption: false,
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

  // === Utilidades de teselas y precarga agresiva para 5x / 6x ===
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

  function getLegZoom(seg, speed = 1) {
    if (!seg) return 6;
    const z = targetZoom(seg.leg.distanceMeters, seg.leg.transport);
    if (speed >= 5) return Math.min(z, 9);
    if (speed >= 4) return Math.min(z, 11);
    return z;
  }

  function preloadPlaybackTiles(segments, speed = 1) {
    if (!segments || !segments.length) return;
    const runId = ++preloadRunId;
    const queue = [];
    const seenBatch = new Set();

    const addTile = (z, tx, ty) => {
      if (z < 2 || z > 18) return;
      const n = Math.pow(2, z);
      const wx = ((tx % n) + n) % n;
      if (ty < 0 || ty >= n) return;
      const url = formatTileUrl(activeTileUrlTemplate, z, wx, ty);
      if (seenBatch.has(url) || preloadedTileUrls.has(url)) return;
      seenBatch.add(url);
      queue.push(url);
    };

    const padRadius = speed >= 4 ? 2 : 1;

    for (const seg of segments) {
      const path = seg.leg.path;
      const zSpeed = getLegZoom(seg, speed);
      const zBase = getLegZoom(seg, 1);
      const step = Math.max(1, Math.floor(path.length / 26));

      for (let i = 0; i < path.length; i += step) {
        const pt = path[i];
        const cx = Math.floor(lng2tileX(pt.lng, zSpeed));
        const cy = Math.floor(lat2tileY(pt.lat, zSpeed));

        for (let dx = -padRadius; dx <= padRadius; dx++) {
          for (let dy = -padRadius; dy <= padRadius; dy++) {
            addTile(zSpeed, cx + dx, cy + dy);
          }
        }

        // Tesela padre z-1 para transiciones rápidas sin cuadros en blanco
        if (zSpeed > 2) {
          const px = Math.floor(cx / 2);
          const py = Math.floor(cy / 2);
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              addTile(zSpeed - 1, px + dx, py + dy);
            }
          }
        }

        if (zBase !== zSpeed) {
          const bx = Math.floor(lng2tileX(pt.lng, zBase));
          const by = Math.floor(lat2tileY(pt.lat, zBase));
          addTile(zBase, bx, by);
        }
      }
      if (queue.length >= 420) break;
    }

    if (queue.length === 0) return;

    const toFetch = queue.slice(0, 420);
    let idx = 0;
    const WORKERS = 8;

    const worker = () => {
      if (!playback.open || runId !== preloadRunId || idx >= toFetch.length) return;
      const url = toFetch[idx++];
      const img = new Image();
      const next = () => {
        if (preloadedTileUrls.size > 1200) preloadedTileUrls.clear();
        preloadedTileUrls.add(url);
        worker();
      };
      img.onload = next;
      img.onerror = next;
      img.src = url;
    };

    for (let w = 0; w < Math.min(WORKERS, toFetch.length); w++) {
      worker();
    }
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
      keepBuffer: 8,
      updateInterval: 50,
      updateWhenZooming: false,
      updateWhenIdle: false,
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
      preloadedTileUrls.clear();
      L.tileLayer(fallbackUrl, {
        ...tileOpts,
        attribution: isHttp ? '&copy; OpenStreetMap contributors' : 'Tiles &copy; Esri',
      }).addTo(map);
    });

    primaryTiles.addTo(map);
    editLayerGroup = L.layerGroup().addTo(map);

    map.on('click', () => {
      if (playback.open && playback.cinema) {
        cancelRecordCountdown();
        setCinemaMode(false);
      }
    });

    // Clic derecho (o toque largo en mapa) para agregar un destino nuevo
    map.on('contextmenu', async (e) => {
      if (playback.open) return;
      const { lat } = e.latlng;
      const lng = normalizeLng(e.latlng.lng);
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
      relocatingStopId = null;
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

  function cancelRecordCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    $('recordCountdown')?.classList.add('hidden');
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

  function setCinemaMode(enabled, opts = {}) {
    playback.cinema = Boolean(enabled);
    playback.keepCaption = Boolean(enabled && opts.keepCaption);
    const appEl = $('app');
    if (appEl) {
      appEl.classList.toggle('cinema-mode', playback.cinema);
      appEl.classList.toggle('cinema-keep-caption', playback.keepCaption);
    }

    const hint = $('cinemaHint');
    if (cinemaHintTimer) {
      clearTimeout(cinemaHintTimer);
      cinemaHintTimer = null;
    }
    if (hint) {
      if (playback.cinema && !opts.silent) {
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
      const chunks = toLatLngChunks(l.path);
      L.polyline(chunks, { color: '#ffffff', weight: cfg.weight + 4, opacity: 0.85 }).addTo(editLayerGroup);
      L.polyline(chunks, {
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
        const cards = $('panel-itinerary')?.querySelectorAll('.stop-card');
        if (cards) {
          cards.forEach((c) => {
            const isMatch = c.dataset.stopId === s.id;
            c.classList.toggle('selected', isMatch);
            if (isMatch) c.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
        }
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
      lng: normalizeLng(p1.lng + shortestLngDelta(p1.lng, p2.lng) * lt),
    };

    const partial = path.slice(0, lo + 1);
    partial.push(pos);
    return { partial, pos, deg: bearing(p1, path[Math.min(path.length - 1, hi + 1)]) };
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

  function resetPlaybackToStart(autoPlay = true) {
    clearFlyState();
    cancelRecordCountdown();
    const firstSeg = playback.segments[0];
    const p0 = firstSeg?.leg.path[0];
    const initialZoom = getLegZoom(firstSeg, playback.speed);
    playback.progress = 0;
    playback.playing = autoPlay;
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
    updatePlaybackFrame(0, 0.016);
    updatePlayIcon();
    if (autoPlay) startRaf();
  }

  function openPlayback(startInCinema = false) {
    if (!map || legs.length === 0) return;
    const cinemaOn = startInCinema === true;

    clearFlyState();
    cancelRecordCountdown();
    editLayerGroup.clearLayers();
    cleanupPlaybackLayers();

    const { segments, totalSec } = buildTimeline();
    const initialZoom = getLegZoom(segments[0], playback.speed);

    playback = {
      ...playback,
      open: true,
      playing: true,
      cinema: cinemaOn,
      keepCaption: false,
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
      L.polyline(toLatLngChunks(s.leg.path), { color: '#94a3b8', weight: 2, opacity: 0.3 }).addTo(map)
    );

    playbackLayers.done = segments.map((s) => {
      const cfg = TRANSPORT[s.leg.transport];
      const chunks = toLatLngChunks(s.leg.path);
      return L.layerGroup([
        L.polyline(chunks, { color: '#ffffff', weight: cfg.weight + 4, opacity: 0.9 }),
        L.polyline(chunks, {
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
    updatePlaybackFrame(0, 0.016);
    preloadPlaybackTiles(segments, playback.speed);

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
    cancelRecordCountdown();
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
    $('recordModal')?.classList.add('hidden');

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

  function updatePlaybackFrame(p, dt = 0.016) {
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

      // Zoom in automático en tramos cortos y zoom out en tramos largos / altas velocidades
      if (active.legIndex > 0 && playback.followCamera && playback.playing) {
        const ideal = getLegZoom(active, playback.speed);
        if (playback.zoom !== null && Math.abs(ideal - playback.zoom) >= 1) {
          playback.zoom = ideal;
          playback.flying = true;
          const flyDur = playback.speed >= 5 ? 0.25 : playback.speed >= 3 ? 0.4 : 0.78;
          playback.holdSec = flyDur + 0.05;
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

    playbackLayers.activeCasing.setLatLngs(toLatLngChunks(sample.partial));
    playbackLayers.activeLine.setLatLngs(toLatLngChunks(sample.partial));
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
      playback.holdSec = Math.max(playback.holdSec, 0.65 / Math.min(3.5, playback.speed));
    }

    if (playback.followCamera && !playback.flying) {
      const camRate = playback.speed >= 5 ? 20 : playback.speed >= 3 ? 13 : 8;
      const alpha = 1 - Math.exp(-camRate * Math.max(0.004, dt));

      if (!playback.cam) {
        playback.cam = { lat: sample.pos.lat, lng: sample.pos.lng };
      } else {
        playback.cam = {
          lat: playback.cam.lat + (sample.pos.lat - playback.cam.lat) * alpha,
          lng: normalizeLng(playback.cam.lng + shortestLngDelta(playback.cam.lng, sample.pos.lng) * alpha),
        };
      }
      const curCenter = map.getCenter();
      if (
        Math.abs(curCenter.lat - playback.cam.lat) > 0.0001 ||
        Math.abs(shortestLngDelta(curCenter.lng, playback.cam.lng)) > 0.0001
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
        <button id="finaleDownloadBtn" class="btn-primary full-width" type="button"><i data-lucide="download"></i>Grabar video en mi dispositivo</button>
        <div style="display:flex;gap:8px">
          <button id="replayBtn" class="btn-outline" style="flex:1;background:rgba(255,255,255,0.12);border-color:rgba(255,255,255,0.2);color:#fff" type="button">Ver de nuevo</button>
          <button id="exitFinaleBtn" class="btn-outline" style="flex:1;background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.2);color:#fff" type="button">Volver</button>
        </div>
      </div>
    `;
    el.classList.remove('hidden');

    $('finaleDownloadBtn').onclick = openRecordModal;
    $('replayBtn').onclick = () => resetPlaybackToStart(true);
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
        updatePlaybackFrame(1, dt);
        updatePlayIcon();
        showFinaleCard();
        return;
      }
      updatePlaybackFrame(playback.progress, dt);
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

  // === Grabación nativa de pantalla según dispositivo ===
  let selectedRecordPlatform = null;

  const PLATFORM_GUIDES = {
    ios: {
      badge: 'Detectado: iPhone / iPad',
      shortcutHint: 'Activa la grabación en tu Centro de Control',
      html: `
        <ol>
          <li>Desliza hacia abajo desde la esquina superior derecha (o hacia arriba en iPhone con botón de inicio) para abrir el <strong>Centro de Control</strong>.</li>
          <li>Toca el icono de <strong>Grabar pantalla</strong> (el círculo dentro de otro círculo) y espera la cuenta de 3 segundos.</li>
          <li>Regresa aquí y pulsa el botón azul de abajo para reproducir el mapa limpio sin botones.</li>
        </ol>
        <div class="record-tip">Si no ves el botón en tu Centro de Control, actívalo en <em>Ajustes → Centro de control → Grabación de pantalla</em>.</div>
      `,
    },
    android: {
      badge: 'Detectado: Android',
      shortcutHint: 'Activa la grabación en los Ajustes rápidos',
      html: `
        <ol>
          <li>Desliza dos veces desde la parte superior de la pantalla para abrir los <strong>Ajustes rápidos</strong>.</li>
          <li>Toca <strong>Grabación de pantalla</strong> (o <em>Screen Recorder</em>) e inicia la captura.</li>
          <li>Pulsa el botón azul de abajo: pondremos el mapa limpio y arrancará tras 3 segundos.</li>
        </ol>
        <div class="record-tip">Cuando termine la ruta, detén la grabación desde la barra superior; el video se guardará directo en tu Galería.</div>
      `,
    },
    windows: {
      badge: 'Detectado: Windows PC',
      shortcutHint: 'Pulsa Win + Alt + R para iniciar la grabación',
      html: `
        <ol>
          <li>Pulsa el botón azul de abajo para entrar en pantalla completa y mapa limpio.</li>
          <li>Durante la cuenta regresiva, presiona <span class="record-kbd">Win</span> + <span class="record-kbd">Alt</span> + <span class="record-kbd">R</span> para iniciar la grabación nativa de Windows (Xbox Game Bar).</li>
          <li>Vuelve a pulsar <span class="record-kbd">Win</span> + <span class="record-kbd">Alt</span> + <span class="record-kbd">R</span> al finalizar para guardar el MP4 en tu carpeta <em>Videos → Capturas</em>.</li>
        </ol>
        <div class="record-tip">También puedes abrir la herramienta Recortes con <span class="record-kbd">Win</span> + <span class="record-kbd">Shift</span> + <span class="record-kbd">S</span> y elegir modo video.</div>
      `,
    },
    mac: {
      badge: 'Detectado: Mac',
      shortcutHint: 'Pulsa Cmd + Shift + 5 para iniciar la grabación',
      html: `
        <ol>
          <li>Pulsa el botón azul de abajo para abrir el mapa en pantalla limpia.</li>
          <li>Presiona <span class="record-kbd">Cmd ⌘</span> + <span class="record-kbd">Shift ⇧</span> + <span class="record-kbd">5</span> para abrir el grabador nativo de macOS y haz clic en <strong>Grabar toda la pantalla</strong>.</li>
          <li>Al terminar el viaje, pulsa el icono de detener en la barra superior de tu Mac; el video se guardará en tu Escritorio.</li>
        </ol>
        <div class="record-tip">Atajo rápido para detener desde teclado: <span class="record-kbd">Cmd</span> + <span class="record-kbd">Ctrl</span> + <span class="record-kbd">Esc</span>.</div>
      `,
    },
  };

  function detectPlatform() {
    const ua = navigator.userAgent || '';
    const plat = navigator.platform || '';
    if (/iPhone|iPad|iPod/i.test(ua) || (plat === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/i.test(ua)) return 'android';
    if (/Mac/i.test(plat) || /Macintosh/i.test(ua)) return 'mac';
    return 'windows';
  }

  function renderRecordPlatformGuide(platform) {
    selectedRecordPlatform = platform;
    const guide = PLATFORM_GUIDES[platform] || PLATFORM_GUIDES.windows;
    const detected = detectPlatform();

    $('recordDetectedBadge').textContent =
      platform === detected ? guide.badge : `Guía para ${platform === 'ios' ? 'iPhone / iPad' : platform === 'android' ? 'Android' : platform === 'mac' ? 'Mac' : 'Windows'}`;

    document.querySelectorAll('#recordPlatformTabs .record-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.platform === platform);
    });

    $('recordStepsBody').innerHTML = guide.html;
  }

  function openRecordModal() {
    if (!playback.segments.length) return;
    playback.playing = false;
    updatePlayIcon();
    const detected = detectPlatform();
    renderRecordPlatformGuide(detected);
    $('recordModal').classList.remove('hidden');
    refreshIcons();
  }

  async function startCleanRecordSequence() {
    const platform = selectedRecordPlatform || detectPlatform();
    const keepCaption = Boolean($('recordKeepCaption')?.checked);
    const guide = PLATFORM_GUIDES[platform] || PLATFORM_GUIDES.windows;

    $('recordModal').classList.add('hidden');
    $('finaleCard').classList.add('hidden');

    if ((platform === 'windows' || platform === 'mac') && document.documentElement.requestFullscreen && !document.fullscreenElement) {
      try {
        await $('app').requestFullscreen();
      } catch {}
    }

    setCinemaMode(true, { silent: true, keepCaption });
    resetPlaybackToStart(false);
    preloadPlaybackTiles(playback.segments, playback.speed);

    if (map) {
      setTimeout(() => {
        if (map && playback.open) map.invalidateSize({ animate: false });
      }, 80);
    }

    cancelRecordCountdown();
    const box = $('recordCountdown');
    const numEl = $('countdownNum');
    const subEl = $('countdownSub');

    let left = 3;
    numEl.textContent = String(left);
    subEl.textContent = guide.shortcutHint;
    box.classList.remove('hidden');

    countdownTimer = setInterval(() => {
      left -= 1;
      if (left > 0) {
        numEl.textContent = String(left);
      } else {
        cancelRecordCountdown();
        if (playback.open) {
          playback.playing = true;
          playback.lastTs = null;
          updatePlayIcon();
          startRaf();
        }
      }
    }, 1000);
  }

  // === Paneles de interfaz (con preservación exacta de scroll y buscador) ===
  function renderItinerary() {
    const adv = activeAdv();
    const stats = computeStats();
    const container = $('panel-itinerary');
    if (!container) return;

    // Preservar posición del scroll y estado del buscador principal antes de actualizar el DOM
    const prevScrollEl = container.querySelector('.panel-scroll');
    const savedScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;
    const prevSearchEl = $('placeSearch');
    const savedSearchVal = prevSearchEl ? prevSearchEl.value : '';
    const wasSearchFocused = prevSearchEl && document.activeElement === prevSearchEl;
    const savedSelStart = wasSearchFocused ? prevSearchEl.selectionStart : null;
    const savedSelEnd = wasSearchFocused ? prevSearchEl.selectionEnd : null;

    const stopsHtml =
      adv.destinations.length === 0
        ? `<div class="empty-state">
            <div class="empty-icon"><i data-lucide="map-pin"></i></div>
            <h3>Empieza tu itinerario</h3>
            <p>Busca una ciudad, lugar o pega un enlace de Google Maps arriba. También puedes hacer clic derecho en el mapa.</p>
          </div>`
        : `${adv.destinations.length > 1 ? `<p class="reorder-tip"><i data-lucide="grip-vertical"></i>Mantén presionada una parada para moverla de posición</p>` : ''}
          ${adv.destinations
            .map((s, idx) => {
              const leg = idx > 0 ? legs[idx - 1] : null;
              const isExp = expandedStopId === s.id;
              const isReloc = relocatingStopId === s.id;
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
                <div class="stop-card ${selectedStopId === s.id ? 'selected' : ''}" data-stop-idx="${idx}" data-stop-id="${s.id}">
                  <div class="stop-head">
                    ${adv.destinations.length > 1 ? `<span class="drag-grip" aria-hidden="true" title="Mantén presionado para reordenar"><i data-lucide="grip-vertical"></i></span>` : ''}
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
                        <label class="field-label">Nombre visible</label>
                        <input type="text" class="input-sm" data-name-id="${s.id}" value="${esc(s.name)}" placeholder="Nombre de la parada" />
                      </div>

                      <div class="relocate-section">
                        <div class="relocate-header">
                          <span class="relocate-current">
                            <i data-lucide="map-pin"></i>
                            <span>${esc(s.country || 'Ubicación fijada en el mapa')}</span>
                          </span>
                          <button type="button" class="btn-outline btn-xs" data-reloc-toggle="${s.id}">
                            <i data-lucide="${isReloc ? 'x' : 'search'}"></i>
                            <span>${isReloc ? 'Cerrar' : 'Cambiar ubicación'}</span>
                          </button>
                        </div>
                        ${isReloc ? `
                          <div class="search-wrap relocate-search-wrap" data-reloc-box="${s.id}">
                            <i data-lucide="search" class="search-icon"></i>
                            <input
                              type="text"
                              class="search-input input-reloc"
                              data-reloc-input="${s.id}"
                              placeholder="Buscar el lugar correcto o enlace de Maps..."
                              autocomplete="off"
                            />
                            <div class="search-results hidden" data-reloc-results="${s.id}"></div>
                          </div>
                        ` : ''}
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
            .join('')}`;

    container.innerHTML = `
      <div class="panel-head">
        <h2 id="advTitleDisplay" class="panel-title" title="Clic para renombrar">${esc(adv.title)}</h2>
        <div id="itinerarySummarySub" class="panel-sub"><span class="mono">${formatKm(stats.totalKm)}</span> · ${adv.destinations.length} ${adv.destinations.length === 1 ? 'destino' : 'destinos'}${stats.countries.length ? ` · ${stats.countries.length} ${stats.countries.length === 1 ? 'país' : 'países'}` : ''}</div>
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

    // Restaurar scroll exacto y texto del buscador principal
    const nextScrollEl = container.querySelector('.panel-scroll');
    if (nextScrollEl && savedScrollTop > 0) {
      nextScrollEl.scrollTop = savedScrollTop;
    }

    const searchInput = $('placeSearch');
    const resultsBox = $('searchResults');
    const clearBtn = $('clearSearchBtn');

    if (savedSearchVal) {
      searchInput.value = savedSearchVal;
      clearBtn.classList.remove('hidden');
      if (wasSearchFocused) {
        searchInput.focus();
        if (savedSelStart !== null && savedSelEnd !== null) {
          searchInput.setSelectionRange(savedSelStart, savedSelEnd);
        }
      }
    }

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
        container.querySelectorAll('[data-new-mode]').forEach((x) => {
          const m = x.dataset.newMode;
          const isAct = m === newTransport;
          x.classList.toggle('active', isAct);
          x.style.color = isAct ? TRANSPORT[m].color : '';
        });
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
        if (Date.now() < suppressClickUntil) return;
        selectedStopId = b.dataset.focusId;
        const s = adv.destinations.find((x) => x.id === selectedStopId);
        if (s && map) map.panTo([s.lat, s.lng], { animate: true });
        renderEditMap();
        container.querySelectorAll('.stop-card').forEach((c) => {
          c.classList.toggle('selected', c.dataset.stopId === selectedStopId);
        });
      };
    });

    container.querySelectorAll('[data-toggle-id]').forEach((b) => {
      b.onclick = () => {
        if (Date.now() < suppressClickUntil) return;
        const id = b.dataset.toggleId;
        selectedStopId = id;
        expandedStopId = expandedStopId === id ? null : id;
        if (expandedStopId !== id) relocatingStopId = null;
        const s = adv.destinations.find((x) => x.id === id);
        if (s && map) map.panTo([s.lat, s.lng], { animate: true });
        renderEditMap();
        renderItinerary();
        refreshIcons();
      };
    });

    // Cambiar ubicación de un lugar existente buscando nuevamente
    container.querySelectorAll('[data-reloc-toggle]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.relocToggle;
        relocatingStopId = relocatingStopId === id ? null : id;
        renderItinerary();
        refreshIcons();
        if (relocatingStopId === id) {
          const inp = container.querySelector(`[data-reloc-input="${id}"]`);
          if (inp) inp.focus();
        }
      };
    });

    container.querySelectorAll('[data-reloc-input]').forEach((inp) => {
      const stopId = inp.dataset.relocInput;
      const box = container.querySelector(`[data-reloc-results="${stopId}"]`);
      inp.oninput = () => {
        const q = inp.value.trim();
        clearTimeout(relocSearchTimer);
        if (q.length < 2) {
          relocSearchRunId++;
          box.classList.add('hidden');
          return;
        }
        relocSearchTimer = setTimeout(() => {
          fetchPlaces(
            q,
            box,
            inp,
            (item) => {
              updateActive((a) => {
                const target = a.destinations.find((x) => x.id === stopId);
                if (!target) return;
                target.name = item.name;
                target.country = item.country || '';
                target.lat = item.lat;
                target.lng = item.lng;
              });
              selectedStopId = stopId;
              relocatingStopId = null;
              if (map) map.panTo([item.lat, item.lng], { animate: true });
              computeAllLegs();
            },
            true
          );
        }, 360);
      };
      inp.onkeydown = (e) => {
        if (e.key === 'Enter') {
          const first = box.querySelector('.search-item');
          if (first) {
            e.preventDefault();
            first.click();
          }
        } else if (e.key === 'Escape') {
          box.classList.add('hidden');
        }
      };
    });

    // Edición de nombre, fechas y notas sin perder la posición de scroll
    container.querySelectorAll('[data-name-id]').forEach((inp) => {
      const stopId = inp.dataset.nameId;
      inp.oninput = () => {
        const nextName = inp.value;
        updateActive((a) => {
          const d = a.destinations.find((x) => x.id === stopId);
          if (d) d.name = nextName;
        });
        const cardTitle = inp.closest('.stop-card')?.querySelector('.stop-name');
        if (cardTitle) cardTitle.textContent = nextName || 'Destino';
      };
      inp.onchange = () => {
        const finalName = inp.value.trim() || 'Destino';
        if (!inp.value.trim()) inp.value = finalName;
        updateActive((a) => {
          const d = a.destinations.find((x) => x.id === stopId);
          if (d) d.name = finalName;
        });
        const idx = adv.destinations.findIndex((x) => x.id === stopId);
        if (idx > 0 && legs[idx - 1]) legs[idx - 1].toName = finalName;
        if (idx >= 0 && legs[idx]) legs[idx].fromName = finalName;
        renderEditMap();
        renderStats();
        renderAdventures();
        refreshIcons();
      };
    });

    const syncStopMetaDom = (stopId) => {
      const d = activeAdv().destinations.find((x) => x.id === stopId);
      const card = container.querySelector(`.stop-card[data-stop-id="${stopId}"]`);
      const metaEl = card?.querySelector('.stop-meta');
      if (d && metaEl) {
        metaEl.innerHTML = `${esc(d.country || 'Destino')}${d.arrivalDate ? ` · <span class="mono">${formatDate(d.arrivalDate)}</span>` : ''}`;
      }
      renderStats();
      refreshIcons();
    };

    container.querySelectorAll('[data-arr-id]').forEach((inp) => {
      inp.onchange = () => {
        const stopId = inp.dataset.arrId;
        updateActive((a) => {
          const d = a.destinations.find((x) => x.id === stopId);
          if (!d) return;
          d.arrivalDate = inp.value;
          if (d.departureDate && d.arrivalDate && d.departureDate < d.arrivalDate) {
            d.departureDate = d.arrivalDate;
            const depInp = container.querySelector(`[data-dep-id="${stopId}"]`);
            if (depInp) depInp.value = d.departureDate;
          }
        });
        syncStopMetaDom(stopId);
      };
    });

    container.querySelectorAll('[data-dep-id]').forEach((inp) => {
      inp.onchange = () => {
        const stopId = inp.dataset.depId;
        updateActive((a) => {
          const d = a.destinations.find((x) => x.id === stopId);
          if (!d) return;
          d.departureDate = inp.value;
          if (d.arrivalDate && d.departureDate && d.departureDate < d.arrivalDate) {
            d.arrivalDate = d.departureDate;
            const arrInp = container.querySelector(`[data-arr-id="${stopId}"]`);
            if (arrInp) arrInp.value = d.arrivalDate;
          }
        });
        syncStopMetaDom(stopId);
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
        moveStopOrder(idx, idx + dir);
      };
    });

    container.querySelectorAll('[data-del-id]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.delId;
        updateActive((a) => (a.destinations = a.destinations.filter((d) => d.id !== id)));
        if (expandedStopId === id) expandedStopId = null;
        if (relocatingStopId === id) relocatingStopId = null;
        if (selectedStopId === id) selectedStopId = null;
        computeAllLegs();
      };
    });

    const pBtn = $('panelPlayBtn');
    if (pBtn) pBtn.onclick = () => openPlayback(false);
    const cBtn = $('panelCinemaBtn');
    if (cBtn) cBtn.onclick = () => openPlayback(true);
  }

  function moveStopOrder(fromIdx, toIdx) {
    const len = activeAdv().destinations.length;
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= len || toIdx >= len) return;
    updateActive((a) => {
      const [moved] = a.destinations.splice(fromIdx, 1);
      a.destinations.splice(toIdx, 0, moved);
    });
    computeAllLegs();
  }

  function renderSearchSuggestions(items, box, input, onSelect) {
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
        box.classList.add('hidden');
        if (typeof onSelect === 'function') {
          onSelect(it);
          return;
        }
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
        computeAllLegs().then(fitAllStops);
      };
    });
  }

  async function fetchPlaces(query, box, input, onSelect = null, isReloc = false) {
    const currentRun = isReloc ? ++relocSearchRunId : ++searchRunId;
    box.innerHTML = `<div style="padding:10px 12px;font-size:12px;color:#64748b">Buscando...</div>`;
    box.classList.remove('hidden');

    const gmapsPinMatch = query.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    const gmapsAtMatch = query.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    const gmapsQMatch = query.match(/[?&](?:q|ll)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    const coordMatch = query.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/);

    const matchedCoords = gmapsPinMatch || gmapsAtMatch || gmapsQMatch || coordMatch;
    if (matchedCoords) {
      const lat = parseFloat(matchedCoords[1]);
      const lng = normalizeLng(parseFloat(matchedCoords[2]));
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
              sub: 'Coordenadas / enlace de Google Maps — clic para usar',
              country: '',
              lat,
              lng,
              openEditor: !nameMatch,
            },
          ],
          box,
          input,
          onSelect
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
      if (currentRun !== (isReloc ? relocSearchRunId : searchRunId)) return;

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
        merged.push({ name: name.trim(), sub: sub || name, country: country || '', lat, lng: normalizeLng(lng) });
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
        box.innerHTML = `<div style="padding:10px 12px;font-size:12px;color:#64748b">No se encontraron resultados. Prueba otro nombre o pega un enlace de Google Maps.</div>`;
        return;
      }

      renderSearchSuggestions(items, box, input, onSelect);
    } catch {
      if (currentRun !== (isReloc ? relocSearchRunId : searchRunId)) return;
      box.innerHTML = `<div style="padding:10px 12px;font-size:12px;color:#e11d48">No se pudo conectar con la búsqueda. Revisa tu conexión.</div>`;
    }
  }

  function renderStats() {
    const stats = computeStats();
    const el = $('panel-stats');
    if (!el) return;

    const prevScroll = el.querySelector('.panel-scroll')?.scrollTop || 0;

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

    const nextScroll = el.querySelector('.panel-scroll');
    if (nextScroll && prevScroll > 0) nextScroll.scrollTop = prevScroll;

    const sp = $('statsPlayBtn');
    if (sp) sp.onclick = () => openPlayback(false);
  }

  function renderAdventures() {
    const el = $('panel-adventures');
    if (!el) return;

    const prevScroll = el.querySelector('.panel-scroll')?.scrollTop || 0;

    el.innerHTML = `
      <div class="panel-scroll">
        <h2 class="panel-title">Tus aventuras</h2>
        <div class="panel-sub" style="margin-bottom:14px">Se guardan directamente en tu dispositivo. Sin cuentas ni login.</div>

        <form id="createAdvForm" class="create-form">
          <input id="newAdvTitle" class="input-sm" type="text" placeholder="Nombre de nueva aventura..." />
          <button class="btn-primary btn-sm" type="submit"><i data-lucide="plus"></i>Crear</button>
        </form>

        ${state.adventures.map((a) => {
          const isRenaming = renamingAdvId === a.id;
          return `
            <div class="adv-card ${a.id === state.activeId ? 'active' : ''}">
              ${isRenaming ? `
                <form class="adv-rename-form" data-ren-form="${a.id}">
                  <input class="input-sm" id="renameAdvInput" type="text" value="${esc(a.title)}" maxlength="80" />
                  <button class="btn-primary btn-sm" type="submit">Guardar</button>
                  <button class="btn-outline btn-sm" type="button" data-ren-cancel="${a.id}">Cancelar</button>
                </form>
              ` : `
                <button class="adv-select-btn" data-sel-adv="${a.id}" type="button">
                  <div class="adv-title">${esc(a.title)} ${a.id === state.activeId ? '<i data-lucide="check" style="width:15px;height:15px;color:#1d4ed8"></i>' : ''}</div>
                  <div class="adv-meta">${a.destinations.length} ${a.destinations.length === 1 ? 'destino' : 'destinos'}</div>
                </button>
              `}
              <div class="adv-actions">
                ${!isRenaming ? `<button class="btn-outline btn-sm" data-ren-adv="${a.id}" type="button"><i data-lucide="pencil"></i>Renombrar</button>` : ''}
                <button class="btn-outline btn-sm" data-dup-adv="${a.id}" type="button"><i data-lucide="copy"></i>Duplicar</button>
                ${state.adventures.length > 1 ? `<button class="delete-btn" data-del-adv="${a.id}" type="button"><i data-lucide="trash-2"></i>Eliminar</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}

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

    const nextScroll = el.querySelector('.panel-scroll');
    if (nextScroll && prevScroll > 0) nextScroll.scrollTop = prevScroll;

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
      relocatingStopId = null;
      renamingAdvId = null;
      switchView('itinerary');
      computeAllLegs();
    };

    el.querySelectorAll('[data-sel-adv]').forEach((b) => {
      b.onclick = () => {
        state.activeId = b.dataset.selAdv;
        saveState();
        selectedStopId = null;
        expandedStopId = null;
        relocatingStopId = null;
        renamingAdvId = null;
        switchView('itinerary');
        computeAllLegs().then(fitAllStops);
      };
    });

    el.querySelectorAll('[data-ren-adv]').forEach((b) => {
      b.onclick = () => {
        renamingAdvId = b.dataset.renAdv;
        renderAdventures();
        refreshIcons();
        const inp = $('renameAdvInput');
        if (inp) {
          inp.focus();
          inp.select();
        }
      };
    });

    el.querySelectorAll('[data-ren-cancel]').forEach((b) => {
      b.onclick = () => {
        renamingAdvId = null;
        renderAdventures();
        refreshIcons();
      };
    });

    el.querySelectorAll('[data-ren-form]').forEach((form) => {
      form.onsubmit = (e) => {
        e.preventDefault();
        const id = form.dataset.renForm;
        const val = $('renameAdvInput')?.value.trim();
        if (val) {
          const target = state.adventures.find((a) => a.id === id);
          if (target) {
            target.title = val;
            target.updatedAt = new Date().toISOString();
            saveState();
          }
        }
        renamingAdvId = null;
        renderAllPanels();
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
        renamingAdvId = null;
        computeAllLegs();
      };
    });

    el.querySelectorAll('[data-del-adv]').forEach((b) => {
      b.onclick = () => {
        if (state.adventures.length <= 1) return;
        state.adventures = state.adventures.filter((a) => a.id !== b.dataset.delAdv);
        if (state.activeId === b.dataset.delAdv) state.activeId = state.adventures[0].id;
        renamingAdvId = null;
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

  // === Reordenado por pulsación larga (Long-Press Drag & Drop) ===
  function bindLongPressReorder() {
    const panel = $('panel-itinerary');
    if (!panel) return;

    const clearDropIndicators = () => {
      panel.querySelectorAll('.stop-card').forEach((c) => {
        c.classList.remove('drop-before', 'drop-after');
      });
    };

    const cleanupDrag = () => {
      if (!dragState) return;
      clearTimeout(dragState.timer);
      if (dragState.scrollRaf) cancelAnimationFrame(dragState.scrollRaf);
      if (dragState.ghost) dragState.ghost.remove();
      dragState.card?.classList.remove('is-dragging');
      clearDropIndicators();
      document.body.classList.remove('is-reordering');
      dragState = null;
    };

    const computeDropSlot = (clientY) => {
      const cards = Array.from(panel.querySelectorAll('.stop-card'));
      let slot = cards.length;
      for (let i = 0; i < cards.length; i++) {
        const rect = cards[i].getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
          slot = i;
          break;
        }
      }
      return { cards, slot };
    };

    const updateDropVisual = (clientY) => {
      if (!dragState || !dragState.active) return;
      const { cards, slot } = computeDropSlot(clientY);
      const fromIdx = dragState.fromIdx;
      const toIdx = slot > fromIdx ? slot - 1 : slot;
      dragState.targetIdx = toIdx;

      clearDropIndicators();
      if (toIdx !== fromIdx && cards.length > 0) {
        if (slot < cards.length) {
          cards[slot].classList.add('drop-before');
        } else {
          cards[cards.length - 1].classList.add('drop-after');
        }
      }
    };

    const autoScrollStep = () => {
      if (!dragState || !dragState.active) return;
      const scrollEl = panel.querySelector('.panel-scroll');
      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect();
        const edge = 48;
        if (dragState.lastY < rect.top + edge) {
          scrollEl.scrollTop -= 6;
          updateDropVisual(dragState.lastY);
        } else if (dragState.lastY > rect.bottom - edge) {
          scrollEl.scrollTop += 6;
          updateDropVisual(dragState.lastY);
        }
      }
      dragState.scrollRaf = requestAnimationFrame(autoScrollStep);
    };

    const activateDrag = (ds) => {
      if (!dragState || dragState !== ds) return;
      if (activeAdv().destinations.length < 2) {
        cleanupDrag();
        return;
      }

      ds.active = true;
      document.body.classList.add('is-reordering');

      const rect = ds.card.getBoundingClientRect();
      ds.offsetY = ds.startY - rect.top;

      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.style.left = `${rect.left}px`;
      ghost.style.top = `${rect.top}px`;
      ghost.style.width = `${rect.width}px`;
      ghost.innerHTML = ds.card.querySelector('.stop-head')?.outerHTML || '';
      document.body.appendChild(ghost);
      ds.ghost = ghost;

      ds.card.classList.add('is-dragging');
      if (navigator.vibrate) {
        try { navigator.vibrate(18); } catch {}
      }
      updateDropVisual(ds.lastY);
      ds.scrollRaf = requestAnimationFrame(autoScrollStep);
    };

    panel.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const head = e.target.closest('.stop-head');
      if (!head) return;
      const card = head.closest('.stop-card');
      if (!card || activeAdv().destinations.length < 2) return;

      const fromIdx = Number(card.dataset.stopIdx);
      if (!Number.isFinite(fromIdx)) return;

      cleanupDrag();
      const ds = {
        fromIdx,
        targetIdx: fromIdx,
        startX: e.clientX,
        startY: e.clientY,
        lastY: e.clientY,
        offsetY: 0,
        card,
        active: false,
        ghost: null,
        scrollRaf: null,
        timer: null,
      };
      ds.timer = setTimeout(() => activateDrag(ds), 300);
      dragState = ds;
    });

    window.addEventListener(
      'pointermove',
      (e) => {
        if (!dragState) return;
        if (!dragState.active) {
          if (Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) > 8) {
            cleanupDrag();
          }
          return;
        }
        e.preventDefault();
        dragState.lastY = e.clientY;
        if (dragState.ghost) {
          dragState.ghost.style.top = `${e.clientY - dragState.offsetY}px`;
        }
        updateDropVisual(e.clientY);
      },
      { passive: false }
    );

    const finishDrag = () => {
      if (!dragState) return;
      const wasActive = dragState.active;
      const fromIdx = dragState.fromIdx;
      const toIdx = dragState.targetIdx;
      cleanupDrag();

      if (wasActive) {
        suppressClickUntil = Date.now() + 260;
        if (fromIdx !== toIdx) {
          moveStopOrder(fromIdx, toIdx);
        }
      }
    };

    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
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
      document.querySelectorAll('[data-reloc-box]').forEach((rBox) => {
        if (!rBox.contains(e.target)) {
          rBox.querySelector('.search-results')?.classList.add('hidden');
        }
      });
    });

    document.addEventListener('keydown', (e) => {
      if (!playback.open) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        cancelRecordCountdown();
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

    // Botones del nuevo asistente nativo de grabación de pantalla
    const dlBtn = $('downloadVideoBtn');
    if (dlBtn) dlBtn.onclick = openRecordModal;
    const mdlBtn = $('mobileDownloadBtn');
    if (mdlBtn) mdlBtn.onclick = openRecordModal;
    const closeRec = $('closeRecordModal');
    if (closeRec) closeRec.onclick = () => $('recordModal').classList.add('hidden');
    const startRec = $('startCleanRecordBtn');
    if (startRec) startRec.onclick = startCleanRecordSequence;
    document.querySelectorAll('#recordPlatformTabs .record-tab').forEach((btn) => {
      btn.onclick = () => renderRecordPlatformGuide(btn.dataset.platform);
    });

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
      cancelRecordCountdown();
      if (playback.progress >= 1) {
        resetPlaybackToStart(true);
      } else {
        playback.playing = !playback.playing;
        playback.lastTs = null;
        if (playback.playing) startRaf();
        updatePlayIcon();
      }
    };

    $('videoScrubber').oninput = (e) => {
      clearFlyState();
      cancelRecordCountdown();
      playback.progress = parseFloat(e.target.value);
      playback.holdSec = 0;
      playback.dwellDoneIdx = -1;
      playback.cam = null;
      $('finaleCard').classList.add('hidden');
      updatePlaybackFrame(playback.progress, 0.016);
    };

    document.querySelectorAll('.speed-btn').forEach((b) => {
      b.onclick = () => {
        playback.speed = Number(b.dataset.speed);
        document.querySelectorAll('.speed-btn').forEach((x) => x.classList.toggle('active', x === b));
        if (playback.open && playback.segments.length) {
          preloadPlaybackTiles(playback.segments, playback.speed);
          if (playback.followCamera && map && playback.activeIdx >= 0) {
            const curSeg = playback.segments[playback.activeIdx];
            const ideal = getLegZoom(curSeg, playback.speed);
            if (playback.zoom !== ideal) {
              playback.zoom = ideal;
              map.setZoom(ideal, { animate: false });
            }
          }
        }
      };
    });

    const jumpLeg = (delta) => {
      const segs = playback.segments;
      if (!segs.length) return;
      clearFlyState();
      cancelRecordCountdown();
      const cur = segs.findIndex((s) => playback.progress >= s.startT && playback.progress <= s.endT);
      const next = Math.max(0, Math.min(segs.length - 1, (cur >= 0 ? cur : segs.length - 1) + delta));
      playback.progress = segs[next].startT + 0.001;
      playback.holdSec = 0;
      playback.dwellDoneIdx = -1;
      playback.cam = null;
      $('finaleCard').classList.add('hidden');
      updatePlaybackFrame(playback.progress, 0.016);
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
        updatePlaybackFrame(playback.progress, 0.016);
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

    bindLongPressReorder();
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