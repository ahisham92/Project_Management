// MarineTwin's 3D view: the asset's Revit model (IFC or glTF), or a schematic drawn
// from its elements when there is no model yet, coloured by condition and set in its
// real surroundings: the sky and sun for the site's position and time of day, the sea at
// the tide's level, the weather, and the terminal at work around it (ships, cranes,
// trucks, cargo) for the kind of terminal it is.
//
// three.js is vendored under static/vendor/three. web-ifc, which reads IFC in the
// browser, is about 6 MB with its WebAssembly, so it is fetched only when an IFC model
// is opened, from the address in data-web-ifc. The live weather comes from Open-Meteo
// when the browser can reach it; otherwise the simulated conditions from the server.
//
// Frame: three's y is up and in metres above chart datum (model levels are mCD).
// The berth runs along x, and the sea is towards -z.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { Sky } from 'three/addons/Sky.js';
import { makeSea } from './marinetwin-sea.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { yardStacks, yardCrane, boxesIn, BAY } from './marinetwin-yard.js';
import { addFlag, flagCode, FLAG_NAMES } from './marinetwin-flags.js';
import { eventEffects } from './marinetwin-events.js';

const view = document.querySelector('.marine-view');
// The live port (step 4) plays the next two days through the same scene: marinetwin-live.js drives it.
const LIVE = view && view.dataset.mode === 'live';
// The lifecycle (step 5) plays the whole design life through it: marinetwin-life.js drives that.
const LIFE = view && view.dataset.mode === 'life';
// The risks page (step 6) shows one extreme event at a time on the model: damage and the area closed.
const RISK = view && view.dataset.mode === 'risk';
// The sensors plan (step 7) marks every planned sensor on the model, coloured by its check in a year.
const PLAN = view && view.dataset.mode === 'plan';
const pick = document.querySelector('.marine-pick');

function css(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

const STATE_COLOUR = {
  good: () => css('--good', '#0ca30c'),
  warning: () => css('--warning', '#fab219'),
  critical: () => css('--critical', '#d03b3b'),
  neutral: () => css('--axis', '#c3c2b7'),
};
const STATE_WORD = { good: 'Good', warning: 'Watch', critical: 'Act', neutral: 'No data' };
const FURNITURE = new Set(['fender', 'bollard', 'crane_rail', 'crane_stopper', 'storm_pin', 'ladder', 'ramp']);

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function note(text) {
  let el = view.querySelector('.marine-view-note');
  if (!el) {
    el = document.createElement('p');
    el.className = 'marine-view-note small muted';
    view.appendChild(el);
  }
  el.textContent = text;
  el.hidden = !text;
}

// --- materials ----------------------------------------------------------------------

function material(state, opacity = 1) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(STATE_COLOUR[state || 'neutral']()),
    roughness: 0.6, metalness: 0.1, transparent: opacity < 1, opacity,
  });
}

const REAL = {
  concrete: new THREE.MeshStandardMaterial({ color: 0xb9b5ab, roughness: 0.92 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x4b5560, roughness: 0.55, metalness: 0.6 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.9 }),
  asphalt: new THREE.MeshStandardMaterial({ color: 0x3d3f42, roughness: 0.95 }),
  land: new THREE.MeshStandardMaterial({ color: 0x8c8a6c, roughness: 1 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xe8b21a, roughness: 0.5, metalness: 0.3 }),
  crane: new THREE.MeshStandardMaterial({ color: 0xd84a1b, roughness: 0.5, metalness: 0.3 }),
  white: new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.6 }),
  hull: new THREE.MeshStandardMaterial({ color: 0x1f2c44, roughness: 0.6 }),
  antifouling: new THREE.MeshStandardMaterial({ color: 0x8e2420, roughness: 0.7 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.2, metalness: 0.5, emissive: 0x000000 }),
  lamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe2a8, emissiveIntensity: 0 }),
  shed: new THREE.MeshStandardMaterial({ color: 0x9aa3a8, roughness: 0.7, metalness: 0.3 }),
  coal: new THREE.MeshStandardMaterial({ color: 0x2b2722, roughness: 1 }),
  grain: new THREE.MeshStandardMaterial({ color: 0xc9a85a, roughness: 1 }),
  cement: new THREE.MeshStandardMaterial({ color: 0x9d9a92, roughness: 1 }),
  paving: new THREE.MeshStandardMaterial({ color: 0x77736b, roughness: 0.95 }),
  silo: new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.8 }),
};
// The jibs of the ships' own cranes (geared bulk carriers), slewed between hatch and quay as they work.
const GEAR = [];
const ROPE = new THREE.MeshBasicMaterial({ color: 0x222222 });
// The pool of light under each high mast at night: drawn, not lit, so a quay kilometres long can
// have hundreds of them. Off by day and when the power is cut.
// Soft at the edge, as a pool of light is: strongest under the lamp, fading out to nothing.
const POOL = (() => {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.min(1, Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2));
    const a = Math.pow(1 - r, 1.8) * 255;
    data.set([a, a, a, 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.needsUpdate = true;
  return t;
})();
const GLOW = new THREE.MeshBasicMaterial({ color: 0xffc98a, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, alphaMap: POOL });
GLOW.visible = false;
// A ship's own lights: lit at night whatever the shore's power is doing.
const SHIP_LAMP = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 0 });
const SHIP_GLOW = new THREE.MeshBasicMaterial({ color: 0xfff1d6, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, alphaMap: POOL });
// Vehicles' head and tail lamps: lit at night, a glint by day.
// (one material for both, white and red in the vertex colours, brighter than white at night)
const VEH_LAMP = new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x9a9a9a });
SHIP_GLOW.visible = false;
const SHIP_HOUSE = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.6, emissive: 0x4a3c26, emissiveIntensity: 0 });
const NAV = {
  red: new THREE.MeshBasicMaterial({ color: 0xff2a2a }), green: new THREE.MeshBasicMaterial({ color: 0x22ff66 }),
  white: new THREE.MeshBasicMaterial({ color: 0xffffff }),
};
const REAL_FOR_KIND = {
  pile: 'steel', combi_wall: 'steel', sheet_pile: 'steel', beam: 'concrete', slab: 'concrete', fender: 'rubber',
  bollard: 'steel', crane_rail: 'steel', crane_stopper: 'yellow', storm_pin: 'yellow', ladder: 'yellow', tie_rod: 'steel',
  ramp: 'steel', other: 'concrete',
};
// The yard cranes' paint: yellow steel, a white trolley and cab, black ropes.
const RTG_MATS = {
  frame: REAL.yellow, trolley: REAL.white, cab: REAL.glass, spreader: REAL.yellow,
  rope: new THREE.MeshBasicMaterial({ color: 0x222222 }),
};
const BOX_COLOURS = [0x1f4e8c, 0xe2b007, 0x2a7ab0, 0xb3261e, 0x2e7d32, 0xe0e0e0, 0xef6c00, 0x5d4037, 0x00838f, 0x8e24aa];

function showElement(element) {
  if (!pick) return;                    // the live port has no side panel
  if (!element) {
    pick.innerHTML = '<p class="small muted">Click an element to see its sensors.</p>';
    return;
  }
  const ur = (v) => (v === null || v === undefined ? '—' : Number(v).toFixed(2));
  const sensors = element.sensors.length
    ? '<ul>' + element.sensors.map((s) => `<li><span class="state-${s.state}" aria-hidden="true">●</span> <strong>${escapeHtml(s.label)}</strong><br><span class="small">${escapeHtml(s.headline)}</span></li>`).join('') + '</ul>'
    : '<p class="small muted">No sensors on it.</p>';
  pick.innerHTML = `
    <h3>${escapeHtml(element.name)}</h3>
    <p><span class="badge ${element.state}">${STATE_WORD[element.state]}</span>
       <span class="small muted">health ${element.health ?? '—'}</span></p>
    <p class="small">Design UR ${ur(element.design_ur)} · at end of life ${ur(element.ur_at_life)}</p>
    ${sensors}
    <p><a href="${element.href}">Open ${escapeHtml(element.name)} →</a></p>`;
}

// --- the schematic, when there is no model ---------------------------------------
// Positions are the elements' own x (along the berth), y (towards the sea) and z (up, mCD).

function schematic(elements) {
  const group = new THREE.Group();
  const xs = elements.map((e) => e.x);
  const ys = elements.map((e) => e.y);
  const minX = Math.min(...xs, 0) - 4;
  const maxX = Math.max(...xs, 0) + 4;
  const structural = elements.filter((e) => ['pile', 'beam', 'slab', 'combi_wall', 'sheet_pile'].includes(e.kind));
  const front = Math.max(...structural.map((e) => e.y), 0) + 0.6;
  const back = Math.min(...ys, 0) - 4;
  const slab = elements.find((e) => e.kind === 'slab');
  const top = slab ? slab.z + 0.4 : Math.max(...elements.map((e) => e.z), 3);
  for (const e of elements) {
    let geometry;
    let at = new THREE.Vector3(e.x, e.z, -e.y);
    switch (e.kind) {
      case 'pile':
        geometry = new THREE.CylinderGeometry(0.6, 0.6, top - 0.8 + 21, 24);
        at = new THREE.Vector3(e.x, (top - 0.8 - 21) / 2, -e.y);
        break;
      case 'combi_wall':
      case 'sheet_pile':
        geometry = new THREE.BoxGeometry(12, top + 23, 0.9);
        at = new THREE.Vector3(e.x, (top - 23) / 2, -e.y);
        break;
      case 'slab':
        geometry = new THREE.BoxGeometry(maxX - minX, 0.8, front - back);
        at = new THREE.Vector3((maxX + minX) / 2, top - 0.4, -(front + back) / 2);
        break;
      case 'beam':
        geometry = new THREE.BoxGeometry(maxX - minX, 1.6, 1.4);
        at = new THREE.Vector3((maxX + minX) / 2, top - 1.0, -front + 0.7);
        break;
      case 'bollard':
        geometry = new THREE.CylinderGeometry(0.35, 0.45, 0.9, 16);
        at = new THREE.Vector3(e.x, top + 0.45, -e.y);
        break;
      case 'fender':
        geometry = new THREE.BoxGeometry(2.2, 2.6, 1.2);
        at = new THREE.Vector3(e.x, Math.min(e.z, top - 1.4), -front - 0.6);
        break;
      case 'crane_rail':
        geometry = new THREE.BoxGeometry(maxX - minX, 0.25, 0.35);
        at = new THREE.Vector3((maxX + minX) / 2, top + 0.12, -e.y);
        break;
      case 'ladder':
        geometry = new THREE.BoxGeometry(0.6, top + 2, 0.15);
        at = new THREE.Vector3(e.x, (top - 2) / 2, -front - 0.1);
        break;
      case 'ramp':
        geometry = new THREE.BoxGeometry(12, 0.6, 22);
        geometry.rotateX(-0.12);
        at = new THREE.Vector3(e.x, top - 1.2, -front - 10);
        break;
      case 'crane_stopper':
      case 'storm_pin':
        geometry = new THREE.BoxGeometry(0.8, 0.6, 0.8);
        at = new THREE.Vector3(e.x, top + 0.3, -e.y);
        break;
      case 'tie_rod':
        geometry = new THREE.CylinderGeometry(0.08, 0.08, 20, 8);
        geometry.rotateX(Math.PI / 2);
        at = new THREE.Vector3(e.x, top - 2, -e.y + 10);
        break;
      default:
        geometry = new THREE.BoxGeometry(1.5, 1.5, 1.5);
    }
    const mesh = new THREE.Mesh(geometry, material(e.state, e.kind === 'slab' ? 0.85 : 1));
    mesh.position.copy(at);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.element = e;
    group.add(mesh);
  }
  return group;
}

// --- the Revit model -----------------------------------------------------------------

// A model reference matches exactly, case aside; a glTF node may add a suffix after a
// separator ("P01.001", "P01:shaft"), but P1 never matches P10.
function sameId(name, want) {
  const n = String(name).trim().toLowerCase();
  return n === want || (n.startsWith(want) && /^[^0-9a-z]/.test(n.slice(want.length)));
}

// The model's shapes, read by marinetwin-ifc-worker.js (or kept from an earlier visit), as meshes:
// one per tracked element, so it can be coloured and clicked, and a few big ones for the rest.
function meshesFrom(parts, origin) {
  const group = new THREE.Group();
  const byKey = new Map();
  for (const part of parts) {
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
    buffer.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3, true));
    buffer.setIndex(new THREE.BufferAttribute(part.index, 1));
    const mesh = new THREE.Mesh(buffer, REAL.concrete);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    for (const key of [part.global, part.name, part.tag]) {
      if (!key) continue;
      const k = String(key).trim().toLowerCase();
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(mesh);
    }
  }
  return {
    group,
    origin,
    meshesFor(ref) { return byKey.get(String(ref).trim().toLowerCase()) || []; },
  };
}

// The kept shapes, as marinetwin-ifc-worker.js packs them: "MTM1", the header's length, a JSON
// header (origin, and each part's ids and sizes), then each part's positions (float32), indices
// (uint32) and normals (int8, padded to 4), all gzipped.
function unpackShapes(buffer) {
  const bytes = new Uint8Array(buffer);
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== 'MTM1') throw new Error('not a MarineTwin shape file');
  const length = new DataView(buffer).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length)));
  let at = 8 + length + ((4 - (length % 4)) % 4);
  const parts = header.parts.map((p) => {
    const positions = new Float32Array(buffer, at, p.nv * 3); at += p.nv * 12;
    const index = new Uint32Array(buffer, at, p.ni); at += p.ni * 4;
    const normals = new Int8Array(buffer, at, p.nv * 3); at += p.nv * 3 + ((4 - ((p.nv * 3) % 4)) % 4);
    return { ...p, positions, normals, index };
  });
  return { parts, origin: header.origin };
}

async function fetchWithProgress(url, onProgress) {
  const answer = await fetch(url, { credentials: 'same-origin' });
  if (!answer.ok) throw new Error(`error ${answer.status}`);
  const total = Number(answer.headers.get('Content-Length')) || 0;
  if (!answer.body || !total) return answer.arrayBuffer();
  const reader = answer.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(Math.min(got / total, 1), got, total);
  }
  return new Blob(chunks).arrayBuffer();
}

const MB = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);

// The browser keeps the model it downloaded (the IFC, or the shapes kept from it) in its own
// cache, so going to another step and back opens it from the computer, not the network. One
// entry per asset: a newer model or newer shapes replace the older ones. `version` changes with
// the model file (it is the kept shapes' key), so a re-uploaded model is fetched again.
const CACHE = 'marinetwin-models-v1';
async function cachedBytes(url, version, onProgress) {
  const as = new URL(url, location.href);
  as.searchParams.set('v', version);
  let cache = null;
  try {
    cache = await caches.open(CACHE);
    const hit = await cache.match(as.href);
    if (hit) {
      const bytes = await hit.arrayBuffer();
      onProgress(1, bytes.byteLength, bytes.byteLength);
      return bytes;
    }
  } catch (err) { cache = null; }       // no cache here (a private window, an http address): just download
  const bytes = await fetchWithProgress(url, onProgress);
  if (cache) {
    const asset = as.pathname.replace(/\/model.*$/, '/model');
    (async () => {
      for (const old of await cache.keys()) if (new URL(old.url).pathname.startsWith(asset) && old.url !== as.href) await cache.delete(old);
      await cache.put(as.href, new Response(bytes));
    })().catch((err) => console.warn('The model could not be kept in this browser', err));
  }
  return bytes;
}
const keyOf = (url) => (url ? url.split('/').pop() : 'none');

async function loadKept(url) {
  const zipped = await cachedBytes(url, keyOf(url), (f, got, total) =>
    progress(0.8 * f, `Opening the Revit model: ${MB(got)} of ${MB(total)} MB`, 0, true));
  const raw = await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const { parts, origin } = unpackShapes(raw);
  return meshesFrom(parts, origin);
}

// A product web-ifc has been on this long is taken as one it will never finish (a broken void or
// sweep in the export): the reader starts again without it, up to SKIP_MOST of them.
const STUCK_MS = 25000;
const SKIP_MOST = 12;

// Reads the IFC in a worker, starting it again past any product it gets stuck on.
async function readIfc(url, base, refs, keepAt) {
  const bytes = await cachedBytes(url, keyOf(keepAt), (f, got, total) =>
    progress(0.6 * f, `Downloading the Revit model: ${MB(got)} of ${MB(total)} MB`, 0, true));
  const skipped = [];
  for (;;) {
    const got = await readOnce(bytes, base, refs, keepAt, skipped.map((s) => s.id));
    if (got.stuck) {
      skipped.push(got.stuck);
      if (skipped.length > SKIP_MOST) throw new Error(`the reader got stuck on ${skipped.length} objects (the last: ${got.stuck.name})`);
      continue;
    }
    if (skipped.length) {
      note(`Left out ${skipped.length} object${skipped.length > 1 ? 's' : ''} the reader could not build: ${skipped.map((s) => s.name).join(', ')}. ` +
        'Check their geometry in Revit (often a void or sweep) and export again.');
    }
    return got;
  }
}

// One go: resolves with the parts, or with {stuck} when a product takes longer than STUCK_MS.
function readOnce(bytes, base, refs, keepAt, skip) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('marinetwin-ifc-worker.js', import.meta.url), { type: 'module' });
    const parts = [];
    let reading = null;
    let at = null;
    let since = 0;
    let shown = 0;
    let watch = null;
    const stop = () => { clearTimeout(reading); clearInterval(watch); worker.terminate(); };
    progress(0.6, skip.length ? `Reading the model again, without ${skip.length} object${skip.length > 1 ? 's' : ''} it got stuck on` :
      'Reading the model. A big Revit model can take a minute or two the first time', 0.1);
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'progress' && m.stage === 'open') {
        reading = setTimeout(() => note('Still reading the model: big Revit exports take a while the first time. It is kept after that.'), 45000);
      } else if (m.type === 'progress' && m.stage === 'shapes') {
        clearTimeout(reading);
        progress(0.7, `Building the model: 0 of ${m.total.toLocaleString()} objects`);
      } else if (m.type === 'at') {
        at = m;
        since = performance.now();
        if (!watch) {
          watch = setInterval(() => {
            const waited = performance.now() - since;
            if (waited > 5000) progress(0.7 + 0.15 * (at.done / at.total), `Building the model: ${at.done.toLocaleString()} of ${at.total.toLocaleString()} objects, on ${at.name} for ${Math.round(waited / 1000)} s`);
            if (waited > STUCK_MS) { stop(); resolve({ stuck: { id: at.id, name: at.name } }); }
          }, 1000);
        }
        if (since - shown > 200) {
          shown = since;
          progress(0.7 + 0.15 * (m.done / m.total), `Building the model: ${m.done.toLocaleString()} of ${m.total.toLocaleString()} objects`);
        }
      } else if (m.type === 'part') {
        parts.push(m);
      } else if (m.type === 'kept') {
        if (!m.ok) console.warn('The shapes could not be kept on the server', m.why || '');
      } else if (m.type === 'done') {
        clearTimeout(reading);
        clearInterval(watch);
        resolve({ parts, origin: m.origin });   // the reader closes itself once it has kept the shapes
      } else if (m.type === 'error') {
        stop();
        reject(new Error(m.message));
      }
    };
    worker.onerror = (ev) => { stop(); reject(new Error(ev.message || 'the model reader stopped')); };
    // A copy, so the page still has the bytes if the reader has to start again.
    worker.postMessage({ bytes, base, refs, skip, keepAt: keepAt ? new URL(keepAt, location.href).href : null });
  });
}

async function loadIfc(twin, base) {
  if (twin.model_shapes) {
    try { return await loadKept(twin.model_shapes); } catch (err) { console.warn('Kept shapes unusable, reading the IFC again', err); }
  }
  const refs = twin.elements.flatMap((e) => [e.ref, e.name]);
  // The reader also keeps the shapes on the server, so the next visit opens in seconds.
  const { parts, origin } = await readIfc(twin.model, base, refs, twin.model_shapes_save);
  return meshesFrom(parts, origin);
}

async function loadGltf(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  const group = gltf.scene;
  const nodes = [];
  group.traverse((node) => {
    if (node.isMesh) { node.material = REAL.concrete; node.castShadow = node.receiveShadow = true; }
    nodes.push(node);
  });
  const meshesOf = (node) => {
    const out = [];
    node.traverse((n) => { if (n.isMesh) out.push(n); });
    return out;
  };
  return {
    group,
    meshesFor(ref) {
      const want = String(ref).trim().toLowerCase();
      const exact = nodes.find((n) => n.name && n.name.trim().toLowerCase() === want);
      const near = exact || nodes.find((n) => n.name && sameId(n.name, want));
      return near ? meshesOf(near) : [];
    },
  };
}

// --- the sun, the tide and the weather ----------------------------------------------

// The sun's altitude and azimuth (from north, clockwise), in radians, for a moment and a place.
export function sunPosition(date, lat, lon) {
  const rad = Math.PI / 180;
  const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 86400000;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const h = (gmst * 15 + lon) * rad - ra;
  const phi = lat * rad;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(h));
  const az = Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(h));
  return { alt, az: (az + 2 * Math.PI) % (2 * Math.PI) };
}

const WEATHER_WORDS = {
  0: 'clear', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'fog', 51: 'drizzle', 53: 'drizzle',
  55: 'drizzle', 61: 'rain', 63: 'rain', 65: 'heavy rain', 80: 'showers', 81: 'showers', 82: 'heavy showers',
  95: 'thunderstorm', 96: 'thunderstorm', 99: 'thunderstorm',
};
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

async function liveWeather(lat, lon) {
  const signal = AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined;
  const q = `latitude=${lat}&longitude=${lon}&timezone=auto`;
  const [met, sea] = await Promise.allSettled([
    fetch(`https://api.open-meteo.com/v1/forecast?${q}&wind_speed_unit=ms&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code,cloud_cover,is_day&daily=sunrise,sunset&forecast_days=1`, { signal }).then((r) => r.ok ? r.json() : null),
    fetch(`https://marine-api.open-meteo.com/v1/marine?${q}&current=wave_height,sea_level_height_msl&hourly=sea_level_height_msl&forecast_days=2`, { signal }).then((r) => r.ok ? r.json() : null),
  ]);
  const m = met.status === 'fulfilled' ? met.value : null;
  const s = sea.status === 'fulfilled' ? sea.value : null;
  if (!m || !m.current) return null;
  return { met: m, sea: s && s.current ? s : null };
}

// Typical air temperature for the latitude, season and hour, when nothing live is to hand.
function typicalTemperature(lat, date, solarHour) {
  const tropic = 27.5 - 0.42 * Math.max(0, Math.abs(lat) - 10);
  const season = (lat >= 0 ? 1 : -1) * Math.cos(2 * Math.PI * (date.getUTCMonth() - 6.5) / 12) * Math.min(Math.abs(lat), 45) / 4;
  return tropic + season + 3.5 * Math.sin(2 * Math.PI * (solarHour - 9) / 24);
}

function waterNormals() {
  // A tileable ripple texture: many small waves of random ways and phases (whole numbers of them
  // across the tile, so it repeats without a seam), the shorter ones lower, as on a real sea.
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const rnd = makeRng(4242);
  const waves = [];
  while (waves.length < 90) {
    const kx = Math.round((rnd() * 2 - 1) * 26);
    const ky = Math.round((rnd() * 2 - 1) * 26);
    const k = Math.hypot(kx, ky);
    if (k < 2.5 || k > 26) continue;
    waves.push([kx, ky, Math.pow(k, -1.6), rnd() * 2 * Math.PI]);
  }
  const dxs = new Float32Array(size * size);
  const dys = new Float32Array(size * size);
  let peak = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      for (const [kx, ky, a, ph] of waves) {
        const c = a * Math.cos(2 * Math.PI * (kx * x + ky * y) / size + ph);
        dx += c * kx;
        dy += c * ky;
      }
      dxs[y * size + x] = dx;
      dys[y * size + x] = dy;
      peak = Math.max(peak, Math.abs(dx), Math.abs(dy));
    }
  }
  for (let i = 0; i < size * size; i++) {
    const n = new THREE.Vector3(-dxs[i] / peak * 0.9, -dys[i] / peak * 0.9, 1).normalize();
    data[i * 4] = (n.x * 0.5 + 0.5) * 255;
    data[i * 4 + 1] = (n.y * 0.5 + 0.5) * 255;
    data[i * 4 + 2] = (n.z * 0.5 + 0.5) * 255;
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// --- the quay line ---------------------------------------------------------------------
// A long quay is seldom one straight berth: it runs in legs, bending with the shore, with the
// land behind it and the sea in front. Its fenders line its front, so their positions in plan,
// put in order along the quay and straightened, give the legs; the deck behind them says which
// side is land. Points are [x, z] in the model's plan.

// The points in order along the quay: from one end, always to the nearest not yet taken.
function alongQuay(points) {
  const centre = points.reduce((a, p) => [a[0] + p[0] / points.length, a[1] + p[1] / points.length], [0, 0]);
  let at = points.reduce((best, p) => (Math.hypot(p[0] - centre[0], p[1] - centre[1]) > Math.hypot(best[0] - centre[0], best[1] - centre[1]) ? p : best));
  const left = new Set(points);
  left.delete(at);
  const out = [at];
  while (left.size) {
    let next = null;
    let d = Infinity;
    for (const p of left) {
      const e = (p[0] - at[0]) ** 2 + (p[1] - at[1]) ** 2;
      if (e < d) { d = e; next = p; }
    }
    left.delete(next);
    out.push(next);
    at = next;
  }
  return out;
}

// Douglas–Peucker: the fewest corners that stay within `tol` metres of every point.
function straighten(points, tol) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let worst = 0;
  let k = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - points[i][1]) - (a[0] - points[i][0]) * (b[1] - a[1])) / len;
    if (d > worst) { worst = d; k = i; }
  }
  if (worst <= tol) return [a, b];
  return [...straighten(points.slice(0, k + 1), tol).slice(0, -1), ...straighten(points.slice(k), tol)];
}

// The quay's legs, each {a, b, dir, len, from} (from: its distance along the quay), with `land`,
// the unit vector across the legs towards the land (+1 or -1 times each leg's left normal).
function quayLine(front, deck) {
  if (front.length < 4) return null;
  const sample = front.length > 4000 ? front.filter((_, i) => i % Math.ceil(front.length / 4000) === 0) : front;
  const corners = straighten(alongQuay(sample), 4);
  const legs = [];
  let from = 0;
  for (let i = 0; i + 1 < corners.length; i++) {
    const [a, b] = [corners[i], corners[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1) continue;
    legs.push({ a, b, dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len], len, from });
    from += len;
  }
  if (!legs.length) return null;
  // The deck lies on the land side: count its parts left and right of the leg each is beside.
  let side = 0;
  for (const p of deck) {
    for (const l of legs) {
      const t = (p[0] - l.a[0]) * l.dir[0] + (p[1] - l.a[1]) * l.dir[1];
      const d = (p[1] - l.a[1]) * l.dir[0] - (p[0] - l.a[0]) * l.dir[1];
      if (t >= 0 && t <= l.len && Math.abs(d) < 80) { side += Math.sign(d); break; }
    }
  }
  const land = side >= 0 ? 1 : -1;       // +1: land to the left of the direction of travel
  for (const l of legs) {
    l.land = [-l.dir[1] * land, l.dir[0] * land];
    l.sea = [-l.land[0], -l.land[1]];
  }
  return { legs, length: from };
}

// --- the deck from the model's own shapes --------------------------------------------
// A model whose elements are not imported yet has no fenders to trace the quay from. Its deck is
// then read from its shapes: what lies within 3 m of its top, in 2 m cells in plan. The deck's
// long axis is the berth; the side its fenders stand out from (the most shapes just beyond the
// deck's edge, below its top, along the middle of it) is the sea.

// Up to about 400,000 of the model's points, [x, y, z] in the scene, and the deck's top level.
function modelPoints(group) {
  group.updateMatrixWorld(true);
  let total = 0;
  group.traverse((m) => { if (m.isMesh) total += m.geometry.attributes.position.count; });
  const step = Math.max(1, Math.floor(total / 400000));
  const pts = [];
  const v = new THREE.Vector3();
  group.traverse((m) => {
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i += step) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); pts.push(v.x, v.y, v.z); }
  });
  if (pts.length < 150) return null;
  const ys = [];
  for (let i = 1; i < pts.length; i += 3) ys.push(pts[i]);
  ys.sort((a, b) => a - b);
  // (the top 0.3 % are bollards, lamp posts and the like standing on the deck)
  return { pts, top: ys[Math.floor(ys.length * 0.997)] };
}

// The 2 m cells in plan the deck covers.
function deckCells(model) {
  const CELL = 2;
  const cells = new Map();
  const { pts, top } = model;
  for (let i = 0; i < pts.length; i += 3) {
    if (pts[i + 1] < top - 3) continue;
    const kx = Math.round(pts[i] / CELL);
    const kz = Math.round(pts[i + 2] / CELL);
    cells.set(kx * 100003 + kz, [kx * CELL, kz * CELL]);
  }
  return [...cells.values()];
}

// The q-quantile of numbers.
const quantile = (xs, q) => { const a = [...xs].sort((p, r) => p - r); return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : 0; };

// The deck read from the shapes: the quay line along its sea edge (as the fenders would give it),
// its width, its top, and how far the fenders stand out from its edge.
function deckFromShapes(model) {
  const plan = deckCells(model);
  if (plan.length < 20) return null;
  const mx = plan.reduce((a, p) => a + p[0], 0) / plan.length;
  const mz = plan.reduce((a, p) => a + p[1], 0) / plan.length;
  let sxx = 0; let szz = 0; let sxz = 0;
  for (const [x, z] of plan) { sxx += (x - mx) ** 2; szz += (z - mz) ** 2; sxz += (x - mx) * (z - mz); }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const u = [Math.cos(th), Math.sin(th)];
  const n = [-u[1], u[0]];
  const along = (x, z) => (x - mx) * u[0] + (z - mz) * u[1];
  const across = (x, z) => (x - mx) * n[0] + (z - mz) * n[1];
  const ts = plan.map(([x, z]) => along(x, z));
  const [t0, t1] = [quantile(ts, 0.01), quantile(ts, 0.99)];
  if (t1 - t0 < 20) return null;
  // The deck's edges: the 1 m strips across it that most of its length reaches.
  const reach = new Map();
  for (const [x, z] of plan) {
    const k = Math.round(across(x, z));
    if (!reach.has(k)) reach.set(k, new Set());
    reach.get(k).add(Math.round(along(x, z) / 5));
  }
  const most = Math.max(...[...reach.values()].map((s) => s.size));
  const kept = [...reach.entries()].filter(([, s]) => s.size >= 0.4 * most).map(([k]) => k);
  const [c0, c1] = [Math.min(...kept) - 0.5, Math.max(...kept) + 0.5];
  // The fenders: shapes below the deck's top just beyond either edge, along its middle.
  const { pts, top } = model;
  const out = [[], []];
  const [m0, m1] = [t0 + 0.1 * (t1 - t0), t1 - 0.1 * (t1 - t0)];
  for (let i = 0; i < pts.length; i += 3) {
    const y = pts[i + 1];
    if (y > top - 0.3 || y < top - 9) continue;
    const t = along(pts[i], pts[i + 2]);
    if (t < m0 || t > m1) continue;
    const c = across(pts[i], pts[i + 2]);
    if (c > c1 + 0.3 && c < c1 + 7) out[1].push(c - c1);
    else if (c < c0 - 0.3 && c > c0 - 7) out[0].push(c0 - c);
  }
  const seaRight = out[1].length >= out[0].length;
  const edge = seaRight ? c1 : c0;
  const back = seaRight ? c0 : c1;
  const stand = out[seaRight ? 1 : 0];
  const P = (t, c) => [mx + u[0] * t + n[0] * c, mz + u[1] * t + n[1] * c];
  const front = [];
  const deck = [];
  for (let t = t0; t <= t1; t += 4) { front.push(P(t, edge)); deck.push(P(t, (edge + back) / 2)); }
  return { front, deck, width: c1 - c0, top, fenderOut: stand.length > 30 ? Math.min(4, quantile(stand, 0.9)) : 1.5, sure: stand.length > 30 };
}

// How deep the deck runs inland of the quay line: for an open piled deck, where its land begins.
// The 1 m strips behind the line that most of the deck's length reaches, on from the line with
// no gap wider than 3 m (a slope, a building or a stair at one end does not count).
function deckDepth(model, leg) {
  const reach = new Map();
  for (const [x, z] of deckCells(model)) {
    const t = (x - leg.a[0]) * leg.dir[0] + (z - leg.a[1]) * leg.dir[1];
    const d = Math.round((x - leg.a[0]) * leg.land[0] + (z - leg.a[1]) * leg.land[1]);
    if (t < 0 || t > leg.len || d < -5 || d > 150) continue;
    if (!reach.has(d)) reach.set(d, new Set());
    reach.get(d).add(Math.round(t / 5));
  }
  if (!reach.size) return 20;
  const most = Math.max(...[...reach.values()].map((x) => x.size));
  let depth = 0;
  let gap = 0;
  for (let d = 0; d <= 150 && gap <= 3; d++) {
    if (reach.has(d) && reach.get(d).size >= 0.4 * most) { depth = d; gap = 0; } else gap++;
  }
  return Math.max(8, depth + 1);
}

// A pier runs out to sea from the shore at one end, its root: the end where the model has the
// rock of the causeway or the shore slope it starts from (shapes below the deck, beyond its end).
// +1: the root is at the end of larger x, -1: at the smaller, 0: no root modelled (a wharf along
// the shore, with the land behind its whole length).
function pierRoot(model, frame) {
  const { pts, top } = model;
  // Behind the berthing face only: fenders, dolphins or a front wall running on past an end are not a root.
  const [z0, z1] = [frame.front + 5, frame.front + frame.deckDepth + 60];
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < pts.length; i += 3) {
    const [x, y, z] = [pts[i], pts[i + 1], pts[i + 2]];
    if (y > top - 1 || y < -20 || z < z0 || z > z1) continue;
    if (x < frame.minX - 3 && x > frame.minX - 60) lo++;
    else if (x > frame.maxX + 3 && x < frame.maxX + 60) hi++;
  }
  if (Math.max(lo, hi) < 150) return 0;
  if (lo > 3 * hi) return -1;
  if (hi > 3 * lo) return 1;
  return 0;
}

// The model's shapes that are not tracked elements (the rock mound, the revetment, the seabed)
// come as one mesh. Under an open deck, what is off the deck or stands above it is the rock
// mound and revetment: it is drawn in armour-stone tones, the deck itself stays concrete.
function rockMound(content, frame) {
  const deck = new THREE.Color(0xb9b5ab);
  const tones = [0x8b8679, 0x6f6a5e, 0x9a927f, 0x5d5a52, 0x7d7461].map((c) => new THREE.Color(c));
  const v = new THREE.Vector3();
  content.updateMatrixWorld(true);
  content.traverse((m) => {
    if (!m.isMesh || m.userData.element || m.userData.ground || m.userData.pick || !m.geometry?.attributes?.position) return;
    const pos = m.geometry.attributes.position;
    const col = new Float32Array(pos.count * 3);
    let rocks = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const onDeck = v.x > frame.minX - 1 && v.x < frame.maxX + 1 && v.z > frame.front - 2 && v.z < frame.front + frame.deckDepth + 1
        && v.y < frame.top + 0.4 && v.y > frame.top - 3;
      const c = onDeck ? deck : tones[(Math.floor(v.x * 0.7) * 7 + Math.floor(v.z * 0.7) * 13 + Math.floor(v.y)) & 3 | 0];
      if (!onDeck) rocks++;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    if (!rocks) return;
    m.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    m.userData.rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  });
}

// Structures standing on piles in open water: the sea runs under the deck, over a rock slope.
const OPEN_KINDS = new Set(['deck_on_piles', 'jetty']);

// A point's distance along the quay, the leg it is by, and how far off the line.
function onQuay(quay, p) {
  let best = null;
  for (const l of quay.legs) {
    const t = Math.max(0, Math.min(l.len, (p[0] - l.a[0]) * l.dir[0] + (p[1] - l.a[1]) * l.dir[1]));
    const off = Math.hypot(l.a[0] + l.dir[0] * t - p[0], l.a[1] + l.dir[1] * t - p[1]);
    if (!best || off < best.off) best = { leg: l, s: l.from + t, t, off };
  }
  return best;
}

// The point `along` metres along the quay, `inland` metres towards the land.
function quayPoint(quay, along, inland = 0) {
  const leg = quay.legs.find((l) => along <= l.from + l.len) || quay.legs[quay.legs.length - 1];
  const t = Math.max(0, Math.min(leg.len, along - leg.from));
  return { x: leg.a[0] + leg.dir[0] * t + leg.land[0] * inland, z: leg.a[1] + leg.dir[1] * t + leg.land[1] * inland, leg };
}

// Turned in plan by three's rotation.y = angle: [x, z] goes to [x cos + z sin, -x sin + z cos].
function turned(p, angle) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c];
}
function turnQuay(quay, angle) {
  let from = 0;
  for (const l of quay.legs) {
    l.a = turned(l.a, angle); l.b = turned(l.b, angle);
    l.dir = turned(l.dir, angle); l.land = turned(l.land, angle); l.sea = turned(l.sea, angle);
    l.from = from; from += l.len;
  }
  return quay;
}

// The rotation.y that turns a thing facing the sea along -z to face along `sea`.
const facing = (sea) => Math.atan2(-sea[0], -sea[1]);

// The crane bays: between two crane stoppers (both rails' stoppers at one end counted once) one
// rail-mounted crane runs, over a straight stretch of 60 to 700 m.
function craneBays(quay, stoppers) {
  const ends = [];
  for (const s of stoppers.map((p) => onQuay(quay, p)).filter((q) => q.off < 60).sort((a, b) => a.s - b.s)) {
    const last = ends[ends.length - 1];
    if (last && s.s - last.s < 30) continue;
    ends.push(s);
  }
  const bays = [];
  for (let i = 0; i + 1 < ends.length; i++) {
    const gap = ends[i + 1].s - ends[i].s;
    if (gap >= 60 && gap <= 700) bays.push({ from: ends[i].s, to: ends[i + 1].s });
  }
  return bays;
}

// The land behind the quay and the paved apron and yard on it, following the legs: the land
// carries on past both ends of the modelled quay, and its edge is the quay wall down to the sea.
// `set`: how far behind the quay line the land starts: just behind the fenders for a quay wall,
// behind the whole deck for an open piled one (the sea runs under it).
function shore(quay, top, yardDepth, set = 2, pave = REAL.asphalt) {
  const g = new THREE.Group();
  const first = quay.legs[0];
  const last = quay.legs[quay.legs.length - 1];
  const pt = (p, v, k) => [p[0] + v[0] * k, p[1] + v[1] * k];
  const edge = (k) => {
    const line = [pt(pt(first.a, first.land, k), first.dir, -3000)];
    for (const l of quay.legs) line.push(pt(l.a, l.land, k));
    line.push(pt(last.b, last.land, k));
    line.push(pt(pt(last.b, last.land, k), last.dir, 3000));
    return [...line, pt(line[line.length - 1], last.land, 6000), pt(line[0], first.land, 6000)];
  };
  // The ships keep off the deck as well as the land (seaChecker): the line at the fenders.
  quay.landOutline = edge(2);
  const outline = edge(set);
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const below = 8;
  const land = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: top - 0.3 + below, bevelEnabled: false }), REAL.land);
  land.rotation.x = -Math.PI / 2;
  land.position.y = -below;
  land.receiveShadow = true;
  land.userData.ground = true;            // cut where the map has water, where the site is located
  g.add(land);
  // The apron and yard: a band along each leg, and a wedge at each bend to close it.
  const v = [];
  const tri = (p, q, r) => { for (const [x, z] of [p, q, r]) v.push(x, top - 0.05, z); };
  const legs = quay.legs;
  legs.forEach((l, i) => {
    const [a, b] = [pt(l.a, l.land, set), pt(l.b, l.land, set)];
    const [a2, b2] = [pt(a, l.land, yardDepth), pt(b, l.land, yardDepth)];
    tri(a, a2, b); tri(b, a2, b2);
    if (i + 1 < legs.length) {
      const n = legs[i + 1];
      tri(b, pt(b, l.land, yardDepth), pt(b, n.land, yardDepth));
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.computeVertexNormals();
  const yard = new THREE.Mesh(geo, pave.clone());
  yard.material.side = THREE.DoubleSide;
  yard.receiveShadow = true;
  g.add(yard);
  return g;
}

// The shore at a pier's root: land from a line across the pier's end, on away from it, and the
// sea everywhere else. The ships keep off the pier itself and the land (seaChecker).
function pierShore(quay, frame, root, shoreX, top) {
  const g = new THREE.Group();
  const { front } = frame;
  const far = shoreX + root * 6000;
  const land = [[shoreX, front - 6000], [far, front - 6000], [far, front + 6000], [shoreX, front + 6000]];
  const shape = new THREE.Shape(land.map(([x, z]) => new THREE.Vector2(x, -z)));
  const below = 8;
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: top - 0.3 + below, bevelEnabled: false }), REAL.land);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -below;
  mesh.receiveShadow = true;
  mesh.userData.ground = true;            // cut where the map has water, where the site is located
  g.add(mesh);
  const tipX = root > 0 ? frame.minX : frame.maxX;
  const back = front + frame.deckDepth;
  const rootX = root > 0 ? frame.maxX : frame.minX;
  if (Math.abs(shoreX - rootX) > 4) {
    // The causeway from the shore out to the deck: a rock mound with its road on top.
    const len = Math.abs(shoreX - rootX) + 4;
    const mid = (shoreX + rootX) / 2;
    const rock = new THREE.MeshStandardMaterial({ color: 0x7d7461, roughness: 1 });
    const mound = new THREE.Mesh(new THREE.CylinderGeometry(frame.deckDepth / 2 + 2, frame.deckDepth / 2 + 14, top + 12, 6, 1), rock);
    mound.scale.set(1, 1, len / (frame.deckDepth + 4));
    mound.rotation.y = Math.PI / 2;
    mound.position.set(mid, (top - 12) / 2 - 0.4, front + frame.deckDepth / 2);
    mound.receiveShadow = true;
    g.add(mound);
    g.add(box(len, 0.3, frame.deckDepth - 4, REAL.concrete, mid, top - 0.25, front + frame.deckDepth / 2));
  }
  quay.landOutline = [[shoreX, front - 6000], [far, front - 6000], [far, front + 6000], [shoreX, front + 6000],
    [shoreX, back], [tipX - root * 2, back], [tipX - root * 2, front], [shoreX, front]];
  quay.pier = { root, shoreX, tipX };
  return g;
}

// The rock slope under an open piled deck: from the land's edge behind the deck down to the
// seabed under its front piles, armour stones in greys and browns, past both ends of the deck.
function revetment(quay, top, set) {
  const g = new THREE.Group();
  const crest = top - 1.2;
  const toe = -12;
  // About 1 in 1.5, but not out past the front of the deck.
  const run = Math.min(set - 2, (crest - toe) * 1.5);
  const rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  const tones = [0x8b8679, 0x6f6a5e, 0x9a927f, 0x5d5a52, 0x7d7461];
  const c = new THREE.Color();
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const l of quay.legs) {
    const extra = 40;
    const len = l.len + 2 * extra;
    const nu = Math.max(4, Math.round(len / 1.6));
    const nv = Math.max(4, Math.round(Math.hypot(run, crest - toe) / 1.6));
    const geo = new THREE.PlaneGeometry(1, 1, nu, nv);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5;                  // 0..1 along the leg
      const v = pos.getY(i) + 0.5;                  // 0 at the toe, 1 at the crest
      const along = -extra + u * len;
      const inland = set - run * (1 - v);
      const bump = (rnd() - 0.5) * 0.9;
      pos.setXYZ(i, l.a[0] + l.dir[0] * along + l.land[0] * inland + (rnd() - 0.5) * 0.6,
        toe + (crest - toe) * v + bump, l.a[1] + l.dir[1] * along + l.land[1] * inland + (rnd() - 0.5) * 0.6);
      c.setHex(tones[Math.floor(rnd() * tones.length)]);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const slope = new THREE.Mesh(geo, rock);
    slope.material.side = THREE.DoubleSide;
    slope.receiveShadow = true;
    g.add(slope);
  }
  return g;
}

// The berths along a traced quay, in order along it and numbered from 1. Crane bays next to each
// other on a leg make one berth with rail-mounted cranes (up to about 420 m); every stretch of 150 m
// or more without crane stoppers is cut into berths of about 300 m. The berth where the model's
// middle lies is the main one, whose ship line-up the live port plays from the server.
function quayBerths(quay, bays, mainAt) {
  const berths = [];
  for (const leg of quay.legs) {
    const end = leg.from + leg.len;
    const spans = [];
    let cur = null;
    for (const b of bays.filter((x) => x.from >= leg.from - 5 && x.to <= end + 5)) {
      if (cur && b.from - cur.to < 30 && b.to - cur.from <= 420) cur.to = b.to;
      else { cur = { from: b.from, to: b.to, sts: true }; spans.push(cur); }
    }
    const free = [];
    let at = leg.from;
    for (const sp of [...spans]) { if (sp.from - at >= 150) free.push([at, sp.from]); at = Math.max(at, sp.to); }
    if (end - at >= 150) free.push([at, end]);
    for (const [a, z] of free) {
      const n = Math.max(1, Math.floor((z - a) / 300));
      for (let k = 0; k < n; k++) spans.push({ from: a + (k * (z - a)) / n, to: a + ((k + 1) * (z - a)) / n, sts: false });
    }
    for (const sp of spans) berths.push({ leg, from: sp.from, to: sp.to, mid: (sp.from + sp.to) / 2, length: sp.to - sp.from, sts: sp.sts });
  }
  berths.sort((a, b) => a.from - b.from);
  berths.forEach((b, i) => { b.n = i + 1; b.main = false; });
  const main = berths.find((b) => mainAt >= b.from && mainAt <= b.to)
    || berths.reduce((best, b) => (!best || Math.abs(b.mid - mainAt) < Math.abs(best.mid - mainAt) ? b : best), null);
  if (main) main.main = true;
  return berths;
}

// How a ship lies at a berth along a leg: rotation, and which way its bow points along the leg
// (+1 towards the leg's end). Its port side, where a car carrier's stern ramp comes down, is
// towards the land.
function shipPose(b) {
  const { dir, land } = b.leg;
  const bow = Math.sign(land[0] * -dir[1] + land[1] * dir[0]) || 1;
  return { bow, rot: Math.atan2(-dir[1], dir[0]) + (bow < 0 ? Math.PI : 0) };
}

// Where the main berth's ship lies: at the middle of the main berth along a traced quay (or of the
// model), how she is turned, how long she may be to stay inside her berth, and which way is sea.
function berthSpot(site, frame, beam) {
  const b = site.mainBerth;
  if (site.quay && b && b.leg) {
    const p = quayPoint(site.quay, b.mid, -(beam / 2 + 2));
    return { x: p.x, z: p.z, rot: shipPose(b).rot, room: b.length - 20, sea: [-b.leg.land[0], -b.leg.land[1]] };
  }
  return { x: (frame.minX + frame.maxX) / 2, z: frame.fenderFace - beam / 2 - 0.4, rot: 0, room: Infinity, sea: [0, -1] };
}

// Whether a point in plan is on the water, `margin` metres clear of the land behind the quay (and
// of the land past its ends), so no ship is drawn or steered across the deck or the yard.
function seaChecker(quay, frame) {
  const poly = quay && quay.landOutline;
  const inside = (x, z) => {
    if (!poly) return z > frame.fenderFace;
    let inn = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i];
      const [xj, zj] = poly[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inn = !inn;
    }
    return inn;
  };
  const at = (x, z, margin = 0) => {
    if (inside(x, z)) return false;
    for (let k = 0; k < 8 && margin; k++) {
      const a = (k * Math.PI) / 4;
      if (inside(x + Math.cos(a) * margin, z + Math.sin(a) * margin)) return false;
    }
    return true;
  };
  // Every point along a run of points (or a curve) on the water.
  at.clear = (pts, margin = 0, steps = 60) => {
    if (pts.getPointAt) {
      for (let i = 0; i <= steps; i++) { const p = pts.getPointAt(i / steps); if (!at(p.x, p.z, margin)) return false; }
      return true;
    }
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 20));
      for (let k = 0; k <= n; k++) if (!at(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n, margin)) return false;
    }
    return true;
  };
  return at;
}

// Where the next ship waits at anchor off the berth: seaward, on open water, with a clear run in.
function anchorSpot(spot, atSea) {
  const along = [-spot.sea[1], spot.sea[0]];
  for (const d of [700, 900, 500, 1200, 1600, 2200, 3000]) {
    for (const s of [0, 300, -300, 600, -600, 1000, -1000, 1600, -1600]) {
      const p = { x: spot.x + spot.sea[0] * d + along[0] * s, z: spot.z + spot.sea[1] * d + along[1] * s };
      if (atSea(p.x, p.z, 250) && atSea.clear([{ x: spot.x + spot.sea[0] * 80, z: spot.z + spot.sea[1] * 80 }, p], 40)) return p;
    }
  }
  return null;
}

// The ship type a berth takes for the use it is set to; a berth used for both alternates.
function berthShipType(use, k = 0) {
  return { container: 'container ship', general_cargo: 'general cargo', roro: 'ro-ro', bulk: 'bulk carrier' }[use]
    || (use === 'mixed' ? (k % 2 ? 'ro-ro' : 'general cargo') : 'container ship');
}

// --- the terminal around the berth ----------------------------------------------------

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

function cylinder(r, h, mat, x, y, z, segments = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, segments), mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// Containers, many at once: one instanced mesh with a colour per box. The boxes are ordered tier
// by tier, bottom first, so showing fewer of them (setFill) takes the top tiers off everywhere, as
// a ship being discharged or a yard being emptied looks; `full` stacks every row to the top.
function containerStacks(blocks, rng, full = false) {
  const boxes = [];
  for (const b of blocks) {
    for (let bay = 0; bay < b.bays; bay++) {
      for (let row = 0; row < b.rows; row++) {
        const height = full ? b.tiers : Math.floor(rng() * (b.tiers + 1));
        for (let tier = 0; tier < height; tier++) {
          boxes.push({ x: b.x + bay * 12.6, y: b.y + 1.3 + tier * 2.6, z: b.z + row * 2.6, tier, key: tier + rng() * 0.9,
            colour: BOX_COLOURS[Math.floor(rng() * BOX_COLOURS.length)] });
        }
      }
    }
  }
  boxes.sort((a, b) => a.key - b.key);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(12.0, 2.55, 2.4), new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.2 }), Math.max(1, boxes.length));
  const m = new THREE.Matrix4();
  const colour = new THREE.Color();
  boxes.forEach((x, i) => {
    mesh.setMatrixAt(i, m.makeTranslation(x.x, x.y, x.z));
    mesh.setColorAt(i, colour.setHex(x.colour));
  });
  mesh.count = boxes.length;
  mesh.userData.total = boxes.length;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// A berth's yard holds more while its ship is discharged into it and less as the ship is loaded
// from it: the share of the yard's boxes shown for how full the ship lying there is.
function yardFill(berth) {
  const f = berth && berth.fill !== undefined ? berth.fill : 0.6;
  return 0.55 + 0.4 * (1 - f);
}

// Show a share (0 to 1) of a stack's boxes, top tiers going first.
function setFill(mesh, f) {
  if (!mesh) return;
  if (mesh.userData.yard) { mesh.userData.yard.setTarget(f); return; }     // a yard follows, box by box
  mesh.count = Math.round(mesh.userData.total * Math.max(0, Math.min(1, f)));
}

// --- the cards ---------------------------------------------------------------------------
// What a click on a crane, a vehicle, a stack or a ship shows on the right of the view: each
// gets a userData.pick that says what it is and, asked again as the clock runs, what it is doing.
const CRANE_STATE = { working: 'good', idle: 'neutral', stopped: 'warning', stowed: 'warning', down: 'critical' };
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const pct = (f) => `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%`;
const berthName = (b) => (!b ? '' : b.n !== undefined ? `Berth ${b.n}${b.main ? ' (main)' : ''}` : 'Main berth');
function fillOf(mesh, b) {
  const s = mesh.userData.stacks;
  if (s && s.userData.total) return s.count / s.userData.total;
  return b && b.fill !== undefined ? b.fill : null;
}
function shipKindWord(type) { return String(type || 'ship').replace('ro-ro', 'car carrier (RoRo)'); }

function shipCardStill(a, now, mesh, b) {
  return {
    kind: shipKindWord(a.type), title: a.name,
    rows: [['Berth', berthName(b)], ['Now', now], ['Flag', a.flag_name || FLAG_NAMES[mesh.userData.flag]], ['Length overall', `${a.loa} m`], ['Beam', `${a.beam} m`], ['Draught', `${a.draught} m`],
      ['Cargo aboard', fillOf(mesh, b) === null ? '' : pct(fillOf(mesh, b))],
      ['Arrives', a.eta ? new Date(a.eta).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '']],
  };
}

function tagSite(site, twin) {
  const equipment = twin.equipment || [];
  const fleet = equipment.length && equipment[0].berth !== undefined;     // the list names every crane on the quay
  const perBerth = new Map();
  site.cranes.forEach((c, i) => {
    const u = c.userData;
    const what = u.mobile ? 'Mobile harbour crane' : u.trolley ? (site.kind === 'bulk' ? 'Ship unloader' : 'Ship-to-shore crane') : 'Crane';
    let name;
    if (u.fleet !== undefined && (fleet || u.berth)) {
      // Numbered along the quay, as the crane list and the live port's log name it.
      const e = fleet ? equipment[u.fleet] : null;
      name = `${(e && e.name) || `${site.kind === 'bulk' ? 'SU' : 'STS'}${u.fleet + 1}`}${u.berthN ? ` · Berth ${u.berthN}` : ''}`;
      if (e) i = u.fleet;
    } else if (u.berth) {
      const k = (perBerth.get(u.berth) || 0) + 1;
      perBerth.set(u.berth, k);
      name = `${berthName(u.berth)} · ${u.mobile ? 'MHC' : 'STS'} ${k}`;
    } else {
      name = (equipment[i] && equipment[i].name) || `Crane ${i + 1}`;
    }
    u.pick = () => {
      // The live port sets state, why, doing and shipName each frame; the still view has the day's.
      const own = fleet ? u.fleet !== undefined : !u.berth;       // whether the list's entry i is this crane
      const state = u.state || (u.idle ? 'idle' : own && equipment[i] ? equipment[i].state : u.working ? 'working' : 'idle');
      const why = u.why !== undefined ? u.why : own && equipment[i] ? equipment[i].why : '';
      const b = u.berth || site.mainBerth;
      const doing = u.doing || (state !== 'working' ? '' : b && b.state === 'loading' ? 'Loading, quay to ship' : b && b.state ? 'Discharging, ship to quay' : 'No ship to work');
      return {
        kind: what, title: name, state: CRANE_STATE[state] || 'neutral', stateWord: capital(state),
        rows: [['Berth', berthName(b)], ['Doing', doing], ['Why', why], ['Ship', u.shipName || ''],
          ['Power', u.mobile ? 'Diesel, on its own' : 'Electric, from the grid'],
          ['Next service', own && equipment[i] && equipment[i].service_in_h ? `in ${equipment[i].service_in_h} h` : '']],
      };
    };
  });
  for (const m of site.movers) {
    const o = m.object;
    if (o.userData.pick) continue;
    const what = m.gate ? 'Road truck' : m.needs === 'roro' || (!o.userData.load && m.curve && !m.load && site.kind === 'roro') ? 'Car'
      : o.userData.load ? 'Terminal tractor' : 'Truck';
    o.userData.pick = () => ({
      kind: what, title: `${what}${m.berth ? ' at ' + berthName(m.berth).toLowerCase() : ''}`,
      rows: [['Berth', berthName(m.berth)],
        ['Doing', m.status || (m.curve && !m.apron ? 'On the access road, to and from the gate' : 'Driving its round')],
        ['Carrying', m.load ? (m.load.visible ? 'A box' : 'Nothing') : '']],
    });
  }
  (site.yardCranes || []).forEach((r) => {
    r.object.userData.pick = () => ({
      kind: 'Rubber-tyred gantry crane (RTG)', title: `Yard crane at ${(berthName(r.berth || site.mainBerth) || 'the yard').toLowerCase()}`,
      state: r.phase === 'park' ? 'neutral' : 'good', stateWord: r.phase === 'park' ? 'Parked' : 'Working',
      rows: [['Berth', berthName(r.berth || site.mainBerth)], ['Block', r.block.back ? 'Back row, for the gate' : 'Front row, for the ship'],
        ['Doing', r.status], ['Carrying', r.carrying ? 'A box' : 'Nothing'],
        ['Waiting for it', r.queue.length ? `${r.queue.length} tractor${r.queue.length > 1 ? 's or trucks' : ' or truck'}` : ''],
        ['Stacks', '6 rows, 1 over 4 high'], ['Power', 'Diesel-electric, on its own']],
    });
  });
  for (const y of site.yards) {
    y.mesh.userData.pick = () => ({
      kind: 'Container yard', title: `${berthName(y.berth) || 'Yard'} stacks`,
      rows: [['Boxes in the stacks', `${boxesIn(y.mesh).toLocaleString()} of ${y.mesh.userData.total.toLocaleString()} slots`],
        ['Full', pct(boxesIn(y.mesh) / y.mesh.userData.total)],
        ['Why', y.berth && y.berth.state ? `${capital(y.berth.state)} the ship alongside: the stacks ${y.berth.state === 'loading' ? 'empty' : 'fill'} as she is worked` : 'No ship being worked']],
    });
  }
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// A ship-to-shore crane's portal (legs, ties, the beams across the top, the A-frame and its
// back-stays) as one geometry shared by every crane: a quay kilometres long has dozens.
let stsFrame = null;
function stsFrameGeometry(gauge) {
  if (stsFrame) return stsFrame;
  const parts = [];
  const add = (w, h, d, x, y, z) => { const geo = new THREE.BoxGeometry(w, h, d); geo.translate(x, y, z); parts.push(geo); };
  for (const x of [-9, 9]) {
    for (const z of [0, gauge]) { add(1.4, 44, 1.4, x, 22, z); add(3.2, 1.6, 4, x, 0.8, z); }   // legs on their bogies
    add(1.2, 1.2, gauge, x, 30, gauge / 2);
    add(1.0, 1.0, gauge, x, 12, gauge / 2);
    add(1.0, 16, 1.0, x, 54, gauge - 2);                                  // the A-frame over the land legs
    // Diagonal bracing in each side frame, between the portal beams and the sill beam, crossed.
    const brace = (y0, y1) => {
      const len = Math.hypot(gauge, y1 - y0);
      const ang = Math.atan2(y1 - y0, gauge);
      for (const k of [1, -1]) {
        const geo = new THREE.BoxGeometry(0.6, 0.6, len);
        geo.rotateX(k * ang);
        geo.translate(x, (y0 + y1) / 2, gauge / 2);
        parts.push(geo);
      }
    };
    brace(12, 30);
    // The A-frame's raking back leg down to the land-side portal.
    const back = new THREE.BoxGeometry(0.9, 21, 0.9);
    back.rotateX(-0.45);
    back.translate(x, 53, gauge + 2.5);
    parts.push(back);
  }
  // The machinery and electrical rooms' gantry walkway, and the ladders up the land legs.
  add(20, 0.3, 3, 0, 46.4, gauge - 1);
  add(20, 1.6, 1.6, 0, 44, 0);
  add(20, 1.6, 1.6, 0, 44, gauge);
  add(20, 1.2, 1.2, 0, 62, gauge - 2);
  stsFrame = mergeGeometries(parts);
  return stsFrame;
}

function stsCrane(state) {
  const g = new THREE.Group();
  const gauge = 30;
  const portal = new THREE.Mesh(stsFrameGeometry(gauge), REAL.crane);
  portal.castShadow = portal.receiveShadow = true;
  g.add(portal);
  const boom = new THREE.Group();
  // The boom: two box girders the trolley runs between, tied across, out over the ship.
  for (const x of [-2.2, 2.2]) boom.add(box(1.2, 3.2, 95, REAL.crane, x, 0, -95 / 2 + gauge));
  for (let z = gauge - 4; z > gauge - 95; z -= 12) boom.add(box(5.6, 0.5, 0.5, REAL.crane, 0, 1.4, z));
  boom.add(box(5.6, 1.2, 2, REAL.crane, 0, 0, gauge - 94));                 // the tip
  boom.position.set(0, 45.5, 0);
  if (state === 'stowed') { boom.rotation.x = -1.25; boom.position.z = gauge - 4; }
  g.add(boom);
  g.add(box(6, 4, 8, REAL.white, 0, 40, gauge + 4));                   // machinery house
  // The stays from the A-frame's top to the boom, out to its tip and back over the land, while it is down.
  if (state !== 'stowed') {
    const stay = (z0, y0, z1, y1) => {
      const len = Math.hypot(z1 - z0, y1 - y0);
      for (const x of [-2, 2]) {
        const m = box(0.25, 0.25, len, REAL.steel, x, (y0 + y1) / 2, (z0 + z1) / 2);
        m.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
        g.add(m);
      }
    };
    stay(gauge - 2, 62, gauge - 60, 47);
    stay(gauge - 2, 62, gauge - 25, 47);
    stay(gauge - 2, 62, gauge + 4, 47);
  }
  const trolley = new THREE.Group();
  trolley.add(box(5, 2.2, 6, REAL.white, 0, 0.4, 0));
  trolley.add(box(2.6, 2.4, 2.6, REAL.glass, 2.8, -1.8, -1.6));             // the driver's cab, under it
  trolley.add(box(2.8, 0.3, 2.8, REAL.white, 2.8, -0.5, -1.6));
  const spreader = box(12, 0.6, 2.4, REAL.yellow, 0, -12, 0);
  trolley.add(spreader);
  // The hoist ropes down to the spreader, as long as it hangs (set before each frame is drawn).
  const ropes = new THREE.Mesh(mergeGeometries([[-4.5, -0.9], [-4.5, 0.9], [4.5, -0.9], [4.5, 0.9]].map(([x, z]) =>
    new THREE.BoxGeometry(0.08, 1, 0.08).translate(x, -0.5, z))), ROPE);
  ropes.position.y = -0.7;
  ropes.onBeforeRender = () => {
    const len = Math.max(0.2, -spreader.position.y - 1);
    if (Math.abs(ropes.scale.y - len) > 0.01) { ropes.scale.y = len; ropes.updateMatrixWorld(); }
  };
  trolley.add(ropes);
  trolley.position.set(0, 43, -20);
  if (state !== 'stowed') g.add(trolley);
  mergeStatic(boom);
  mergeStatic(g);
  g.userData = { trolley, spreader, boom, working: state === 'working', gauge };
  return g;
}

function harbourCrane(state) {
  const g = new THREE.Group();
  g.add(box(12, 3, 12, REAL.white, 0, 1.5, 0));
  g.add(cylinder(1.8, 22, REAL.white, 0, 14, 0));
  const top = new THREE.Group();
  top.add(box(6, 4, 7, REAL.white, 0, 0, 3));
  const boom = box(1.6, 1.6, 48, REAL.white, 0, 0, -22);
  boom.rotation.x = state === 'stowed' ? 1.2 : 0.35;
  top.add(boom);
  // The hook and its load at the boom's tip: a sling of cargo or a box, carried ship to quay or back.
  const hook = new THREE.Group();
  hook.add(box(0.15, 28, 0.15, REAL.steel, 0, 14, 0));
  const load = box(6, 2.4, 2.4, REAL.shed, 0, -1.2, 0);
  hook.add(load);
  hook.position.set(0, -12, -43);
  top.add(hook);
  top.position.set(0, 26, 0);
  g.add(top);
  g.userData = { top, load, working: state === 'working', mobile: true };
  return g;
}

function unloader(state) {
  const g = stsCrane(state);
  g.add(box(10, 8, 10, REAL.shed, 0, 18, 6));                         // hopper
  return g;
}

// A vehicle on the terminal, its front towards +x: shaped from many parts (wheels, cab, glass,
// lamps), but merged into one mesh per material and kept per kind, so hundreds of them cost no
// more to draw than the plain boxes they replace.
const VEH_GEOS = {};
const VEH_PAINT = {};
function vehicleParts(kind) {
  if (VEH_GEOS[kind]) return VEH_GEOS[kind];
  const parts = {};
  const put = (key, geo) => (parts[key] = parts[key] || []).push(geo);
  const bx = (key, w, h, d, x, y, z, rz = 0) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (rz) geo.rotateZ(rz);
    put(key, geo.translate(x, y, z));
  };
  const wheel = (x, z, r, w) => {
    put('dark', new THREE.CylinderGeometry(r, r, w, 14).rotateX(Math.PI / 2).translate(x, r, z));
    put('steel', new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 8).rotateX(Math.PI / 2).translate(x, r, z));
  };
  const lamps = (front, back, y, half, size = 0.3, backY = y) => {
    for (const z of [-half, half]) {
      bx('head', 0.06, size * 0.6, size, front, y, z);
      bx('tail', 0.06, size * 0.6, size, back, backY, z);
      const tint = (geo, c) => geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: geo.attributes.position.count }, () => c).flat(), 3));
      tint(parts.head.at(-1), [1, 0.96, 0.85]);
      tint(parts.tail.at(-1), [1, 0.05, 0.02]);
      put('lamp', parts.head.pop());
      put('lamp', parts.tail.pop());
    }
  };
  // A truck's cab, its front at x: painted, glazed in front and at the sides, with a bumper.
  const cab = (x, len, h, w, floor) => {
    bx('paint', len, h, w, x - len / 2, floor + h / 2, 0);
    bx('glass', 0.06, h * 0.38, w * 0.9, x + 0.01, floor + h * 0.72, 0);
    bx('glass', len * 0.55, h * 0.32, w + 0.02, x - len * 0.35, floor + h * 0.72, 0);
    bx('dark', 0.3, 0.45, w, x + 0.1, floor + 0.25, 0);
    bx('paint', 0.5, 0.5, w * 0.9, x - len - 0.2, floor + h * 0.8, 0);       // the air deflector behind
  };
  if (kind === 'car') {
    bx('paint', 4.4, 0.62, 1.78, 0, 0.62, 0);
    bx('paint', 1.25, 0.12, 1.7, 1.45, 0.98, 0, -0.08);                       // the bonnet, sloping down
    bx('paint', 2.2, 0.6, 1.6, -0.35, 1.22, 0);
    bx('glass', 0.06, 0.62, 1.5, 0.86, 1.2, 0, -0.75);                       // windscreen
    bx('glass', 1.9, 0.42, 1.62, -0.35, 1.25, 0);                            // side windows
    bx('glass', 0.06, 0.5, 1.45, -1.5, 1.22, 0, 0.5);                        // rear window
    for (const x of [1.35, -1.35]) for (const z of [-0.8, 0.8]) wheel(x, z, 0.33, 0.24);
    bx('dark', 0.2, 0.28, 1.8, 2.2, 0.45, 0);
    bx('dark', 0.2, 0.28, 1.8, -2.2, 0.45, 0);
    lamps(2.21, -2.21, 0.75, 0.62);
  } else if (kind === 'tractor') {
    // A terminal tractor and its trailer: the short cab over the front axle, the fifth wheel, the skeletal trailer.
    cab(7.5, 2.4, 2.2, 2.4, 1.0);
    bx('steel', 12.4, 0.35, 1.2, 0.2, 1.05, 0);
    for (const z of [-0.95, 0.95]) bx('steel', 12, 0.25, 0.2, -0.2, 1.2, z);
    bx('dark', 1.6, 0.25, 1.8, 4.2, 1.35, 0);
    for (const x of [6.8, 4.6]) for (const z of [-0.95, 0.95]) wheel(x, z, 0.55, 0.45);
    for (const x of [-3.6, -4.9]) for (const z of [-0.95, 0.95]) wheel(x, z, 0.5, 0.5);
    bx('dark', 0.3, 0.3, 2.3, -6.3, 1.0, 0);                                // the rear bar, with its lamps
    lamps(7.52, -6.46, 1.6, 0.9, 0.3, 1.0);
  } else if (kind === 'tipper' || kind === 'cement') {
    cab(5.9, 2.6, 2.4, 2.5, 0.8);
    bx('steel', 9.4, 0.5, 1.6, -0.6, 0.95, 0);
    if (kind === 'tipper') {
      bx('yellow', 7.6, 1.9, 2.5, -1.0, 2.15, 0);
      const heap = new THREE.CylinderGeometry(0.4, 1.1, 0.9, 4).rotateY(Math.PI / 4).scale(3.2, 1, 1).translate(-1.0, 3.4, 0);
      put('cement', heap);
    } else {
      put('silver', new THREE.CylinderGeometry(1.15, 1.15, 8.6, 18).rotateZ(Math.PI / 2).translate(-1.3, 2.45, 0));
      for (const x of [-3.4, 0.8]) bx('steel', 0.5, 0.5, 0.5, x, 3.75, 0);   // manholes
    }
    for (const x of [4.4, -2.6, -4.0]) for (const z of [-1.05, 1.05]) wheel(x, z, 0.55, 0.45);
    lamps(5.92, -5.32, 1.4, 1.0);
  } else {
    // A road truck: cab, and a box body on the trailer.
    cab(8.0, 2.6, 2.6, 2.5, 0.9);
    bx('steel', 13, 0.4, 1.4, 0.8, 1.0, 0);
    bx('shed', 12, 3.0, 2.5, -0.5, 2.7, 0);
    for (const x of [7.0, 4.9, -3.8, -5.1]) for (const z of [-1.05, 1.05]) wheel(x, z, 0.52, 0.45);
    lamps(8.02, -6.52, 1.3, 1.0);
  }
  const merged = {};
  delete parts.head;
  delete parts.tail;
  for (const [key, list] of Object.entries(parts)) merged[key] = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
  VEH_GEOS[kind] = merged;
  return merged;
}

const VEH_SILVER = new THREE.MeshStandardMaterial({ color: 0xd9dadb, roughness: 0.35, metalness: 0.6 });
function vehicle(kind, colour) {
  const g = new THREE.Group();
  if (!VEH_PAINT[colour]) VEH_PAINT[colour] = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.4, metalness: 0.45 });
  const mats = { paint: VEH_PAINT[colour], dark: REAL.rubber, steel: REAL.steel, glass: REAL.glass, lamp: VEH_LAMP,
    yellow: REAL.yellow, cement: REAL.cement, shed: REAL.shed, silver: VEH_SILVER };
  for (const [key, geo] of Object.entries(vehicleParts(kind))) {
    const m = new THREE.Mesh(geo, mats[key]);
    m.castShadow = key === 'paint' || key === 'shed' || key === 'yellow' || key === 'silver';
    g.add(m);
  }
  if (kind === 'tractor') {
    // Its box, shown while it carries one.
    g.userData.load = box(11.6, 2.55, 2.35, new THREE.MeshStandardMaterial({ color: BOX_COLOURS[(colour >> 3) % BOX_COLOURS.length], roughness: 0.7 }), -0.2, 2.62, 0);
    g.add(g.userData.load);
  }
  return g;
}

// A mobile hopper: a steel funnel with dust screens on four legs, on wheels, over a truck lane
// that runs through it along the quay. The ship's own cranes drop their grabs into it, and it
// fills the trucks driven under it.
function mobileHopper() {
  const g = new THREE.Group();
  const paint = REAL.white;
  const trim = REAL.yellow;
  for (const [x, z] of [[-4.4, -3.8], [4.4, -3.8], [-4.4, 3.8], [4.4, 3.8]]) {
    g.add(box(0.8, 8, 0.8, trim, x, 4.6, z));
    g.add(box(1.8, 1.3, 1.2, REAL.rubber, x, 0.65, z));          // its wheel bogie
  }
  // Ties between the legs, above the trucks.
  for (const z of [-3.8, 3.8]) g.add(box(9.6, 0.6, 0.6, trim, 0, 7.8, z));
  for (const x of [-4.4, 4.4]) g.add(box(0.6, 0.6, 8.2, trim, x, 7.8, 0));
  // The funnel, square, wide at the top and narrow at the gate over the lane.
  const funnelMat = REAL.white.clone();
  funnelMat.side = THREE.DoubleSide;
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 1.4, 5.5, 4, 1, true), funnelMat);
  funnel.rotation.y = Math.PI / 4;
  funnel.position.y = 11.2;
  funnel.castShadow = true;
  g.add(funnel);
  g.add(box(2, 1.2, 2, REAL.steel, 0, 7.9, 0));                  // the discharge gate
  // The cement running from the gate into a truck under it, shown while one is being filled.
  const chute = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 4.2, 10), REAL.cement);
  chute.position.y = 5.2;
  chute.visible = false;
  g.add(chute);
  g.userData.chute = chute;
  // Cargo in the funnel.
  const heap = new THREE.Mesh(new THREE.ConeGeometry(4.2, 1.6, 4), REAL.cement);
  heap.rotation.y = Math.PI / 4;
  heap.position.y = 13.2;
  g.add(heap);
  // The rim, and dust screens on the three sides away from the ship (open to the sea side, -z).
  for (const z of [-5.1, 5.1]) g.add(box(10.4, 0.5, 0.4, trim, 0, 14, z));
  for (const x of [-5.1, 5.1]) g.add(box(0.4, 0.5, 10.4, trim, x, 14, 0));
  g.add(box(10.4, 3.2, 0.25, paint, 0, 15.8, 5.1));
  for (const x of [-5.1, 5.1]) g.add(box(0.25, 3.2, 10.4, paint, x, 15.8, 0));
  // The dust filter units and the operator's cab on the side.
  for (const x of [-2.8, 2.8]) g.add(box(1.8, 2.4, 1.6, REAL.steel, x, 18.6, 4.4));
  g.add(box(2.2, 2.2, 2.2, REAL.glass, 5.8, 9.2, 2.8));
  g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return g;
}

// --- ships' hulls ---------------------------------------------------------------------
// A real hull, lofted: a flat bottom turning up round the bilge into straight sides through her
// middle body; a fine bow, raked at the stem and flared out above the water, rising to the
// forecastle; a wide transom stern over a run that lifts to the propeller. Painted in the vertex
// colours: antifouling red below the waterline, the line's colour above it, the deck on top.
// y = 0 is her waterline, x her length (bow +x), z her breadth.
const HULL_PAINT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide });

function hullGeometry(loa, beam, draught, freeboard, kind, topside, deckColour) {
  const L = loa;
  const H = beam / 2;
  const D = draught;
  const bowLen = kind === 'roro' ? Math.min(L * 0.14, beam * 1.1) : Math.min(L * 0.24, beam * (kind === 'container' ? 2.1 : 1.6));
  const sternLen = Math.min(L * 0.14, beam * 1.1);
  const bowStart = L / 2 - bowLen;
  const sternStart = -L / 2 + sternLen;
  const rake = bowLen * 0.3;
  const sheer = kind === 'roro' ? 0 : Math.min(3, freeboard * 0.3);
  const deckZ = (x) => freeboard + sheer * THREE.MathUtils.smoothstep(x, bowStart - 10, L / 2);
  const smooth = THREE.MathUtils.smoothstep;
  // How much of her half-breadth she has at (x, z).
  const width = (x, z, top) => {
    const zn = THREE.MathUtils.clamp((z + D) / (D + top), 0, 1);
    let w = 1;
    if (x > bowStart) {
      const stem = L / 2 - rake * (1 - zn) * (1 - zn);
      const f = THREE.MathUtils.clamp((x - bowStart) / Math.max(stem - bowStart, 1), 0, 1);
      w *= 1 - Math.pow(f, 1.25 + 1.8 * zn);
    }
    if (x < sternStart) {
      const g = THREE.MathUtils.clamp((sternStart - x) / sternLen, 0, 1);
      w *= 1 - 0.92 * Math.pow(g, 1.3) * (1 - smooth(zn, 0.3, 0.75));
      w *= 1 - 0.1 * g * g;
    }
    return Math.max(w, 0);
  };
  // The section: from the keel on her centreline out round the bilge and up to the deck edge.
  const r = Math.min(H * 0.3, D * 0.6);
  const section = (top) => {
    const pts = [[0, -D], [H * 0.5, -D], [H - r, -D]];
    for (let k = 1; k <= 4; k++) {
      const a = (k / 4) * Math.PI / 2;
      pts.push([H - r + r * Math.sin(a), -D + r * (1 - Math.cos(a))]);
    }
    pts.push([H, -D * 0.5], [H, 0.4], [H, 0.46], [H, top * 0.5], [H, top]);
    return pts;
  };
  const stations = [];
  const add = (a, b, n) => { for (let i = 0; i < n; i++) stations.push(a + (b - a) * (i / n)); };
  add(-L / 2, sternStart, 7);
  add(sternStart, bowStart, Math.max(4, Math.round((bowStart - sternStart) / 30)));
  add(bowStart, L / 2, 16);
  stations.push(L / 2);
  const pos = [];
  const col = [];
  const idx = [];
  const red = new THREE.Color(0x7d2219);
  const tops = new THREE.Color(topside);
  const deckC = new THREE.Color(deckColour);
  const paint = (z) => (z < 0.42 ? red : tops);
  const M = section(1).length;
  const R = 2 * M - 1;
  for (const x of stations) {
    const top = deckZ(x);
    const sec = section(top);
    const ring = [];
    for (let j = M - 1; j >= 1; j--) ring.push([-sec[j][0], sec[j][1]]);
    for (let j = 0; j < M; j++) ring.push([sec[j][0], sec[j][1]]);
    for (const [y, z] of ring.map(([b, h]) => [h, b])) {
      const w = width(x, y, top);
      pos.push(x, y, z * w);
      const c = paint(y);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i + 1 < stations.length; i++) {
    for (let j = 0; j + 1 < R; j++) {
      const a = i * R + j, b = (i + 1) * R + j;
      idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  // The deck, from edge to edge at every station.
  const deckAt = pos.length / 3;
  for (const x of stations) {
    const top = deckZ(x);
    const w = width(x, top, top) * H;
    pos.push(x, top, -w, x, top, w);
    col.push(deckC.r, deckC.g, deckC.b, deckC.r, deckC.g, deckC.b);
  }
  for (let i = 0; i + 1 < stations.length; i++) {
    const a = deckAt + 2 * i;
    idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  // The transom: her stern closed off, a fan from its middle.
  const sternAt = pos.length / 3;
  pos.push(-L / 2, freeboard * 0.5, 0);
  col.push(tops.r, tops.g, tops.b);
  for (let j = 0; j < R; j++) {
    pos.push(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]);
    const c = paint(pos[j * 3 + 1]);
    col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j + 1 < R; j++) idx.push(sternAt, sternAt + 1 + j, sternAt + 2 + j);
  idx.push(sternAt, sternAt + R, sternAt + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, bowStart, bowLen, deckZ, width: (x, z) => width(x, z, deckZ(x)) * H };
}

// The windows of a ship's accommodation: a bay of wall with a window in it, 3 m wide and a deck
// (2.8 m) high, repeated over each face; and the same lit from inside, for the night.
let HOUSE_TEXTURES = null;
function houseTextures() {
  if (HOUSE_TEXTURES || typeof document === 'undefined') return HOUSE_TEXTURES;
  const make = (wall, glass) => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    x.fillStyle = wall;
    x.fillRect(0, 0, 64, 64);
    x.fillStyle = glass;
    x.fillRect(12, 10, 40, 22);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  const map = make('#ecebe6', '#27313b');
  map.colorSpace = THREE.SRGBColorSpace;
  HOUSE_TEXTURES = { map, glow: make('#000000', '#ffd59a') };
  Object.assign(SHIP_HOUSE, { map, emissiveMap: HOUSE_TEXTURES.glow });
  SHIP_HOUSE.color.setHex(0xffffff);
  SHIP_HOUSE.emissive.setHex(0xffffff);
  SHIP_HOUSE.needsUpdate = true;
  return HOUSE_TEXTURES;
}

// A box for her accommodation, its faces mapped so the windows come out the right size on any box.
function houseBox(w, h, d, mat, x, y, z) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      if (f === 2 || f === 3) { uv.setXY(i, 0.02, 0.02); continue; }
      const across = f < 2 ? d : w;
      uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(across / 3)), uv.getY(i) * Math.max(1, Math.round(h / 2.8)));
    }
  }
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// The fixed parts of a ship, a tug or a crane, merged into one mesh per material: a detailed ship
// costs a handful of draw calls rather than dozens. Parts something else keeps hold of (named in
// userData: her stacks, her flag) and anything moved on its own (groups, instanced meshes) stay.
function mergeStatic(group) {
  const kept = new Set(Object.values(group.userData).filter((v) => v && v.isObject3D));
  const byMat = new Map();
  for (const m of group.children) {
    if (!m.isMesh || m.isInstancedMesh || kept.has(m) || Array.isArray(m.material) || m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) continue;
    if (!byMat.has(m.material)) byMat.set(m.material, []);
    byMat.get(m.material).push(m);
  }
  for (const [mat, list] of byMat) {
    if (list.length < 2) continue;
    try {
      const geos = list.map((m) => {
        m.updateMatrix();
        const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
        for (const key of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) geo.deleteAttribute(key);
        return geo;
      });
      const merged = mergeGeometries(geos);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = list.some((m) => m.castShadow);
      mesh.receiveShadow = list.some((m) => m.receiveShadow);
      for (const m of list) group.remove(m);
      group.add(mesh);
    } catch (e) {
      // parts that cannot be merged are left as they are
    }
  }
  return group;
}

// The same pick every time for the same ship (her size and flag), without drawing from the scene's rng.
function pickFor(list, loa, beam, salt) {
  const v = Math.sin(loa * 12.9898 + beam * 78.233 + salt * 37.719) * 43758.5453;
  return list[Math.floor((v - Math.floor(v)) * list.length)];
}

// Ships and tugs ride the sea: their parts sit in an inner group that heaves, rolls and pitches
// with the waves (marinetwin.js moves it each frame), while the outer group is placed and turned
// by whoever sails her. The sea follows `afloat` for her wake.
function floatBody(g, loa, beam) {
  const body = new THREE.Group();
  body.name = 'afloat';
  while (g.children.length) body.add(g.children[0]);
  g.add(body);
  g.userData.body = body;
  g.userData.afloat = { loa, beam, phase: (loa * 0.37 + beam * 1.3) % (2 * Math.PI) };
  return g;
}

// A ship of a type, her length, beam and draught; `flag` is the code of the flag she flies.
function ship(type, loa, beam, draught, rng, flag = 'PA') {
  const g = new THREE.Group();
  const kind = /bulk/i.test(type) ? 'bulk' : /ro-?ro|car carrier|vehicle/i.test(type) ? 'roro' : /container/i.test(type) ? 'container' : 'general';
  const depth = kind === 'roro' ? 30 : draught + 10;
  const freeboard = depth - draught;
  // The hull (hullGeometry), in her line's colours.
  const topsides = {
    container: [0x1f2c44, 0x14181d, 0x2f3d4c, 0x0e3a5c, 0x6b1d1d, 0x23402e, 0x3c4a55],
    bulk: [0x14181d, 0x5a1a17, 0x1f2c44, 0x2f3a32, 0x3a3f44],
    general: [0x1e4d2b, 0x1f2c44, 0x3c4a55, 0x8a1c1c, 0x14181d, 0x274c77],
    roro: [0xe8e8e4, 0xdedfe0, 0x2b3a55, 0x1f2c44],
  }[kind];
  const deckPaint = pickFor([0x5b2b24, 0x4a5a48, 0x6a6e70, 0x7a3a2a], loa, beam, 2);
  const shaped = hullGeometry(loa, beam, draught, freeboard, kind, pickFor(topsides, loa, beam, 1), deckPaint);
  const hull = new THREE.Mesh(shaped.geo, HULL_PAINT);
  hull.castShadow = hull.receiveShadow = true;
  g.add(hull);
  // Her bulbous bow, under the water at the foot of the stem.
  if (loa > 90) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), REAL.antifouling);
    bulb.scale.set(beam * 0.32, draught * 0.3, beam * 0.11);
    bulb.position.set(loa / 2 - shaped.bowLen * 0.3 * 0.35, -draught * 0.55, 0);
    g.add(bulb);
  }
  const deck = freeboard;
  const cargoEnd = shaped.bowStart + shaped.bowLen * 0.3;     // forward of here the bow is too fine for cargo
  // The accommodation and bridge, aft (forward on a car carrier); on a container ship tall
  // enough for the bridge to see over the boxes on deck, with bridge wings out to her sides.
  const houseX = kind === 'roro' ? loa / 2 - beam * 1.4 : -loa / 2 + 18;
  const houseH = kind === 'container' ? 24 : 16;
  houseTextures();
  const houseB = Math.min(beam * 0.9, shaped.width(houseX, deck) * 2 - 1);
  g.add(houseBox(14, houseH, houseB, SHIP_HOUSE, houseX, deck + houseH / 2, 0));
  // The wheelhouse on top, a little narrower, glazed all round, with the bridge wings out to her sides.
  g.add(houseBox(9, 3, houseB * 0.8, REAL.white, houseX + 1.5, deck + houseH + 1.5, 0));
  g.add(box(4, 1.4, houseB * 1.02, REAL.glass, houseX + 7.2, deck + houseH - 2, 0));
  g.add(box(9.2, 1.3, houseB * 0.82, REAL.glass, houseX + 1.5, deck + houseH + 1.8, 0));
  g.add(box(5, 0.6, beam, REAL.white, houseX + 4.5, deck + houseH - 2.9, 0));
  // Her funnel behind it, in the line's colour with a black top; the mast and radar on the wheelhouse.
  const funnelPaint = new THREE.MeshStandardMaterial({ color: pickFor([0xd32f2f, 0x1565c0, 0xf9a825, 0x2e7d32, 0xeeeeee, 0x0d47a1, 0xef6c00], loa, beam, 3), roughness: 0.5 });
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 9, 18), funnelPaint);
  funnel.scale.z = Math.min(1.6, beam / 14);
  funnel.position.set(houseX - 4, deck + houseH + 4.5, 0);
  funnel.castShadow = true;
  g.add(funnel);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.62, 2.62, 1.4, 18), REAL.rubber);
  cap.scale.z = funnel.scale.z;
  cap.position.set(houseX - 4, deck + houseH + 8.4, 0);
  g.add(cap);
  g.add(cylinder(0.25, 7, REAL.white, houseX + 2, deck + houseH + 6.5, 0, 6));
  g.add(box(0.4, 0.3, 5, REAL.rubber, houseX + 2, deck + houseH + 8.5, 0));
  // Her forecastle: the windlasses, and a mast with her forward light.
  for (const z of [-beam * 0.18, beam * 0.18]) g.add(box(2.4, 1.4, 1.8, REAL.steel, shaped.bowStart + shaped.bowLen * 0.45, shaped.deckZ(loa / 2) + 0.7, z));
  // Where the officer of the watch stands, looking forward through the windows (the Bridge camera).
  g.userData.bridge = new THREE.Vector3(houseX + 7.8, deck + houseH - 1.6, 0);
  // Her flag on the ensign staff at the stern.
  addFlag(g, -loa / 2 + 1.2, freeboard, flag, REAL.steel);
  const lights = [];
  if (kind === 'container') {
    const blocks = [];
    const rows = Math.floor((beam - 2) / 2.6);
    const hatch = new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.7, metalness: 0.3 });
    // Blocks of three bays from the house forward, into the bow as far as it is wide enough, fewer
    // rows across where it narrows and fewer tiers in the last block, as a real ship is stowed.
    for (let x = houseX + 14; x + 13.2 * 3 < shaped.bowStart + shaped.bowLen * 0.7; x += 13.2 * 3 + 2) {
      const n = Math.min(rows, Math.floor((2 * shaped.width(x + 32, deck) - 2) / 2.6));
      if (n < 4) break;
      const fine = x + 13.2 * 3 > cargoEnd;
      blocks.push({ x, y: deck + 1.1, z: -(n - 1) * 1.3, bays: 3, rows: n, tiers: fine ? 4 : 6 });
      // The hatch covers under each block, and a lashing bridge at its after end.
      g.add(box(38.4, 1.1, n * 2.6 + 0.6, hatch, x + 12.6, deck + 0.55, 0));
      g.add(box(1, 7, beam * 0.9, REAL.yellow, x - 7, deck + 3.5, 0));
    }
    g.userData.stacks = containerStacks(blocks, rng, true);
    g.add(g.userData.stacks);
  } else if (kind === 'bulk' || kind === 'general') {
    if (/geared/i.test(type)) {
      // Her own cranes on the centreline between the hatches, each with a grab on its hoist.
      const gear = [];
      for (let x = houseX + 33; x < cargoEnd - 10; x += 52) {
        const ped = cylinder(1.3, 7, REAL.crane, x, deck + 3.5, 0);
        g.add(ped);
        const pivot = new THREE.Group();
        pivot.position.set(x, deck + 7, 0);
        pivot.add(box(4, 3.4, 3.6, REAL.white, 0, 1.7, 0));
        const L = 25;
        const luff = 0.42;
        const jib = box(L, 0.9, 0.9, REAL.crane, (L / 2) * Math.cos(luff), 2.4 + (L / 2) * Math.sin(luff), 0);
        jib.rotation.z = luff;
        pivot.add(jib);
        const tip = [L * Math.cos(luff), 2.4 + L * Math.sin(luff)];
        const drop = 9 + (gear.length % 2) * 4;
        pivot.add(box(0.12, drop, 0.12, ROPE, tip[0], tip[1] - drop / 2, 0));
        pivot.add(box(2.6, 2, 2.6, REAL.yellow, tip[0], tip[1] - drop - 1, 0));
        // The cement falling from the opened grab, shown while it is over a hopper.
        const fall = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 7, 10), REAL.cement);
        fall.position.set(tip[0], tip[1] - drop - 2 - 3.5, 0);
        fall.visible = false;
        pivot.add(fall);
        pivot.userData.fall = fall;
        pivot.userData.phase = gear.length * 1.7;
        pivot.userData.ship = g;
        pivot.rotation.y = -0.15;
        g.add(pivot);
        gear.push(pivot);
        GEAR.push(pivot);
      }
      g.userData.gear = gear;
    }
    for (let x = houseX + 20; x + 8 < cargoEnd; x += 26) {
      g.add(box(16, 1.6, beam * 0.6, kind === 'bulk' ? REAL.hull : REAL.shed, x, deck + 0.8, 0));
      if (kind === 'general') {
        const post = cylinder(0.8, 18, REAL.yellow, x + 11, deck + 9, beam * 0.3);
        g.add(post);
        const jib = box(0.6, 0.6, 22, REAL.yellow, x + 11, deck + 16, beam * 0.3 - 10);
        jib.rotation.x = 0.5;
        g.add(jib);
      }
    }
  } else {
    // A car carrier: tall slab sides, and the stern ramp let down to the quay.
    const slabEnd = shaped.bowStart;
    g.add(box(slabEnd + loa / 2 - 2, 4, beam, REAL.white, (slabEnd - loa / 2 + 2) / 2, deck + 2, 0));
    // Rows of small vents along her slab sides.
    for (const z of [-beam / 2 - 0.05, beam / 2 + 0.05]) g.add(box(slabEnd + loa / 2 - 30, 0.6, 0.1, REAL.steel, (slabEnd - loa / 2 + 28) / 2, deck - 3, z));
    const ramp = box(8, 0.6, 32, REAL.steel, -loa / 2 + 18, 2.5, beam / 2 + 14);
    ramp.rotation.x = -0.14;
    g.add(ramp);
    g.userData.rampFoot = new THREE.Vector3(-loa / 2 + 18, 0, beam / 2 + 28);
  }
  // Her own lights, on her own generators: deck floodlights along both sides with the pools they
  // throw on deck and on the water, and the navigation lights. All on at night, power cut or not.
  const lampHeight = kind === 'container' ? deck + 19 : kind === 'roro' ? deck + 6 : deck + 12;
  const spots = [];
  for (let x = -loa / 2 + 24; x < cargoEnd; x += 36) { const e = shaped.width(x, deck) - 0.6; spots.push([x, -e], [x, e]); }
  const many = (geo, mat, n, place) => {
    const im = new THREE.InstancedMesh(geo, mat, n);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < n; i++) im.setMatrixAt(i, place(m4, i));
    g.add(im);
    return im;
  };
  const flat = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  const post = lampHeight - deck;
  many(new THREE.BoxGeometry(0.3, post, 0.3), REAL.steel, spots.length, (m, i) => m.makeTranslation(spots[i][0], deck + post / 2, spots[i][1]));
  many(new THREE.BoxGeometry(1.4, 0.6, 1.4), SHIP_LAMP, spots.length, (m, i) => m.makeTranslation(spots[i][0], lampHeight, spots[i][1]));
  // Pools on the water beside her, and on her deck where there are no boxes to hide it.
  many(new THREE.CircleGeometry(18, 20), SHIP_GLOW, spots.length,
    (m, i) => m.makeTranslation(spots[i][0], 0.35, spots[i][1] + Math.sign(spots[i][1]) * 14).multiply(flat));
  if (kind !== 'container') {
    const xs = spots.filter((_, i) => i % 2 === 0).map(([x]) => x);
    many(new THREE.CircleGeometry(beam * 0.45, 20), SHIP_GLOW, xs.length,
      (m, i) => m.makeTranslation(xs[i], deck + (kind === 'roro' ? 4.1 : 1.7), 0).multiply(flat));
  }
  const nav = (mat, x, y, z) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), mat); m.position.set(x, y, z); g.add(m); };
  nav(NAV.red, houseX + 6, deck + houseH - 1, -beam * 0.47);
  nav(NAV.green, houseX + 6, deck + houseH - 1, beam * 0.47);
  nav(NAV.white, houseX - 4, deck + houseH + 9, 0);
  nav(NAV.white, loa / 2 - 6, deck + 6, 0);
  g.userData.lights = lights;
  g.userData.kind = kind;
  g.userData.draught = draught;
  Object.assign(g.userData, { loa, beam, deck });
  return floatBody(mergeStatic(g), loa, beam);
}

// A harbour tug: a short, beamy red hull with a black rubber fender round her bow, a white
// two-tier house well forward with glass all round, her mast, and the towing winch aft.
const TUG_RED = new THREE.MeshStandardMaterial({ color: 0xc62828, roughness: 0.5 });
function tug() {
  const g = new THREE.Group();
  const shaped = hullGeometry(28, 10, 3.6, 2.6, 'general', 0xb3201f, 0x4b4f52);
  const hull = new THREE.Mesh(shaped.geo, HULL_PAINT);
  hull.castShadow = true;
  g.add(hull);
  g.add(box(3, 1.6, 7, REAL.rubber, 12.4, 2.2, 0));                 // bow fender
  for (const z of [-5.05, 5.05]) g.add(box(20, 0.9, 0.4, REAL.rubber, -1.5, 2.2, z));
  g.add(box(10, 3, 7.4, REAL.white, 2.5, 4.1, 0));
  g.add(box(6, 2.4, 6.2, REAL.white, 3.5, 6.8, 0));
  g.add(box(6.2, 1.1, 6.4, REAL.glass, 3.5, 7.1, 0));
  g.add(box(10.2, 0.9, 7.6, REAL.glass, 2.5, 4.6, 0));
  g.add(cylinder(0.2, 5, REAL.steel, 3.5, 10.4, 0, 6));
  for (const z of [-1.6, 1.6]) g.add(cylinder(0.55, 3.2, TUG_RED, -2.5, 5.2, z, 10));   // exhaust stacks
  const winch = cylinder(1.1, 3.6, REAL.steel, -8, 3.6, 0, 12);
  winch.rotation.x = Math.PI / 2;
  g.add(winch);
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return floatBody(mergeStatic(g), 28, 10);
}

function mastLight(height) {
  const g = new THREE.Group();
  g.add(cylinder(0.35, height, REAL.steel, 0, height / 2, 0, 8));
  const head = box(3.5, 0.8, 3.5, REAL.lamp, 0, height, 0);
  g.add(head);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(height * 1.6, 32), GLOW);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.12;
  g.add(pool);
  g.userData.head = head;
  return g;
}

// Many high masts at once, as one group of instanced poles, lamps and light pools: [x, z] points
// in the parent's frame, on the ground (y = 0).
function mastRow(points, height = 30) {
  const g = new THREE.Group();
  const n = points.length;
  if (!n) return g;
  const parts = [
    [new THREE.CylinderGeometry(0.35, 0.35, height, 8), REAL.steel, height / 2, false],
    [new THREE.BoxGeometry(3.5, 0.8, 3.5), REAL.lamp, height, false],
    [new THREE.CircleGeometry(height * 1.6, 32), GLOW, 0.12, true],
  ];
  const m = new THREE.Matrix4();
  const flat = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  for (const [geo, mat, y, lie] of parts) {
    const im = new THREE.InstancedMesh(geo, mat, n);
    points.forEach(([x, z], i) => { m.makeTranslation(x, y, z); if (lie) m.multiply(flat); im.setMatrixAt(i, m); });
    im.castShadow = !lie;
    g.add(im);
  }
  return g;
}

// A loop for a vehicle to drive: a closed curve through the given points.
function loop(points, y) {
  return new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, y, z)), true, 'catmullrom', 0.1);
}

function terminal(scene, frame, twin, rng, quay) {
  const { minX, maxX, front, top } = frame;
  const kind = twin.asset.terminal || 'container';
  const centre = (minX + maxX) / 2;
  const length = Math.max(maxX - minX, 120);
  const g = new THREE.Group();
  const movers = [];
  const cranes = [];
  const lights = [];
  const yards = [];            // container stacks that fill as ships are discharged and empty as they load
  const yardCranes = [];       // the RTGs working them (marinetwin-yard.js)
  const mainBlocks = [];
  // A vehicle's errand: along the points (x, z on the deck) and back, waiting at each end
  // ('shuttle'), or one way and gone ('oneway', a car off or onto a ship).
  const trip = (points, mode = 'shuttle') => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, top + 0.1, z)), false, 'catmullrom', 0.2);
    return { curve, len: curve.getLength(), mode };
  };

  // A tractor's errand from its quay crane to a yard block: from the crane (a, b) out to the
  // roadway at `approach`, then into the block's truck lane (`lane`) from one side and along it
  // to a bay, stopping under the yard crane square to the stack. P turns (along, across) into the
  // scene's plan, so the same errand works on any leg of the quay.
  function toBlock(bl, P, a, b, approach, lane) {
    const bx = bl.x + Math.floor(rng() * bl.bays) * BAY;
    const s = Math.sign(bx - a[0]) || 1;
    return { trip: trip([P(...a), P(...b), P(bx - s * 30, approach), P(bx - s * 12, lane), P(bx, lane)]), rtg: bl.crane, stopX: bx };
  }
  // A road truck from the gate for a back block: it waits at the back of the yard, drives into the
  // block's lane from the land side, has a box put on (an import collected) or taken off (an export
  // delivered), and goes back. These come whether a ship is in or not.
  function gateTruck(bl, P, lane, road, sign, extra) {
    const bx = bl.x + Math.floor(rng() * bl.bays) * BAY;
    const s = rng() < 0.5 ? 1 : -1;
    const v = vehicle('tractor', [0x37474f, 0x6d4c41, 0x1565c0, 0xeeeeee, 0x2e7d32][Math.floor(rng() * 5)]);
    g.add(v);
    const mv = { object: v, trip: trip([P(bx + s * 70, road), P(bx + s * 50, lane + sign * 20), P(bx + s * 14, lane), P(bx, lane)]), offset: rng(),
      wait: 15 + rng() * 45, far: 3, speed: 6, gate: true, needs: 'gate', load: v.userData.load, rtg: bl.crane, stopX: bx, deliver: rng() < 0.5, ...extra };
    movers.push(mv);
    return mv;
  }

  // Apron and yard: paved land behind the berth, and plain land beyond. Along a traced quay
  // they follow its legs; otherwise they are laid square behind the berth.
  const yardDepth = 320;
  // An open piled deck: the land, and all that stands on it, begins behind the deck.
  const open = !!frame.open;
  const back = open ? (frame.deckDepth || 20) + 1 : 0;
  const F = front + back;
  // A pier: the shore is at its root end only, and the sea all round the rest of it.
  const root = open && frame.root ? frame.root : 0;
  const rootX = root > 0 ? maxX : minX;
  const tipX = root > 0 ? minX : maxX;
  const shoreX = rootX + root * (2 + (frame.shoreGap || 0));   // the shore, past any causeway out to the deck
  if (quay && root) g.add(pierShore(quay, frame, root, shoreX, top));
  else if (quay) {
    g.add(shore(quay, top, yardDepth, open ? back : 2, /bulk/.test(kind) ? REAL.paving : REAL.asphalt));
    if (open) g.add(revetment(quay, top, back));
  } else {
  const yard = new THREE.Mesh(new THREE.PlaneGeometry(length + 600, yardDepth), REAL.asphalt);
  yard.rotation.x = -Math.PI / 2;
  yard.position.set(centre, top - 0.05, F + yardDepth / 2);
  yard.receiveShadow = true;
  g.add(yard);
  const land = new THREE.Mesh(new THREE.PlaneGeometry(8000, 4000), REAL.land);
  land.rotation.x = -Math.PI / 2;
  land.position.set(centre, top - 0.3, F + yardDepth + 2000);
  land.receiveShadow = true;
  land.userData.ground = true;            // cut where the map has water, where the site is located
  g.add(land);
  // The quay wall either side of the modelled berth, so the berth sits in a longer quay.
  for (const [a, b] of open ? [] : [[minX - 300, minX - 1], [maxX + 1, maxX + 300]]) {
    const wall = box(b - a, top + 6, 3, REAL.concrete, (a + b) / 2, (top - 6) / 2, front + 1.5);
    g.add(wall);
  }
  }
  // Lane markings along the apron.
  const paint = new THREE.MeshBasicMaterial({ color: 0xe9e4c9 });
  for (const z of open ? [] : [front + 6, front + 42]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(quay ? length : length + 600, 0.25), paint);
    line.rotation.x = -Math.PI / 2;
    line.position.set(centre, top + 0.02, z);
    g.add(line);
  }

  const bays = quay && quay.stoppers ? craneBays(quay, quay.stoppers) : [];
  const berths = quay ? quayBerths(quay, bays, onQuay(quay, [centre, front]).s) : [];
  // The main berth's own yard behind it: along a traced quay just its stretch, the other berths
  // having theirs; otherwise the length of the model.
  let yardFrom = centre - length / 2;
  let yardLength = length;
  const main = berths.find((b) => b.main);
  if (main && main.length >= 120) {
    const [p, q] = [quayPoint(quay, main.from), quayPoint(quay, main.to)];
    yardFrom = Math.min(p.x, q.x);
    yardLength = Math.abs(q.x - p.x);
  }
  // High-mast lighting across the yard.
  // Four carry real lamps (the ones the scene lights from); the rest stand every 70 m in three rows,
  // in front of the stacks, between them and behind them.
  for (let i = 0; i < 4; i++) {
    const mast = mastLight(30);
    if (root) mast.position.set(minX + ((i + 0.5) * (maxX - minX)) / 4, top, F - 3);       // along the pier's back edge
    else mast.position.set(yardFrom + (i % 2 + 0.5) * yardLength / 2, top, kind === 'bulk_hoppers' ? F - 3 + Math.floor(i / 2) * 63 : F + 45 + Math.floor(i / 2) * 60);
    g.add(mast);
    lights.push(mast);
  }
  const rows = [];
  if (root) for (let x = minX + 20; x < maxX - 10; x += 40) rows.push([x, F - 3]);
  else for (let x = yardFrom + 35; x < yardFrom + yardLength; x += 70) for (const z of kind === 'bulk_hoppers' ? [-3, 60] : [45, 105, 165]) rows.push([x, F + z]);
  const yardMasts = mastRow(rows.filter(([x, z]) => !lights.some((l) => Math.hypot(l.position.x - x, l.position.z - z) < 30)));
  yardMasts.position.y = top;
  g.add(yardMasts);

  const equipment = twin.equipment || [];
  const stateOf = (i) => (equipment[i] ? equipment[i].state : 'working');
  const ships = twin.alongside;
  const shipLength = ships ? ships.loa : 0;

  // Rail-mounted cranes: one in each bay between crane stoppers, on the deck of whichever leg it
  // is; the rest of the quay is worked by mobile harbour cranes. Only the cranes by the berth
  // where the ship lies work; the others wait.
  const freeBerth = (x) => berths.some((b) => !b.main && !b.sts && x >= b.from && x <= b.to);
  if (bays.length) {
    const berthAt = [centre, front];
    const reach = (shipLength || 200) / 2 + 40;
    const place = (crane, along, inland) => {
      const p = quayPoint(quay, along, inland);
      crane.position.set(p.x, top, p.z);
      crane.rotation.y = facing(p.leg.sea);
      crane.userData.along = along;
      if (Math.hypot(p.x - berthAt[0], p.z - berthAt[1]) > reach) { crane.userData.working = false; crane.userData.idle = true; }
      g.add(crane);
      return crane;
    };
    const order = [];
    // A bay as long as a berth takes several cranes on its rails, about one for every 80 m of it
    // (a ship is worked by three or four at once). The count depends on the quay alone: the live
    // port tells the server how many it drew, and the crane list comes back numbered to match.
    const mainAt = onQuay(quay, berthAt).s;
    bays.forEach((b) => {
      const len = b.to - b.from;
      const isMain = mainAt >= b.from && mainAt <= b.to;
      const n = Math.max(1, Math.min(4, Math.floor(len / 80)));
      for (let k = 0; k < n; k++) {
        const along = b.from + ((k + 0.5) * len) / n;
        // (the main berth's come first once sorted, so the i-th takes the register's i-th state)
        const st = (i) => (isMain ? stateOf(i) : 'working');
        order.push({ along, make: (i) => (kind === 'bulk' ? unloader(st(i)) : stsCrane(st(i))), inland: 6 });
      }
    });
    // Mobile cranes along the stretches no bay covers, one every 300 m or so.
    let mobile = 0;
    const gaps = [];
    let at = 0;
    for (const b of bays) { gaps.push([at, b.from]); at = b.to; }
    gaps.push([at, quay.length]);
    for (const [a, b] of gaps) {
      // (a berth without stoppers away from the main one gets its own, for what it is used for)
      for (let x = a + 150; x <= b - 60 && mobile < 12; x += 300) { if (freeBerth(x)) continue; order.push({ along: x, make: () => harbourCrane('working'), inland: 16 }); mobile++; }
    }
    // Those by the berth first, so the cameras and the live port take a working one.
    const dist = (o) => { const p = quayPoint(quay, o.along); return Math.hypot(p.x - berthAt[0], p.z - berthAt[1]); };
    order.sort((x, y) => dist(x) - dist(y));
    order.slice(0, 40).forEach((o, i) => cranes.push(place(o.make(i), o.along, o.inland)));
    // The rail-mounted cranes numbered along the quay, STS1 at its start, as the crane list names
    // them once the server knows the quay's cranes (each entry then carries its berth).
    const rail = cranes.filter((c) => c.userData.trolley).sort((a, b) => a.userData.along - b.userData.along);
    rail.forEach((c, k) => { c.userData.fleet = k; });
    if (equipment.length && equipment[0].berth !== undefined) {
      for (const c of rail) {
        const e = equipment[c.userData.fleet];
        if (!e) continue;
        c.userData.working = e.state === 'working' && !c.userData.idle;
        if (e.state === 'stowed' && c.userData.boom) { c.userData.boom.rotation.x = -1.25; c.userData.boom.position.z = 26; }
      }
    }
  }

  if (kind === 'container' || kind === 'multipurpose') {
    const count = bays.length ? 0 : kind === 'container' ? Math.max(3, equipment.length) : 1;
    for (let i = 0; i < count; i++) {
      const c = stsCrane(kind === 'container' ? stateOf(i) : 'working');
      c.position.set(centre + (i - (count - 1) / 2) * 42, top, front + 4);
      g.add(c);
      cranes.push(c);
    }
    // Two rows of blocks behind the berth: the front ones worked for the ship by tractors from
    // the quay cranes, the back ones for the gate by road trucks. Each block's truck lane is on
    // the side its traffic comes from.
    const blocks = [];
    for (let b = 0; b < (kind === 'container' ? 6 : 2); b++) {
      const back = Math.floor(b / 3) > 0;
      blocks.push({ x: yardFrom + 10 + (b % 3) * (yardLength / 3), y: top, z: F + 60 + Math.floor(b / 3) * 70, bays: Math.max(4, Math.floor(yardLength / 3 / 12.6) - 1), rows: 6, tiers: 4,
        lane: back ? 5 * 2.6 + 6 : -6, back });
    }
    const stacks = yardStacks(blocks, rng, BOX_COLOURS);
    g.add(stacks);
    yards.push({ mesh: stacks, main: true });
    mainBlocks.push(...blocks);
    for (const b of blocks) {
      b.crane = yardCrane(b, stacks.userData.yard, RTG_MATS, g);
      b.crane.main = true;
      yardCranes.push(b.crane);
    }
    for (const b of blocks.filter((x) => x.back)) gateTruck(b, (x, z) => [x, z], b.z + b.lane, F + yardDepth - 20, 1, { main: true });
  }
  if (kind === 'general_cargo' || kind === 'multipurpose') {
    for (let i = 0; i < (bays.length ? 0 : 2); i++) {
      const c = harbourCrane(stateOf(i));
      c.position.set(centre + (i - 0.5) * 50 + (kind === 'multipurpose' ? 60 : 0), top, front + 14);
      g.add(c);
      cranes.push(c);
    }
    g.add(box(90, 14, 36, REAL.shed, centre - 40, top + 7, F + 90));
    g.add(box(90, 14, 36, REAL.shed, centre + 70, top + 7, F + 90));
    // Steel coils and timber on the apron.
    for (let i = 0; i < 24; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.45, 8, 16), REAL.steel);
      coil.position.set(centre - 70 + (i % 8) * 2.6, top + 1.2, F + 50 + Math.floor(i / 8) * 2.8);
      coil.castShadow = true;
      g.add(coil);
    }
  }
  if (kind === 'bulk') {
    for (let i = 0; i < (bays.length ? 0 : 2); i++) {
      const c = unloader(stateOf(i));
      c.position.set(centre + (i - 0.5) * 60, top, front + 4);
      g.add(c);
      cranes.push(c);
    }
    const belt = box(2.4, 1.2, 180, REAL.steel, centre + 40, top + 6, F + 100);
    g.add(belt);
    for (let i = 0; i < 3; i++) {
      const pile = new THREE.Mesh(new THREE.ConeGeometry(28, 18, 24), i % 2 ? REAL.coal : REAL.grain);
      pile.scale.set(1.6, 1, 1);
      pile.position.set(centre - 80 + i * 80, top + 9, F + 200);
      pile.castShadow = pile.receiveShadow = true;
      g.add(pile);
    }
  }
  if (kind === 'roro') {
    // Rows of new cars in the park, and the ones driving off the ship.
    const cars = new THREE.InstancedMesh(new THREE.BoxGeometry(4.4, 1.5, 1.9), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.5 }), 900);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const carColours = [0xffffff, 0x111111, 0x8a8f94, 0xb71c1c, 0x1a3c8c, 0xc0c4c8, 0x2e4b2e];
    let i = 0;
    for (let row = 0; row < 30; row++) {
      for (let k = 0; k < 30; k++) {
        const filled = rng() < 0.82;
        m.makeTranslation(centre - 90 + k * 5.2 + (row % 2) * 2, filled ? top + 0.75 : -100, F + 50 + row * 4.4 + Math.floor(row / 2) * 3);
        cars.setMatrixAt(i, m);
        cars.setColorAt(i, c.setHex(carColours[Math.floor(rng() * carColours.length)]));
        i++;
      }
    }
    cars.castShadow = cars.receiveShadow = true;
    g.add(cars);
    g.add(box(60, 18, 30, REAL.shed, centre + 120, top + 9, F + 70));      // vehicle processing centre
  }

  const hoppers = [];
  if (kind === 'bulk_hoppers') {
    // No cranes ashore: the ship's own cranes grab the cargo into mobile hoppers on the deck, and
    // tipper trucks drive through under them, onto the deck from the land and back to the store.
    const n = Math.max(1, Math.min(3, equipment.length || 2, Math.floor(length / 60)));
    for (let i = 0; i < n; i++) {
      const h = mobileHopper();
      const hx = centre + (i - (n - 1) / 2) * 52;
      h.position.set(hx, top, front + 6);
      h.userData.pick = () => ({
        kind: 'Mobile hopper', title: (equipment[i] && equipment[i].name) || `HOP${i + 1}`, state: CRANE_STATE[stateOf(i)] || 'neutral', stateWord: capital(stateOf(i)),
        rows: [['Fed by', "The ship's own cranes, by grab"], ['Fills', 'Tipper trucks driven through under it'], ...(equipment[i] && equipment[i].why ? [['Why', equipment[i].why]] : [])],
      });
      g.add(h);
      hoppers.push(h);
      // Its trucks: under the hopper to be filled, then off with the load. Off a pier they drive
      // along it to the shore and away inland to the factories, and come back empty along the
      // other side of the deck; off a wharf, onto the land behind it and back.
      const lane = front + 6;
      const pts = root
        ? [[hx - root * 25, lane], [hx, lane], [shoreX + root * 20, lane], [shoreX + root * 260, lane + 12], [shoreX + root * 620, lane + 30],
          [shoreX + root * 620, lane + 46], [shoreX + root * 260, lane + 28], [shoreX + root * 20, F - 7], [hx - root * 25, F - 7]]
        : [[hx - 60, F + 30], [hx - 26, lane + 1], [hx, lane], [hx + 26, lane + 1], [hx + 60, F + 30], [hx + 30, F + 62], [hx - 30, F + 62]];
      const curve = loop(pts, top + 0.1);
      // Where on its loop a truck stands under the hopper to be filled.
      const spaced = curve.getSpacedPoints(600);
      let under = 0;
      spaced.forEach((q, j) => { if (Math.hypot(q.x - hx, q.z - lane) < Math.hypot(spaced[Math.round(under * 600)].x - hx, spaced[Math.round(under * 600)].z - lane)) under = j / 600; });
      if (root) {
        // Ashore, a two-lane road under the trucks' way out and back, not a sheet of asphalt.
        const way = curve.getSpacedPoints(160);
        for (let j = 1; j < way.length; j++) {
          const [a, b] = [way[j - 1], way[j]];
          if (root * (a.x - shoreX) < 0 || root * (b.x - shoreX) < 0) continue;
          const len = Math.hypot(b.x - a.x, b.z - a.z);
          const seg = box(len + 0.6, 0.2, 8, REAL.asphalt, (a.x + b.x) / 2, top - 0.12, (a.z + b.z) / 2);
          seg.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
          g.add(seg);
        }
      }
      const many = root ? 6 : 3;
      for (let k = 0; k < many; k++) {
        const v = vehicle(kind === 'bulk_hoppers' ? 'cement' : 'tipper', [0xeeeeee, 0x1565c0, 0xc62828, 0x2e7d32, 0x37474f][(i * 3 + k) % 5]);
        g.add(v);
        movers.push({ object: v, curve, offset: k / many + rng() * 0.03, speed: (root ? 9 : 5) / curve.getLength(), apron: true, main: true,
          stop: { u: under, wait: 14, hopper: h, status: root ? 'Carrying the cement from the hopper to the plant' : undefined },
          status: root ? 'Carrying the cement from the hopper to the plant' : undefined });
      }
    }
    if (root) {
      // Ashore at the root: the weighbridge the trucks cross.
      g.add(box(18, 0.4, 4, REAL.steel, shoreX + root * 60, top + 0.2, front + 8));
      g.add(box(4, 3, 3, REAL.white, shoreX + root * 60, top + 1.5, front + 2));
    }
  }
  if (kind === 'bulk_hoppers' && !root) {
    // Ashore behind the deck: the cement silos, the covered store and its stockpiles, and the
    // weighbridge on the way out.
    for (let i = 0; i < 4; i++) {
      const silo = cylinder(7, 34, REAL.silo, centre - 75 + i * 17, top + 17, F + 115, 24);
      g.add(silo);
      g.add(cylinder(7.3, 1.2, REAL.steel, centre - 75 + i * 17, top + 34.6, F + 115, 24));
    }
    g.add(box(68, 2, 3, REAL.steel, centre - 49, top + 36, F + 115));               // the conveyor gallery over the silos
    const store = box(150, 16, 48, REAL.shed, centre + 70, top + 8, F + 180);
    g.add(store);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 150, 3), REAL.shed);
    roof.scale.set(28, 1, 8);
    roof.rotation.set(0, 0, Math.PI / 2);
    roof.position.set(centre + 70, top + 16 + 4, F + 180);
    roof.castShadow = true;
    g.add(roof);
    for (let i = 0; i < 3; i++) {
      const pile = new THREE.Mesh(new THREE.ConeGeometry(18, 11, 24), i === 1 ? REAL.coal : REAL.cement);
      pile.scale.set(1.5, 1, 1);
      pile.position.set(centre - 40 + i * 55, top + 5.5, F + 245);
      pile.castShadow = pile.receiveShadow = true;
      g.add(pile);
    }
    g.add(box(18, 0.4, 4, REAL.steel, centre + 10, top + 0.2, F + 88));            // weighbridge
    g.add(box(4, 3, 3, REAL.white, centre + 10, top + 1.5, F + 92));
  }

  // Vehicles on the move: tractors, trucks or cars, each on its own loop.
  const loops = [];
  const shipFootX = centre - (shipLength || 200) / 2 + 18;
  if (kind === 'roro') {
    for (let k = 0; k < 4; k++) {
      loops.push({ curve: loop([[shipFootX, front + 2], [shipFootX + 20, front + 20], [centre - 60 + k * 30, F + 40], [centre - 60 + k * 30, F + 130], [centre + 80, F + 140], [centre + 90, front + 30], [shipFootX + 30, front + 8]], top + 0.1), kind: 'car', n: 7 });
    }
  } else if (kind !== 'bulk_hoppers') {
    // Each crane working the main berth has two tractors (trucks at a cargo berth) of its own,
    // each running between the crane and a stack (or a shed) and back.
    const mainCranes = cranes.filter((c) => !c.userData.idle);
    const kindOf = kind === 'container' || kind === 'multipurpose' ? 'tractor' : 'truck';
    const front3 = mainBlocks.filter((b) => !b.back);
    for (const c of mainCranes.length ? mainCranes : [{ position: new THREE.Vector3(centre, top, front) }]) {
      for (let k = 0; k < 2; k++) {
        const cx = c.position.x + (k ? 4 : -4);
        const v = vehicle(kindOf, [0xeeeeee, 0x1565c0, 0xc62828, 0xf9a825, 0x2e7d32, 0x37474f][Math.floor(rng() * 6)]);
        g.add(v);
        const mv = { object: v, offset: rng(), wait: 20 + rng() * 15, speed: 6, main: true, needs: 'cargo', load: v.userData.load };
        if (front3.length) {
          // Into the truck lane under a yard crane, along it to a bay, so the box lines up with the stack.
          const bl = front3[Math.floor(rng() * front3.length)];
          Object.assign(mv, toBlock(bl, (x, z) => [x, z], [cx, front + 20], [cx, F + 34], F + 44, bl.z + bl.lane));
        } else {
          const sx = centre - 80 + rng() * 220;                         // a shed's door
          mv.trip = trip([[cx, front + 20], [cx, F + 34], [sx, F + 44], [sx, F + 66]]);
        }
        movers.push(mv);
      }
    }
  }
  // Road trucks on the access road at the back: behind a quay, along it; at a pier, ashore along
  // the coast past the pier's root (behind a pier's deck is the sea).
  if (root) {
    const rx = shoreX + root * 150;
    loops.push({ curve: loop([[rx - 4, front - 400], [rx - 4, front + 400], [rx + 4, front + 400], [rx + 4, front - 400]], top + 0.1), kind: 'truck', n: 6, road: true });
  } else {
    loops.push({ curve: loop([[centre - 400, F + yardDepth - 10], [centre + 400, F + yardDepth - 10], [centre + 400, F + yardDepth - 2], [centre - 400, F + yardDepth - 2]], top + 0.1), kind: 'truck', n: 6, road: true });
  }
  for (const l of loops) {
    for (let k = 0; k < l.n; k++) {
      const v = vehicle(l.kind, [0xeeeeee, 0x1565c0, 0xc62828, 0xf9a825, 0x2e7d32, 0x37474f][Math.floor(rng() * 6)]);
      g.add(v);
      movers.push({ object: v, curve: l.curve, offset: k / l.n + rng() * 0.05, speed: (l.kind === 'car' ? 7 : 6) / l.curve.getLength(), apron: !l.road, load: l.road ? null : v.userData.load });
    }
  }
  scene.add(g);
  // Along a traced quay every berth is a working one, with its own ships (the live port brings them
  // in and out), its cranes and what it stores behind it. A berth between crane stoppers has its
  // rail-mounted cranes; one without is used as the person sets it (containers or general cargo
  // with mobile cranes, RoRo, or both), and is dressed for that.
  const uses = (twin.asset.berth_uses) || {};
  const freeUse = bays.length ? 'general_cargo' : ({ roro: 'roro', general_cargo: 'general_cargo', multipurpose: 'mixed' }[kind] || 'container');
  const mainBerth = berths.find((b) => b.main) || { main: true };
  for (const b of berths) {
    b.loa = Math.round(Math.min(b.length - 30, 180 + rng() * 170));
    b.beam = Math.round(b.loa * 0.14);
    b.assignable = !b.sts && !b.main;
    b.use = b.sts ? (kind === 'bulk' ? 'bulk' : 'container') : b.main ? kind : (uses[b.n] || freeUse);
  }
  for (const c of cranes) {
    const b = berths.find((x) => !x.main && c.userData.along >= x.from && c.userData.along <= x.to);
    if (b) c.userData.berth = b;
    // The berth it stands at, main or not, by number (the crane list's `berth`).
    const at = berths.find((x) => c.userData.along >= x.from && c.userData.along <= x.to);
    if (at) { c.userData.berthN = at.n; c.userData.home = at; }
  }
  for (const mv of movers) if (mv.apron || mv.main) mv.berth = mainBerth;
  for (const y of yards) if (y.main) y.berth = mainBerth;
  for (const b of berths) if (!b.main && b.length >= 120) dress(b, b.use);
  // Lay out one berth for its use; called again when the use changes.
  function dress(b, use) {
    if (b.dress) {
      g.remove(b.dress);
      for (let i = movers.length - 1; i >= 0; i--) {
        if (movers[i].berth !== b || !movers[i].dressed) continue;
        if (movers[i].object.parent === g) g.remove(movers[i].object);
        movers.splice(i, 1);
      }
      for (let i = cranes.length - 1; i >= 0; i--) if (cranes[i].userData.berth === b && cranes[i].userData.dressed) { g.remove(cranes[i]); cranes.splice(i, 1); }
      for (let i = yards.length - 1; i >= 0; i--) if (yards[i].berth === b) yards.splice(i, 1);
      for (let i = yardCranes.length - 1; i >= 0; i--) if (yardCranes[i].berth === b) yardCranes.splice(i, 1);     // in b.dress, gone with it
    }
    const blocksHere = [];
    b.use = use;
    const leg = b.leg;
    const d = new THREE.Group();
    // Local x along the leg from its start, local z inland (signed: the group's z may point to sea).
    const inland = Math.sign(leg.land[0] * -leg.dir[1] + leg.land[1] * leg.dir[0]) || 1;
    d.position.set(leg.a[0], top, leg.a[1]);
    d.rotation.y = Math.atan2(-leg.dir[1], leg.dir[0]);
    const x0 = b.from - leg.from;
    const x1 = b.to - leg.from;
    const w = x1 - x0;
    const at = (x, z) => [x, inland * z];
    const P = (x, z) => [leg.a[0] + leg.dir[0] * x + leg.land[0] * z, leg.a[1] + leg.dir[1] * x + leg.land[1] * z];
    const cars = use === 'roro' ? [x0 + 10, x1 - 10] : use === 'mixed' ? [x0 + w / 2 + 5, x1 - 10] : null;
    const cargo = use === 'general_cargo' ? [x0 + 10, x1 - 10] : use === 'mixed' ? [x0 + 10, x0 + w / 2 - 5] : null;
    if (use === 'container') {
      // As behind the main berth: front blocks for the ship's tractors, back blocks for the gate's
      // trucks, each lane on the side its traffic comes from (the rows run inland or seaward in
      // the group's frame, depending on which way the leg runs).
      const blocks = [];
      const per = w > 260 ? 2 : 1;
      const bays = Math.max(4, Math.floor((w / per - 30) / 12.6));
      const far = 5 * 2.6 + 6;
      for (let k = 0; k < per * 2; k++) {
        const back = Math.floor(k / per) > 0;
        const [, z] = at(0, 60 + Math.floor(k / per) * 70);
        const towardsLand = inland > 0 ? back : !back;
        blocks.push({ x: x0 + 15 + (k % per) * (w / per), y: 0, z: z - (inland < 0 ? 15 : 0), bays, rows: 6, tiers: 4, lane: towardsLand ? far : -6, back });
      }
      const stacks = yardStacks(blocks, rng, BOX_COLOURS);
      d.add(stacks);
      yards.push({ mesh: stacks, berth: b });
      blocksHere.push(...blocks.filter((bl) => !bl.back));
      for (const bl of blocks) {
        bl.crane = yardCrane(bl, stacks.userData.yard, RTG_MATS, d);
        bl.crane.berth = b;
        yardCranes.push(bl.crane);
        // The lane's distance inland, for the trucks' errands in the scene's plan.
        bl.laneIn = (bl.z + bl.lane) * inland;
        if (bl.back) gateTruck(bl, P, bl.laneIn, yardDepth - 20, 1, { berth: b, dressed: true });
      }
    } else if (use === 'bulk') {
      for (let k = 0; k < 2; k++) {
        const pile = new THREE.Mesh(new THREE.ConeGeometry(26, 16, 24), k ? REAL.coal : REAL.grain);
        pile.scale.set(1.5, 1, 1);
        pile.position.set(x0 + w * (0.3 + 0.4 * k), 8, inland * 120);
        pile.castShadow = pile.receiveShadow = true;
        d.add(pile);
      }
    }
    if (cargo) {
      // Sheds, and steel coils and timber on the apron in front of them.
      const sw = Math.min(90, (cargo[1] - cargo[0]) / 2 - 10);
      for (let k = 0; k < 2; k++) d.add(box(sw, 14, 36, REAL.shed, cargo[0] + sw / 2 + 5 + k * (sw + 10), 7, inland * 110));
      const coils = new THREE.InstancedMesh(new THREE.TorusGeometry(0.8, 0.45, 8, 16), REAL.steel, 24);
      const m = new THREE.Matrix4();
      for (let i = 0; i < 24; i++) { m.makeTranslation(cargo[0] + 10 + (i % 8) * 2.6, 1.2, inland * (55 + Math.floor(i / 8) * 2.8)); coils.setMatrixAt(i, m); }
      coils.castShadow = true;
      d.add(coils);
      for (let i = 0; i < 4; i++) d.add(box(12, 1.6, 2.4, REAL.grain, cargo[0] + 40 + i * 14, 0.8, inland * 62));
    }
    if (cars) {
      // The vehicle park: rows of cars waiting to be shipped or collected.
      const perRow = Math.max(4, Math.floor((cars[1] - cars[0]) / 5.2));
      const rows = 16;
      const park = new THREE.InstancedMesh(new THREE.BoxGeometry(4.4, 1.5, 1.9), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.5 }), perRow * rows);
      const m = new THREE.Matrix4();
      const c = new THREE.Color();
      const carColours = [0xffffff, 0x111111, 0x8a8f94, 0xb71c1c, 0x1a3c8c, 0xc0c4c8, 0x2e4b2e];
      let i = 0;
      for (let row = 0; row < rows; row++) {
        for (let k = 0; k < perRow; k++) {
          m.makeTranslation(cars[0] + k * 5.2, rng() < 0.8 ? 0.75 : -100, inland * (60 + row * 4.4 + Math.floor(row / 2) * 3));
          park.setMatrixAt(i, m);
          park.setColorAt(i, c.setHex(carColours[Math.floor(rng() * carColours.length)]));
          i++;
        }
      }
      park.castShadow = park.receiveShadow = true;
      d.add(park);
    }
    // High masts along the berth, lit at night.
    const masts = [];
    for (let x = x0 + 30; x < x1 - 10; x += 60) {
      for (const z of use === 'container' ? [45, 105, 165] : [45, 165]) masts.push(at(x, z));
    }
    d.add(mastRow(masts));
    g.add(d);
    b.dress = d;
    // Mobile harbour cranes on a berth without stoppers, unless it only takes RoRo ships.
    if (!b.sts && use !== 'roro') {
      for (const off of w > 200 ? [-0.22, 0.22] : [0]) {
        const crane = harbourCrane('working');
        const p = quayPoint(quay, b.mid + off * w, 16);
        crane.position.set(p.x, top, p.z);
        crane.rotation.y = facing(p.leg.sea);
        Object.assign(crane.userData, { along: b.mid + off * w, berth: b, dressed: true, working: false });
        g.add(crane);
        cranes.push(crane);
      }
    }
    // Two tractors (trucks at a cargo berth) for each crane, each running between its crane and a
    // stack (or a shed's door) and back; cars one way between the ship's ramp and the park.
    if (use !== 'roro' && use !== 'bulk') {
      const here = cranes.filter((c) => c.userData.berth === b);
      const sheds = cargo ? [cargo[0] + 40, cargo[1] - 40] : null;
      for (const c of here.length ? here : [{ userData: { along: b.mid } }]) {
        const a = c.userData.along - leg.from;
        for (let k = 0; k < 2; k++) {
          const v = vehicle(use === 'container' ? 'tractor' : 'truck', [0xeeeeee, 0x1565c0, 0xc62828, 0xf9a825][(k + here.indexOf(c) * 2) % 4]);
          g.add(v);
          const ax = a + (k ? 4 : -4);
          const mv = { object: v, offset: rng(), wait: 20 + rng() * 15, speed: 6, berth: b, dressed: true, needs: 'cargo', load: v.userData.load };
          if (use === 'container' && blocksHere.length) {
            const bl = blocksHere[Math.floor(rng() * blocksHere.length)];
            Object.assign(mv, toBlock(bl, P, [ax, 22], [ax, 34], 44, bl.laneIn));
          } else {
            const sx = sheds[0] + rng() * (sheds[1] - sheds[0]);
            mv.trip = trip([P(ax, 22), P(ax, 34), P(sx, 44), P(sx, 86)]);
          }
          movers.push(mv);
        }
      }
    }
    if (cars) {
      // The ship lies with its stern ramp on the quay; its stern is towards the start of the leg
      // or the end, whichever way it faces (see shipPose).
      const { bow } = shipPose(b);
      const stern = b.mid - leg.from - bow * (b.loa / 2 - 18);
      for (let k = 0; k < 10; k++) {
        const v = vehicle('car', [0xffffff, 0x111111, 0x8a8f94, 0xb71c1c, 0x1a3c8c, 0xc0c4c8, 0x2e4b2e, 0xeeeeee][k % 8]);
        v.visible = false;
        g.add(v);
        const slot = cars[0] + 10 + rng() * (cars[1] - cars[0] - 20);
        const row = 58 + Math.floor(rng() * 8) * 9;
        movers.push({ object: v, trip: trip([P(stern, 24), P(stern + bow * 30, 40), P(slot, 50), P(slot, row)], 'oneway'), offset: k / 10, gap: 12, speed: 7,
          berth: b, dressed: true, needs: 'roro' });
      }
    }
  }
  return { group: g, movers, cranes, lights, kind, yardDepth, berths, quay, mainBerth, dress, yards, yardCranes, hoppers, open, back, root, shoreX };
}

// --- the scene -----------------------------------------------------------------------

// The ship loader (marinetwin-ui.js) over the view while it builds, as in Triton.
let voyage = null;
// With a Revit model the download (or the kept copy) is the first 60–80%, measured in bytes; the
// steps after it share the rest. exact shows f at once, without sailing up to it.
function progress(f, words, ahead = 0, exact = false) {
  if (!voyage && window.MarineVoyage) voyage = window.MarineVoyage(view, words);
  if (voyage) voyage.set(f, words, ahead, exact);
}

async function main() {
  progress(0, 'Loading the twin', 0.02);
  const twin = await (await fetch(view.dataset.twin, { credentials: 'same-origin' })).json();
  if (twin.model) progress(0, 'Opening the Revit model');
  else progress(0.15, 'Drawing the berth', 0.2);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, (view.clientWidth || 800) / (view.clientHeight || 460), 0.5, 30000);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(view.clientWidth || 800, view.clientHeight || 460);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.55;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  view.prepend(renderer.domElement);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;

  // The berth itself.
  let content;
  const unmatched = [];
  const clickable = [];
  if (twin.model) {
    note('Loading ' + (twin.model_kind === 'ifc' ? 'the IFC model' : 'the model') + '…');
    try {
      const model = twin.model_kind === 'ifc' ? await loadIfc(twin, view.dataset.webIfc) : await loadGltf(twin.model);
      for (const e of twin.elements) {
        const meshes = model.meshesFor(e.ref);
        if (!meshes.length && e.ref !== e.name) meshes.push(...model.meshesFor(e.name));
        if (!meshes.length) { unmatched.push(e.name); continue; }
        for (const mesh of meshes) {
          mesh.userData.element = e;
          clickable.push(mesh);
        }
      }
      content = model.group;
      note(unmatched.length ? `${unmatched.length} element${unmatched.length > 1 ? 's' : ''} not found in the model: ${unmatched.slice(0, 6).join(', ')}${unmatched.length > 6 ? '…' : ''}` : '');
    } catch (err) {
      console.error(err);
      content = null;
      note('The model could not be opened here (' + (err.message || err) + '). Showing the schematic instead.');
    }
  }
  if (!content) {
    content = schematic(twin.elements);
    content.traverse((n) => { if (n.isMesh) clickable.push(n); });
    if (!twin.model) note(twin.elements.length ? 'Schematic: no Revit model uploaded yet.' : 'No elements yet.');
  }
  scene.add(content);
  // Where the elements' own positions (metres from the site's origin, x and y) are in the scene
  // before it is turned: the model's meshes sit around the IFC's first placement, so the offset is
  // read from them (the middle of many, as an element's mesh centre is not its insertion point).
  const geoOff = { x: 0, z: 0 };
  {
    const dx = [];
    const dz = [];
    const box3 = new THREE.Box3();
    const c = new THREE.Vector3();
    const step = Math.max(1, Math.floor(clickable.length / 2000));
    for (let i = 0; i < clickable.length; i += step) {
      const e = clickable[i].userData.element;
      if (!e || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
      box3.setFromObject(clickable[i]).getCenter(c);
      dx.push(c.x - e.x);
      dz.push(c.z + e.y);
    }
    const middle = (a) => (a.length ? a.sort((p, q) => p - q)[Math.floor(a.length / 2)] : 0);
    geoOff.x = middle(dx);
    geoOff.z = middle(dz);
  }
  progress(twin.model ? 0.85 : 0.55, 'Building the terminal around it', twin.model ? 0.04 : 0.15);

  // Turn the model so its quay faces the sea (-z): the longest leg of the quay, traced from its
  // fenders, runs along x, and the berth is on it. Without fenders, the old way: fenders' centre
  // to the bollards'.
  const plan = (pick) => clickable.filter((m) => pick(m.userData.element.kind)).map((m) => {
    const c = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
    return [c.x, c.z];
  });
  let quay = null;
  let mainLeg = null;
  let traced = null;                     // the deck read from the shapes, when nothing else gives the quay
  const shapes = twin.model ? modelPoints(content) : null;
  if (twin.model) {
    const fenderPts = plan((k) => k === 'fender');
    const deckPts = plan((k) => k !== 'fender' && k !== 'crane_stopper');
    quay = quayLine(fenderPts.length >= 4 ? fenderPts : plan((k) => k === 'bollard'), deckPts.length > 3000 ? deckPts.filter((_, i) => i % Math.ceil(deckPts.length / 3000) === 0) : deckPts);
    if (!quay && shapes) {
      traced = deckFromShapes(shapes);
      if (traced) quay = quayLine(traced.front, traced.deck);
    }
    if (quay) {
      const stopperPts = plan((k) => k === 'crane_stopper');     // before the turn, like the rest
      mainLeg = quay.legs.reduce((a, l) => (l.len > a.len ? l : a));
      const angle = Math.atan2(mainLeg.sea[0], -mainLeg.sea[1]);
      content.rotation.y = angle;
      content.updateMatrixWorld(true);
      turnQuay(quay, angle);
      quay.stoppers = stopperPts.map((p) => turned(p, angle));
    }
  }
  const centreOf = (kind) => {
    const pts = clickable.filter((m) => m.userData.element.kind === kind).map((m) => new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()));
    if (!pts.length) return null;
    return pts.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(pts.length);
  };
  const fenders = quay ? null : centreOf('fender');
  const bollards = quay ? null : centreOf('bollard') || centreOf('crane_rail') || centreOf('slab');
  if (twin.model && fenders && bollards) {
    const v = fenders.clone().sub(bollards);
    if (Math.hypot(v.x, v.z) > 0.3) content.rotation.y = Math.atan2(v.x, -v.z) * -1;
    content.updateMatrixWorld(true);
  }
  const bbox = new THREE.Box3().setFromObject(content);
  if (bbox.isEmpty()) bbox.set(new THREE.Vector3(-10, -10, -10), new THREE.Vector3(10, 5, 10));
  let fenderBoxes = clickable.filter((m) => m.userData.element.kind === 'fender').map((m) => new THREE.Box3().setFromObject(m));
  const legX = mainLeg ? [Math.min(mainLeg.a[0], mainLeg.b[0]), Math.max(mainLeg.a[0], mainLeg.b[0])] : null;
  if (mainLeg) {
    // The berth's own fenders: those along the main leg.
    const z = (mainLeg.a[1] + mainLeg.b[1]) / 2;
    const near = fenderBoxes.filter((b) => { const c = b.getCenter(new THREE.Vector3()); return Math.abs(c.z - z) < 12 && c.x >= legX[0] - 5 && c.x <= legX[1] + 5; });
    if (near.length) fenderBoxes = near;
  }
  const slabTops = clickable.filter((m) => ['slab', 'beam'].includes(m.userData.element.kind)).map((m) => new THREE.Box3().setFromObject(m).max.y);
  const frame = {
    minX: legX ? legX[0] : bbox.min.x, maxX: legX ? legX[1] : bbox.max.x,
    front: fenderBoxes.length ? fenderBoxes.reduce((m, b) => Math.max(m, b.max.z), -Infinity) : traced ? mainLeg.a[1] : bbox.min.z,
    fenderFace: fenderBoxes.length ? fenderBoxes.reduce((m, b) => Math.min(m, b.min.z), Infinity) : traced ? mainLeg.a[1] - traced.fenderOut : bbox.min.z - 1.5,
    top: slabTops.length ? slabTops.reduce((m, y) => Math.max(m, y), -Infinity) : traced ? traced.top : bbox.max.y,
  };
  // An open piled deck: the sea runs under it, and the land begins behind it.
  frame.open = OPEN_KINDS.has(twin.asset.kind);
  if (frame.open && quay && shapes) {
    const turnedShapes = { pts: shapes.pts.slice(), top: frame.top };
    for (let i = 0; i < turnedShapes.pts.length; i += 3) {
      const [x, z] = turned([turnedShapes.pts[i], turnedShapes.pts[i + 2]], content.rotation.y);
      turnedShapes.pts[i] = x; turnedShapes.pts[i + 2] = z;
    }
    frame.deckDepth = deckDepth(turnedShapes, mainLeg);
    frame.root = pierRoot(turnedShapes, frame);
    rockMound(content, frame);
  } else if (frame.open) frame.deckDepth = 20;

  // Sky, sun and sea.
  const lat = twin.asset.latitude ?? 0;
  const lon = twin.asset.longitude ?? -new Date().getTimezoneOffset() / 4;
  const theta = THREE.MathUtils.degToRad(twin.asset.rotation || 0);
  // The scene and the map: a point in the scene as metres east and north of the site's location,
  // and back. The model is turned in the scene (content.rotation) and on the map (theta).
  const turn = content.rotation.y;
  const toEn = (x, z) => {
    const [lx, lz] = turned([x, z], -turn);
    const mx = lx - geoOff.x;
    const my = geoOff.z - lz;
    return [mx * Math.cos(theta) - my * Math.sin(theta), mx * Math.sin(theta) + my * Math.cos(theta)];
  };
  const toScene = (e, n) => {
    const mx = e * Math.cos(theta) + n * Math.sin(theta);
    const my = -e * Math.sin(theta) + n * Math.cos(theta);
    return turned([mx + geoOff.x, geoOff.z - my], turn);
  };
  const sky = new Sky();
  sky.scale.setScalar(20000);
  scene.add(sky);
  const sunLight = new THREE.DirectionalLight(0xffffff, 3);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  const span = Math.max(frame.maxX - frame.minX, 200);
  Object.assign(sunLight.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 3000 });
  scene.add(sunLight, sunLight.target);
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5a5040, 0.6);
  scene.add(hemi);
  // The sea (marinetwin-sea.js): shaded from the sky and the sun, with swell, foam and wakes, in
  // one pass (no mirror of the scene, which doubled the cost of a big model's view).
  const water = makeSea(THREE, { size: 58000, normals: waterNormals() });
  scene.add(water);
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(
      Array.from({ length: 1500 * 3 }, (_, i) => {
        const k = Math.floor(i / 3);
        const u = Math.sin(k * 12.9898) * 43758.5453 % 1;
        const w = Math.sin(k * 78.233) * 12345.678 % 1;
        const a = Math.abs(u) * 2 * Math.PI;
        const b = Math.acos(Math.abs(w));
        return [Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b)][i % 3] * 9000;
      }), 3)),
    new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0 }));
  scene.add(stars);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget = null;

  // An open deck's root is the end towards the land on the map: a pier runs out to sea from the
  // shore, whatever the model has at its ends. (The model's shapes are the guess with no map.)
  if (frame.open && frame.deckDepth && twin.surroundings && twin.asset.latitude != null) {
    const land = await Promise.race([
      import('./marinetwin-surroundings.js').then(({ landToward }) => landToward({
        twin, toScene, toEn, centre: { x: (frame.minX + frame.maxX) / 2, z: frame.front + frame.deckDepth / 2 } })),
      new Promise((done) => setTimeout(() => done(null), 25000)),   // the first visit asks OpenStreetMap; later ones are kept
    ]).catch(() => null);
    if (land) frame.root = Math.abs(land[0]) > 0.7 ? Math.sign(land[0]) : 0;
    // Better still: which end of the deck, looked past by 60 to 450 m, reaches land first. (Where the
    // map draws the pier itself into its coastline, the coast's average way can point anywhere; a
    // model of the deck alone may stop well short of the shore, out on the causeway.)
    const midZ = frame.front + frame.deckDepth / 2;
    const reach = [60, 150, 300, 450];
    const ends = await import('./marinetwin-surroundings.js').then(({ landAt }) => landAt({
      twin, toEn, centre: { x: (frame.minX + frame.maxX) / 2, z: midZ },
      points: reach.flatMap((d) => [[frame.minX - d, midZ], [frame.maxX + d, midZ]]) })).catch(() => null);
    for (let i = 0; ends && i < reach.length; i++) {
      const [lo, hi] = [ends[2 * i], ends[2 * i + 1]];
      if (lo !== hi && (lo > 0 || hi > 0)) { frame.root = lo > 0 ? -1 : 1; break; }
    }
    if (frame.root) {
      // How far past the root the shore is: the causeway out to the deck runs that far.
      const endX = frame.root > 0 ? frame.maxX : frame.minX;
      const steps = Array.from({ length: 25 }, (_, k) => 20 * k);
      const on = await import('./marinetwin-surroundings.js').then(({ landAt }) => landAt({
        twin, toEn, centre: { x: endX, z: midZ }, points: steps.map((d) => [endX + frame.root * d, midZ]) })).catch(() => null);
      const k = on ? on.findIndex((x) => x > 0) : -1;
      frame.shoreGap = k > 0 ? steps[k] - 10 : 0;
    }
  }

  // The terminal around it.
  const rng = makeRng(twin.asset.id * 7919);
  const site = terminal(scene, frame, twin, rng, quay);
  tagSite(site, twin);
  // The quay's face, where the sea slaps against it (the foam along it).
  water.setQuay(site.quay ? site.quay.legs.map((l) => [l.a, l.b])
    : [[[frame.minX, frame.fenderFace], [frame.maxX, frame.fenderFace]]]);
  const dressOnly = site.dress;
  site.dress = (b, use) => { dressOnly(b, use); tagSite(site, twin); };
  let vessel = null;
  if (LIVE || LIFE) {
    // The live and lifecycle players bring the ships in and out themselves.
  } else if (twin.alongside) {
    // At the main berth, no longer than it, so she does not overlap the ships at the next berths.
    const a = twin.alongside;
    const spot = berthSpot(site, frame, a.beam);
    vessel = ship(a.type, Math.min(a.loa, spot.room), a.beam, a.draught, rng, flagCode(a.name, a.flag));
    vessel.position.set(spot.x, 0, spot.z);
    vessel.rotation.y = spot.rot;
    vessel.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    setFill(vessel.userData.stacks, 0.7);
    scene.add(vessel);
    vessel.userData.pick = () => ({ ...shipCardStill(a, 'Alongside, discharging', vessel, site.mainBerth), follow: vessel });
  } else if (twin.next_ship) {
    // The berth is empty: the next ship waits at anchor off the port, clear of the ships alongside.
    const a = twin.next_ship;
    const spot = berthSpot(site, frame, a.beam);
    const at = anchorSpot(spot, seaChecker(site.quay, frame));
    vessel = ship(a.type, Math.min(a.loa, spot.room), a.beam, a.draught, rng, flagCode(a.name, a.flag));
    if (at) vessel.position.set(at.x, 0, at.z);
    else vessel.visible = false;                 // no open water near enough to show her on
    vessel.rotation.y = spot.rot + 0.4;
    vessel.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    scene.add(vessel);
    vessel.userData.pick = () => ({ ...shipCardStill(a, 'At anchor, waiting for the berth', vessel, site.mainBerth), follow: vessel });
  }
  // The other berths along the quay: most have a ship alongside, worked by their own cranes.
  if (!LIVE && !LIFE) {
    if (vessel && twin.alongside) Object.assign(site.mainBerth, { state: 'discharging', shipKind: vessel.userData.kind, fill: 0.7 });
    for (const b of site.berths.filter((x) => !x.main)) {
      if (rng() > 0.7 || b.loa < 120) continue;
      const m = ship(berthShipType(b.use, b.n), b.loa, b.beam, 12, rng, flagCode(`berth ${b.n}`));
      const { rot } = shipPose(b);
      const p = quayPoint(site.quay, b.mid, -(b.beam / 2 + 2));
      m.position.set(p.x, 0, p.z);
      m.rotation.y = rot;
      m.traverse((n) => { if (n.isMesh) n.castShadow = true; });
      scene.add(m);
      Object.assign(b, { ship: m, state: rng() < 0.5 ? 'discharging' : 'loading', shipKind: m.userData.kind, fill: 0.3 + rng() * 0.6 });
      setFill(m.userData.stacks, b.fill);
      m.userData.pick = () => ({
        kind: shipKindWord(berthShipType(b.use, b.n)), title: `Ship at ${berthName(b).toLowerCase()}`,
        rows: [['Berth', berthName(b)], ['Now', `Alongside, ${b.state}`], ['Flag', FLAG_NAMES[m.userData.flag]], ['Length overall', `${b.loa} m`], ['Beam', `${b.beam} m`], ['Cargo aboard', pct(fillOf(m, b))]],
        follow: m,
      });
      if (m.userData.kind !== 'roro') for (const c of site.cranes) if (c.userData.berth === b) { c.userData.idle = false; c.userData.working = true; }
    }
  }
  for (const y of site.yards) setFill(y.mesh, yardFill(y.berth));
  // Extreme events as they happen (marinetwin-events.js), drawn where they hit.
  const effects = eventEffects({
    scene, camera, renderer, site, frame, view, ship, vehicle, box, REAL, atSea: site.quay ? seaChecker(site.quay, frame) : null,
    tide: () => water.position.y,
    // Which way is the sea and which way along the quay, at a point.
    seaAt(x, z) {
      if (!site.quay) return { sea: [0, -1], along: [1, 0] };
      const leg = onQuay(site.quay, [x, z]).leg;
      return { sea: leg.sea, along: leg.dir };
    },
    // How far a point is inland of the quay's edge (negative: over the water).
    inlandOf(x, z) {
      if (!site.quay) return z - frame.front;
      const q = onQuay(site.quay, [x, z]);
      const l = q.leg;
      return (x - (l.a[0] + l.dir[0] * q.t)) * l.land[0] + (z - (l.a[1] + l.dir[1] * q.t)) * l.land[1];
    },
    // The apron and yard, as quads along the quay (front edge first).
    apron() {
      const D = site.yardDepth;
      if (!site.quay) return [[[frame.minX - 300, frame.front], [frame.maxX + 300, frame.front], [frame.maxX + 300, frame.front + D], [frame.minX - 300, frame.front + D]]];
      const P = (p, v, k) => [p[0] + v[0] * k, p[1] + v[1] * k];
      return site.quay.legs.map((l) => [P(l.a, l.land, 2), P(l.b, l.land, 2), P(l.b, l.land, D), P(l.a, l.land, D)]);
    },
    // The gate, at the back of the main berth's yard.
    gate() {
      const b = site.mainBerth;
      if (b && b.leg) { const p = quayPoint(site.quay, b.mid, site.yardDepth - 30); return { x: p.x, z: p.z }; }
      return { x: (frame.minX + frame.maxX) / 2, z: frame.front + site.yardDepth - 30 };
    },
  });
  const lamps = [];
  for (const mast of site.lights.slice(0, 4)) {
    const light = new THREE.PointLight(0xffd9a0, 0, 160, 1.6);
    light.position.copy(mast.position).add(new THREE.Vector3(0, 29, 0));
    scene.add(light);
    lamps.push(light);
  }

  // Colours: by condition (the twin's job), or as built.
  const conditionMats = new Map();
  let byCondition = true;
  let eventStates = null;                // on the risks page: what the event shown did to each element
  const stateOf = (e) => (eventStates ? eventStates.get(e.ref) || eventStates.get(e.name) || 'neutral' : e.state);
  function paint() {
    content.traverse((m) => {
      if (!m.isMesh) return;
      const e = m.userData.element;
      if (byCondition) {
        const state = e ? stateOf(e) : null;
        if (e && !eventStates && !['warning', 'critical'].includes(state)) {
          // Sound or unmonitored elements stay as built: only what needs watching or acting on is coloured.
          m.material = REAL[REAL_FOR_KIND[e.kind] || 'concrete'];
        } else if (e) {
          if (!conditionMats.has(state)) conditionMats.set(state, material(state));
          m.material = conditionMats.get(state);
        } else {
          m.material = m.userData.rock || REAL.concrete;
        }
      } else {
        m.material = !e && m.userData.rock ? m.userData.rock : REAL[REAL_FOR_KIND[e?.kind] || 'concrete'];
      }
    });
  }
  paint();

  // The hud: where and when, and the conditions there now.
  const hud = document.createElement('div');
  hud.className = 'marine-hud small';
  hud.innerHTML = `
    <div class="marine-hud-read" aria-live="polite"></div>
    <div class="marine-hud-controls">
      <label title="Move the clock to see the sun, night and tide at other times">Time <input type="range" min="-12" max="24" step="0.25" value="0" class="marine-hud-time"></label>
      <label><input type="checkbox" class="marine-hud-condition" checked> Colour by condition</label>
      <label><input type="checkbox" class="marine-hud-xray"> See under the water</label>
      <label><input type="checkbox" class="marine-hud-move" checked> Operations moving</label>
      <label title="Click points on the model or the water to measure the distance between them and the area they close"><input type="checkbox" class="marine-hud-measure"> Measure</label>
    </div>
    <div class="marine-hud-measured" aria-live="polite" hidden></div>`;
  view.appendChild(hud);
  if (LIVE || LIFE) hud.hidden = true;   // the players have their own
  const read = hud.querySelector('.marine-hud-read');

  // What the weather is: live from Open-Meteo where the browser can reach it.
  const sim = twin.now;
  let live = null;
  if (twin.asset.latitude !== null && twin.asset.longitude !== null) {
    progress(twin.model ? 0.9 : 0.72, 'Reading the weather and tide there', twin.model ? 0.05 : 0.18);
    try { live = await liveWeather(lat, lon); } catch (err) { live = null; }
  }
  const utcOffset = live ? live.met.utc_offset_seconds : Math.round(lon / 15) * 3600;
  const zoneWord = live ? (live.met.timezone_abbreviation || live.met.timezone) : 'solar time';
  const seaLevels = live && live.sea && live.sea.hourly && live.sea.hourly.sea_level_height_msl
    ? live.sea.hourly.time.map((t, i) => [Date.parse(t + 'Z') - utcOffset * 1000, live.sea.hourly.sea_level_height_msl[i]]).filter(([, v]) => v !== null)
    : null;
  const simTides = (sim.tides || []).map((t) => [Date.parse(t.at), t.tide]);

  let tideSource = null;                 // the live player's tide, when it plays its own timeline
  function tideAt(when) {
    if (tideSource) return tideSource(when);
    // Sea level above chart datum: the live sea level on the site's MSL, or the simulated tide.
    const series = seaLevels && seaLevels.length ? seaLevels.map(([t, v]) => [t, v + (twin.asset.msl_cd || 0)]) : simTides;
    if (!series.length) return 1.0;
    const t = when.getTime();
    for (let i = 1; i < series.length; i++) {
      if (series[i][0] >= t) {
        const [t0, v0] = series[i - 1];
        const [t1, v1] = series[i];
        return v0 + (v1 - v0) * Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
      }
    }
    return series[series.length - 1][1];
  }

  let offsetHours = 0;
  let wind = { speed: sim.wind, gust: sim.gust, dir: 225 };
  let temperature = null;
  let words = '';
  let hs = sim.hs;
  if (live) {
    const c = live.met.current;
    wind = { speed: c.wind_speed_10m, gust: c.wind_gusts_10m, dir: c.wind_direction_10m };
    temperature = c.temperature_2m;
    words = WEATHER_WORDS[c.weather_code] || '';
    if (live.sea && live.sea.current && live.sea.current.wave_height !== null) hs = live.sea.current.wave_height;
    sky.material.uniforms.turbidity.value = 2 + (c.cloud_cover || 0) / 12;
  } else {
    sky.material.uniforms.turbidity.value = 4;
  }
  sky.material.uniforms.rayleigh.value = 1.6;
  sky.material.uniforms.mieCoefficient.value = 0.004;
  sky.material.uniforms.mieDirectionalG.value = 0.8;
  // The waves run the way the wind blows (it is named for where it comes from), in the scene's frame.
  {
    const az = THREE.MathUtils.degToRad((wind.dir || 0) + 180);
    const [east, north] = [Math.sin(az), Math.cos(az)];
    const mx = east * Math.cos(theta) + north * Math.sin(theta);
    const my = -east * Math.sin(theta) + north * Math.cos(theta);
    const [wx, wz] = turned([mx, -my], turn);
    water.material.uniforms.wind.value.set(wx, wz);
    water.material.uniforms.hs.value = hs;
  }

  let lastEnv = -99;
  let lastHaze = -99;
  let power = true;
  let clock = null;                      // the live player's clock, when it runs one
  function setTime() {
    const when = clock ? new Date(clock) : new Date(Date.now() + offsetHours * 3600000);
    const { alt, az } = sunPosition(when, lat, lon);
    // Sun direction, geographic to the model's frame (x along the berth, -z to the sea side).
    const east = Math.cos(alt) * Math.sin(az);
    const north = Math.cos(alt) * Math.cos(az);
    const mx = east * Math.cos(theta) + north * Math.sin(theta);
    const my = -east * Math.sin(theta) + north * Math.cos(theta);
    // ...and turned with the model, as the scene turns it so its quay faces the sea.
    const [sx, sz] = turned([mx, -my], turn);
    const dir = new THREE.Vector3(sx, Math.sin(alt), sz).normalize();
    sky.material.uniforms.sunPosition.value.copy(dir);
    const day = THREE.MathUtils.clamp((Math.sin(alt) + 0.1) / 0.35, 0, 1);
    const centre = new THREE.Vector3((frame.minX + frame.maxX) / 2, frame.top, frame.front + 60);
    sunLight.position.copy(centre).addScaledVector(dir.y > 0 ? dir : new THREE.Vector3(0.3, 1, 0.2).normalize(), 1200);
    sunLight.target.position.copy(centre);
    sunLight.intensity = 3.2 * day + 0.25;
    sunLight.color.setHSL(0.09 + 0.05 * day, 0.6 * (1 - day) + 0.1, 0.75 + 0.2 * day);
    hemi.intensity = 0.4 + 0.5 * day;              // moonlight: the quay still shows at night with its lights out
    hemi.color.setHSL(0.6, 0.4, 0.35 + 0.5 * day);
    renderer.toneMappingExposure = 0.42 + 0.13 * day;
    stars.material.opacity = THREE.MathUtils.clamp(1 - day * 3, 0, 1);
    const night = day < 0.35;
    const lit = night && power;          // the yard is lit at night, unless the power is cut
    for (const l of lamps) l.intensity = lit ? 900 : 0;
    REAL.lamp.emissiveIntensity = lit ? 3 : 0;
    GLOW.visible = lit;
    SHIP_LAMP.emissiveIntensity = night ? 4 : 0;
    SHIP_HOUSE.emissiveIntensity = night ? 1 : 0;      // her accommodation lit from inside
    SHIP_GLOW.visible = night;
    VEH_LAMP.color.setScalar(night ? 4 : 0.6);
    for (const m of Object.values(NAV)) m.visible = night;
    REAL.glass.emissive.setHex(night ? 0x665533 : 0x000000);
    water.setDay(day, dir);
    // Harbour water: green-blue and a little turbid by day, near black at night.
    water.material.uniforms.waterColor.value.setHex(0x0d3a44).lerp(new THREE.Color(0x020a10), 1 - day);
    const tide = tideAt(when);
    water.position.y = tide;
    if (vessel) vessel.position.y = tide;
    for (const b of site.berths) if (b.ship && !LIVE) b.ship.position.y = tide;
    const haze = sky.material.uniforms.turbidity.value;
    if (Math.abs(day - lastEnv) > 0.08 || Math.abs(haze - lastHaze) > 0.5) {
      // Reflections from the sky as it is now.
      if (envTarget) envTarget.dispose();
      const envScene = new THREE.Scene();
      envScene.add(sky.clone());
      envTarget = pmrem.fromScene(envScene);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.04 + 0.12 * day;   // the sky is HDR: a little goes a long way
      lastEnv = day;
      lastHaze = haze;
      water.setSky(renderer, sky, dir);
    }
    // The reading.
    const local = new Date(when.getTime() + utcOffset * 1000);
    const hh = String(local.getUTCHours()).padStart(2, '0');
    const mm = String(local.getUTCMinutes()).padStart(2, '0');
    const solarHour = (when.getUTCHours() + when.getUTCMinutes() / 60 + lon / 15 + 24) % 24;
    const temp = temperature !== null && offsetHours === 0 ? temperature : typicalTemperature(lat, when, solarHour);
    const rising = tideAt(new Date(when.getTime() + 1800000)) > tide;
    const sunWord = alt > 0 ? `sun ${Math.round(THREE.MathUtils.radToDeg(alt))}° up` : alt > -0.1 ? 'twilight' : 'night';
    const place = twin.asset.location || (twin.asset.latitude !== null ? `${lat.toFixed(3)}, ${lon.toFixed(3)}` : 'location not set');
    read.innerHTML = `<strong>${escapeHtml(place)}</strong> · ${hh}:${mm} ${escapeHtml(zoneWord)}${offsetHours ? ` <span class="muted">(${offsetHours > 0 ? '+' : ''}${offsetHours} h)</span>` : ''}<br>` +
      `${sunWord} · ${temp.toFixed(0)} °C${words && !offsetHours ? ', ' + escapeHtml(words) : ''} · wind ${wind.speed.toFixed(0)} m/s ${COMPASS[Math.round(wind.dir / 45) % 8]}, gusts ${wind.gust.toFixed(0)}<br>` +
      `tide ${tide >= 0 ? '+' : ''}${tide.toFixed(2)} mCD ${rising ? 'rising' : 'falling'} · waves ${hs.toFixed(1)} m` +
      (twin.alongside ? ` · alongside: ${escapeHtml(twin.alongside.name)}` : twin.next_ship ? ` · next: ${escapeHtml(twin.next_ship.name)}` : '') +
      `<br><span class="muted">${live ? 'Weather live from Open-Meteo' + (seaLevels ? '; tide from its sea level on MSL +' + (twin.asset.msl_cd || 0).toFixed(2) + ' mCD' : '; tide simulated') : 'Weather and tide simulated'}${twin.asset.latitude === null ? '; set the location for the real sun' : ''}</span>`;
  }

  hud.querySelector('.marine-hud-time').addEventListener('input', (ev) => { offsetHours = Number(ev.target.value); setTime(); });
  hud.querySelector('.marine-hud-condition').addEventListener('change', (ev) => { byCondition = ev.target.checked; paint(); });
  hud.querySelector('.marine-hud-xray').addEventListener('change', (ev) => {
    water.material.transparent = ev.target.checked;
    water.material.uniforms.alpha.value = ev.target.checked ? 0.35 : 1.0;
    water.material.depthWrite = !ev.target.checked;
    water.material.needsUpdate = true;
  });
  let moving = true;
  hud.querySelector('.marine-hud-move').addEventListener('change', (ev) => { moving = ev.target.checked; });
  setTime();

  // The camera: from over the water, looking at the berth.
  const focus = new THREE.Vector3((frame.minX + frame.maxX) / 2, frame.top, (frame.front + bbox.max.z) / 2);
  // Far enough back to take in the berth, the cranes and the ship, whatever the model's size.
  // On a quay kilometres long, the berth where the ship lies, not the whole quay: zoom out for that.
  const radius = Math.max(Math.min(bbox.getSize(new THREE.Vector3()).length() / 2, 700), ((twin.alongside || {}).loa || 0) * 0.8, 120);
  camera.position.copy(focus).add(new THREE.Vector3(radius * 0.8, radius * 0.95, -radius * 1.25));
  controls.target.copy(focus);
  controls.maxDistance = 4000;
  camera.updateProjectionMatrix();

  // Picking: a click (not a drag) on anything with something to say (an element of the model, a
  // ship, a crane, a tractor, a stack) opens its card on the right of the view; an element is also
  // shown beside the view where the page has room for it.
  const ray = new THREE.Raycaster();
  let downAt = null;
  let picked = null;
  const card = document.createElement('aside');
  card.className = 'mt-card';
  card.hidden = true;
  card.setAttribute('aria-live', 'polite');
  view.appendChild(card);
  let cardOf = null;
  let cardTimer = null;
  function drawCard() {
    if (!cardOf) return;
    const c = cardOf();
    if (!c) { closeCard(); return; }
    const rows = (c.rows || []).filter(([, v]) => v !== null && v !== undefined && v !== '');
    const html = `<button type="button" class="close" aria-label="Close">×</button>
      <p class="mt-card-kind">${escapeHtml(c.kind || '')}</p><h3>${escapeHtml(c.title)}</h3>
      ${c.state ? `<p><span class="badge ${c.state}">${escapeHtml(c.stateWord || STATE_WORD[c.state] || c.state)}</span></p>` : ''}
      <dl>${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join('')}</dl>
      ${c.list && c.list.length ? `<h4>${escapeHtml(c.listTitle || '')}</h4><ul>${c.list.map((x) => `<li><span class="state-${x.state}" aria-hidden="true">●</span> <strong>${escapeHtml(x.label)}</strong><br><span>${escapeHtml(x.text)}</span></li>`).join('')}</ul>` : ''}
      ${c.link ? `<p><a href="${c.link.href}">${escapeHtml(c.link.text)} →</a></p>` : ''}
      ${c.follow ? `<p class="mt-card-follow">${follow && follow.object === c.follow
        ? `<button type="button" data-follow="${follow.mode === 'bridge' ? 'orbit' : 'bridge'}">${follow.mode === 'bridge' ? 'Orbit her' : 'Bridge'}</button> <button type="button" data-follow="stop">Stop following</button>`
        : '<button type="button" data-follow="orbit">Follow</button> <button type="button" data-follow="bridge">Bridge</button>'}</p>` : ''}`;
    if (html === card.shown) return;          // unchanged: keep the buttons under the pointer
    card.shown = html;
    card.innerHTML = html;
    card.querySelector('.close').addEventListener('click', closeCard);
    for (const b of card.querySelectorAll('[data-follow]')) {
      b.addEventListener('click', () => (b.dataset.follow === 'stop' ? stopFollow() : startFollow(c.follow, b.dataset.follow, c.title)));
    }
  }
  function openCard(source) {
    cardOf = source;
    card.hidden = false;
    view.classList.add('has-card');
    drawCard();
    clearInterval(cardTimer);
    cardTimer = setInterval(drawCard, 600);         // what it is doing changes as the clock runs
  }
  function closeCard() {
    cardOf = null;
    card.hidden = true;
    view.classList.remove('has-card');
    clearInterval(cardTimer);
  }
  // Following a ship: the view goes with her as she moves (in from the sea, alongside, out again).
  // Orbit keeps the centre of the view on her, so the mouse still turns and zooms about her;
  // Bridge puts the camera on her bridge looking over the bow, and dragging looks about from
  // there. Esc, or Stop following, puts the camera back where it was.
  let follow = null;
  const followBar = document.createElement('div');
  followBar.className = 'mt-follow';
  followBar.hidden = true;
  view.appendChild(followBar);
  const fp = new THREE.Vector3();
  function drawFollowBar() {
    followBar.hidden = !follow;
    if (!follow) return;
    followBar.innerHTML = `<span>Following <strong>${escapeHtml(follow.name || 'the ship')}</strong></span>
      <span role="group" aria-label="View"><button type="button" data-mode="orbit" aria-pressed="${follow.mode === 'orbit'}">Orbit</button><button type="button" data-mode="bridge" aria-pressed="${follow.mode === 'bridge'}">Bridge</button></span>
      <button type="button" data-mode="stop">Stop following <kbd>Esc</kbd></button>`;
    for (const b of followBar.querySelectorAll('[data-mode]')) {
      b.addEventListener('click', () => (b.dataset.mode === 'stop' ? stopFollow() : startFollow(follow.object, b.dataset.mode, follow.name)));
    }
  }
  function startFollow(object, mode = 'orbit', name = '') {
    const saved = follow ? follow.saved : { position: camera.position.clone(), target: controls.target.clone() };
    const u = object.userData;
    object.getWorldPosition(fp);
    follow = { object, mode, name, saved, last: fp.clone(), yaw: object.rotation.y, lost: 0 };
    if (mode === 'bridge' && u.bridge) {
      const eye = object.localToWorld(u.bridge.clone());
      camera.position.copy(eye);
      controls.target.copy(object.localToWorld(u.bridge.clone().add(new THREE.Vector3(250, -14, 0)))).sub(eye).setLength(2).add(eye);
    } else {
      follow.mode = 'orbit';
      // From her seaward quarter, far enough back to see all of her.
      const loa = u.loa || 200;
      controls.target.copy(fp).setY(fp.y + (u.deck || 10));
      const off = new THREE.Vector3(-loa * 0.75, loa * 0.42, -loa * 0.7).applyAxisAngle(new THREE.Vector3(0, 1, 0), object.rotation.y);
      camera.position.copy(controls.target).add(off);
    }
    controls.update();
    drawFollowBar();
    view.dispatchEvent(new CustomEvent('mt-follow', { detail: { on: true, name, mode: follow.mode } }));
    if (cardOf) drawCard();
  }
  function stopFollow() {
    if (!follow) return;
    camera.position.copy(follow.saved.position);
    controls.target.copy(follow.saved.target);
    controls.update();
    follow = null;
    drawFollowBar();
    view.dispatchEvent(new CustomEvent('mt-follow', { detail: { on: false } }));
    if (cardOf) drawCard();
  }
  // Each frame, after the ships have moved: the camera moves with her.
  function followShip(dt) {
    if (!follow) return;
    const o = follow.object;
    if (!o.visible || !o.parent) {
      follow.lost += dt;                     // her call is over: back to the view before
      if (follow.lost > 1.5) stopFollow();
      return;
    }
    follow.lost = 0;
    o.getWorldPosition(fp);
    if (follow.mode === 'bridge') {
      // Keep the way the person is looking, turned as she turns. The centre of the view is kept a
      // couple of metres ahead of the eye, so dragging turns the head rather than walking about.
      const look = controls.target.clone().sub(camera.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), o.rotation.y - follow.yaw);
      if (look.lengthSq() < 1e-6) look.set(1, 0, 0);
      look.setLength(2);
      camera.position.copy(o.localToWorld(o.userData.bridge.clone()));
      controls.target.copy(camera.position).add(look);
    } else {
      const d = fp.clone().sub(follow.last);
      camera.position.add(d);
      controls.target.add(d);
    }
    follow.last.copy(fp);
    follow.yaw = o.rotation.y;
  }
  window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && follow) stopFollow(); });

  const elementCard = (e) => () => ({
    kind: (e.kind || 'element').replace(/_/g, ' '), title: e.name, state: stateOf(e),
    rows: [...(eventStates ? [['In this event', { critical: 'destroyed or failed: replace', warning: 'damaged: repair' }[stateOf(e)] || 'not damaged']] : []),
      ['Material', e.material], ['Zone', (e.zone || '').replace(/_/g, ' ')], ['Health', e.health ?? '—'],
      ['Design utilisation', e.design_ur == null ? '—' : Number(e.design_ur).toFixed(2)],
      ['Utilisation at end of life', e.ur_at_life == null ? '—' : Number(e.ur_at_life).toFixed(2)]],
    listTitle: 'Sensors', list: e.sensors.map((x) => ({ state: x.state, label: x.label, text: x.headline })),
    link: { href: e.href, text: 'Condition, maintenance and history' },
  });
  const notScenery = new Set([sky, water, stars]);

  // Measuring: with Measure ticked, each click drops a point on whatever it hits (the model, the
  // ground, the water); the line between them gives the length, each leg and the rise, and three
  // points or more the area they close on plan. Backspace takes the last point back, Esc clears.
  const measure = { on: false, points: [], group: new THREE.Group() };
  measure.group.renderOrder = 10;
  scene.add(measure.group);
  const measured = hud.querySelector('.marine-hud-measured');
  const measureMat = new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true });
  const measureDot = new THREE.MeshBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true });
  const fmtM = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(m < 10 ? 2 : 1)} m`);
  const fmtM2 = (a) => (a >= 1e6 ? `${(a / 1e6).toFixed(2)} km²` : `${Math.round(a).toLocaleString()} m²`);
  function measureAnswer(points) {
    let length = 0;
    for (let i = 1; i < points.length; i++) length += points[i].distanceTo(points[i - 1]);
    const last = points.length > 1 ? points[points.length - 1].distanceTo(points[points.length - 2]) : 0;
    let area = 0;
    if (points.length > 2) {
      for (let i = 0; i < points.length; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        area += a.x * b.z - b.x * a.z;
      }
      area = Math.abs(area) / 2;
    }
    const rise = points.length > 1 ? points[points.length - 1].y - points[0].y : 0;
    return { length, last, area, rise };
  }
  function drawMeasure() {
    for (const c of [...measure.group.children]) { measure.group.remove(c); c.geometry?.dispose(); }
    const pts = measure.points;
    const size = Math.max(0.3, camera.position.distanceTo(controls.target) / 250);
    for (const p of pts) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), measureDot);
      dot.position.copy(p);
      dot.renderOrder = 10;
      measure.group.add(dot);
    }
    if (pts.length > 1) {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.length > 2 ? [...pts, pts[0]] : pts), measureMat);
      line.renderOrder = 10;
      measure.group.add(line);
    }
    measured.hidden = !measure.on;
    if (!measure.on) return;
    if (!pts.length) { measured.innerHTML = 'Click two points or more. <span class="muted">Backspace undoes the last, Esc clears.</span>'; return; }
    const m = measureAnswer(pts);
    const bits = [`<strong>${pts.length} point${pts.length > 1 ? 's' : ''}</strong>`];
    if (pts.length > 1) bits.push(`length ${fmtM(m.length)}`, `last leg ${fmtM(m.last)}`, `rise ${m.rise >= 0 ? '+' : '−'}${Math.abs(m.rise).toFixed(2)} m`);
    if (pts.length > 2) bits.push(`area on plan ${fmtM2(m.area)}`);
    const p = pts[pts.length - 1];
    bits.push(`<span class="muted">last at +${p.y.toFixed(2)} mCD</span>`);
    measured.innerHTML = bits.join(' · ');
  }
  hud.querySelector('.marine-hud-measure').addEventListener('change', (ev) => {
    measure.on = ev.target.checked;
    if (!measure.on) measure.points = [];
    renderer.domElement.style.cursor = measure.on ? 'crosshair' : '';
    drawMeasure();
  });
  window.addEventListener('keydown', (ev) => {
    if (!measure.on || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (ev.key === 'Escape') { measure.points = []; drawMeasure(); }
    if (ev.key === 'Backspace' && measure.points.length) { ev.preventDefault(); measure.points.pop(); drawMeasure(); }
  });
  window.MarineMeasure = { answer: (pts) => measureAnswer(pts.map((p) => new THREE.Vector3(...p))) };

  renderer.domElement.addEventListener('pointerdown', (ev) => { downAt = [ev.clientX, ev.clientY]; });
  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 4) return;
    const rect = renderer.domElement.getBoundingClientRect();
    const at = new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(at, camera);
    if (measure.on) {
      const skip = new Set([sky, stars, measure.group]);
      const hit = ray.intersectObjects(scene.children.filter((o) => !skip.has(o) && o.visible), true)[0];
      if (hit) { measure.points.push(hit.point.clone()); drawMeasure(); }
      return;
    }
    // The nearest thing hit that has a card, looking up from the mesh to whatever it belongs to.
    let found = null;
    for (const hit of ray.intersectObjects(scene.children.filter((o) => !notScenery.has(o) && o.visible), true)) {
      let o = hit.object;
      while (o && !o.userData.element && !o.userData.pick) o = o.parent;
      if (o && o.visible !== false) { found = { object: hit.object, owner: o }; break; }
    }
    if (picked) for (const m of clickable) if (m.userData.element === picked) m.material.emissive?.setHex(0x000000);
    picked = found && found.owner.userData.element ? found.owner.userData.element : null;
    if (picked) {
      for (const m of clickable) {
        if (m.userData.element === picked) {
          m.material = m.material.clone();
          m.material.emissive?.setHex(0x333333);
        }
      }
    } else {
      paint();
    }
    showElement(picked);
    if (LIFE) return;                    // the lifecycle player has its own card for the parts
    if (picked) openCard(elementCard(picked));
    else if (found) openCard(() => found.owner.userData.pick(found.object));
    else closeCard();
  });

  window.addEventListener('resize', () => {
    if (!view.clientWidth || !view.clientHeight) return;   // on a section tab not showing
    camera.aspect = view.clientWidth / view.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(view.clientWidth, view.clientHeight);
  });

  // The risks page: the event shown, its damage on the elements and the area it closes laid over the
  // deck as a red carpet of 10 m squares, with a banner saying what it is.
  // The live port shows the same when it plays an extreme event, once the event has struck.
  let showEvent = null;
  let eventArea = null;
  if ((RISK || LIVE) && view.dataset.eventUrl) {
    // Faint now: the cordon round it says it is closed.
    const closedMat = new THREE.MeshBasicMaterial({ color: 0xd03b3b, transparent: true, opacity: 0.14, depthWrite: false });
    const cellGeo = new THREE.BoxGeometry(1, 1, 1);
    let carpet = null;
    const banner = document.createElement('div');
    banner.className = 'mt-risk-banner';
    banner.hidden = true;
    view.appendChild(banner);
    const homeTarget = controls.target.clone();
    const homeCamera = camera.position.clone();
    let asked = 0;
    // What an event closes, worked out once per event: its cells of 10 m on the deck, the deck's
    // level, the point it hits, the cranes it stops and the berths it closes.
    const areas = new Map();
    eventArea = async (key) => {
      if (!key) return null;
      if (areas.has(key)) return areas.get(key);
      let ev = null;
      try {
        ev = await (await fetch(view.dataset.eventUrl.replace('KEY', encodeURIComponent(key)), { credentials: 'same-origin' })).json();
      } catch (err) { ev = null; }
      if (!ev) return null;
      // The deck's level: the top of the slabs and beams, or of everything when there are none.
      content.updateMatrixWorld(true);
      const box = new THREE.Box3();
      let deck = -Infinity;
      let top = -Infinity;
      const closed = new Set(ev.closed);
      let cells = new Map();
      const CELL = 10;
      const cellOf = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      content.traverse((m) => {
        const e = m.isMesh && m.userData.element;
        if (!e) return;
        box.setFromObject(m);
        if (box.isEmpty()) return;
        top = Math.max(top, box.max.y);
        if (e.kind === 'slab' || e.kind === 'beam') deck = Math.max(deck, box.max.y);
        if (!(ev.whole || closed.has(e.ref) || closed.has(e.name))) return;
        for (let x = Math.floor((box.min.x - 3) / CELL); x <= Math.floor((box.max.x + 3) / CELL); x++) {
          for (let z = Math.floor((box.min.z - 3) / CELL); z <= Math.floor((box.max.z + 3) / CELL); z++) cells.set(`${x},${z}`, [x, z]);
        }
      });
      if (!Number.isFinite(deck)) deck = Number.isFinite(top) ? top : frame.top;
      // The cranes it stops. Round a point: those standing in the closed area. Over a share of the
      // quay: that share of the ship-to-shore cranes from the start of the quay, as the server's
      // crane list stops them, with the berths they work closed and fenced off.
      const rail = site.cranes.filter((c) => c.userData.fleet !== undefined).sort((a, b) => a.userData.fleet - b.userData.fleet);
      let down;
      let closedBerths;
      const near = (c) => { for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) if (cells.has(cellOf(c.position.x + dx * CELL, c.position.z + dz * CELL))) return true; return false; };
      // A crane collapse needs a quay crane in its area. When the server's spot is a stretch with
      // none (a bulk or ro-ro berth), the area slides along the quay to the nearest one, keeping
      // its shape and its distance from the edge.
      if (ev.days && ev.radius && key === 'crane_collapse' && cells.size && site.quay && rail.length && !rail.some(near)) {
        let cx = 0;
        let cz = 0;
        for (const [x, z] of cells.values()) { cx += (x + 0.5) * CELL; cz += (z + 0.5) * CELL; }
        cx /= cells.size;
        cz /= cells.size;
        const here = onQuay(site.quay, [cx, cz]);
        const inland = (cx - (here.leg.a[0] + here.leg.dir[0] * here.t)) * here.leg.land[0] + (cz - (here.leg.a[1] + here.leg.dir[1] * here.t)) * here.leg.land[1];
        const along = (c) => onQuay(site.quay, [c.position.x, c.position.z]).s;
        const crane = rail.slice().sort((a, b) => Math.abs(along(a) - here.s) - Math.abs(along(b) - here.s))[0];
        const to = quayPoint(site.quay, along(crane), inland);
        const dx = Math.round((to.x - cx) / CELL);
        const dz = Math.round((to.z - cz) / CELL);
        const moved = new Map();
        for (const [x, z] of cells.values()) moved.set(`${x + dx},${z + dz}`, [x + dx, z + dz]);
        cells = moved;
      }
      if (ev.days && ev.radius) {
        down = site.cranes.filter(near);
        closedBerths = site.berths.filter((b) => down.some((c) => c.userData.home === b)
          || [0.1, 0.3, 0.5, 0.7, 0.9].some((f) => { const p = quayPoint(site.quay, b.from + f * b.length, 15); return cells.has(cellOf(p.x, p.z)); }));
      } else if (ev.days && (ev.crane_share ?? 1) < 1 && rail.length && site.quay) {
        const k = Math.max(1, Math.round(ev.crane_share * rail.length));
        down = rail.slice(0, k);
        closedBerths = site.berths.filter((b) => down.some((c) => c.userData.home === b));
        // The closed area: the apron of those berths, not the whole quay.
        cells = new Map();
        for (const b of closedBerths) {
          for (let a = b.from + 3; a < b.to - 3; a += CELL / 2) {
            for (let d = -2; d <= 55; d += CELL / 2) {
              const p = quayPoint(site.quay, a, d);
              const key2 = cellOf(p.x, p.z);
              cells.set(key2, key2.split(',').map(Number));
            }
          }
        }
      } else if (ev.days) {
        down = site.cranes.slice();
        closedBerths = site.berths.slice();
      } else {
        down = [];
        closedBerths = [];
      }
      const centre = new THREE.Vector3();
      for (const [x, z] of cells.values()) { centre.x += (x + 0.5) * CELL; centre.z += (z + 0.5) * CELL; }
      if (cells.size && ev.radius) centre.divideScalar(cells.size);
      else {
        // Spread over the quay: it is seen at the main berth (or the first berth closed).
        const b = closedBerths.includes(site.mainBerth) || !closedBerths.length ? site.mainBerth : closedBerths[0];
        const p = b && b.leg ? quayPoint(site.quay, b.mid, 10) : { x: (frame.minX + frame.maxX) / 2, z: frame.front + 10 };
        centre.set(p.x, 0, p.z);
      }
      centre.y = deck;
      const area = { ev, cells, CELL, deck, centre, down, closed: closedBerths, whole: !!ev.whole };
      areas.set(key, area);
      return area;
    };
    // Draw an event: its damage on the elements, the closed area faintly red on the deck and fenced
    // off, the cranes it stops marked, and its effect playing (`fresh`: striking now).
    showEvent = async (key, opts = {}) => {
      const mine = ++asked;
      const area = key ? await eventArea(key) : null;
      if (mine !== asked) return null;              // another event was picked meanwhile
      if (carpet) { scene.remove(carpet); carpet.dispose(); carpet = null; }
      effects.clear();
      for (const b of site.berths) b.closed = false;
      if (site.mainBerth) site.mainBerth.closed = false;
      for (const c of site.cranes) c.userData.closed = false;
      if (!area) { eventStates = null; paint(); banner.hidden = true; return null; }
      const { ev, cells, CELL, deck, centre } = area;
      eventStates = new Map();
      for (const d of ev.damaged) { eventStates.set(d.ref, d.state); eventStates.set(d.name, d.state); }
      paint();
      for (const b of area.closed) b.closed = true;
      for (const c of area.down) c.userData.closed = true;
      if (cells.size) {
        carpet = new THREE.InstancedMesh(cellGeo, closedMat, cells.size);
        const mat = new THREE.Matrix4();
        let i = 0;
        for (const [x, z] of cells.values()) {
          mat.makeScale(CELL, 0.05, CELL).setPosition((x + 0.5) * CELL, deck + 0.35, (z + 0.5) * CELL);
          carpet.setMatrixAt(i++, mat);
        }
        carpet.renderOrder = 2;
        scene.add(carpet);
      }
      effects.show(key, { ...area, cells: new Set(cells.keys()), fresh: opts.fresh !== false });
      if (LIVE) return area;                 // the live player keeps its own camera and log
      // A closed berth is not worked: the cranes and tractors stand still while it is shown.
      moving = !ev.days;
      const moveBox = hud.querySelector('.marine-hud-move');
      if (moveBox) moveBox.checked = moving;
      // The camera goes to the area hit, or back to the whole berth when the whole quay is closed.
      if (cells.size && !ev.whole) {
        const span = Math.sqrt(cells.size) * CELL;
        const back = Math.max(120, span * 1.6);
        const dir = homeCamera.clone().sub(homeTarget).normalize();
        controls.target.copy(centre);
        camera.position.copy(centre).addScaledVector(dir, back);
      } else {
        controls.target.copy(homeTarget);
        camera.position.copy(homeCamera);
      }
      controls.update();
      const d = (n) => (n >= 60 ? `${Math.round(n / 30.4)} months` : n >= 1 ? `${Math.round(n)} days` : `${Math.round(n * 24)} h`);
      const replace = ev.damaged.filter((x) => x.state === 'critical').length;
      const repair = ev.damaged.length - replace;
      banner.innerHTML = `<strong>${escapeHtml(ev.name)}</strong><br>` +
        (ev.days ? `${ev.whole ? 'The whole quay' : `${ev.closed_m.toLocaleString()} m of the quay`} closed ${d(ev.days)}` +
          (ev.days_known !== ev.days ? ` (${d(ev.days_known)} knowing early)` : '') : 'Nothing closed: trade falls away') +
        (ev.damaged.length ? `<br>${replace ? `${replace} to replace` : ''}${replace && repair ? ', ' : ''}${repair ? `${repair} to repair` : ''}` : '');
      banner.hidden = false;
    };
    view.addEventListener('mt-event', (ev) => showEvent(ev.detail));
    if (RISK && view.dataset.event) showEvent(view.dataset.event);
  }

  // The sensors plan: a pin on its host element for every planned sensor, coloured for the year
  // picked under the view (its assumed reading, or its maintenance check when a visit is due).
  if (PLAN && view.dataset.plan) {
    // Pins big enough to see along the whole quay; the structure greyed so they stand out.
    const size = Math.min(Math.max(bbox.getSize(new THREE.Vector3()).length() / 700, 1), 5);
    const pinGeo = new THREE.SphereGeometry(1.1 * size, 14, 10);
    const stemGeo = new THREE.CylinderGeometry(0.12 * size, 0.12 * size, 2.2 * size, 6);
    eventStates = new Map();
    paint();
    const pinMats = {};
    const pinMat = (state) => (pinMats[state] ||= new THREE.MeshStandardMaterial({
      color: new THREE.Color(STATE_COLOUR[state || 'neutral']()), emissive: new THREE.Color(STATE_COLOUR[state || 'neutral']()), emissiveIntensity: 0.35 }));
    const pins = new THREE.Group();
    scene.add(pins);
    // Where each element is: the top of its meshes.
    content.updateMatrixWorld(true);
    const tops = new Map();
    const b = new THREE.Box3();
    content.traverse((m) => {
      const e = m.isMesh && m.userData.element;
      if (!e) return;
      b.setFromObject(m);
      if (b.isEmpty()) return;
      for (const k of [e.ref, e.name]) {
        const had = tops.get(k);
        tops.set(k, had ? had.union(b) : b.clone());
      }
    });
    let asked = 0;
    const showPlan = async (year) => {
      const mine = ++asked;
      let data;
      try { data = await (await fetch(`${view.dataset.plan}?year=${encodeURIComponent(year)}`, { credentials: 'same-origin' })).json(); } catch (err) { return; }
      if (mine !== asked) return;
      pins.clear();
      // The sensors on each element, spread over its top in rows along its length (not stacked
      // into a pole), each standing on whatever is on top there: a pile's pins on the deck above it.
      const byBox = new Map();
      for (const s of data.sensors) {
        const box = tops.get(s.ref) || tops.get(s.host);
        if (!box) continue;
        if (!byBox.has(box)) byBox.set(box, []);
        byBox.get(box).push(s);
      }
      const down = new THREE.Raycaster();
      const from = new THREE.Vector3();
      const dir = new THREE.Vector3(0, -1, 0);
      const high = bbox.max.y + 50;
      const surface = (x, z, floor) => {
        from.set(x, high, z);
        down.set(from, dir);
        const hit = down.intersectObject(content, true).find((h) => h.object.isMesh && h.object.visible);
        return hit ? Math.max(hit.point.y, floor) : floor;
      };
      const gap = 2.6 * size;
      for (const [box, list] of byBox) {
        const c = box.getCenter(new THREE.Vector3());
        const sz = box.getSize(new THREE.Vector3());
        const alongX = sz.x >= sz.z;
        const len = Math.max(alongX ? sz.x : sz.z, gap);
        const cols = Math.max(1, Math.min(list.length, Math.floor(len / gap)));
        const rows = Math.ceil(list.length / cols);
        list.forEach((s, i) => {
          const col = i % cols;
          const row = Math.floor(i / cols);
          const u = (col - (Math.min(list.length - row * cols, cols) - 1) / 2) * Math.min(gap, len / cols);
          const v = (row - (rows - 1) / 2) * gap + (s.face === 'back' ? 0.8 : 0);
          const [x, z] = alongX ? [c.x + u, c.z + v] : [c.x + v, c.z + u];
          const pin = new THREE.Group();
          const head = new THREE.Mesh(pinGeo, pinMat(s.state));
          head.position.y = 2.4 * size;
          const stem = new THREE.Mesh(stemGeo, pinMat(s.state));
          stem.position.y = 1.1 * size;
          pin.add(head, stem);
          pin.position.set(x, surface(x, z, box.max.y), z);
          pin.userData.pick = () => ({
            kind: 'sensor', title: `${s.tag} · ${s.name}`, state: s.state,
            rows: [['On', s.host || '—'], ['Year of service', String(data.year)],
              ['Assumed reading', s.value == null ? 'no reading series' : `${Number(s.value).toLocaleString()} ${s.unit}`],
              ['Maintenance check', s.check_note]],
          });
          pins.add(pin);
        });
      }
      view.dataset.pins = String(pins.children.length);
    };
    view.addEventListener('mt-plan-year', (ev) => showPlan(ev.detail));
    showPlan(view.dataset.year || 4);
  }

  // The live port: the player takes over the clock, the ships, the cranes and the weather.
  let player = null;
  if (LIVE) {
    progress(twin.model ? 0.95 : 0.8, 'Loading the next two days at the berth', twin.model ? 0.03 : 0.1);
    const { startLive } = await import('./marinetwin-live.js');
    // The model's bollards, where the ships' lines are made fast: the top of each, in the scene.
    const bollards = [];
    content.updateMatrixWorld(true);
    const bb = new THREE.Box3();
    content.traverse((m) => {
      const e = m.isMesh && m.userData.element;
      if (!e || e.kind !== 'bollard') return;
      bb.setFromObject(m);
      if (!bb.isEmpty()) bollards.push(new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y - 0.2, (bb.min.z + bb.max.z) / 2));
    });
    player = await startLive({
      bollards,
      THREE, view, scene, camera, controls, renderer, twin, frame, site, rng, focus, radius, water, sky, sunLight, hemi,
      ship, tug, vehicle, box, REAL, BOX_COLOURS, berthShipType, shipPose, quayPoint, setFill, yardFill, berthSpot, atSea: seaChecker(site.quay, frame),
      flagCode, FLAG_NAMES, follow: startFollow, stopFollow, following: () => follow && follow.object,
      eventArea, eventRain: () => effects.rain(),
      setClock(ms) { clock = ms; setTime(); },
      setPower(on) { if (on !== power) { power = on; setTime(); } },
      setTide(fn) { tideSource = fn; },
      setMoving(on) { moving = on; },
      showEvent,
    });
  }

  // The lifecycle: the design life month by month, the parts wearing and being mended on the model.
  if (LIFE) {
    progress(twin.model ? 0.95 : 0.9, 'Running the design life', twin.model ? 0.03 : 0.08);
    const { startLife } = await import('./marinetwin-life.js');
    player = await startLife({
      THREE, view, scene, camera, controls, renderer, twin, frame, site, rng, focus, radius, water, sky, sunLight, hemi,
      ship, box, REAL, clickable, content, flagCode,
      setClock(ms) { clock = ms; setTime(); },
      setTide(fn) { tideSource = fn; },
      setMoving(on) { moving = on; },
    });
  }

  // The terminal at work.
  const timer = new THREE.Clock();
  let t = 0;
  const point = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const gearAt = new THREE.Vector3();
  let around = null;                     // the real surroundings, once the map has given them
  let seaT = 0;
  function animate() {
    const dt = Math.min(timer.getDelta(), 0.1);
    const seaHs = player ? player.hs : hs;
    water.material.uniforms.time.value += dt;
    water.material.uniforms.hs.value += (seaHs - water.material.uniforms.hs.value) * Math.min(1, dt);
    water.track(scene, camera, dt, player ? (player.speed ?? player.pace) : 1);
    // Every ship and tug rides the waves: heaving, rolling and pitching in her own time (in real
    // seconds, whatever the playback speed), more for a small boat, less when she is stopped.
    seaT += dt;
    const sea = water.material.uniforms.hs.value;
    for (const o of scene.children) {
      const f = o.userData.afloat;
      const body = o.userData.body;
      if (!f || !body || !o.visible) continue;
      const small = THREE.MathUtils.clamp(140 / f.loa, 0.5, 4);
      const k = (0.25 + Math.min(sea, 4)) * (f.speed > 0.3 ? 1 : 0.55);
      const p = f.phase;
      body.position.y = k * 0.22 * small * Math.sin(seaT * 0.9 + p);
      body.rotation.x = k * 0.01 * small * Math.sin(seaT * (0.55 + 0.4 / small) + p * 1.7);
      body.rotation.z = k * 0.0035 * small * Math.sin(seaT * 0.42 + p * 2.3);
    }
    if (player) player.tick(dt);
    if (moving) {
      const pace = player ? player.pace : 1;
      t += dt * pace;
      // A geared ship alongside works her own cranes: each jib swings from over its hatch to the
      // nearest hopper on the deck (or out over the quay) and back.
      for (const p of GEAR) {
        const sh = p.userData.ship;
        if (!sh.parent || !sh.visible) continue;
        sh.getWorldPosition(gearAt);
        const off = site.quay ? onQuay(site.quay, [gearAt.x, gearAt.z]).off : Math.abs(gearAt.z - frame.fenderFace);
        if (off > sh.userData.beam + 4) continue;
        let aim = -Math.PI / 2;
        if (site.hoppers && site.hoppers.length) {
          p.getWorldPosition(gearAt);
          const h = site.hoppers.reduce((a, b) => (a.position.distanceToSquared(gearAt) < b.position.distanceToSquared(gearAt) ? a : b));
          const local = sh.worldToLocal(h.position.clone()).sub(p.position);
          aim = Math.atan2(-local.z, local.x);
        }
        const k = 0.5 - 0.5 * Math.cos(t * 0.3 + p.userData.phase);
        p.rotation.y = -0.15 + (aim + 0.15) * k;
        if (p.userData.fall) p.userData.fall.visible = !!(site.hoppers && site.hoppers.length) && k > 0.93;
      }
      for (const m of site.movers) {
        if (m.curve) {
          if (player && m.apron && !player.working) continue;      // nothing to carry: the apron waits
          // At the other berths: only while a ship is worked, cars for a car carrier, tractors otherwise.
          const b = m.dressed ? m.berth : null;
          if (b && (!b.state || (m.needs === 'roro') !== (b.shipKind === 'roro'))) continue;
          if (m.berth && m.berth.closed) continue;                        // closed by an event: all stopped
          if (m.stop) {
            // A truck under a hopper stands while it is filled, the cement running from the gate.
            if (m.held > 0) {
              m.held -= dt * pace;
              m.stop.hopper.userData.chute.visible = m.held > 1;
              if (m.held > 0) { m.status = 'Being filled under the hopper'; continue; }
              m.stop.hopper.userData.chute.visible = false;
              m.status = m.stop.status;
            }
            const was = m.u ?? m.offset;
            const next = was + dt * pace * m.speed;
            const at = m.stop.u;
            if ((was < at && next >= at) || (next >= 1 && next - 1 >= at && at < was)) {
              m.u = at; m.held = m.stop.wait;
              continue;
            }
          }
          m.u = ((m.u ?? m.offset) + dt * pace * m.speed) % 1;
          const u = m.u;
          // A tractor runs full from the cranes to the stacks when the ship is discharging, and
          // full from the stacks to the cranes when it is loading.
          if (m.load) {
            const state = m.berth && m.berth.state;
            const yardward = u >= 0.4 && u < 0.75;
            m.load.visible = state === 'loading' ? !yardward : state === 'discharging' ? yardward : true;
          }
          m.curve.getPointAt(u, point);
          m.curve.getPointAt((u + 0.002) % 1, ahead);
          m.object.position.copy(point);
          m.object.lookAt(ahead.x, point.y, ahead.z);
          m.object.rotateY(-Math.PI / 2);
        } else if (m.trip) {
          // An errand: only while this berth's ship is being worked (cars for a car carrier,
          // tractors for any other), and parked otherwise.
          const b = m.berth;
          // (a road truck from the gate comes whether a ship is in or not)
          const busy = !(b && b.closed) && (m.gate || (b && b.state && (m.needs === 'roro') === (b.shipKind === 'roro')));
          const tr = m.trip;
          if (tr.mode === 'oneway') m.object.visible = false;
          if (!busy) {
            if (m.job) { m.rtg.cancel(m.job); m.job = null; }
            m.hold = false;
            if (b && b.closed) { m.status = 'Stopped where it was: the area is closed'; if (tr.mode === 'oneway') m.object.visible = false; continue; }
            m.status = tr.mode === 'oneway' ? 'Waiting for a car carrier' : 'Parked by its crane: no ship being worked';
            if (!m.parked && tr.mode !== 'oneway') {            // waiting by its crane for the next ship
              tr.curve.getPointAt(0, point); tr.curve.getPointAt(0.02, ahead);
              m.object.position.copy(point); m.object.lookAt(ahead.x, point.y, ahead.z); m.object.rotateY(-Math.PI / 2);
              if (m.load) m.load.visible = false;
              m.parked = true;
            }
            continue;
          }
          m.parked = false;
          const travel = tr.len / m.speed;
          const loading = !!b && b.state === 'loading';
          let u;
          let back = false;
          if (tr.mode === 'oneway') {
            // A car off the ship to the park while discharging, from the park onto it while loading.
            const T = travel + m.gap;
            m.s = ((m.s ?? m.offset * T) + dt * pace) % T;
            if (m.s >= travel) continue;
            u = m.s / travel;
            if (loading) { u = 1 - u; back = true; }
            m.status = loading ? 'Driving from the park onto the ship' : 'Driving off the ship to the park';
            m.object.visible = true;
          } else {
            // Waits at the quay crane (a road truck: at the gate), drives to the stack, waits under
            // the yard crane (held there until it has taken its box off or put one on), and back.
            const far = m.far ?? m.wait;
            const T = 2 * travel + m.wait + far;
            const was = m.s;
            m.s = ((m.s ?? m.offset * T) + (m.hold ? 0 : dt * pace)) % T;
            const p = m.s;
            if (m.gate && was !== undefined && p < was) m.deliver = Math.random() < 0.5;   // the next truck: in full or empty
            // Brings a box to the stack: a tractor while its ship is discharged, a truck with an export.
            const bring = m.gate ? m.deliver : !loading;
            if (p < m.wait) u = 0;                                            // under the crane, or at the gate
            else if (p < m.wait + travel) u = (p - m.wait) / travel;          // to the stack
            else if (p < m.wait + far + travel) u = 1;                        // under the yard crane
            else { u = 1 - (p - m.wait - far - travel) / travel; back = true; } // back
            const out = p >= m.wait && p < m.wait + far + travel;
            let full = bring ? out : !out;
            if (u === 1 && m.rtg) {
              if (!m.job) m.job = m.rtg.serve(m, bring ? 'off' : 'on');
              m.hold = !m.job.done;
              full = bring ? !m.job.taken : m.job.given;
              if (m.job.done && !m.job.left) { m.job.left = true; m.s = Math.max(m.s, m.wait + far + travel - 1.5); }
            } else if (m.job) {
              m.job = null;
              m.hold = false;
            }
            if (m.gate) {
              m.status = p < m.wait ? (m.deliver ? 'At the gate with an export box' : 'At the gate, come to collect an import box')
                : u === 1 ? (m.deliver ? 'Under the yard crane, its box being lifted off' : 'Under the yard crane, a box being put on')
                : !back ? (m.deliver ? 'Bringing an export box to the stack' : 'Driving to the stack to collect a box')
                : (full ? 'Leaving for the gate with its box' : 'Leaving for the gate, empty');
            } else {
              m.status = p < m.wait ? (loading ? 'Under the ship crane, its box being lifted aboard' : 'Under the ship crane, taking a box off the ship')
                : !back && u < 1 ? (loading ? 'Back to the stack for the next box' : 'Taking the box to the stack')
                : u === 1 ? (loading ? (m.hold ? 'In the lane, waiting for the yard crane to put a box on' : 'At the stack, a box put on')
                  : (m.hold ? 'In the lane, waiting for the yard crane to lift its box off' : 'At the stack, its box lifted off'))
                : (loading ? 'Taking a box to the ship' : 'Back to the ship crane, empty');
            }
            if (m.load) m.load.visible = full;
            if (u === 0 || u === 1) { tr.curve.getPointAt(u, point); m.object.position.copy(point); continue; }
          }
          tr.curve.getPointAt(u, point);
          tr.curve.getPointAt(Math.max(0, Math.min(1, u + (back ? -0.004 : 0.004))), ahead);
          m.object.position.copy(point);
          if (ahead.distanceToSquared(point) > 1e-4) {
            m.object.lookAt(ahead.x, point.y, ahead.z);
            m.object.rotateY(-Math.PI / 2);
          }
        }
      }
      // The yard cranes work the boxes the tractors and trucks bring and fetch; the stacks follow
      // the berth's ship a few boxes at a time where the cranes are not working.
      for (const r of site.yardCranes) if (!(r.berth || site.mainBerth || {}).closed) r.tick(dt * pace);
      for (const y of site.yards) if (y.mesh.userData.yard) y.mesh.userData.yard.tick(dt);
      for (const c of player ? [] : site.cranes) {     // the live player works the cranes itself
        const u = c.userData;
        // Only with a ship alongside its berth to work.
        const b = u.berth || site.mainBerth;
        if (!b || !b.state || u.closed || u.fallen) { if (u.load) u.load.visible = false; continue; }
        if (u.trolley && u.working) {
          const s = (Math.sin(t * 0.35 + c.position.x) + 1) / 2;
          u.trolley.position.z = -28 + 40 * s;
          u.spreader.position.y = -10 - 22 * Math.abs(Math.sin(t * 0.7 + c.position.x));
        }
        if (u.top && u.working) u.top.rotation.y = 0.9 * Math.sin(t * 0.18 + c.position.x);
        if (u.load) u.load.visible = !!u.working && Math.cos(t * 0.18 + c.position.x) > 0;
      }
      if (around) around.tick(dt * Math.min(pace, 30));
    }
    followShip(dt);
    controls.update();
    effects.tick(dt * ((view.twin && view.twin.slow) || 1));      // (slow: slow motion, for the browser tests' pictures)
    const shake = effects.shake();
    // The near plane moves out as the camera does, so the land and the sea a few metres below it
    // stay apart in the depth buffer when looking over a quay kilometres long.
    const near = Math.max(0.5, camera.position.distanceTo(controls.target) / 400);
    if (Math.abs(near - camera.near) > camera.near * 0.2) { camera.near = near; camera.updateProjectionMatrix(); }
    camera.position.add(shake);           // an earthquake or a blast shakes the view...
    renderer.render(scene, camera);
    camera.position.sub(shake);           // ...about where the person left it
  }
  renderer.setAnimationLoop(animate);
  if (voyage) await voyage.done('Ready');
  if (voyage) voyage.remove();
  // For scripts and the browser tests: the scene, its camera and what is on the quay.
  view.twin = { THREE, scene, camera, controls, site, frame, effects };
  view.dataset.ready = String(clickable.length);
  view.dataset.cranes = String(site.cranes.length);

  // The real surroundings, from the map at the site's location: after the twin is up, as they
  // come from the internet and the twin does not need them.
  if (twin.surroundings) {
    const D = site.yardDepth + 15;
    const keepLand = [];
    const keepSea = [];                    // the water in front of the quay, where the ships berth
    if (site.root) {
      // A pier: the land is kept from the shore line across its root on, and the sea all round it.
      const [sx, r, f] = [site.shoreX, site.root, frame.front];
      keepLand.push([[sx, f - 160], [sx + r * 700, f - 160], [sx + r * 700, f + 200], [sx, f + 200]]);
      keepSea.push([[sx - r * 3, f - 400], [frame.minX + frame.maxX - sx - r * 120, f - 400], [frame.minX + frame.maxX - sx - r * 120, f + frame.deckDepth + 300], [sx - r * 3, f + frame.deckDepth + 300]]);
    } else if (site.quay) {
      const legs = site.quay.legs;
      const P = (p, v, k) => [p[0] + v[0] * k, p[1] + v[1] * k];
      // (an open piled deck has water under it: the land is kept from behind the deck)
      const from = site.open ? site.back : -3;
      legs.forEach((l, i) => {
        keepLand.push([P(l.a, l.land, from), P(l.b, l.land, from), P(l.b, l.land, D + from + 3), P(l.a, l.land, D + from + 3)]);
        const [a, b] = [P(l.a, l.dir, -60), P(l.b, l.dir, 60)];
        keepSea.push([P(a, l.land, -3), P(b, l.land, -3), P(b, l.land, -400), P(a, l.land, -400)]);
        if (i + 1 < legs.length) keepLand.push([l.b, P(l.b, l.land, D), P(l.b, legs[i + 1].land, D)]);
      });
    } else {
      keepLand.push([[frame.minX - 300, frame.fenderFace - 3], [frame.maxX + 300, frame.fenderFace - 3],
        [frame.maxX + 300, frame.front + D], [frame.minX - 300, frame.front + D]]);
      keepSea.push([[frame.minX - 300, frame.fenderFace - 3], [frame.maxX + 300, frame.fenderFace - 3],
        [frame.maxX + 300, frame.fenderFace - 400], [frame.minX - 300, frame.fenderFace - 400]]);
    }
    const inside = (poly, x, z) => {
      let inn = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i];
        const [xj, zj] = poly[j];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inn = !inn;
      }
      return inn;
    };
    const grounds = [];
    scene.traverse((m) => { if (m.isMesh && m.userData.ground) grounds.push(m); });
    import('./marinetwin-surroundings.js')
      .then(({ addSurroundings }) => addSurroundings({
        THREE, scene, twin, toScene, toEn, top: frame.top, grounds, vehicle, view, keepLand, keepSea,
        keepOut: (x, z) => keepLand.some((poly) => inside(poly, x, z)),
        // The map's coast is lined up on the quay's face, or on the land's edge behind an open deck.
        // (for a pier, the shore line across its root, with the land on away from the pier)
        mainLeg: site.root ? { a: [site.shoreX, frame.front - 150], b: [site.shoreX, frame.front + 150], land: [site.root, 0], len: 300, reach: 600, fixed: frame.shoreGap > 0 } : site.quay ? (() => {
          const l = site.quay.legs.reduce((m, x) => (x.len > m.len ? x : m));
          const k = site.open ? site.back : 0;
          return { ...l, a: [l.a[0] + l.land[0] * k, l.a[1] + l.land[1] * k], b: [l.b[0] + l.land[0] * k, l.b[1] + l.land[1] * k] };
        })() : { a: [frame.minX, frame.fenderFace], b: [frame.maxX, frame.fenderFace] },
        centre: { x: (frame.minX + frame.maxX) / 2, z: frame.front + 100 },
      }))
      .then((got) => { around = got; view.dataset.surroundings = got && got.found ? 'yes' : 'no'; })
      .catch((err) => { console.warn('Surroundings', err); view.dataset.surroundings = 'no'; });
  }
}

if (view) {
  main().catch((err) => {
    console.error(err);
    if (voyage) voyage.remove();
    note('The 3D view could not start: ' + (err.message || err));
  });
}
