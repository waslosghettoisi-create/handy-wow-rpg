/**
 * ETERNIA · game/ui/chat.js
 *
 * Chatfenster mit Kanälen, Verlauf, Flüstern, Gruppen- und Gildenchat,
 * Filtern und einem Befehlsparser (/w, /g, /hilfe, /würfel).
 *
 * Der Client filtert nur zur Anzeige; was gesendet wird, entscheidet der
 * Spieler. Der Server prüft Wortfilter, Länge und Sperren.
 */
import { Panel, el, text, clear, fmtTime, btn, toast } from './core.js';

export const CHANNELS = {
  say: { id: 'say', prefix: 'Sagt', color: '#e8e8e8', shortcut: '/s' },
  yell: { id: 'yell', prefix: 'Ruft', color: '#ffd070', shortcut: '/y' },
  party: { id: 'party', prefix: 'Gruppe', color: '#7ad0ff', shortcut: '/g' },
  guild: { id: 'guild', prefix: 'Gilde', color: '#8ad88a', shortcut: '/n' },
  whisper: { id: 'whisper', prefix: 'Flüstert', color: '#d89aff', shortcut: '/w' },
  trade: { id: 'trade', prefix: 'Handel', color: '#ffb070', shortcut: '/h' },
  world: { id: 'world', prefix: 'Welt', color: '#ff8a8a', shortcut: '/welt' },
  system: { id: 'system', prefix: 'System', color: '#9aa8b8', shortcut: null }
};

const MAX_LINES = 300;

export class ChatPanel extends Panel {
  constructor(game) {
    super(game, { id: 'chat', title: 'Chat', icon: '💬', size: 'small' });
    this.messages = [];
    this.channel = 'say';
    this.whisperTarget = null;
    this.filter = null;
  }

  render() {
    clear(this.body);

    // Kanalwahl
    const channelBar = el('div.chat-channels');
    for (const ch of Object.values(CHANNELS)) {
      if (ch.id === 'system') continue;
      const b = el('button.chat-channel-btn' + (this.channel === ch.id ? '.active' : ''), {
        type: 'button',
        style: { color: ch.color },
        title: ch.shortcut || ch.prefix,
        on: {
          click: () => {
            this.channel = ch.id;
            for (const n of channelBar.children) n.classList.remove('active');
            b.classList.add('active');
            this.input?.focus();
          }
        }
      }, text(ch.prefix));
      channelBar.appendChild(b);
    }
    this.body.appendChild(channelBar);

    // Verlauf
    this.logEl = el('div.chat-log', { role: 'log', 'aria-live': 'polite' });
    this.body.appendChild(this.logEl);
    this.repaintLog();

    // Eingabe
    const inputRow = el('div.chat-input-row');
    this.input = el('input.chat-field', {
      type: 'text', maxLength: 255, placeholder: 'Nachricht … (/hilfe für Befehle)',
      on: {
        keydown: (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            this.submit(this.input.value);
            this.input.value = '';
          } else if (e.key === 'Escape') {
            this.input.value = '';
            this.input.blur();
          } else if (e.key === 'ArrowUp') {
            const last = this.history?.[this.history.length - 1];
            if (last) this.input.value = last;
          }
        }
      }
    });
    inputRow.appendChild(this.input);
    inputRow.appendChild(btn('Senden', () => {
      this.submit(this.input.value);
      this.input.value = '';
    }, 'btn-primary'));
    this.body.appendChild(inputRow);

    // Filter
    const filterRow = el('div.chat-filters');
    filterRow.appendChild(btn('Alle', () => { this.filter = null; this.repaintLog(); }, 'btn-ghost'));
    filterRow.appendChild(btn('Kampf', () => { this.filter = 'combat'; this.repaintLog(); }, 'btn-ghost'));
    filterRow.appendChild(btn('Handel', () => { this.filter = 'trade'; this.repaintLog(); }, 'btn-ghost'));
    filterRow.appendChild(btn('Leeren', () => { this.messages = []; this.repaintLog(); }, 'btn-ghost'));
    this.body.appendChild(filterRow);
  }

  history = [];

  submit(raw) {
    const value = (raw || '').trim();
    if (!value) return;
    this.history.push(value);
    if (this.history.length > 30) this.history.shift();

    if (value.startsWith('/')) {
      this.handleCommand(value);
      return;
    }
    this.send(this.channel, value);
  }

  send(channel, textValue, target = null) {
    if (channel === 'whisper') {
      if (!target) {
        toast('Kein Flüsterziel. Nutze /w Name Nachricht.', 'warn');
        return;
      }
      this.game.sendChat(`/w ${target} ${textValue}`);
    } else {
      this.game.sendChat(textValue, channel);
    }
    this.push({ channel, author: this.game.player?.name || 'Du', text: textValue, own: true });
  }

  handleCommand(value) {
    const [cmd, ...rest] = value.slice(1).split(' ');
    const arg = rest.join(' ');
    switch (cmd.toLowerCase()) {
      case 'w':
      case 'flüstern': {
        const [name, ...msg] = rest;
        if (!name || !msg.length) return toast('Nutzung: /w Name Nachricht', 'warn');
        this.whisperTarget = name;
        this.game.sendChat(`/w ${name} ${msg.join(' ')}`);
        this.push({ channel: 'whisper', author: `Du → ${name}`, text: msg.join(' '), own: true });
        break;
      }
      case 'g':
      case 'gruppe':
        this.send('party', arg);
        break;
      case 'n':
      case 'gilde':
        this.send('guild', arg);
        break;
      case 'h':
      case 'handel':
        this.send('trade', arg);
        break;
      case 'hilfe':
        this.push({
          channel: 'system',
          text: 'Befehle: /w Name Text · /g Text · /n Text · /h Text · /würfel 1-100 · /zeit · /wer · /invite Name'
        });
        break;
      case 'würfel':
      case 'roll': {
        const n = Math.max(2, Math.min(1000, parseInt(arg, 10) || 100));
        const roll = 1 + Math.floor(Math.random() * n);
        this.game.sendChat(`/roll ${n}`);
        this.push({ channel: 'system', text: `Du würfelst eine ${n}: ${roll}` });
        break;
      }
      case 'zeit':
        this.push({ channel: 'system', text: `Es ist ${this.game.currentHourString()} Uhr in ${this.game.currentZoneName}.` });
        break;
      case 'wer':
        this.push({ channel: 'system', text: `Spieler online: ${this.game.onlineCount || 1}` });
        break;
      case 'invite':
        if (arg) this.game.sendAction({ type: 'partyInvite', target: arg });
        break;
      case 'verlassen':
        this.game.sendAction({ type: 'partyLeave' });
        break;
      default:
        this.push({ channel: 'system', text: `Unbekannter Befehl: /${cmd}` });
    }
  }

  push(message) {
    this.messages.push({
      ts: Date.now(),
      channel: message.channel || 'system',
      author: message.author || null,
      text: message.text || '',
      own: !!message.own
    });
    if (this.messages.length > MAX_LINES) this.messages.shift();
    this.appendLine(this.messages[this.messages.length - 1]);
    this.game.hud?.pushChat({
      channel: CHANNELS[message.channel]?.prefix || '',
      color: CHANNELS[message.channel]?.color,
      author: message.own ? '' : message.author,
      text: message.text
    });
  }

  appendLine(msg) {
    if (!this.logEl) return;
    if (this.filter === 'combat' && !['system', 'yell'].includes(msg.channel)) return;
    if (this.filter === 'trade' && msg.channel !== 'trade') return;
    const ch = CHANNELS[msg.channel] || CHANNELS.system;
    const line = el('div.chat-entry' + (msg.channel === 'system' ? '.system' : ''));
    line.appendChild(el('span.chat-time', {}, text(fmtTime((new Date(msg.ts).getHours()) + new Date(msg.ts).getMinutes() / 60))));
    line.appendChild(el('span.chat-prefix', { style: { color: ch.color } }, text(`[${ch.prefix}]`)));
    if (msg.author) line.appendChild(el('span.chat-who', {}, text(msg.author + ': ')));
    line.appendChild(el('span.chat-what', {}, text(msg.text)));
    this.logEl.appendChild(line);
    while (this.logEl.children.length > MAX_LINES) this.logEl.firstChild.remove();
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  repaintLog() {
    if (!this.logEl) return;
    clear(this.logEl);
    for (const msg of this.messages) this.appendLine(msg);
  }
}
