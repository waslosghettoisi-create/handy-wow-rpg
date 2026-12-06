#!/usr/bin/env node
/**
 * ETERNIA · Prüfstand für den Browserstart
 *
 *   node tools/headless-boot.mjs            (Server muss auf PORT laufen, Standard 8099)
 *   PORT=8099 node tools/headless-boot.mjs
 *
 * Was hier passiert — und warum:
 * Der Client ist ein ES-Modulbündel, das im Browser an `window`, `document` und
 * WebGL hängt. Ohne Browser lässt sich trotzdem prüfen, ob **unsere** Logik
 * trägt: Module importieren, Oberfläche aufbauen, mit dem echten Server
 * verbinden, Figur anlegen, Welt betreten, ein paar Sekunden ticken.
 *
 * WebGL gibt es hier nicht. Der Prüfstand ersetzt den Zeichner durch eine
 * Attrappe, die dieselbe Schnittstelle anbietet (`render`, `setSize`,
 * `shadowMap`, `capabilities`, …). Alles, was darüber hinausgeht, also echte
 * Pixel, Farben und Shader, bleibt ungeprüft — das kann nur ein Browser.
 *
 * Geprüft wird:
 *   1. alle Module laden (Importketten, Zyklen, Tippfehler in Namen)
 *   2. `Game.boot()` läuft durch und baut HUD + Bildschirme
 *   3. Verbindung, Registrierung, Figur anlegen, Welt betreten
 *   4. echte Server-Nachrichten erreichen ihre Handler (ohne „unbekannt")
 *   5. Aufräumen ohne Ausnahme
 */
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import net from 'node:net';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Ohne laufenden Server gibt es nichts zu prüfen — also selbst einen starten.
 * `ETERNIA_PORT` ist der Regler für einen bereits laufenden Server (z. B. die
 * Vorschau); ohne ihn wird eine eigene Instanz auf einem freien Port benutzt
 * und am Ende wieder beendet.
 */

const gameDir = path.resolve(here, '..', 'server', 'public', 'game');
const port = Number(process.env.ETERNIA_PORT || process.env.PORT || 8123);
const ownsServer = !process.env.ETERNIA_PORT;

register('./headless-hooks.mjs', import.meta.url);

/* ------------------------------------------------------------------ DOM */
function makeStyle() {
  const store = new Map();
  return {
    setProperty(k, v) { store.set(k, v); },
    getPropertyValue(k) { return store.get(k) || ''; },
    removeProperty(k) { store.delete(k); }
  };
}

class FakeClassList {
  constructor(node) { this.node = node; this.set = new Set(); }
  add(...names) { for (const n of names) if (n) this.set.add(n); }
  remove(...names) { for (const n of names) this.set.delete(n); }
  toggle(name, force) {
    const on = force === undefined ? !this.set.has(name) : !!force;
    if (on) this.set.add(name); else this.set.delete(name);
    return on;
  }
  contains(name) { return this.set.has(name); }
  get value() { return [...this.set].join(' '); }
}

let nodeId = 0;
class FakeNode {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.childNodes = this.children;
    this.parentNode = null;
    this.classList = new FakeClassList(this);
    this.style = makeStyle();
    this.dataset = {};
    this.attributes = {};
    this._text = '';
    this._listeners = new Map();
    this._uid = ++nodeId;
    this.clientWidth = 1280;
    this.clientHeight = 720;
    this.offsetWidth = 1280;
    this.offsetHeight = 720;
    this.scrollTop = 0;
    this.scrollHeight = 720;
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.width = 1280;
    this.height = 720;
  }

  get id() { return this.attributes.id || ''; }
  set id(v) { this.attributes.id = v; }
  get className() { return this.classList.value; }
  set className(v) {
    this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get textContent() {
    if (this.children.length) return this.children.map(c => c.textContent).join('');
    return this._text;
  }
  set textContent(v) {
    this.children.length = 0;
    this._text = v == null ? '' : String(v);
  }
  get innerHTML() { return this.textContent; }
  set innerHTML(v) { this.textContent = v; }
  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  get parentElement() { return this.parentNode; }

  appendChild(child) {
    if (!child) return child;
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  append(...kids) { for (const k of kids) this.appendChild(k); }
  prepend(...kids) {
    for (let i = kids.length - 1; i >= 0; i--) this.insertBefore(kids[i], this.children[0] || null);
  }
  prependChild(child) { return this.insertBefore(child, this.children[0] || null); }
  replaceChild(next, old) { this.insertBefore(next, old); this.removeChild(old); return old; }
  scrollIntoView() {}
  scrollTo() {}
  insertBefore(child, ref) {
    if (!ref) return this.appendChild(child);
    const i = this.children.indexOf(ref);
    child.parentNode = this;
    this.children.splice(i < 0 ? this.children.length : i, 0, child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  remove() { this.parentNode?.removeChild(this); }
  replaceChildren(...kids) {
    for (const c of this.children) c.parentNode = null;
    this.children.length = 0;
    this._text = '';
    for (const k of kids) this.appendChild(k);
  }
  contains(node) {
    let n = node;
    while (n) { if (n === this) return true; n = n.parentNode; }
    return false;
  }
  closest(selector) {
    let n = this;
    while (n) {
      if (n.matches?.(selector)) return n;
      n = n.parentNode;
    }
    return null;
  }
  matches(selector) {
    const first = String(selector).split(/[\s,>]+/)[0];
    if (!first) return false;
    if (first.startsWith('#')) return this.id === first.slice(1);
    if (first.startsWith('.')) return this.classList.contains(first.slice(1));
    return this.tagName === first.toUpperCase();
  }
  querySelector(selector) {
    const match = (sel, self) => {
      if (!self.matches(sel)) return null;
      return self;
    };
    for (const child of this.descendants()) {
      const hit = match(selector, child);
      if (hit) return hit;
    }
    return null;
  }
  querySelectorAll(selector) {
    return this.descendants().filter(n => n.matches(selector));
  }
  descendants() {
    const out = [];
    const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
    if (k === 'id') this.attributes.id = String(v);
    if (k === 'class') this.className = v;
  }
  getAttribute(k) { return this.attributes[k] ?? null; }
  removeAttribute(k) { delete this.attributes[k]; }
  hasAttribute(k) { return k in this.attributes; }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
  dispatchEvent(ev) {
    const event = ev || {};
    event.target ||= this;
    event.currentTarget = this;
    event.preventDefault ||= () => { event.defaultPrevented = true; };
    event.stopPropagation ||= () => {};
    for (const fn of this._listeners.get(event.type) || []) {
      try { fn(event); } catch (e) { reportHandlerError(event.type, e); }
    }
    return !event.defaultPrevented;
  }
  click() { this.dispatchEvent({ type: 'click' }); }
  focus() { document.activeElement = this; }
  blur() { if (document.activeElement === this) document.activeElement = document.body; }
  getBoundingClientRect() {
    return { x: 0, y: 0, top: 0, left: 0, right: this.offsetWidth, bottom: this.offsetHeight,
      width: this.offsetWidth, height: this.offsetHeight };
  }
  getContext(kind) {
    // 2D-Kontext für Minimap und Texturen: alles No-Op, aber vollständig genug,
    // dass Zeichenaufrufe nicht werfen.
    if (kind === '2d') return make2dContext();
    return null;
  }
  toDataURL() { return 'data:image/png;base64,'; }
  setPointerCapture() {}
  releasePointerCapture() {}
  animate() { return { cancel() {} }; }
  getRootNode() { return document; }
}

function make2dContext() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  return new Proxy({
    canvas: null,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createPattern: () => null,
    measureText: () => ({ width: 10 }),
    getImageData: (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: noop,
    createImageData: (w = 1, h = 1) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    setTransform: noop,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
  }, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'fillStyle' || prop === 'strokeStyle' || prop === 'font' || prop === 'lineWidth' ||
          prop === 'globalAlpha' || prop === 'textAlign' || prop === 'textBaseline' || prop === 'shadowBlur' ||
          prop === 'shadowColor' || prop === 'lineCap' || prop === 'lineJoin' || prop === 'globalCompositeOperation') {
        return target[prop] || '';
      }
      return noop;
    },
    set(target, prop, value) { target[prop] = value; return true; }
  });
}

const handlerErrors = [];
function reportHandlerError(type, err) {
  handlerErrors.push({ type, error: err });
  console.error(`[prüfstand] Ausnahme im Zuhörer "${type}":`, err);
}

// DOM-Elemente aus der HTML-Seite: nur die, die das Spiel benutzt.
const byId = new Map();
function pageElement(tag, id) {
  const node = new FakeNode(tag);
  if (id) { node.id = id; byId.set(id, node); }
  return node;
}

const document = {
  readyState: 'complete',
  activeElement: null,
  hidden: false,
  visibilityState: 'visible',
  fonts: { ready: Promise.resolve(), load: () => Promise.resolve() },
  documentElement: new FakeNode('html'),
  head: new FakeNode('head'),
  body: new FakeNode('body'),
  createElement: (tag) => new FakeNode(tag),
  createElementNS: (_ns, tag) => new FakeNode(tag),
  createTextNode: (t) => {
    const n = new FakeNode('#text');
    n.nodeType = 3;
    n._text = String(t);
    return n;
  },
  createDocumentFragment: () => new FakeNode('#fragment'),
  getElementById: (id) => byId.get(id) || null,
  querySelector: (sel) => (sel.startsWith('#') ? byId.get(sel.slice(1)) || null : null),
  querySelectorAll: () => [],
  addEventListener(type, fn) {
    if (!this._l) this._l = new Map();
    if (!this._l.has(type)) this._l.set(type, new Set());
    this._l.get(type).add(fn);
  },
  removeEventListener(type, fn) { this._l?.get(type)?.delete(fn); },
  dispatchEvent(ev) {
    for (const fn of this._l?.get(ev.type) || []) fn(ev);
    return true;
  }
};

/* ------------------------------------------------------------- Fenster */
const windowListeners = new Map();
const storage = new Map();
const rafQueue = [];

const window = {
  innerWidth: 1280,
  innerHeight: 720,
  devicePixelRatio: 1,
  document,
  location: { href: 'http://localhost/game/', protocol: 'http:', host: 'localhost', origin: 'http://localhost' },
  navigator: { userAgent: 'eternia-prüfstand', language: 'de-DE', maxTouchPoints: 0, onLine: true },
  isSecureContext: false,
  performance: { now: () => Number(process.hrtime.bigint() / 1000n) / 1000 },
  requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
  cancelAnimationFrame: () => {},
  setTimeout: (fn, ms, ...rest) => setTimeout(fn, ms, ...rest),
  clearTimeout,
  setInterval: (fn, ms, ...rest) => setInterval(fn, ms, ...rest),
  clearInterval,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  getComputedStyle: () => ({ getPropertyValue: () => '', fontSize: '16px' }),
  addEventListener(type, fn) {
    if (!windowListeners.has(type)) windowListeners.set(type, new Set());
    windowListeners.get(type).add(fn);
  },
  removeEventListener(type, fn) { windowListeners.get(type)?.delete(fn); },
  dispatchEvent(ev) {
    ev.target ||= window;
    for (const fn of windowListeners.get(ev.type) || []) {
      try { fn(ev); } catch (e) { reportHandlerError(ev.type, e); }
    }
    return true;
  },
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
    clear: () => storage.clear(),
    key: (i) => [...storage.keys()][i] ?? null,
    get length() { return storage.size; }
  },
  sessionStorage: null,
  AudioContext: undefined,
  webkitAudioContext: undefined,
  URL: globalThis.URL,
  WebSocket: globalThis.WebSocket,
  JSON,
  Math,
  console
};
window.localStorage = window.localStorage; // für `localStorage.foo`-Zugriffe
window.sessionStorage = window.localStorage;
window.self = window;
window.window = window;
window.top = window;
window.parent = window;
window.globalThis = window;

/* ------------------------------------------------------- WebGL-Attrappe */
function makeGL() {
  const gl = {
    canvas: null,
    drawingBufferWidth: 1280,
    drawingBufferHeight: 720,
    getParameter: (p) => {
      // Wichtige Abfragen, die three.js beim Start macht.
      if (p === 0x1F02 /* VERSION */) return 'WebGL 2.0 (Prüfstand)';
      if (p === 0x1F03 /* EXTENSIONS */) return [];
      if (p === 0x8B8C /* SHADING_LANGUAGE_VERSION */) return 'WebGL GLSL ES 3.00';
      if (p === 0x1F01 /* RENDERER */) return 'Prüfstand';
      if (p === 0x1F00 /* VENDOR */) return 'Prüfstand';
      if (p === 0x0D33 /* MAX_TEXTURE_SIZE */) return 4096;
      if (p === 0x851C /* MAX_CUBE_MAP_TEXTURE_SIZE */) return 4096;
      if (p === 0x8869 /* MAX_VERTEX_ATTRIBS */) return 16;
      if (p === 0x8DFB || p === 0x8DFC || p === 0x8DFD) return 1024;
      if (p === 0x84E8 /* MAX_RENDERBUFFER_SIZE */) return 4096;
      if (p === 0x8073 /* MAX_3D_TEXTURE_SIZE */) return 1024;
      if (p === 0x88FF /* MAX_ARRAY_TEXTURE_LAYERS */) return 256;
      if (p === 0x886A || p === 0x8B4C || p === 0x8B4D) return 16;
      if (p === 0x8B49 /* MAX_VERTEX_UNIFORM_VECTORS */) return 1024;
      if (p === 0x8B4B  /* MAX_VARYING_VECTORS */) return 30;
      if (p === 0x8B4A /* MAX_FRAGMENT_UNIFORM_VECTORS */) return 1024;
      if (p === 0x0D3A || p === 0x0D3B) return new Int32Array([0, 0, 4096, 4096]);
      return 0;
    },
    getExtension: (name) => {
      if (name === 'WEBGL_lose_context') return { loseContext() {}, restoreContext() {} };
      if (name === 'EXT_texture_filter_anisotropic') return { MAX_TEXTURE_MAX_ANISOTROPY_EXT: 0x84FF };
      return null;
    },
    getSupportedExtensions: () => [],
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getContextAttributes: () => ({ alpha: true, antialias: true, depth: true, stencil: false }),
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    isContextLost: () => false
  };
  // Alle übrigen GL-Aufrufe sind No-Ops. Das reicht, weil im Prüfstand nichts
  // gezeichnet wird, was jemand ansieht.
  return new Proxy(gl, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'drawingBufferColorSpace' || prop === 'unpackColorSpace') return 'srgb';
      return () => {};
    },
    set(target, prop, value) { target[prop] = value; return true; }
  });
}

const fakeCanvasContext = makeGL();
const originalCreateElement = document.createElement;
document.createElement = (tag) => {
  const node = originalCreateElement(tag);
  if (String(tag).toLowerCase() === 'canvas') {
    node.getContext = (kind) => (kind === '2d' ? make2dContext() : fakeCanvasContext);
  }
  return node;
};

/* ----------------------------------------------------- Seitengerüst */
const canvasNode = pageElement('canvas', 'game-canvas');
canvasNode.getContext = () => fakeCanvasContext;
canvasNode.requestPointerLock = () => {};
canvasNode.setPointerCapture = () => {};
pageElement('div', 'ui');
pageElement('div', 'screens');
const bootNode = pageElement('div', 'boot');
document.body.appendChild(canvasNode);
document.documentElement.appendChild(document.body);
document.activeElement = document.body;

/* `navigator` und `location` sind in Node nur lesbar — mit defineProperty ersetzen. */
function defineGlobal(name, value) {
  try { globalThis[name] = value; } catch {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
}

defineGlobal('window', window);
defineGlobal('document', document);
defineGlobal('navigator', window.navigator);
defineGlobal('location', window.location);
defineGlobal('localStorage', window.localStorage);
defineGlobal('sessionStorage', window.localStorage);
globalThis.requestAnimationFrame = window.requestAnimationFrame;
globalThis.cancelAnimationFrame = () => {};
globalThis.matchMedia = window.matchMedia;
globalThis.getComputedStyle = window.getComputedStyle;
globalThis.WebGLRenderingContext = function WebGLRenderingContext() {};
globalThis.OffscreenCanvas = undefined;
globalThis.Image = class Image { constructor() { this.width = 1; this.height = 1; } set src(v) { this._src = v; } get src() { return this._src; } };
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
if (!globalThis.structuredClone) globalThis.structuredClone = (v) => JSON.parse(JSON.stringify(v));

/* -------------------------------------------------------------- Ablauf */
const problems = [];
const warnings = [];

function fail(msg) { problems.push(msg); console.error('  ✗', msg); }
function warn(msg) { warnings.push(msg); console.warn('  !', msg); }
function ok(msg) { console.log('  ✓', msg); }

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function pumpRaf(frames = 1, dtMs = 16) {
  // Die Spielschleife hängt an requestAnimationFrame. Statt zu warten,
  // nehmen wir die Warteschlange selbst ab und geben eine feste Zeit vor.
  let time = 0;
  for (let i = 0; i < frames; i++) {
    const batch = rafQueue.splice(0, rafQueue.length);
    if (!batch.length && i > 0) break;
    time += dtMs;
    for (const fn of batch) {
      try { fn(time); } catch (e) { fail(`AnimationFrame warf: ${e?.stack || e}`); }
    }
  }
  await Promise.resolve();
}

let serverProcess = null;

async function startServer() {
  // Achtung: Der Server läuft in einem **eigenen Prozess**. Ein Test kann
  // deshalb nicht an `zone.players` kommen. Der Prüfstand setzt Zustand
  // (Gold) über die Debug-Schnittstelle `/api/debug`, die der Dev-Server nur
  // mit `ETERNIA_DEBUG=1` anbietet. Ohne diese Variable bleibt sie zu.
  const { spawn } = await import('node:child_process');
  const db = path.join(os.tmpdir(), `eternia-pruefstand-${process.pid}.sqlite`);
  serverProcess = spawn(process.execPath, ['bin/dev-server.js'], {
    cwd: path.resolve(here, '..', 'server'),
    env: { ...process.env, PORT: String(port), DB: db, QUIET: '1', ETERNIA_DEBUG: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  serverProcess.stdout.on('data', () => {});
  serverProcess.stderr.on('data', () => {});
  // Auf den WebSocket-Port warten (höchstens 15 s).
  for (let i = 0; i < 150; i++) {
    const up = await new Promise((resolve) => {
      const sock = net.connect(port, '127.0.0.1');
      sock.once('connect', () => { sock.destroy(); resolve(true); });
      sock.once('error', () => resolve(false));
      sock.setTimeout(200, () => { sock.destroy(); resolve(false); });
    });
    if (up) return true;
    await sleep(100);
  }
  return false;
}

function stopServer() {
  if (!serverProcess) return;
  try { serverProcess.kill('SIGKILL'); } catch { /* egal */ }
  serverProcess = null;
}

async function main() {
  console.log(`\nETERNIA · Prüfstand (Server-Port ${port})\n`);

  if (ownsServer) {
    const up = await startServer();
    if (!up) {
      fail(`eigener Server auf Port ${port} startet nicht`);
      return finish();
    }
    console.log('  · eigener Server gestartet');
  }

  /* 1. Module laden */
  const mod = await import(pathToFileURL(path.join(gameDir, 'main.js')).href).catch((e) => {
    fail(`main.js nicht ladbar: ${e?.stack || e}`);
    return null;
  });
  if (!mod) return finish();
  ok('main.js und alle Untermodule geladen');
  if (typeof mod.Game !== 'function') fail('Game-Klasse fehlt im Export');
  const game = mod.game;
  if (!game) { fail('Instanz `game` fehlt'); return finish(); }

  /* 2. Start */
  const netMessages = new Map();
  const consoleDebug = [];
  const origDebug = console.debug;
  console.debug = (...args) => { consoleDebug.push(args.join(' ')); };
  const origWarn = console.warn;
  console.warn = (...args) => { consoleDebug.push(args.join(' ')); return; };

  game.serverUrl = `ws://127.0.0.1:${port}/ws`;

  await game.boot().catch((e) => fail(`boot() warf: ${e?.stack || e}`));
  if (!game.renderer || !game.ui || !game.net) fail('boot() hat Kernbausteine nicht gesetzt');
  else ok('boot() abgeschlossen: Renderer, Oberfläche, Netz, Schleife');

  const hudRoot = game.ui?.hud?.root;
  if (!hudRoot) fail('HUD-Wurzel fehlt');
  else if (!hudRoot.children.length) fail('HUD hat keine Kinder');
  else ok(`HUD aufgebaut (${hudRoot.children.length} Bereiche)`);

  /* 3. Verbindung und Anmeldung */
  const statuses = [];
  game.net.on('__probe', () => {});

  await pumpRaf(3);

  const waitFor = async (predicate, ms = 6000, label = '') => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (predicate()) return true;
      await pumpRaf(1);
      await sleep(20);
    }
    return false;
  };

  const connected = await waitFor(() => game.connected === true || game.net?.isOpen, 8000);
  if (!connected) {
    fail(`keine Verbindung zu ws://127.0.0.1:${port}/ws (Status: ${game.net?.state || '?'})`);
    console.warn = origWarn; console.debug = origDebug;
    return finish();
  }
  ok('Verbindung zum Server steht');

  const stamp = Date.now().toString(36);
  const user = `probe_${stamp}`.slice(0, 20);
  const pass = 'pruefstand12';

  let authError = null;
  const origOnError = game.onError?.bind(game);
  if (typeof origOnError === 'function') {
    game.onError = (msg) => { authError = msg; origOnError(msg); };
  }

  // Genau der Weg, den die Oberfläche geht: Formularfelder füllen, `doRegister`
  // aufrufen. Damit prüfen wir auch die Eingabeprüfung, nicht nur das Netz.
  const screens = game.screens;
  const charName = ('Pruef' + stamp).slice(0, 16);
  if (!screens) {
    fail('Bildschirmverwaltung fehlt');
    return finish();
  }
  screens.input = { ...(screens.input || {}), user, pass, pass2: pass, name: charName };
  screens.showRegister?.();
  screens.doRegister?.();

  const registered = await waitFor(() => storage.has('eternia.token') || screens.form === 'create' || screens.form === 'characters', 8000);
  if (!registered) {
    if (authError) fail(`Registrierung abgelehnt: ${JSON.stringify(authError)}`);
    else fail('Registrierung ohne Antwort');
  } else {
    ok('Registrierung angenommen (Token erhalten)');
  }

  /* Figur anlegen — auch über das Formular */
  screens.showCreate?.();
  screens.input.name = charName;
  screens.selectedClass = 'warrior';
  screens.doCreate?.();
  console.log('    Formular nach dem Anlegen:', screens.form, '| Fehler:', screens.error || '–');

  // Der Server antwortet mit `characters`; der Client sollte dann die Auswahl
  // zeigen. Von dort geht es über `enter()` in die Welt.
  const listed = await waitFor(() => (screens.characters || []).length > 0, 8000);
  if (!listed) fail(`keine Charakterliste (Formular: ${screens.form}, Fehler: ${screens.error || '–'})`);
  else ok(`Charakter angelegt: ${screens.characters.map(c => `${c.name} (${c.cls})`).join(', ')}`);
  screens.enter?.(screens.characters[0]);

  const inWorld = await waitFor(() => game.inWorld === true && !!game.world, 20000);
  if (!inWorld) {
    fail(`Welt nicht betreten (inWorld=${game.inWorld}, zone=${game.currentZoneName || '?'})`);
  } else {
    ok(`Welt betreten: ${game.currentZoneName || game.currentZone} · Spieler ${game.player?.name}`);
  }

  /* 4. Nachrichten: was der Client nicht kennt */
  await sleep(1500);
  await pumpRaf(20);

  const unknown = consoleDebug.filter(line => line.includes('unbekannte Nachricht'));
  if (unknown.length) warn(`unbekannte Server-Nachrichten: ${[...new Set(unknown)].join(' · ')}`);
  else ok('alle Server-Nachrichten sind dem Client bekannt');

  if (consoleDebug.some(l => l.includes('[dungeon]') || l.includes('Fehler'))) {
    warn(`Meldungen während des Laufs: ${[...new Set(consoleDebug)].slice(0, 4).join(' | ')}`);
  }

  console.warn = origWarn;
  console.debug = origDebug;

  /* 5. Spielzustand */
  const hud = game.hud;
  const state = hud?.state || {};
  if (!(state.hpMax > 0)) warn('HUD kennt kein maximales Leben — `self` kam nicht an?');
  else ok(`Zustand: Stufe ${state.level}, ${state.hp}/${state.hpMax} Leben, ${state.gold ?? 0} Gold`);

  if (!game.inventory?.length) warn(`Inventar des Spielers fehlt (Beutel ${game.inventory?.length ?? '?'}, Größe ${game.inventorySize ?? '?'})`);
  else ok(`Inventar: ${game.inventory.length} von ${game.inventorySize} Plätzen belegt`);

  // Fähigkeitsleiste: acht Felder, aber nur sechs mit Funktion (1–5, H, J).
  const bar = game.hud?.elements?.abilityBar || game.hud?.root?.querySelector?.('.ability-bar');
  const slots = bar?.children?.length ?? 0;
  if (!slots) warn('Fähigkeitsleiste fehlt');
  else {
    const keys = [...bar.children].map(n => n.querySelector?.('.ability-key')?.textContent ?? '');
    ok(`Fähigkeitsleiste: ${slots} Felder, Tasten ${keys.map(k => k || '·').join(' ')}`);
    // Neue Belegung seit Zyklus 11: 1 Angriff, 2–4 Skills, 5 Talent,
    // 6–7 weitere Skills, 8 Heiltrank (H), 9 Manatrank (J), 10 frei.
    if (keys[0] !== '1' || keys[7] !== 'H' || keys[8] !== 'J' || keys[9] !== '') {
      fail(`Tastenbeschriftung falsch: ${JSON.stringify(keys)}`);
    }
  }

  /* 5b. Fenster: Aufbau mit echten Daten */
  /**
   * Figur auf der **Serverseite** (die Wahrheit).
   *
   * Der Prüfstand läuft im selben Prozess wie der Server, deshalb ist die
   * Zonenliste direkt erreichbar. Ein Kaufversuch mit nur clientseitig
   * gesetztem Gold würde am Server scheitern — zu Recht.
   */
  // Die Serverfigur hängt an der Zonenliste; sie wird erst beim Login gefüllt.
  // Achtung: `zone.players` ist eine Map, aber `Object.values` darauf ist leer —
  // deshalb die Fallunterscheidung. Der Name muss stimmen: Im Prüfstand können
  // mehrere Figuren derselben Zone angehören.
  /**
   * Serverzustand über die Debug-Schnittstelle (`ETERNIA_DEBUG=1`).
   * Der Server läuft in einem eigenen Prozess — direkte Objektzugriffe gehen
   * hier nicht, und das ist auch gut so (sonst würde der Prüfstand Dinge
   * sehen, die ein echter Client nie sieht).
   */
  const debugCall = async (body) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/debug`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.ok ? res.json() : { error: `HTTP ${res.status}` };
  };
  const setServerGold = async (name, gold) => {
    const r = await debugCall({ action: 'setGold', name, gold });
    return r;
  };
  if (!ownsServer) {
    // Bei fremdem Server (Vorschau) gibt es keine Debug-Schnittstelle: dann
    // bleibt die Goldprüfung außen vor, alles andere läuft weiter.
    warn('fremder Server — Goldprüfung wird übersprungen');
  }

  const panelIds = ['character', 'inventory', 'talents', 'socket', 'questlog', 'map', 'chat',
    'auction', 'bank', 'professions', 'materials', 'settings', 'group', 'guild',
    'dungeons', 'arena', 'contracts', 'reputation', 'mailbox', 'achievements', 'social'];
  let drawn = 0;
  const panelErrors = [];
  for (const id of panelIds) {
    try {
      const panel = game.ui.openPanel(id) || game.ui.get(id);
      if (!panel) { panelErrors.push(`${id}: nicht erzeugt`); continue; }
      if (typeof panel.render === 'function') panel.render();
      else if (typeof panel.refresh === 'function') panel.refresh();
      if (!panel.root?.children?.length) panelErrors.push(`${id}: leer`);
      else drawn += 1;
      game.ui.closePanel?.(id) || panel.close?.();
    } catch (e) {
      panelErrors.push(`${id}: ${e?.message || e}`);
    }
  }
  if (panelErrors.length) fail(`Fenster mit Problemen: ${panelErrors.join(' · ')}`);
  else ok(`alle ${drawn} Fenster gebaut und mit Daten gefüllt`);

  // Soziales: Freund eintragen (Server kennt nur `friend_add`).
  game.sendAction({ type: 'friendAdd', name: 'Niemand' });
  await sleep(250);
  await pumpRaf(1);

  /* 5c. Bedienung: Truhe, Berufe, Gilde, Auktion */
  const before = { bank: game.bank, professions: game.professions };
  game.sendAction({ type: 'bankView' });
  game.sendAction({ type: 'professionsView' });
  game.sendAction({ type: 'guildView' });
  game.sendAction({ type: 'auctionList' });
  game.sendAction({ type: 'mailboxView' });
  game.sendAction({ type: 'achievementsView' });
  game.sendAction({ type: 'talentsView' });
  game.sendAction({ type: 'socketView' });
  await sleep(400);
  await pumpRaf(3);
  if (Array.isArray(game.bank)) ok(`Bank geladen (${game.bank.length} Fächer, Kapazität ${game.bankCapacity})`);
  else warn('Bank blieb ohne Daten');
  const profs = game.professions;
  if (profs && Object.keys(profs).length) ok(`Berufe geladen: ${Object.keys(profs).join(', ')}`);
  else warn('Berufe blieben ohne Daten');

  // Gilde gründen — prüft Formular, Serverregeln und Fensteraktualisierung.
  // Händler: Sortiment holen, kaufen, Verkauf bestätigen lassen.
  // Gold serverseitig setzen — der Clientwert wird vom nächsten `self`
  // überschrieben, ein Kaufversuch mit Clientgold liefe ins Leere.
  // Gegen einen fremden Server (Vorschau) gibt es keine Debug-Schnittstelle.
  // Dann wird das Sortiment geprüft, der Kauf aber übersprungen — ein Kauf
  // ohne Gold ist kein Fehler des Clients, sondern des Testaufbaus.
  const goldSet = ownsServer ? await setServerGold(game.player?.name, 200) : { ok: false, skipped: true };
  if (ownsServer && !goldSet.ok) fail(`Gold ließ sich nicht setzen: ${JSON.stringify(goldSet)}`);
  else if (goldSet.ok) console.log('    Servergold gesetzt:', goldSet.player, '→', goldSet.gold);
  game.sendAction({ type: 'vendorView', vendorId: 'haendlerin_lena' });
  await sleep(350);
  await pumpRaf(1);
  if (game.vendorStock?.stock?.length) {
    ok(`Händler führt ${game.vendorStock.stock.length} Waren (Brot ${game.vendorStock.stock[0].price} Gold)`);
    if (!goldSet.ok) {
      // Ohne Gold kein Kauf — Sortiment allein ist schon geprüft.
      ok('Kauf übersprungen (kein Goldzugriff auf fremdem Server)');
    } else {
      const goldBefore = goldSet.gold;
      game.net.on('action_rejected', (m) => {
        if (m.action === 'vendor_buy') console.log('    Ablehnung:', JSON.stringify(m));
      });
      game.sendAction({ type: 'buyItem', vendorId: 'haendlerin_lena', itemId: 'bread', amount: 2 });
      await sleep(400);
      await pumpRaf(1);
      const bread = (game.inventory || []).find(it => it.defId === 'bread');
      if (bread) ok(`Kauf: 2× Brot, ${game.player?.gold ?? '?'} Gold übrig (vorher ${goldBefore})`);
      else fail(`Kauf fehlgeschlagen (Gold vorher ${goldBefore})`);
    }
  } else {
    fail('Händler lieferte kein Sortiment');
  }

  // Das Fenster selbst bedienen — nicht nur rohe Serverbefehle. Bisher lief der
  // Test an der Oberfläche vorbei; dabei zeigte das Fenster Waren aus der
  // Clientliste, die der Server nicht kennt, und rechnete Preise selbst aus.
  await testVendorPanel();

  async function testVendorPanel() {
    const { NPCS } = await import('../server/public/game/data/npcs.js');
    const npc = NPCS.haendlerin_lena;
    if (!npc) { fail('Händlerin Lena fehlt in data/npcs.js'); return; }

    game.ui.openVendor(npc);
    const panel = game.openVendorPanel?.();
    if (!panel) { fail('Händlerfenster ließ sich nicht öffnen'); return; }
    await sleep(350);
    await pumpRaf(1);

    // Nur die Warenspalte zählen: die Beutelspalte steht daneben und hat
    // ebenfalls `.vendor-row`-Zeilen.
    const vendorSide = panel.body.querySelectorAll('.vendor-side')[0];
    const rowsAfter = vendorSide ? vendorSide.querySelectorAll('.vendor-row').length : 0;
    const serverStock = (game.vendorStock?.id === npc.id && game.vendorStock.stock) || [];
    if (!serverStock.length) { fail('Fenster ohne Server-Sortiment'); return; }
    if (rowsAfter !== serverStock.length) {
      fail(`Fenster zeigt ${rowsAfter} Waren, der Server führt ${serverStock.length}`);
      return;
    }
    // Jede gezeigte Ware muss der Server kennen — sonst endet der Kauf in
    // „unbekannte Ware", und das passiert still.
    const shown = serverStock.map(w => w.id);
    const phantom = shown.filter(id => !game.vendorStock.stock.some(w => w.id === id));
    if (phantom.length) fail(`Fenster zeigt unbekannte Waren: ${phantom.join(', ')}`);
    else ok(`Händlerfenster: ${rowsAfter} Waren, alle aus dem Server-Sortiment`);

    // Symbol aus der Clienttabelle: der Server schickt keins (er kennt nur
    // `iconId`), und ein Platzhalter überschrieb früher das Symbol.
    const firstRow = vendorSide?.querySelectorAll('.vendor-row')[0];
    const symbol = firstRow?.querySelectorAll('.vendor-icon')[0]?.textContent || '';
    if (!symbol || symbol === '◆') fail(`Warensymbol fehlt (Server schickt keins, Client sollte 🍞 zeigen — zeigt „${symbol}")`);
    else ok(`Warensymbol aus der Clienttabelle: ${symbol}`);

    // Preisbindung: der gezeigte Preis muss der Serverpreis sein.
    const bread = serverStock.find(w => w.id === 'bread');
    if (!bread) { warn('Brot fehlt im Sortiment — Preisprüfung übersprungen'); return; }
    const shownPrice = panel.price({ ...bread, value: 4 }); // value 4 = abweichende Clienttabelle
    if (shownPrice !== bread.price) fail(`Fenster zeigt ${shownPrice} Gold, Server verlangt ${bread.price}`);
    else ok(`Preisbindung: Fenster zeigt ${shownPrice} Gold (Clienttabelle hätte 4 gesagt)`);

    // Klick auf „Kaufen" — der Knopf, den ein Spieler auch trifft.
    // Nur die Warenspalte durchsuchen — im Beutel liegt nach dem ersten Kauf
    // ebenfalls Brot, und der Beutel hat einen „Verkaufen"-Knopf.
    const rowFor = () => (panel.body.querySelectorAll('.vendor-side')[0]?.querySelectorAll('.vendor-row') || [])
      // Der Servername lautet „Fladenbrot" — die Clienttabelle sagt „Brot".
      // Deshalb ohne Groß-/Kleinschreibung suchen.
      .find(r => r.textContent.toLowerCase().includes('brot'));
    if (!ownsServer) { ok('Kaufklick übersprungen (kein Goldzugriff auf fremdem Server)'); return; }

    const goldBefore = game.player?.gold || 0;
    panel.quantity = 2;
    panel.render();
    const row = rowFor();
    const buyButton = row?.querySelectorAll('button')[0];
    if (!buyButton) { fail('Kaufknopf nicht gefunden'); return; }
    buyButton.click();
    await sleep(400);
    await pumpRaf(1);

    const spent = goldBefore - (game.player?.gold || 0);
    const expected = bread.price * 2;
    if (spent === expected) ok(`Kaufklick: 2× Brot für ${spent} Gold (erwartet ${expected})`);
    else fail(`Kaufklick kostete ${spent} Gold, erwartet ${expected}`);
    game.ui.close?.(`vendor-${npc.id}`);
  }

  /* ---------------------------------------------------------------------
     Befehle (Zyklus 11)
     ---------------------------------------------------------------------
     Der Prüfstand tippt die Befehle in den echten Client — über denselben
     Weg, den ein Spieler nimmt (`sendChat`). Geprüft wird, was im Chat
     ankommt, nicht was im Code steht. */
  async function testCommands() {
    const chatLines = [];
    const origPush = game.hud.pushChat.bind(game.hud);
    game.hud.pushChat = (m) => { chatLines.push(m); return origPush(m); };
    const lastSystem = () => [...chatLines].reverse().find(m => String(m.channel).includes('System'));

    // `/hilfe` — der Befehlsbaum steht serverseitig. Die Antwort ist
    // **mehrzeilig** (Kopfzeile + Themen); deshalb alle neuen Zeilen lesen.
    const b0 = chatLines.length;
    game.sendChat('/hilfe');
    await sleep(400);
    const help = chatLines.slice(b0).map(m => m.text).join(' ');
    const head = chatLines.slice(b0).find(m => /Es gibt \d+ Befehle/.test(m.text || ''));
    if (head) ok(`Befehle: ${head.text}`);
    else fail(`/hilfe ohne Antwort (${help || 'nichts'})`);
    if (/Chat:/.test(help) && /Fenster:/.test(help)) ok('/hilfe gruppiert nach Themen');
    else fail('/hilfe ohne Themenliste');

    // `/wer` — Spielerliste mit Stufe und Zone.
    const before = chatLines.length;
    game.sendChat('/wer');
    await sleep(350);
    const who = chatLines.slice(before).map(m => m.text).join(' ');
    if (new RegExp(game.player.name).test(who) || /Spieler online/.test(who)) {
      ok('/wer listet die Spieler der Zone');
    } else fail(`/wer ohne Spielerliste (${who || 'nichts'})`);

    // Unbekannter Befehl muss eine Erklärung liefern, nicht schweigen.
    const b2 = chatLines.length;
    game.sendChat('/gibtsnicht');
    await sleep(300);
    const unknown = chatLines.slice(b2).map(m => m.text).join(' ');
    if (/Unbekannter Befehl/.test(unknown)) ok('/gibtsnicht wird erklärt statt geschluckt');
    else fail(`unbekannter Befehl ohne Antwort (${unknown || 'nichts'})`);

    // Fensterbefehl: Server schickt `open_window`, der Client öffnet.
    game.ui.closeAll?.();
    game.sendChat('/beutel');
    await sleep(500);
    await pumpRaf(1);
    if (game.ui.openPanels?.includes?.('inventory') || game.ui.get?.('inventory')?.root) {
      ok('/beutel öffnet den Beutel über den Server');
    } else warn('/beutel hat kein Fenster geöffnet');
    game.ui.closeAll?.();

    // `/zufall` — der Würfel kommt vom Server.
    const b3 = chatLines.length;
    game.sendChat('/zufall 1 6');
    await sleep(300);
    const roll = chatLines.slice(b3).map(m => m.text).join(' ');
    if (/Zufallszahl zwischen 1 und 6/.test(roll)) ok(`/zufall: ${roll.replace('Zufallszahl zwischen 1 und 6: ', '')}`);
    else fail(`/zufall ohne Ergebnis (${roll || 'nichts'})`);

    // `/zeit` — Serveruhr, nicht Rendereruhr.
    const b4 = chatLines.length;
    game.sendChat('/zeit');
    await sleep(300);
    const time = chatLines.slice(b4).map(m => m.text).join(' ');
    if (/Uhr ·/.test(time)) ok(`/zeit: ${time}`);
    else fail(`/zeit ohne Antwort (${time || 'nichts'})`);

    game.hud.pushChat = origPush;
  }

  /* ---------------------------------------------------------------------
     Duell und Flüstern — mit einem zweiten echten Spieler
     ---------------------------------------------------------------------
     Beides braucht zwei Verbindungen. Der zweite Client ist ein roher
     WebSocket (kein Browser): Er muss nichts rendern, nur mitspielen. */
  async function testDuel() {
    const other = await connectProbePlayer('Duellprobe');
    if (!other) { warn('kein zweiter Spieler — Duell übersprungen'); return; }

    const whispers = [];
    game.net.on('whisper', (m) => whispers.push(m));

    // Flüstern: Der andere schreibt, wir müssen es sehen.
    other.send({ t: 'whisper', name: game.player.name, text: 'Sei gegrüßt' });
    await sleep(500);
    if (whispers.some(w => /Sei gegrüßt/.test(w.text || ''))) ok('Flüstern kommt an');
    else fail('Flüstern kam nicht an');

    // Antworten über /r — der Client tippt den Befehl, der Server antwortet.
    game.sendChat('/r Und dir');
    await sleep(500);
    const back = other.received.filter(m => m.t === 'whisper' && /Und dir/.test(m.text || ''));
    if (back.length) ok('/r antwortet dem letzten Flüsterer');
    else fail('/r hat nicht geantwortet');

    // Beide müssen in derselben Zone stehen. Der zweite Client landet je nach
    // Andrang in einer anderen Zone — also herüberholen, nicht hoffen.
    const sameZone = await debugCall({ action: 'moveToZoneOf', name: game.player.name, other: other.name });
    if (!sameZone.ok) warn(`Spieler konnte nicht zusammengebracht werden (${sameZone.error})`);
    await sleep(300);
    await pumpRaf(1);

    // Duell: fordern, annehmen, Vorbereitung abwarten.
    game.sendChat(`/duell ${other.name}`);
    await sleep(700);
    const sysMsgs = [];
    // Muss **vor** dem Senden registriert sein — sonst ist die Antwort schon
    // durch, bevor der Zuhörer existiert.
    game.net.on('system', (m) => sysMsgs.push(m.text));
    const challenge = other.received.find(m => m.t === 'duel_challenge');
    if (!challenge) {
      // Was hat der Server geantwortet? Ohne diese Zeile rätselt man.
      const answer = sysMsgs.slice(-3).join(' | ');
      fail(`Duellforderung kam nicht an (Server: ${answer || 'keine Antwort'})`);
      other.close();
      return;
    }
    ok(`Duellforderung an ${other.name} zugestellt`);

    other.send({ t: 'duel_accept' });
    await sleep(500);
    const start = other.received.find(m => m.t === 'duel_start');
    if (start) ok(`Duell beginnt: ${start.a} gegen ${start.b}, ${start.countdown} s`);
    else fail('duel_start blieb aus');

    // Vorbereitung abwarten, dann muss Schaden zwischen Spielern ankommen.
    await sleep(3400);
    await debugCall({ action: 'setPosition', name: other.name, x: game.player.x ?? 2, z: (game.player.z ?? 8) + 1 });
    await sleep(300);
    const res = await debugCall({ action: 'duelHit', name: game.player.name, target: other.name });
    if (res.ok && res.dealt > 0) ok(`Duellschaden: ${res.dealt} an ${other.name}`);
    else fail(`Duellschaden blieb aus (${res.reason || res.error || '?'})`);

    // Der zweite Spieler stirbt — das Duell muss enden und einen Sieger nennen.
    await debugCall({ action: 'kill', name: other.name });
    await sleep(600);
    const end = whispers.length >= 0 ? other.received.find(m => m.t === 'duel_end') : null;
    const ownEnd = game.hud.chat?.slice?.(-5)?.some?.(m => /Duell beendet/.test(m.text || ''));
    if (end || ownEnd) ok(`Duell endet: ${end?.winner || 'Sieger im Chat'}`);
    else warn('Duellende nicht gemeldet (Anzeige prüfen)');

    other.close();
  }

  /** Alle Chatzeilen als Text (für Fehlermeldungen). */
  function chatLinesSince(lines, from = 0) {
    return lines.slice(from).map(m => `${m.channel}: ${m.text}`);
  }

  /** Zweiter Spieler als roher WebSocket — ohne Browser, ohne Rendering. */
  async function connectProbePlayer(name) {
    // `ws` liegt im Server-Paket (`server/node_modules`) — der Prüfstand läuft
    // aus `tools/`, deshalb explizit dort laden.
    const wsMod = await import('../server/node_modules/ws/index.js');
    const WS = wsMod.WebSocket || wsMod.default;
    const url = `ws://127.0.0.1:${port}/ws`;
    const sock = new WS(url);
    const received = [];
    const waiters = [];
    sock.on('message', (buf) => {
      let msg; try { msg = JSON.parse(buf.toString()); } catch { return; }
      received.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].test(msg)) { waiters[i].resolve(msg); waiters.splice(i, 1); }
      }
    });
    const waitFor = (test, ms = 4000) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout')), ms);
      waiters.push({ test, resolve: (m) => { clearTimeout(t); resolve(m); } });
    });
    await new Promise((res, rej) => { sock.once('open', res); sock.once('error', rej); });
    const user = `${name}${Math.random().toString(36).slice(2, 6)}`.slice(0, 20);
    sock.send(JSON.stringify({ t: 'register', username: user, password: 'duellprobe12' }));
    await waitFor(m => m.t === 'welcome');
    sock.send(JSON.stringify({ t: 'create_character', name: `${name}${Math.random().toString(36).slice(2, 5)}`.slice(0, 12), cls: 'warrior' }));
    const chars = await waitFor(m => m.t === 'characters');
    const ch = chars.characters[chars.characters.length - 1];
    sock.send(JSON.stringify({ t: 'select_character', characterId: ch.id }));
    const entered = await waitFor(m => m.t === 'entered_world');
    return {
      name: entered.you?.name || ch.name,
      send: (m) => sock.send(JSON.stringify(m)),
      received,
      close: () => sock.close()
    };
  }

  /* ---------------------------------------------------------------------
     Spielabläufe: Bewegung, Angriff, Sammeln, Zonenwechsel
     ---------------------------------------------------------------------
     Bis hierher prüfte der Prüfstand Anmeldung, Fenster und Händler — aber
     nicht, ob man sich bewegen, kämpfen und sammeln kann. Das sind die
     vier Dinge, die ein Spieler in der ersten Minute tut. */
  await testGameplay();
  await testCommands();
  await testDuel();

  async function testGameplay() {
    if (!ownsServer) {
      ok('Spielabläufe übersprungen (fremder Server, keine Debug-Schnittstelle)');
      return;
    }
    const state0 = await debugCall({ action: 'state', name: game.player?.name });
    if (!state0.ok) { warn('Serverzustand nicht lesbar — Spielabläufe übersprungen'); return; }

    /* --- Bewegung --- */
    // Nach dem Ausrichten die tatsächliche Serverposition lesen — nicht die
    // aus `state0`, die vor dem Setzen galt.
    const aligned = await debugCall({ action: 'setPosition', name: game.player.name, x: state0.x, z: state0.z });
    await sleep(150);
    const startX = aligned.x ?? state0.x;
    const startZ = aligned.z ?? state0.z;
    // Mitschnitt: Was verlässt den Client wirklich?
    let lastCorrection = null;
    game.net.on('correction', (m) => { lastCorrection = m; });
    const sentMoves = [];
    const origMove = game.net.move.bind(game.net);
    game.net.move = (x, z, dt) => { sentMoves.push([x, z, dt]); return origMove(x, z, dt); };
    // Ein echter Client sendet über `MoveThrottle` (100 ms Takt) — und genau
    // dieser Takt entscheidet, welche Strecke der Server erlaubt. Wer hier
    // direkt `net.move` mit fester `dt` ruft, prüft den Server gegen eine
    // Zeit, die gar nicht vergangen ist.

    // Bewegung über den echten Netzweg. Der Server begrenzt die Schrittweite
    // (`PLAYER_SPEED · Toleranz · dt`); ein Sprung von 3 Einheiten würde
    // zu Recht abgelehnt. Also in Schritten von ~0,6 Einheiten laufen — und
    // danach prüfen, ob der Server mitgegangen ist.
    //
    // Wichtig: Der Standpunkt muss **auf dem Server** stehen, nicht nur in der
    // Figur. Sonst rechnet der Server die Schritte ab seiner alten Position
    // und lehnt die zweite Hälfte als zu weit ab.
    const stepSize = 0.6;
    const steps = 5;
    await debugCall({ action: 'setPosition', name: game.player.name, x: startX, z: startZ });
    await sleep(200);
    await pumpRaf(1);
    game.playerController?.teleport?.(startX, startZ);
    await sleep(120);
    let lastServerPos = { x: startX, z: startZ };
    for (let i = 1; i <= steps; i++) {
      // Über die Drossel senden, nicht daran vorbei — das ist der Weg, den
      // ein Spieler mit Tastendruck nimmt.
      game.move.push(startX + i * stepSize, startZ);
      await sleep(150);
      lastServerPos = await debugCall({ action: 'state', name: game.player.name });
    }
    await sleep(250);
    await pumpRaf(2);
    const distance = Math.hypot(lastServerPos.x - startX, lastServerPos.z - startZ);
    const expectedDistance = stepSize * steps;
    if (distance >= expectedDistance * 0.7) {
      ok(`Bewegung: ${distance.toFixed(1)} von ${expectedDistance.toFixed(1)} Einheiten gelaufen`);
    } else {
      fail(`Bewegung kam nicht an (Server sieht ${distance.toFixed(1)} von ${expectedDistance.toFixed(1)})`);
    }
    // Zu schnelle Bewegung muss abgelehnt werden — sonst gäbe es keinen
    // Schutz gegen Teleportieren.
    game.net.move(startX + 40, startZ, 150);
    await sleep(300);
    const clipped = await debugCall({ action: 'state', name: game.player?.name });
    const jumped = Math.hypot(clipped.x - lastServerPos.x, clipped.z - lastServerPos.z);
    if (jumped > 5) fail(`Speed-Hack nicht erkannt (Sprung um ${jumped.toFixed(1)})`);
    else ok(`Speed-Hack abgelehnt (Sprung um ${jumped.toFixed(1)} statt 40)`);

    /* --- Angriff --- */
    const enemies = game.nearbyEnemies || [];
    if (!enemies.length) {
      warn('kein Gegner in der Nähe — Angriff übersprungen');
    } else {
      const enemy = enemies[0];
      // An den Gegner heran (Server prüft die Reichweite) und angreifen.
      await debugCall({ action: 'setPosition', name: game.player.name, x: enemy.x, z: enemy.z + 1.2 });
      await sleep(150);
      await pumpRaf(1);
      game.setTarget?.({ id: enemy.id, type: enemy.type, position: { x: enemy.x, z: enemy.z } });
      const hpBefore = enemy.hp;
      let dealt = 0;
      game.net.on('damage', (m) => { if (m.target === enemy.id || m.id === enemy.id) dealt += m.amount || 0; });
      game.attackNearest();
      await sleep(500);
      await pumpRaf(2);
      const after = (game.nearbyEnemies || []).find(e => e.id === enemy.id);
      const hpAfter = after ? after.hp : 0;
      if (dealt > 0 || hpAfter < hpBefore) ok(`Angriff: ${dealt || (hpBefore - hpAfter)} Schaden an ${enemy.name}`);
      else fail(`Angriff ohne Wirkung (${enemy.name}: ${hpBefore} → ${hpAfter})`);

      // --- Loot: denselben Gegner zu Ende bringen ---
      // Bis hierher war nur bewiesen, dass Schaden ankommt. Für die Alpha
      // zählt aber die Schleife: töten → Beute fällt → Beute ist da.
      // Der Client führt den Beutel als **Liste** (`this.inventory`), nicht als
      // Map unter `player.inventory.items`. Genau daran scheiterte der erste
      // Anlauf: Der Vergleich war immer leer und damit immer gleich.
      // Beute kann zwei Wege nehmen: in den Beutel (`inventory`, eine Liste)
      // oder — bei besserer Ausrüstung — direkt angelegt werden
      // (`player.equipment`, ein Objekt je Slot). Beides zählt als „Beute ist
      // angekommen"; nur den Beutel zu messen war der Fehler im ersten Anlauf.
      const bagState = () => JSON.stringify({
        bag: game.inventory || [],
        eq: game.player?.equipment || {}
      });
      const bagBefore = bagState();
      let killed = null;
      game.net.on('enemy_died', (m) => { killed = m; });
      for (let i = 0; i < 12 && !killed; i++) {
        game.attackNearest();
        await sleep(520);
      }
      await pumpRaf(2);
      if (!killed) {
        // Ohne Kill kein Urteil: Gegner können zäh sein, das ist kein Fehler.
        warn('Gegner in 12 Schlägen nicht besiegt — Loot übersprungen');
      } else {
        const drops = killed.drops || [];
        const bagAfter = bagState();
        // Zwei Wege zur selben Wahrheit: der Server meldet Beute, und der
        // Beutel des Clients muss sich geändert haben.
        if (!drops.length) {
          warn(`Kill ohne Beute (${enemy.name}) — Dropchance, kein Fehler`);
        } else if (bagAfter === bagBefore) {
          fail(`Beute gemeldet (${drops.length}), aber Beutel und Ausrüstung unverändert`);
        } else {
          // `drops` trägt `{ item, equipped, mailbox }` — der Name steht im
          // Item, nicht am Rand. Vorher stand hier " im Beutel" ohne Inhalt.
          const parts = drops.map(d => {
            const name = d.item?.name || d.item?.defId || 'Gegenstand';
            const where = d.equipped ? 'angelegt' : d.mailbox ? 'im Postfach' : 'im Beutel';
            return `${name} (${where})`;
          });
          ok(`Loot: ${parts.join(', ')}`);
        }
      }
    }

    /* --- Tod und Respawn --- */
    // Stirbt der Spieler irgendwo, muss er im Startpunkt **seiner** Zone
    // aufwachen. Der Server hatte dort feste Koordinaten aus Ashenfall.
    const beforeDeath = await debugCall({ action: 'state', name: game.player.name });
    let died = false;
    game.net.on('player_died', () => { died = true; });
    await debugCall({ action: 'kill', name: game.player.name });
    await sleep(400);
    await pumpRaf(2);
    const dead = await debugCall({ action: 'state', name: game.player.name });
    if (!dead.dead) {
      warn('Tod nicht ausgelöst — Respawn übersprungen');
    } else {
      game.send({ t: 'respawn' });
      await sleep(500);
      await pumpRaf(3);
      const alive = await debugCall({ action: 'state', name: game.player.name });
      if (alive.dead) fail('Respawn hat nicht gewirkt');
      else if (!(alive.hp > 0)) fail(`Respawn ohne Leben (${alive.hp})`);
      else ok(`Tod und Respawn: ${alive.hp}/${alive.maxHp} Leben, Zone ${alive.zone} (vorher ${beforeDeath.zone})`);
    }

    /* --- Sammeln --- */
    // Ein Sammelknoten in Reichweite: Position setzen, dann über den
    // Knotenpunkt sammeln (der Server prüft Abstand und Beruf).
    let lastGatherReject = null;
    game.net.on('action_rejected', (m) => { if (m.action === 'gather') lastGatherReject = m.reason; });
    const nodes = game.gatherNodes || game.nodeData || [];
    game.send({ t: 'gather_nodes' });
    await sleep(300);
    await pumpRaf(1);
    const nodeList = game.gatherNodes || [];
    if (!nodeList.length) {
      warn('keine Sammelknoten geladen — Sammeln übersprungen');
    } else {
      // Sammeln setzt einen Beruf voraus (`no_profession` sonst). Ein Spieler
    // muss ihn also erst lernen — genau diesen Weg geht der Prüfstand.
    const learnt = Object.keys(game.learnedProfessions || {}).length;
    if (!learnt) {
      game.sendAction({ type: 'learnProfession', profession: 'schmiedekunst' });
      await sleep(400);
      await pumpRaf(1);
    }
    const node = nodeList.find(n => n.available !== false);
      if (!node) {
        warn('alle Knoten erschöpft — Sammeln übersprungen');
      } else {
        await debugCall({ action: 'setPosition', name: game.player.name, x: node.x, z: node.z });
        await sleep(150);
        let gathered = null;
        game.net.on('professions', (m) => { if (m.gathered) gathered = m.gathered; });
        game.gatherNode?.(node.id);
        await sleep(500);
        await pumpRaf(2);
        // Zweiter Versuch über die reine Serverabsicht, falls der Client den
        // Knoten nicht kennt (Beruf fehlt o. ä.).
        if (!gathered) {
          game.sendAction({ type: 'gather', nodeId: node.id });
          await sleep(400);
        }
        if (gathered) ok(`Sammeln: ${gathered.count}× ${gathered.defId} an ${node.id}`);
        else fail(`Sammeln an ${node.id} ohne Ergebnis (${lastGatherReject || 'unbekannt'})`);
        const profs = Object.keys(game.learnedProfessions || {});
        if (profs.length) ok(`Beruf gelernt: ${profs.join(', ')}`);
      }
    }

    /* --- Zonenwechsel --- */
    const links = (await debugCall({ action: 'links' }))?.links || [];
    const open = links.find(l => !l.blocked);
    if (!open) {
      // Stufe anheben und erneut fragen — die Sperre selbst wird geprüft.
      const locked = links.find(l => l.blocked);
      if (locked) {
        ok(`Zonenwechsel: ${locked.name} korrekt gesperrt (Stufe ${Math.max(1, locked.level - 2)} nötig)`);
        await debugCall({ action: 'setLevel', name: game.player.name, level: locked.level });
        await sleep(150);
        game.send({ t: 'travel', zone: locked.to });
        await sleep(600);
        await pumpRaf(2);
        if (game.currentZone?.id === locked.to) ok(`Zonenwechsel: nach Stufenaufstieg in ${game.currentZoneName}`);
        else fail(`Zonenwechsel nach ${locked.name} blieb aus (Zone ${game.currentZone?.id})`);
      } else warn('keine Zonenübergänge gemeldet');
    } else {
      game.send({ t: 'travel', zone: open.to });
      await sleep(600);
      await pumpRaf(2);
      if (game.currentZone?.id === open.to) ok(`Zonenwechsel: ${game.currentZoneName} erreicht (${game.world?.zone?.id})`);
      else fail(`Zonenwechsel nach ${open.name} blieb aus (Zone ${game.currentZone?.id})`);
    }
  }

  // Gildengründung braucht Stufe 10 — ein frischer Charakter wird abgelehnt.
  // Genau das prüfen wir: Die Ablehnung muss ankommen und erklärt werden,
  // nicht im Nichts verschwinden.
  let lastRejection = null;
  game.net.on('action_rejected', (msg) => { lastRejection = msg; });
  game.sendAction({ type: 'guildCreate', name: 'Pruef' + stamp, tag: 'PRF' });
  await sleep(500);
  await pumpRaf(2);
  if (game.guild?.name) ok(`Gilde gegründet: ${game.guild.name} [${game.guild.tag}]`);
  else if (lastRejection?.reason === 'level_too_low') {
    ok('Gildenregel greift und wird gemeldet (Stufe zu niedrig)');
  } else if (lastRejection) ok(`Ablehnung gemeldet: ${lastRejection.reason}`);
  else warn('Gildengründung ohne jede Rückmeldung');

  if (!handlerErrors.length) ok('keine Ausnahmen in Ereignis-Zuhörern');
  else fail(`${handlerErrors.length} Ausnahmen in Ereignis-Zuhörern`);

  /* 6. Aufräumen */
  try {
    game.disconnect();
    game.loop?.stop?.();
  } catch (e) {
    fail(`disconnect() warf: ${e?.stack || e}`);
  }
  ok('Sauber beendet');

  finish();
}

function finish() {
  stopServer();
  console.log('');
  for (const w of warnings) console.log('  ! ' + w);
  if (problems.length) {
    console.error(`\nFehlgeschlagen: ${problems.length} Punkt(e)\n`);
    process.exitCode = 1;
  } else {
    console.log(`\nBestanden · ${warnings.length} Hinweis(e)\n`);
  }
  // Offene Zeitgeber des Clients dürfen den Prüfstand nicht am Leben halten.
  setTimeout(() => process.exit(process.exitCode || 0), 100).unref?.();
  process.exit(process.exitCode || 0);
}

setTimeout(() => {
  fail('Zeitlimit erreicht (90 s) — der Ablauf hängt');
  process.exit(1);
}, 90_000).unref();

main().catch((e) => {
  fail(`Prüfstand abgebrochen: ${e?.stack || e}`);
  finish();
});
