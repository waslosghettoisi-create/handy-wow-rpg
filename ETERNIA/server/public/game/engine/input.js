/**
 * ETERNIA · game/engine/input.js
 *
 * Vereinheitlicht Tastatur, Maus, Touch und Gamepad zu einem einzigen
 * Aktionsmodell. Das Spiel kennt nur Aktionen ("angreifen", "springen",
 * "inventar"), nie einzelne Tasten — so bleibt die Steuerung umbelegbar
 * und auf allen Geräten gleich.
 *
 * Touch-Bedienung wie in Handy-MMORPGs üblich:
 *   links unten  = virtueller Stick (Bewegung)
 *   rechts unten = Aktionsknöpfe
 *   Wischen auf der Welt = Kamera drehen
 *   Tippen auf die Welt = Ziel wählen / hinlaufen
 */

/** Standardbelegung. Werte dürfen Arrays sein (mehrere Tasten pro Aktion). */
export const DEFAULT_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  interact: ['KeyF', 'KeyE'],
  attack: ['Digit1'],
  skill2: ['Digit2'],
  skill3: ['Digit3'],
  skill4: ['Digit4'],
  skill5: ['Digit5'],
  skill6: ['Digit6'],
  skill7: ['Digit7'],
  dodge: ['KeyQ'],
  target: ['Tab'],
  targetNext: ['KeyR'],
  inventory: ['KeyI'],
  character: ['KeyC'],
  talents: ['KeyT'],
  map: ['KeyM'],
  questlog: ['KeyL'],
  chat: ['Enter'],
  escape: ['Escape'],
  gamepad: ['F10'],
  screenshot: ['F12']
};

/** Aktionen, die im Chatfenster nicht auslösen dürfen. */
const TEXT_GUARDED = new Set(Object.keys(DEFAULT_BINDINGS));

export class InputManager {
  constructor(options = {}) {
    this.bindings = { ...DEFAULT_BINDINGS };
    this.down = new Set();          // aktuell gedrückte Codes
    this.pressed = new Set();       // seit letztem Frame gedrückt
    this.released = new Set();      // seit letztem Frame losgelassen
    this.actions = new Map();       // Aktion -> Liste von Handlern
    this.heldTimers = new Map();    // Wiederholungs-Timer (lang drücken)
    this.mouse = { x: 0, y: 0, dx: 0, dy: 0, buttons: 0, wheel: 0, overCanvas: false };
    this.touch = { active: false, stick: { x: 0, y: 0, id: null }, look: { dx: 0, dy: 0, id: null }, taps: [] };
    this.gamepad = { index: null, axes: [0, 0, 0, 0], buttons: [], connected: false };
    this.enabled = true;
    this.sensitivity = 1;
    this.textInputActive = false;
    this.lastDevice = 'keyboard';
    this.virtualButtons = new Set();

    this._bind(options);
  }

  /* ---------------------------------------------------------
     Lebenszyklus
     --------------------------------------------------------- */

  _bind({ canvas, onTap, onLongPress } = {}) {
    this.canvas = canvas;
    this.onTap = onTap;
    this.onLongPress = onLongPress;

    window.addEventListener('keydown', (e) => this._onKey(e, true));
    window.addEventListener('keyup', (e) => this._onKey(e, false));
    window.addEventListener('blur', () => this.reset());

    if (canvas) {
      canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      window.addEventListener('pointermove', (e) => this._onPointerMove(e));
      window.addEventListener('pointerup', (e) => this._onPointerUp(e));
      window.addEventListener('pointercancel', (e) => this._onPointerUp(e));
      canvas.addEventListener('wheel', (e) => { this.mouse.wheel += e.deltaY; }, { passive: true });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      canvas.addEventListener('pointerenter', () => { this.mouse.overCanvas = true; });
      canvas.addEventListener('pointerleave', () => { this.mouse.overCanvas = false; });
    }

    window.addEventListener('gamepadconnected', (e) => {
      this.gamepad.connected = true;
      this.gamepad.index = e.gamepad.index;
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.gamepad.connected = false;
      this.gamepad.index = null;
    });
  }

  reset() {
    this.down.clear();
    this.pressed.clear();
    this.touch.stick.x = 0;
    this.touch.stick.y = 0;
    this.touch.stick.id = null;
    this.touch.look.dx = 0;
    this.touch.look.dy = 0;
    this.virtualButtons.clear();
  }

  /* ---------------------------------------------------------
     Tastatur
     --------------------------------------------------------- */

  _onKey(e, isDown) {
    if (!this.enabled) return;
    if (this.isTextInput(document.activeElement) && TEXT_GUARDED.has(e.code)) {
      if (e.code === 'Escape') {
        document.activeElement.blur();
        this.textInputActive = false;
      }
      return;
    }
    if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    this.lastDevice = 'keyboard';

    if (isDown) {
      if (!this.down.has(e.code)) {
        this.down.add(e.code);
        this.pressed.add(e.code);
        this._triggerForCode(e.code, true);
      }
      if (e.repeat) this._repeat(e.code);
    } else {
      this.down.delete(e.code);
      this.released.add(e.code);
      this._triggerForCode(e.code, false);
    }
  }

  _repeat(code) {
    const def = this._actionForCode(code);
    if (!def) return;
    // Nur Menü-Aktionen wiederholen (Listen scrollen)
    if (['targetNext', 'map', 'questlog'].includes(def)) {
      this.pressed.add(code);
    }
  }

  isTextInput(el) {
    if (!el) return false;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return true;
    return el.isContentEditable === true;
  }

  /* ---------------------------------------------------------
     Maus / Pointer / Touch
     --------------------------------------------------------- */

  _onPointerDown(e) {
    if (!this.enabled) return;
    this.lastDevice = e.pointerType === 'touch' ? 'touch' : 'mouse';
    this.mouse.buttons |= (1 << e.button);
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;

    if (e.pointerType === 'touch') {
      this.touch.active = true;
      const rect = this.canvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      // Linke untere Ecke = Stick, rechte untere Ecke = Knöpfe
      if (nx < 0.32 && ny > 0.58 && this.touch.stick.id === null) {
        this.touch.stick.id = e.pointerId;
        this.touch.stick.originX = e.clientX;
        this.touch.stick.originY = e.clientY;
        this.touch.stick.baseX = e.clientX;
        this.touch.stick.baseY = e.clientY;
      } else if (this.touch.look.id === null) {
        this.touch.look.id = e.pointerId;
        this.touch.look.lastX = e.clientX;
        this.touch.look.lastY = e.clientY;
        this.touch.look.startX = e.clientX;
        this.touch.look.startY = e.clientY;
        this.touch.look.startTime = performance.now();
      }
    } else {
      // Maus-Drag mit linker Taste dreht die Kamera
      this.dragging = e.button === 0 && e.shiftKey ? false : e.button === 2;
      if (e.button === 0) this.leftDownAt = { x: e.clientX, y: e.clientY, t: performance.now() };
    }
  }

  _onPointerMove(e) {
    if (!this.enabled) return;
    const dx = e.clientX - this.mouse.x;
    const dy = e.clientY - this.mouse.y;
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
    this.mouse.dx += dx;
    this.mouse.dy += dy;

    if (e.pointerType === 'touch') {
      if (e.pointerId === this.touch.stick.id) {
        const s = this.touch.stick;
        const maxR = 62;
        let vx = e.clientX - s.originX;
        let vy = e.clientY - s.originY;
        const len = Math.hypot(vx, vy);
        if (len > maxR) {
          vx = (vx / len) * maxR;
          vy = (vy / len) * maxR;
        }
        s.x = vx / maxR;
        s.y = vy / maxR;
        s.knobX = s.baseX + vx;
        s.knobY = s.baseY + vy;
      } else if (e.pointerId === this.touch.look.id) {
        this.touch.look.dx += e.clientX - this.touch.look.lastX;
        this.touch.look.dy += e.clientY - this.touch.look.lastY;
        this.touch.look.lastX = e.clientX;
        this.touch.look.lastY = e.clientY;
      }
    } else if (this.mouse.buttons & 4) {
      // rechte Taste = Kamera
      this.cameraDrag = { dx, dy };
    }
  }

  _onPointerUp(e) {
    if (!this.enabled) return;
    this.mouse.buttons &= ~(1 << e.button);

    if (e.pointerType === 'touch') {
      if (e.pointerId === this.touch.stick.id) {
        const s = this.touch.stick;
        s.id = null;
        s.x = 0;
        s.y = 0;
        s.knobX = s.baseX;
        s.knobY = s.baseY;
      } else if (e.pointerId === this.touch.look.id) {
        const l = this.touch.look;
        const d = Math.hypot(e.clientX - l.startX, e.clientY - l.startY);
        const dur = performance.now() - l.startTime;
        if (d < 14 && dur < 320) {
          this.touch.taps.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        }
        l.id = null;
      }
    } else if (e.button === 0 && this.leftDownAt) {
      const d = Math.hypot(e.clientX - this.leftDownAt.x, e.clientY - this.leftDownAt.y);
      if (d < 6 && performance.now() - this.leftDownAt.t < 400) {
        this.touch.taps.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      }
      this.leftDownAt = null;
    }
  }

  /* ---------------------------------------------------------
     Gamepad
     --------------------------------------------------------- */

  pollGamepad() {
    if (this.gamepad.index === null || !navigator.getGamepads) return;
    const pad = navigator.getGamepads()[this.gamepad.index];
    if (!pad) return;
    this.gamepad.axes[0] = deadzone(pad.axes[0], 0.18);
    this.gamepad.axes[1] = deadzone(pad.axes[1], 0.18);
    this.gamepad.axes[2] = deadzone(pad.axes[2], 0.18);
    this.gamepad.axes[3] = deadzone(pad.axes[3], 0.18);
    for (let i = 0; i < pad.buttons.length; i++) {
      const was = this.gamepad.buttons[i];
      const now = pad.buttons[i].pressed;
      if (now && !was) {
        this.pressed.add('pad' + i);
        this._triggerCode('pad' + i, true);
        this.lastDevice = 'gamepad';
      } else if (!now && was) {
        this.released.add('pad' + i);
        this._triggerCode('pad' + i, false);
      }
      this.gamepad.buttons[i] = now;
    }
    // Achtung: Analogsticks werden nicht als Tasten erfasst, nur Achsen
  }

  /** Standard-Gamepadbelegung (Xbox-Layout). */
  static PAD_BUTTONS = {
    0: 'jump', 1: 'attack', 2: 'interact', 3: 'dodge',
    4: 'target', 5: 'dodge', 8: 'map', 9: 'escape',
    10: 'inventory', 11: 'character', 12: 'talents', 13: 'questlog'
  };

  /* ---------------------------------------------------------
     Aktionen
     --------------------------------------------------------- */

  on(action, handler) {
    if (!this.actions.has(action)) this.actions.set(action, []);
    this.actions.get(action).push(handler);
    return () => {
      const list = this.actions.get(action) || [];
      const i = list.indexOf(handler);
      if (i >= 0) list.splice(i, 1);
    };
  }

  _actionForCode(code) {
    for (const [action, codes] of Object.entries(this.bindings)) {
      if (Array.isArray(codes) ? codes.includes(code) : codes === code) return action;
    }
    return null;
  }

  _triggerForCode(code, isDown) {
    const action = this._actionForCode(code);
    if (action) this._triggerCode(code, isDown, action);
  }

  _triggerCode(code, isDown, actionHint) {
    const action = actionHint || this._actionForCode(code) || (code.startsWith('pad') ? InputManager.PAD_BUTTONS[code.slice(3)] : null);
    if (!action) return;
    const list = this.actions.get(action);
    if (!list) return;
    for (const fn of list) fn({ action, down: isDown, code });
  }

  /** Löst eine Aktion programmatisch aus (UI-Knöpfe). */
  fire(action) {
    const list = this.actions.get(action);
    if (!list) return;
    for (const fn of list) fn({ action, down: true, code: 'ui' });
    for (const fn of list) fn({ action, down: false, code: 'ui' });
  }

  /** Betätigt einen virtuellen Knopf (Touch-Overlay). */
  setVirtual(action, active) {
    if (active) {
      if (this.virtualButtons.has(action)) return;
      this.virtualButtons.add(action);
      this.fire(action);
    } else {
      this.virtualButtons.delete(action);
    }
  }

  rebind(action, codes) {
    this.bindings[action] = codes;
  }

  /* ---------------------------------------------------------
     Abfragen
     --------------------------------------------------------- */

  isDown(action) {
    const codes = this.bindings[action];
    if (!codes) return false;
    return (Array.isArray(codes) ? codes : [codes]).some(c => this.down.has(c)) || this.virtualButtons.has(action);
  }

  wasPressed(action) {
    const codes = this.bindings[action];
    if (!codes) return false;
    return (Array.isArray(codes) ? codes : [codes]).some(c => this.pressed.has(c));
  }

  /** Bewegungsvektor aus Tastatur (x = rechts, y = vorwärts). */
  moveVector() {
    let x = 0, z = 0;
    if (this.isDown('forward')) z += 1;
    if (this.isDown('back')) z -= 1;
    if (this.isDown('left')) x -= 1;
    if (this.isDown('right')) x += 1;

    if (this.gamepad.axes[0] || this.gamepad.axes[1]) {
      x += this.gamepad.axes[0];
      z -= this.gamepad.axes[1];
    }
    if (this.touch.stick.id !== null) {
      x += this.touch.stick.x;
      z -= this.touch.stick.y;
    }
    const len = Math.hypot(x, z);
    if (len > 1) { x /= len; z /= len; }
    return { x, z, magnitude: Math.min(1, len) };
  }

  lookDelta() {
    let dx = this.touch.look.dx;
    let dy = this.touch.look.dy;
    if (this.cameraDrag) {
      dx += this.cameraDrag.dx;
      dy += this.cameraDrag.dy;
      this.cameraDrag = null;
    }
    if (this.gamepad.axes[2] || this.gamepad.axes[3]) {
      dx += this.gamepad.axes[2] * 14;
      dy += this.gamepad.axes[3] * 14;
    }
    return { dx, dy };
  }

  consumeWheel() {
    const w = this.mouse.wheel;
    this.mouse.wheel = 0;
    return w;
  }

  consumeTaps() {
    const taps = this.touch.taps.slice();
    this.touch.taps.length = 0;
    return taps;
  }

  /** Muss am Ende jedes Frames aufgerufen werden. */
  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.mouse.dx = 0;
    this.mouse.dy = 0;
    this.touch.look.dx = 0;
    this.touch.look.dy = 0;
  }

  get isTouchDevice() {
    return this.lastDevice === 'touch' || matchMedia('(pointer: coarse)').matches;
  }
}

function deadzone(v, dz) {
  if (Math.abs(v) < dz) return 0;
  const sign = Math.sign(v);
  return sign * ((Math.abs(v) - dz) / (1 - dz));
}

/**
 * Zeichnet den virtuellen Stick als Canvas-Overlay. Wird vom HUD genutzt,
 * liegt aber hier, weil er direkt von den Touch-Daten abhängt.
 */
export class VirtualJoystick {
  constructor(input) {
    this.input = input;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.canvas.className = 'virt-stick';
    this.resize();
    document.body.appendChild(this.canvas);
    this.visible = false;
  }

  resize() {
    const size = 320;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = size * dpr;
    this.canvas.height = size * dpr;
    this.canvas.style.width = size + 'px';
    this.canvas.style.height = size + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw() {
    const s = this.input.touch.stick;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 320, 320);
    const active = s.id !== null;
    if (!active && !this.visible) return;

    const bx = s.baseX ? 0 : 0; // Overlay ist an der Ecke ausgerichtet
    const cx = 90, cy = 230;
    const r = 62;

    ctx.globalAlpha = active ? 0.5 : 0.22;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,14,22,0.55)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(200,220,255,0.7)';
    ctx.stroke();

    const kx = cx + (s.x || 0) * r;
    const ky = cy + (s.y || 0) * r;
    ctx.globalAlpha = 0.75;
    const grd = ctx.createRadialGradient(kx, ky, 2, kx, ky, 26);
    grd.addColorStop(0, 'rgba(255,255,255,0.9)');
    grd.addColorStop(1, 'rgba(150,190,255,0.15)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(kx, ky, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
