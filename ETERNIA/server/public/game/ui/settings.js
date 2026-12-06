/**
 * ETERNIA · game/ui/settings.js
 *
 * Einstellungen: Grafik (Schatten, Pixelverhältnis, Sichtweite, Partikel),
 * Klang (Regler für Musik, Effekte, Ambiente), Steuerung (Tastenbelegung,
 * Empfindlichkeit, Touch), Oberfläche (Skalierung, Farbschema, Tooltip-
 * Verzögerung) und Daten (Neustart, Layout zurücksetzen, Export).
 *
 * Alles wird lokal gespeichert (localStorage) und beim Start angewandt.
 */
import {
  Panel, el, text, clear, btn, toast, confirmDialog, tabs, fmtNumber
} from './core.js';
import { Panel as BasePanel } from './core.js';

const STORAGE = 'eternia.settings';

export const DEFAULTS = {
  graphics: {
    shadows: true,
    shadowSize: 2048,
    pixelRatio: 2,
    viewDistance: 320,
    particles: 1,
    fog: true,
    antialias: true,
    postfx: true
  },
  audio: {
    master: 0.8,
    music: 0.35,
    sfx: 0.7,
    ambience: 0.45
  },
  controls: {
    sensitivity: 1,
    invertY: false,
    touchJoystick: 'dynamic',
    autoTarget: true,
    clickToMove: true
  },
  interface: {
    scale: 1,
    tooltipDelay: 220,
    chatFont: 13,
    showFps: true,
    showNames: true,
    colorblind: false,
    language: 'de'
  }
};

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE) || 'null');
    if (!raw) return structuredClone(DEFAULTS);
    return deepMerge(structuredClone(DEFAULTS), raw);
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(settings));
  } catch { }
}

function deepMerge(a, b) {
  for (const [k, v] of Object.entries(b || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object') {
      deepMerge(a[k], v);
    } else if (v !== undefined) {
      a[k] = v;
    }
  }
  return a;
}

export class SettingsPanel extends Panel {
  constructor(game) {
    super(game, { id: 'settings', title: 'Einstellungen', icon: '⚙', size: 'large' });
    this.tab = 'graphics';
    this.settings = loadSettings();
  }

  render() {
    clear(this.body);
    const tabBar = tabs([
      { id: 'graphics', label: 'Grafik', icon: '🖥' },
      { id: 'audio', label: 'Klang', icon: '🔊' },
      { id: 'controls', label: 'Steuerung', icon: '🎮' },
      { id: 'interface', label: 'Oberfläche', icon: '🎨' },
      { id: 'data', label: 'Daten', icon: '💾' }
    ], (id) => { this.tab = id; this.render(); }, this.tab);
    this.body.appendChild(tabBar);

    switch (this.tab) {
      case 'graphics': this.body.appendChild(this.buildGraphics()); break;
      case 'audio': this.body.appendChild(this.buildAudio()); break;
      case 'controls': this.body.appendChild(this.buildControls()); break;
      case 'interface': this.body.appendChild(this.buildInterface()); break;
      case 'data': this.body.appendChild(this.buildData()); break;
    }

    this.body.appendChild(this.buildFooter());
  }

  slider(label, value, min, max, step, onChange, format = v => String(v)) {
    const row = el('label.setting-row');
    row.appendChild(el('span.setting-label', {}, text(label)));
    const input = el('input.setting-range', {
      type: 'range', min, max, step, value,
      on: { input: (e) => { onChange(Number(e.target.value)); valueLabel.textContent = format(Number(e.target.value)); } }
    });
    const valueLabel = el('span.setting-value', {}, text(format(value)));
    row.append(input, valueLabel);
    return row;
  }

  toggle(label, value, onChange, hint) {
    const row = el('label.setting-row');
    row.appendChild(el('span.setting-label', {}, text(label)));
    if (hint) row.appendChild(el('span.setting-hint', {}, text(hint)));
    const input = el('input.setting-toggle', {
      type: 'checkbox', checked: value,
      on: { change: (e) => onChange(e.target.checked) }
    });
    row.appendChild(input);
    return row;
  }

  select(label, value, options, onChange) {
    const row = el('label.setting-row');
    row.appendChild(el('span.setting-label', {}, text(label)));
    const sel = el('select.setting-select', {
      on: { change: (e) => onChange(e.target.value) }
    }, ...options.map(([v, l]) => el('option', { value: v, selected: v === value }, text(l))));
    row.appendChild(sel);
    return row;
  }

  apply(path, value, immediate = true) {
    const keys = path.split('.');
    let node = this.settings;
    for (let i = 0; i < keys.length - 1; i++) node = node[keys[i]];
    node[keys[keys.length - 1]] = value;
    saveSettings(this.settings);
    if (immediate) this.game.applySettings?.(this.settings);
  }

  /* ---------------------------------------------------------
     Grafik
     --------------------------------------------------------- */

  buildGraphics() {
    const wrap = el('div.settings-section');
    wrap.appendChild(el('h4', {}, text('Grafik')));
    const g = this.settings.graphics;

    wrap.appendChild(this.toggle('Schatten', g.shadows, (v) => {
      this.apply('graphics.shadows', v);
      toast('Schatten ' + (v ? 'an' : 'aus'), 'info');
    }, 'Kostet Leistung'));

    wrap.appendChild(this.select('Schattenauflösung', String(g.shadowSize),
      [['1024', '1024 (schnell)'], ['2048', '2048 (Standard)'], ['4096', '4096 (scharf)']],
      (v) => this.apply('graphics.shadowSize', Number(v))));

    wrap.appendChild(this.select('Pixelverhältnis', String(g.pixelRatio),
      [['1', '1×'], ['1.5', '1,5×'], ['2', '2× (scharf)']],
      (v) => this.apply('graphics.pixelRatio', Number(v))));

    wrap.appendChild(this.slider('Sichtweite', g.viewDistance, 160, 500, 20,
      (v) => this.apply('graphics.viewDistance', v), v => v + ' m'));

    wrap.appendChild(this.slider('Partikel', g.particles, 0.2, 1.5, 0.1,
      (v) => this.apply('graphics.particles', v), v => Math.round(v * 100) + ' %'));

    wrap.appendChild(this.toggle('Nebel', g.fog, (v) => this.apply('graphics.fog', v)));
    wrap.appendChild(this.toggle('Kantenglättung', g.antialias, (v) => this.apply('graphics.antialias', v),
      'Neustart nötig'));
    wrap.appendChild(this.toggle('Farbfilter', g.postfx, (v) => this.apply('graphics.postfx', v)));

    wrap.appendChild(el('div.setting-note', {}, text(
      'Auf älteren Handys: Schatten aus, Pixelverhältnis 1×, Sichtweite 200 m.'
    )));
    return wrap;
  }

  /* ---------------------------------------------------------
     Klang
     --------------------------------------------------------- */

  buildAudio() {
    const wrap = el('div.settings-section');
    wrap.appendChild(el('h4', {}, text('Klang')));
    const a = this.settings.audio;
    wrap.appendChild(this.slider('Gesamt', a.master, 0, 1, 0.05, (v) => {
      this.apply('audio.master', v);
      this.game.ui.audio.setVolume('master', v);
    }, v => Math.round(v * 100) + ' %'));
    wrap.appendChild(this.slider('Musik', a.music, 0, 1, 0.05, (v) => {
      this.apply('audio.music', v);
      this.game.ui.audio.setVolume('music', v);
    }, v => Math.round(v * 100) + ' %'));
    wrap.appendChild(this.slider('Effekte', a.sfx, 0, 1, 0.05, (v) => {
      this.apply('audio.sfx', v);
      this.game.ui.audio.setVolume('sfx', v);
    }, v => Math.round(v * 100) + ' %'));
    wrap.appendChild(this.slider('Umgebung', a.ambience, 0, 1, 0.05, (v) => {
      this.apply('audio.ambience', v);
      this.game.ui.audio.setVolume('ambience', v);
    }, v => Math.round(v * 100) + ' %'));

    wrap.appendChild(btn('Testton', () => {
      this.game.ui.audio.sfx('levelup');
    }, 'btn-ghost'));

    wrap.appendChild(el('div.setting-note', {}, text(
      'Alle Klänge werden zur Laufzeit erzeugt. Es gibt keine Audiodateien.'
    )));
    return wrap;
  }

  /* ---------------------------------------------------------
     Steuerung
     --------------------------------------------------------- */

  buildControls() {
    const wrap = el('div.settings-section');
    wrap.appendChild(el('h4', {}, text('Steuerung')));
    const c = this.settings.controls;

    wrap.appendChild(this.slider('Mausempfindlichkeit', c.sensitivity, 0.3, 2.5, 0.1,
      (v) => {
        this.apply('controls.sensitivity', v);
        if (this.game.camera) this.game.camera.sensitivity = 0.0035 * v;
      }, v => v.toFixed(1) + '×'));

    wrap.appendChild(this.toggle('Y-Achse umkehren', c.invertY, (v) => {
      this.apply('controls.invertY', v);
      if (this.game.camera) this.game.camera.invertY = v;
    }));

    wrap.appendChild(this.toggle('Automatisches Zielen', c.autoTarget, (v) => this.apply('controls.autoTarget', v),
      'Nächsten Gegner in Blickrichtung wählen'));

    wrap.appendChild(this.toggle('Klicken zum Laufen', c.clickToMove, (v) => this.apply('controls.clickToMove', v)));

    wrap.appendChild(this.select('Joystick', c.touchJoystick,
      [['dynamic', 'dynamisch (erscheint beim Tippen)'], ['fixed', 'fest (unten links)']],
      (v) => this.apply('controls.touchJoystick', v)));

    wrap.appendChild(el('h5', {}, text('Tastenbelegung')));
    const keys = this.game.input?.bindings || {};
    for (const [action, codes] of Object.entries(keys)) {
      const row = el('div.key-row');
      row.appendChild(el('span.key-action', {}, text(actionLabel(action))));
      const codeText = Array.isArray(codes) ? codes.join(', ') : codes;
      const keyBtn = el('button.key-code', {
        type: 'button',
        on: {
          click: () => {
            keyBtn.textContent = '… Taste drücken';
            const handler = (e) => {
              e.preventDefault();
              const newCode = e.code;
              this.game.input.rebind(action, [newCode]);
              keyBtn.textContent = newCode;
              window.removeEventListener('keydown', handler, true);
              toast(`${actionLabel(action)} → ${newCode}`, 'info');
            };
            window.addEventListener('keydown', handler, true);
          }
        }
      }, text(codeText));
      row.appendChild(keyBtn);
      wrap.appendChild(row);
    }

    wrap.appendChild(btn('Belegung zurücksetzen', () => {
      this.game.input?.resetBindings?.();
      toast('Tastenbelegung zurückgesetzt.', 'info');
      this.render();
    }, 'btn-ghost'));
    return wrap;
  }

  /* ---------------------------------------------------------
     Oberfläche
     --------------------------------------------------------- */

  buildInterface() {
    const wrap = el('div.settings-section');
    wrap.appendChild(el('h4', {}, text('Oberfläche')));
    const i = this.settings.interface;

    wrap.appendChild(this.slider('Skalierung', i.scale, 0.8, 1.5, 0.05, (v) => {
      this.apply('interface.scale', v);
      document.documentElement.style.setProperty('--ui-scale', v);
    }, v => Math.round(v * 100) + ' %'));

    wrap.appendChild(this.slider('Tooltip-Verzögerung', i.tooltipDelay, 0, 800, 20,
      (v) => this.apply('interface.tooltipDelay', v), v => v + ' ms'));

    wrap.appendChild(this.slider('Chatschrift', i.chatFont, 11, 18, 1,
      (v) => {
        this.apply('interface.chatFont', v);
        document.documentElement.style.setProperty('--chat-font', v + 'px');
      }, v => v + ' px'));

    wrap.appendChild(this.toggle('FPS anzeigen', i.showFps, (v) => {
      this.apply('interface.showFps', v);
      this.game.hud?.setVisible(true);
      const el2 = document.querySelector('.top-item.fps');
      if (el2) el2.style.display = v ? '' : 'none';
    }));

    wrap.appendChild(this.toggle('Namensschilder', i.showNames, (v) => this.apply('interface.showNames', v)));

    wrap.appendChild(this.toggle('Farbenblind-Modus', i.colorblind, (v) => {
      this.apply('interface.colorblind', v);
      document.body.classList.toggle('colorblind', v);
    }, 'Ersetzt Rot/Grün durch Blau/Orange'));

    wrap.appendChild(this.select('Sprache', i.language, [['de', 'Deutsch'], ['en', 'English (in Arbeit)']],
      (v) => this.apply('interface.language', v)));
    return wrap;
  }

  /* ---------------------------------------------------------
     Daten
     --------------------------------------------------------- */

  buildData() {
    const wrap = el('div.settings-section');
    wrap.appendChild(el('h4', {}, text('Daten')));

    wrap.appendChild(el('p.hint', {}, text(
      'Einstellungen liegen nur in diesem Browser. Der Spielstand liegt auf dem Server.'
    )));

    const buttons = el('div.data-actions');
    buttons.appendChild(btn('Fensterlayout zurücksetzen', () => {
      BasePanel.clearLayout();
      toast('Fensterlayout zurückgesetzt.', 'info');
    }, 'btn-ghost'));

    buttons.appendChild(btn('Einstellungen exportieren', () => {
      const blob = new Blob([JSON.stringify(this.settings, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = el('a', { href: url, download: 'eternia-settings.json' });
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 100);
    }, 'btn-ghost'));

    buttons.appendChild(btn('Einstellungen zurücksetzen', () => {
      confirmDialog(document.body, {
        title: 'Einstellungen zurücksetzen',
        message: 'Alle Grafik-, Klang- und Steuerungseinstellungen werden auf Standard gesetzt.',
        okLabel: 'Zurücksetzen', danger: true
      }).then(ok => {
        if (!ok) return;
        this.settings = structuredClone(DEFAULTS);
        saveSettings(this.settings);
        this.game.applySettings?.(this.settings);
        this.render();
        toast('Standard wiederhergestellt.', 'info');
      });
    }, 'btn-ghost'));

    buttons.appendChild(btn('Zurück zum Hauptmenü', () => {
      confirmDialog(document.body, {
        title: 'Spiel verlassen',
        message: 'Zurück zum Hauptmenü? Die Verbindung wird getrennt.',
        okLabel: 'Verlassen', danger: true
      }).then(ok => {
        if (ok) this.game.returnToMenu?.();
      });
    }, 'btn-danger'));
    wrap.appendChild(buttons);

    const info = el('div.data-info');
    info.appendChild(el('div.kv', {}, text(`Version: ${this.game.version || '0.3.7'}`)));
    info.appendChild(el('div.kv', {}, text(`Server: ${this.game.serverUrl || 'lokal'}`)));
    info.appendChild(el('div.kv', {}, text(`Verbindung: ${this.game.connected ? 'verbunden' : 'getrennt'}`)));
    info.appendChild(el('div.kv', {}, text(`Kamera: ${fmtNumber(this.game.stats?.drawCalls || 0)} Zeichenaufrufe`)));
    wrap.appendChild(info);
    return wrap;
  }

  buildFooter() {
    const foot = el('div.settings-footer');
    foot.appendChild(btn('Anwenden', () => {
      saveSettings(this.settings);
      this.game.applySettings?.(this.settings);
      toast('Einstellungen gespeichert.', 'ok');
    }, 'btn-primary'));
    foot.appendChild(btn('Schließen', () => this.close(), 'btn-ghost'));
    return foot;
  }
}

function actionLabel(action) {
  return ({
    forward: 'Vorwärts', back: 'Rückwärts', left: 'Links', right: 'Rechts',
    jump: 'Springen', sprint: 'Rennen', interact: 'Interagieren',
    attack: 'Angriff', skill2: 'Fertigkeit 2', skill3: 'Fertigkeit 3',
    skill4: 'Fertigkeit 4', skill5: 'Fertigkeit 5', dodge: 'Ausweichen',
    target: 'Ziel wählen', targetNext: 'Nächstes Ziel', inventory: 'Inventar',
    character: 'Charakter', talents: 'Talente', map: 'Karte',
    questlog: 'Aufträge', chat: 'Chat', escape: 'Schließen'
  })[action] || action;
}
