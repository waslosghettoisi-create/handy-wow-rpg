/**
 * ETERNIA · Lade-Haken für den Prüfstand (`tools/headless-boot.mjs`).
 *
 * Zwei Aufgaben:
 *
 * 1. `.css`-Importe zu leeren Modulen machen (der Client importiert kein CSS,
 *    aber falls doch, soll der Prüfstand nicht scheitern).
 *
 * 2. `vendor/three.js` ersetzen: Das echte three.js wird weitergereicht —
 *    Geometrie, Szenengraph, Vektoren und Matrizen brauchen wir wirklich —,
 *    **nur** `WebGLRenderer` wird durch eine Attrappe ersetzt. Ohne GPU gibt
 *    es keinen WebGL-Kontext, und three.js würde beim Anlegen des Zeichners
 *    scheitern. Geprüft werden soll unsere Spiellogik, nicht three.js'
 *    Renderer.
 */
const THREE_FILE = new URL('../server/public/vendor/three.module.min.js', import.meta.url).href;

/** Zeichner-Attrappe: nimmt jeden Aufruf an, merkt sich nur, was gesetzt wird. */
const STUB_SOURCE = `
const noop = () => {};
function stubObject(name) {
  const store = { __name: name };
  return new Proxy(store, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined;           // nicht als Promise behandeln
      if (prop === 'enabled' || prop === 'autoClear' || prop === 'isWebGL2') return true;
      if (prop === 'domElement') return globalThis.document?.getElementById('game-canvas') || null;
      const child = stubObject(name + '.' + String(prop));
      target[prop] = child;
      return child;
    },
    set(target, prop, value) { target[prop] = value; return true; },
    has() { return true; },
    apply() { return stubObject(name + '()'); }
  });
}

export class WebGLRenderer {
  constructor(params = {}) {
    this.params = params;
    this.domElement = params.canvas || globalThis.document?.createElement('canvas');
    this.shadowMap = stubObject('shadowMap');
    this.info = { render: stubObject('info.render'), memory: stubObject('info.memory'),
      programs: null, autoReset: true, reset: noop };
    this.capabilities = stubObject('capabilities');
    this.properties = stubObject('properties');
    this.state = stubObject('state');
    this.xr = { enabled: false, isPresenting: false, setAnimationLoop: noop,
      addEventListener: noop, removeEventListener: noop, getCamera: () => null };
    this.debug = stubObject('debug');
    this._size = { width: 1280, height: 720 };
    this._pixelRatio = 1;
    this.outputColorSpace = 'srgb';
    this.toneMapping = 0;
    this.toneMappingExposure = 1;
    this.autoClear = true;
    this.autoClearColor = true;
    this.sortObjects = true;
    this.localClippingEnabled = false;
  }

  getContext() { return stubObject('gl'); }
  getContextAttributes() { return { alpha: true, antialias: true, depth: true, stencil: false }; }
  setPixelRatio(v) { this._pixelRatio = v || 1; }
  getPixelRatio() { return this._pixelRatio; }
  setSize(w, h) { this._size = { width: w, height: h }; }
  getSize(target = {}) { target.width = this._size.width; target.height = this._size.height; return target; }
  getDrawingBufferSize(target = {}) {
    target.width = Math.round(this._size.width * this._pixelRatio);
    target.height = Math.round(this._size.height * this._pixelRatio);
    return target;
  }
  setViewport() {}
  setScissor() {}
  setScissorTest() {}
  setClearColor() {}
  setRenderTarget() {}
  getRenderTarget() { return null; }
  clear() {}
  clearDepth() {}
  clearColor() {}
  render() {}
  compile() {}
  dispose() {}
  resetState() {}
  initTexture() {}
  copyFramebufferToTexture() {}
  readRenderTargetPixels() {}
  setAnimationLoop(fn) { this._loop = fn; }
  getRenderTargetPixelRatio() { return this._pixelRatio; }
}
`;

export async function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith('.css')) {
    return { url: 'data:text/javascript,export default {}', shortCircuit: true };
  }
  if (/\/vendor\/three(\.js)?$/.test(specifier)) {
    const source = `export * from ${JSON.stringify(THREE_FILE)};\n${STUB_SOURCE}`;
    return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
