/**
 * ETERNIA · game/ui/screens.js
 *
 * Die Bildschirme **vor** der Welt: Verbinden, Anmelden, Registrieren,
 * Charakterauswahl und Charaktererschaffung.
 *
 * Warum eine eigene Datei?
 *   HUD und Fenster setzen voraus, dass ein Charakter in der Welt steht.
 *   Anmeldung und Auswahl laufen davor und dürfen deshalb nichts aus
 *   `game.player` lesen. Sie bekommen ihren Zustand ausschließlich über die
 *   Methoden `setStatus`, `showLogin`, `showRegister`, `showCharacters`,
 *   `showCreate` und `showError` — aufgerufen von `main.js`.
 *
 * Zwei Ebenen, bewusst getrennt:
 *   `mode`  = was gerade zu sehen ist: 'form' | 'characters' | 'connecting'
 *   `form`  = welches Formular darunter liegt:  'login' | 'register' | 'create'
 *   Ein Fehler (falsches Passwort, Name vergeben) führt zurück ins Formular,
 *   ohne dass die Eingaben verloren gehen. Deshalb steht alles Eingegebene in
 *   `this.input` und wird beim Neuzeichnen wieder eingesetzt.
 *
 * Regeln:
 *   - Kein Passwort wird gespeichert. Nur der Sitzungsschlüssel (`token`)
 *     liegt in `localStorage`, damit ein Neuladen nicht wieder zur Anmeldung
 *     führt. Beim Abmelden wird er gelöscht.
 *   - Der Client prüft Formate (Länge, Zeichen), aber keine Berechtigungen.
 *     Ob ein Name frei ist, entscheidet allein der Server.
 *   - Jede Fehlermeldung des Servers wird in Klartext übersetzt; „error“
 *     allein hilft niemandem.
 *   - Der Server ist maßgeblich für Fortschritt und Ausrüstung: Die Auswahl
 *     zeigt nur, was in `characters` steht.
 */
import { el, text, clear, btn, toast, fmtNumber, attachTooltip } from './core.js';
import { CLASSES, CLASS_ORDER, ROLES, classOf, roleOf, STARTING_GEAR } from './classes.js';

/* =========================================================
   Serverfehler in Klartext
   ========================================================= */

/**
 * Warum auch immer der Server ablehnt — hier steht es lesbar.
 * Unbekannte Codes bleiben sichtbar (`Fehler: …`), damit nichts verschluckt
 * wird: Ein stiller Fehlschlag ist schlimmer als ein hässlicher.
 */
export const ERROR_TEXT = {
  bad_credentials: 'Benutzername oder Passwort stimmen nicht.',
  session_expired: 'Die Sitzung ist abgelaufen. Bitte neu anmelden.',
  not_authenticated: 'Bitte zuerst anmelden.',
  user_exists: 'Diesen Benutzernamen gibt es schon.',
  username_taken: 'Diesen Benutzernamen gibt es schon.',
  invalid_username: 'Der Benutzername passt nicht: 3–20 Zeichen, nur Kleinbuchstaben, Ziffern und Unterstrich.',
  weak_password: 'Das Passwort braucht mindestens 6 Zeichen.',
  invalid_name: 'Der Charaktername passt nicht: 3–16 Zeichen, Buchstabe am Anfang.',
  name_taken: 'Diesen Charakternamen gibt es schon.',
  bad_name: 'Der Name passt nicht: 3–16 Zeichen, nur Buchstaben.',
  bad_class: 'Diese Klasse kennt der Server nicht.',
  bad_password: 'Das Passwort braucht mindestens 6 Zeichen.',
  already_in_world: 'Dieser Charakter ist schon in der Welt.',
  character_not_found: 'Der Charakter wurde nicht gefunden.',
  too_many_characters: 'Mehr Charaktere gehen auf diesem Konto nicht.',
  not_in_world: 'Der Charakter steht nicht in der Welt.',
  bad_json: 'Der Server konnte die Nachricht nicht lesen.',
  internal: 'Der Server hatte einen Fehler. Bitte noch einmal versuchen.',
  inventory_full: 'Der Beutel ist voll.',
  bag_full: 'Der Beutel ist voll.',
  not_enough_gold: 'Dafür fehlt Gold.',
  rate_limited: 'Zu schnell. Bitte kurz warten.',
  unknown_type: 'Der Server kennt diese Nachricht nicht.',
  speed: 'Bewegung zu schnell — der Server hat dich zurückgesetzt.'
};

/** Übersetzt einen Fehlercode; unbekannte Codes bleiben sichtbar. */
export function errorText(reason) {
  if (!reason) return 'Unbekannter Fehler.';
  const key = String(reason).split(':')[0];
  return ERROR_TEXT[key] || ERROR_TEXT[reason] || `Fehler: ${reason}`;
}

/* =========================================================
   Regeln für Eingaben (nur Formprüfung, keine Berechtigung)
   ========================================================= */

/**
 * Kontoregel des Servers (`store.js#createAccount`):
 *   /^[a-z0-9_]{3,20}$/  — nach Kleinbuchstaben-Umwandlung.
 * Großbuchstaben sind also erlaubt, Punkt und Bindestrich nicht. Diese
 * Vorprüfung erspart eine überflüssige Serverrunde, ersetzt sie aber nicht.
 */
const USER_RE = /^[A-Za-z0-9_]{3,20}$/;
/**
 * Zeichenregel des Servers (`store.js#createCharacter`):
 *   /^[\p{L}][\p{L}0-9 _-]{2,15}$/u
 * Also: Buchstabe am Anfang, dann Buchstaben, Ziffern, Leerzeichen, Unterstrich,
 * Bindestrich — insgesamt 3 bis 16 Zeichen. Hier gespiegelt, damit der Nutzer
 * nicht erst nach dem Absenden erfährt, was der Server ohnehin ablehnt.
 */
const CHAR_RE = /^[\p{L}][\p{L}0-9 _-]{2,15}$/u;

/* =========================================================
   Kleine Bausteine
   ========================================================= */

/** Beschriftete Formularzeile. */
function field(labelText, input, hint = null) {
  const wrap = el('label.field', {},
    el('span.field-label', {}, text(labelText)),
    input
  );
  if (hint) wrap.appendChild(el('span.auth-hint', {}, text(hint)));
  return wrap;
}

/** Textfeld mit Rückkanal in den Formularzustand. */
function textInput(key, owner, extra = {}) {
  const attrs = {
    type: 'text',
    value: owner.input[key] ?? '',
    spellcheck: 'false',
    autocomplete: 'off',
    on: { input: (e) => { owner.input[key] = e.target.value; } }
  };
  if (extra.password) attrs.type = 'password';
  if (extra.autocomplete) attrs.autocomplete = extra.autocomplete;
  if (extra.placeholder) attrs.placeholder = extra.placeholder;
  if (extra.maxLength) attrs.maxLength = extra.maxLength;
  const node = el('input', attrs);
  if (extra.onEnter) {
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); extra.onEnter(); }
    });
  }
  return node;
}

/** Knopf, der während einer Anfrage gesperrt wird (Doppelklick-Schutz). */
function pendingButton(label, cls, onClick) {
  const node = el('button' + (cls ? '.' + cls : ''), { type: 'button' }, text(label));
  node.addEventListener('click', async () => {
    if (node.disabled) return;
    node.disabled = true;
    node.classList.add('is-busy');
    const original = node.textContent;
    node.textContent = '…';
    try {
      await onClick();
    } finally {
      // Der Bildschirm kann inzwischen neu gezeichnet sein; der Knoten lebt
      // dann nicht mehr im Dokument, die Rücksetzung schadet aber nicht.
      node.disabled = false;
      node.classList.remove('is-busy');
      node.textContent = original;
    }
  });
  return node;
}

/* =========================================================
   Bildschirme
   ========================================================= */

export class Screens {
  /**
   * @param {object} game  braucht `net`, `serverUrl`, `disconnect`
   * @param {HTMLElement} host  `#screens`
   */
  constructor(game, host) {
    this.game = game;
    this.host = host;

    this.mode = 'connecting';   // form | characters | connecting
    this.form = 'login';        // login | register | create
    this.status = 'connecting'; // connecting | open | closed

    this.characters = [];
    this.account = null;
    this.error = null;
    this.selectedClass = 'warrior';
    this.selectedCharacter = null;
    this.serverUrl = game.serverUrl || '';
    this.lastStatusExtra = null;

    this.input = {
      user: safeGet('eternia.lastUser') || '',
      pass: '',
      pass2: '',
      name: '',
      server: this.serverUrl
    };
  }

  /* ---------------------------------------------------------
     Zustand von außen
     --------------------------------------------------------- */

  setStatus(status, extra = {}) {
    const wasOpen = this.status === 'open';
    this.status = status;
    this.lastStatusExtra = extra || null;
    if (status === 'open' && !wasOpen && this.mode === 'connecting' && this.wantAutoResume) {
      this.wantAutoResume = false;
      const token = safeGet('eternia.token');
      if (token) {
        this.game.net.resume(token);
        return;
      }
      this.showLogin();
      return;
    }
    if (this.mode === 'connecting' || status !== 'open') this.render();
  }

  /** Beim Verbindungsaufbau: vorhandene Sitzung fortsetzen, sonst Anmelden. */
  start() {
    this.wantAutoResume = true;
    this.mode = 'connecting';
    this.show();
    if (this.status === 'open') {
      this.wantAutoResume = false;
      const token = safeGet('eternia.token');
      if (token) this.game.net.resume(token);
      else this.showLogin();
    }
  }

  show() {
    this.host.classList.remove('is-hidden');
    this.render();
  }

  hide() {
    this.host.classList.add('is-hidden');
    clear(this.host);
  }

  showLogin(error = null) {
    this.mode = 'form';
    this.form = 'login';
    this.error = error;
    if (!this.host.classList.contains('is-hidden')) this.render();
  }

  showRegister(error = null) {
    this.mode = 'form';
    this.form = 'register';
    this.error = error;
    this.show();
  }

  showCreate(error = null) {
    this.mode = 'form';
    this.form = 'create';
    this.error = error;
    this.show();
  }

  showCharacters(characters, account = null) {
    this.mode = 'characters';
    this.characters = Array.isArray(characters) ? characters : [];
    if (account) this.account = account;
    this.error = null;
    this.show();
  }

  showConnecting(label = null) {
    this.mode = 'connecting';
    this.connectingLabel = label;
    this.show();
  }

  /**
   * Fehler, der zum aktuellen Formular zurückführt. Wichtig: `connecting`
   * fällt auf das zuletzt gezeigte Formular zurück, sonst bliebe der Nutzer
   * auf einer Ladeanzeige stehen, die nie fertig wird.
   */
  showError(reason) {
    this.error = reason;
    if (this.mode === 'connecting' || this.mode === 'characters') {
      this.mode = 'form';
      if (!this.form) this.form = 'login';
    }
    this.show();
  }

  /* ---------------------------------------------------------
     Aufbau
     --------------------------------------------------------- */

  render() {
    clear(this.host);

    const brand = el('div.screen-brand', {},
      el('h1', {}, text('ETERNIA')),
      el('p', {}, text('Die graue Ebene wartet.')),
      el('div.connection-state.is-' + this.status, {}, text(this.statusLabel()))
    );

    const wrap = el('div.screen');
    wrap.appendChild(brand);

    if (this.mode === 'connecting') wrap.appendChild(this.buildConnecting());
    else if (this.mode === 'characters') wrap.appendChild(this.buildCharacters());
    else if (this.form === 'register') wrap.appendChild(this.buildRegister());
    else if (this.form === 'create') wrap.appendChild(this.buildCreate());
    else wrap.appendChild(this.buildLogin());

    if (this.error) {
      wrap.appendChild(el('div.auth-error', { role: 'alert' }, text(errorText(this.error))));
    }

    wrap.appendChild(this.buildServerRow());
    wrap.appendChild(el('p.screen-foot', {}, text(
      `ETERNIA ${this.game.version || ''} · Server rechnet, Client zeigt`
    )));
    this.host.appendChild(wrap);
  }

  statusLabel() {
    if (this.status === 'open') return 'Verbunden';
    if (this.status === 'closed') {
      const retry = this.lastStatusExtra?.retryIn ?? this.lastStatusExtra?.retry;
      return retry ? `Getrennt — neuer Versuch in ${Math.max(1, Math.round(retry / 1000))} s` : 'Getrennt';
    }
    return 'Verbinde …';
  }

  buildServerRow() {
    const row = el('div.server-row');
    row.appendChild(el('span', {}, text('Server')));
    const input = el('input', {
      type: 'text', value: this.input.server, spellcheck: 'false',
      autocomplete: 'off', 'aria-label': 'WebSocket-Adresse',
      on: { input: (e) => { this.input.server = e.target.value; } }
    });
    row.appendChild(input);
    row.appendChild(btn('Verbinden', () => {
      const url = this.input.server.trim();
      if (!/^wss?:\/\//.test(url)) {
        toast('Die Adresse muss mit ws:// oder wss:// beginnen.', 'warn');
        return;
      }
      this.game.serverUrl = url;
      this.game.net.url = url;
      this.game.net.shouldReconnect = true;
      this.error = null;
      this.wantAutoResume = true;
      this.showConnecting('Neue Verbindung …');
      try { this.game.net.disconnect(); } catch { /* egal */ }
      this.game.net.connect();
    }, 'btn-ghost'));
    return row;
  }

  buildConnecting() {
    return el('div.screen-card', {},
      el('h2', {}, text(this.connectingLabel || 'Verbinde mit dem Server …')),
      el('p.muted', {}, text(
        'ETERNIA rechnet auf dem Server. Ohne Verbindung gibt es keine Welt — dafür aber auch keine Cheats.'
      )),
      el('div.loading-bar', {}, el('div.loading-bar-fill', { style: { width: '35%' } }))
    );
  }

  /* ---------------------------------------------------------
     Anmelden
     --------------------------------------------------------- */

  buildLogin() {
    const card = el('div.screen-card');
    card.appendChild(el('h2', {}, text('Anmelden')));

    card.appendChild(el('div.auth-tabs', {},
      el('button.tab.is-active', { type: 'button' }, text('Anmelden')),
      el('button.tab', { type: 'button', on: { click: () => this.showRegister() } }, text('Neu hier'))
    ));

    const user = textInput('user', this, {
      autocomplete: 'username', placeholder: 'z. B. wanderer',
      onEnter: () => this.doLogin()
    });
    const pass = textInput('pass', this, {
      password: true, autocomplete: 'current-password', placeholder: 'Passwort',
      onEnter: () => this.doLogin()
    });

    card.appendChild(field('Benutzername', user));
    card.appendChild(field('Passwort', pass));

    card.appendChild(el('div.inline-row', {},
      pendingButton('Anmelden', 'btn-primary', () => this.doLogin()),
      el('span.spacer'),
      btn('Konto anlegen', () => this.showRegister(), 'btn-ghost')
    ));

    card.appendChild(el('p.auth-hint', {}, text(
      'Das Konto gehört dir, die Charaktere auch. Der Server prüft jede Aktion — der Client darf nur fragen.'
    )));

    if (safeGet('eternia.token')) {
      card.appendChild(el('div.inline-row', {},
        btn('Letzte Sitzung fortsetzen', () => {
          this.showConnecting('Sitzung wird fortgesetzt …');
          this.game.net.resume(safeGet('eternia.token'));
        }, 'btn-ghost')
      ));
    }

    setTimeout(() => {
      if (!document.body.contains(user)) return;
      (this.input.user ? pass : user).focus();
    }, 40);
    return card;
  }

  doLogin() {
    const user = this.input.user.trim();
    const pass = this.input.pass;
    if (!USER_RE.test(user)) {
      this.error = 'Nutze 3–20 Zeichen: Buchstaben, Ziffern, Unterstrich (kein Leerzeichen).';
      this.render();
      return;
    }
    if (!pass) {
      this.error = 'Bitte das Passwort eingeben.';
      this.render();
      return;
    }
    safeSet('eternia.lastUser', user);
    this.game.authIntent = 'login';
    this.showConnecting('Anmeldung läuft …');
    this.game.net.login(user, pass);
  }

  /* ---------------------------------------------------------
     Registrieren
     --------------------------------------------------------- */

  buildRegister() {
    const card = el('div.screen-card');
    card.appendChild(el('h2', {}, text('Konto anlegen')));

    card.appendChild(el('div.auth-tabs', {},
      el('button.tab', { type: 'button', on: { click: () => this.showLogin() } }, text('Anmelden')),
      el('button.tab.is-active', { type: 'button' }, text('Neu hier'))
    ));

    card.appendChild(field('Benutzername', textInput('user', this, {
      autocomplete: 'username'
    }), '3–20 Zeichen, ohne Leerzeichen.'));
    card.appendChild(field('Passwort', textInput('pass', this, {
      password: true, autocomplete: 'new-password'
    }), 'Mindestens 6 Zeichen.'));
    card.appendChild(field('Passwort wiederholen', textInput('pass2', this, {
      password: true, autocomplete: 'new-password', onEnter: () => this.doRegister()
    })));

    card.appendChild(el('div.inline-row', {},
      pendingButton('Konto anlegen', 'btn-primary', () => this.doRegister()),
      el('span.spacer'),
      btn('Zurück', () => this.showLogin(), 'btn-ghost')
    ));
    return card;
  }

  doRegister() {
    const user = this.input.user.trim();
    if (!USER_RE.test(user)) {
      this.error = 'Der Benutzername passt nicht: 3–20 Zeichen, Buchstaben, Ziffern, Unterstrich.';
      this.render();
      return;
    }
    if (this.input.pass.length < 6) {
      this.error = 'Das Passwort braucht mindestens 6 Zeichen.';
      this.render();
      return;
    }
    if (this.input.pass !== this.input.pass2) {
      this.error = 'Die beiden Passwörter stimmen nicht überein.';
      this.render();
      return;
    }
    safeSet('eternia.lastUser', user);
    this.game.authIntent = 'register';
    this.showConnecting('Konto wird angelegt …');
    this.game.net.register(user, this.input.pass);
  }

  /* ---------------------------------------------------------
     Charakterauswahl
     --------------------------------------------------------- */

  buildCharacters() {
    const card = el('div.screen-card');
    card.appendChild(el('h2', {}, text('Charakter wählen')));

    if (this.account?.username) {
      card.appendChild(el('p.auth-hint', {}, text(`Konto: ${this.account.username}`)));
    }

    if (!this.characters.length) {
      card.appendChild(el('p.muted', {}, text(
        'Auf diesem Konto liegt noch kein Charakter. Ashenmoor hat aber Platz.'
      )));
      card.appendChild(el('div.inline-row', {},
        btn('Charakter erschaffen', () => this.showCreate(), 'btn-primary'),
        btn('Abmelden', () => this.logout(), 'btn-ghost')
      ));
      return card;
    }

    const grid = el('div.char-select-grid');
    for (const char of this.characters) {
      const cls = classOf(char.cls);
      const role = roleOf(char.cls);
      const node = el('button.char-slot', {
        type: 'button',
        title: `${char.name} — ${cls.name}, Stufe ${char.level}`,
        on: { click: () => this.enter(char) }
      },
        el('span.char-slot-icon', { style: { color: cls.color } }, text(cls.icon)),
        el('span.char-slot-name', {}, text(char.name)),
        el('span.char-slot-meta', {}, text(`${cls.name} · Stufe ${char.level || 1}`)),
        el('span.char-slot-meta', { style: { color: role.color } }, text(role.name)),
        el('span.char-slot-meta', {}, text(`🪙 ${fmtNumber(char.gold || 0)}`))
      );
      attachTooltip(node, () => el('div.tt-item', {},
        el('div.tt-name', {}, text(char.name)),
        el('div.tt-meta', {}, text(`${cls.name} · ${role.name}`)),
        el('div.tt-stat', {}, text('Stufe'), el('strong', {}, text(String(char.level || 1)))),
        el('div.tt-stat', {}, text('Gold'), el('strong', {}, text(fmtNumber(char.gold || 0)))),
        el('div.tt-desc', {}, text('Enter: betreten'))
      ));
      grid.appendChild(node);
    }
    card.appendChild(grid);

    card.appendChild(el('div.inline-row', {},
      btn('Neuer Charakter', () => this.showCreate(), 'btn-ghost'),
      el('span.spacer'),
      btn('Abmelden', () => this.logout(), 'btn-ghost')
    ));
    return card;
  }

  enter(char) {
    if (!char || char.id == null) return;
    this.selectedCharacter = char;
    this.showConnecting(`${char.name} betritt die Welt …`);
    this.game.net.selectCharacter(char.id);
  }

  logout() {
    this.game.disconnect();
    safeRemove('eternia.token');
    this.mode = 'form';
    this.form = 'login';
    this.input.pass = '';
    this.input.pass2 = '';
    this.characters = [];
    this.error = null;
    this.showLogin();
  }

  /* ---------------------------------------------------------
     Charakter erschaffen
     --------------------------------------------------------- */

  buildCreate() {
    const card = el('div.screen-card.wide');
    card.appendChild(el('h2', {}, text('Wer betritt Ashenmoor?')));

    const nameInput = textInput('name', this, {
      maxLength: 16, placeholder: 'z. B. Kaela', onEnter: () => this.doCreate()
    });
    const nameHint = el('span.auth-hint', {}, text('3–16 Zeichen, Buchstabe am Anfang.'));

    card.appendChild(field('Name', nameInput));
    card.appendChild(nameHint);
    nameInput.addEventListener('input', () => this.validateName(nameHint));

    // Klassenauswahl
    const picker = el('div.class-picker');
    for (const id of CLASS_ORDER) {
      const cls = CLASSES[id];
      const role = ROLES[cls.role];
      const isSelected = this.selectedClass === id;
      const node = el('button.class-card' + (isSelected ? '.is-selected' : ''), {
        type: 'button',
        on: {
          click: () => {
            this.selectedClass = id;
            for (const n of picker.children) n.classList.remove('is-selected');
            node.classList.add('is-selected');
            this.renderDetail(detail, id);
          }
        }
      },
        el('div.class-card-head', {},
          el('span.class-card-icon', { style: { color: cls.color } }, text(cls.icon)),
          el('div', {},
            el('span.class-card-name', {}, text(cls.name)),
            el('div.class-card-role', { style: { color: role.color } }, text(`${role.name} · ${cls.armorType}`))
          )
        ),
        el('div.class-card-desc', {}, text(firstSentence(cls.desc))),
        el('div.class-card-stats', {},
          el('span', { title: 'Lebenspunkte' }, text(`❤ ${cls.baseHp}`)),
          el('span', { title: 'Mana' }, text(`✦ ${cls.baseMp}`)),
          el('span', { title: 'Schaden' }, text(`⚔ ${cls.baseDmg}`)),
          el('span', { title: 'Rüstung' }, text(`🛡 ${cls.baseArmor}`))
        )
      );
      picker.appendChild(node);
    }
    card.appendChild(picker);

    const detail = el('div.class-detail');
    card.appendChild(detail);
    this.renderDetail(detail, this.selectedClass);

    card.appendChild(el('div.inline-row', {},
      pendingButton('Betreten', 'btn-primary', () => this.doCreate()),
      el('span.spacer'),
      btn('Zurück', () => {
        if (this.characters.length) this.showCharacters();
        else this.showForm('login');
      }, 'btn-ghost')
    ));

    setTimeout(() => {
      if (!document.body.contains(nameInput)) return;
      nameInput.focus();
      this.validateName(nameHint);
    }, 40);
    return card;
  }

  showForm(form) {
    this.mode = 'form';
    this.form = form;
    this.show();
  }

  validateName(hintNode) {
    const name = this.input.name.trim();
    hintNode.classList.remove('bad', 'ok');
    if (!name) {
      hintNode.textContent = '3–16 Zeichen, Buchstabe am Anfang.';
      return false;
    }
    if (!CHAR_RE.test(name)) {
      hintNode.textContent = 'Ein Buchstabe am Anfang, dann Buchstaben, Ziffern, Leerzeichen, _ oder - (3–16 Zeichen).';
      hintNode.classList.add('bad');
      return false;
    }
    hintNode.textContent = 'Sieht gut aus. Ob der Name frei ist, sagt der Server.';
    hintNode.classList.add('ok');
    return true;
  }

  renderDetail(host, classId) {
    clear(host);
    const cls = CLASSES[classId] || CLASSES.warrior;
    const role = ROLES[cls.role];

    host.appendChild(el('div.class-detail-head', {},
      el('h3', { style: { color: cls.color } }, text(`${cls.icon} ${cls.name}`)),
      el('span.role-tag', { style: { color: role.color } }, text(role.name)),
      el('span.char-class', {}, text(cls.resource))
    ));
    host.appendChild(el('p.class-detail-desc', {}, text(cls.desc)));

    const cols = el('div.class-detail-cols');

    cols.appendChild(el('div', {},
      el('h4', {}, text('Stärken')),
      ...(cls.strengths || []).map(s => el('div.pro', {}, text('+ ' + s)))
    ));

    cols.appendChild(el('div', {},
      el('h4', {}, text('Schwächen')),
      ...(cls.weaknesses || []).map(s => el('div.con', {}, text('− ' + s)))
    ));

    cols.appendChild(el('div', {},
      el('h4', {}, text('Fertigkeiten (Leiste 1–3)')),
      ...(cls.skills || []).slice(0, 3).map(s => el('div.class-skill-row', {},
        el('span.class-skill-icon', {}, text(s.icon)),
        el('div', {},
          el('span.class-skill-name', {}, text(s.name)),
          el('div.muted', {}, text(`${s.cost} Mana · ${s.cd} s`))
        )
      ))
    ));
    host.appendChild(cols);

    const gear = STARTING_GEAR[classId];
    if (gear) {
      host.appendChild(el('div.class-start-gear', {},
        el('span.muted', {}, text('Startausrüstung: ')),
        text(`${Object.keys(gear).length} Teile`)
      ));
    }

    host.appendChild(el('p.hint', {}, text(
      role.id === 'tank' ? 'Tanks halten Schaden. In Gruppen steht man vorn — allein ist das zäh.'
        : role.id === 'healer' ? 'Heiler halten andere am Leben. Allein dauert jeder Kampf länger.'
          : 'Schaden bringt Gegner zu Fall. Schnell, aber ohne Rüstung.'
    )));
  }

  doCreate() {
    const name = this.input.name.trim();
    if (!CHAR_RE.test(name)) {
      this.error = 'Der Name passt nicht: Buchstabe am Anfang, dann Buchstaben, Ziffern, Leerzeichen, _ oder - (3–16 Zeichen).';
      this.render();
      return;
    }
    if (!CLASSES[this.selectedClass]) {
      this.error = 'Bitte eine Klasse wählen.';
      this.render();
      return;
    }
    this.game.authIntent = 'create';
    this.showConnecting('Charakter wird erschaffen …');
    this.game.net.createCharacter(name, this.selectedClass);
  }
}

/* =========================================================
   Ladeanzeige zwischen Auswahl und Welt
   ========================================================= */

/**
 * Der Wechsel in die Welt braucht einen Moment: Gelände bauen, Figuren
 * erzeugen, Texturen backen. Diese Anzeige läuft währenddessen über dem
 * Bildschirm und blendet danach aus.
 *
 * `step` wartet einen Frame ab, damit der Browser wirklich malt — sonst
 * springt die Anzeige von 0 auf 100 und sieht aus wie ein Hänger.
 */
export function worldLoader(label = 'Welt wird gebaut …') {
  const fill = el('div.loading-bar-fill', { style: { width: '4%' } });
  const textNode = el('p.loading-text', {}, text(label));
  const node = el('div.loading-overlay', { role: 'status', 'aria-live': 'polite' },
    el('div.loading-box', {},
      el('div.loading-spinner'),
      textNode,
      el('div.loading-bar', {}, fill)
    )
  );
  document.body.appendChild(node);
  let value = 0.04;

  return {
    set(pct, nextLabel) {
      value = Math.max(value, Math.min(1, pct));
      fill.style.width = (value * 100).toFixed(1) + '%';
      if (nextLabel) textNode.textContent = nextLabel;
    },
    async step(pct, nextLabel) {
      this.set(pct, nextLabel);
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    },
    done() {
      this.set(1);
      node.classList.add('is-done');
      setTimeout(() => node.remove(), 520);
    },
    fail(message) {
      fill.style.background = '#e05a5a';
      textNode.textContent = message || 'Aufbau fehlgeschlagen.';
      node.classList.add('is-done');
      setTimeout(() => node.remove(), 1600);
    }
  };
}

/* =========================================================
   Hilfen
   ========================================================= */

function firstSentence(value) {
  const s = String(value || '');
  const i = s.indexOf('. ');
  return i > 0 ? s.slice(0, i + 1) : s;
}

function safeGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function safeSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* privater Modus */ }
}

function safeRemove(key) {
  try { localStorage.removeItem(key); } catch { /* egal */ }
}
