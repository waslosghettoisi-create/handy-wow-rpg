/**
 * ETERNIA · game/ui/map.js
 *
 * Weltkarte und Minikarte.
 *
 * Die Karte wird aus den Zonendaten gezeichnet (kein Bild): Biome als
 * Flächen, Orte als Symbole, Wege als Linien, Nebel des Krieges für noch
 * nicht besuchte Zonen. Zoomen, Ziehen, Wegpunkte setzen.
 *
 * Der Server liefert die Zonen-ID und die Spielerposition; alles andere ist
 * Darstellung.
 */
import { Panel, el, text, clear, btn, toast, fmtNumber } from './core.js';
import { ZONES, ZONE_ORDER, BIOMES, WORLD_EXTENT, biomeOf, zoneAt, pointsOfKind } from '../data/zones.js';

const ICONS = {
  town: '🏘', dungeon: '🏰', boss: '☠', raid: '🔥', camp: '⛺',
  shrine: '⛩', landmark: '🗿', ruin: '🏚'
};

export class MapPanel extends Panel {
  constructor(game) {
    super(game, { id: 'map', title: 'Karte', icon: '🗺', size: 'full' });
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.dragging = false;
    this.waypoints = [];
    this.showAll = false;
    this.layer = 'world';
  }

  render() {
    clear(this.body);
    const wrap = el('div.map-wrap');

    const toolbar = el('div.map-toolbar');
    toolbar.appendChild(el('h3', {}, text('Weltkarte')));
    toolbar.appendChild(btn('+', () => { this.scale = Math.min(4, this.scale * 1.25); this.draw(); }, 'btn-ghost'));
    toolbar.appendChild(btn('−', () => { this.scale = Math.max(0.5, this.scale / 1.25); this.draw(); }, 'btn-ghost'));
    toolbar.appendChild(btn('Zentrieren', () => {
      this.offsetX = 0; this.offsetY = 0; this.scale = 1; this.draw();
    }, 'btn-ghost'));
    toolbar.appendChild(btn(this.showAll ? 'Nur bekannt' : 'Alles zeigen', () => {
      this.showAll = !this.showAll;
      this.render();
    }, 'btn-ghost'));
    wrap.appendChild(toolbar);

    const canvasWrap = el('div.map-canvas-wrap');
    this.canvas = el('canvas.map-canvas', { width: 1200, height: 800 });
    this.ctx = this.canvas.getContext('2d');
    canvasWrap.appendChild(this.canvas);
    this.cursor = el('div.map-cursor');
    canvasWrap.appendChild(this.cursor);
    wrap.appendChild(canvasWrap);

    const legend = el('div.map-legend');
    for (const [kind, icon] of Object.entries(ICONS)) {
      legend.appendChild(el('span.legend-item', {}, text(`${icon} ${kindLabel(kind)}`)));
    }
    wrap.appendChild(legend);

    this.body.appendChild(wrap);

    this.body.appendChild(this.buildInfoBar());
    this.attachInteraction();
    this.draw();
  }

  buildInfoBar() {
    const bar = el('div.map-info');
    const zone = this.game.currentZone || ZONES.ashenfall;
    const biome = biomeOf(zone);
    bar.appendChild(el('div.info-block', {},
      el('h4', {}, text(zone.name)),
      el('p', {}, text(zone.description || ''))
    ));
    bar.appendChild(el('div.info-block', {},
      el('h4', {}, text('Gebiet')),
      el('div.kv', {}, text('Biom: ' + biome.name)),
      el('div.kv', {}, text('Stufen: ' + zone.levelRange.join('–'))),
      el('div.kv', {}, text('Empfohlen: ' + zone.recommendedLevel)),
      el('div.kv', {}, text(zone.pvp ? 'PvP aktiv' : 'Kein PvP'))
    ));
    bar.appendChild(el('div.info-block', {},
      el('h4', {}, text('Orte')),
      ...zone.points.map(p => el('div.kv.point-row', {
        on: { click: () => this.markWaypoint(p) }
      }, text(`${ICONS[p.kind] || '•'} ${p.name} (${p.x}, ${p.z})`)))
    ));
    bar.appendChild(el('div.info-block', {},
      el('h4', {}, text('Wegpunkte')),
      ...(this.waypoints.length ? this.waypoints.map(w =>
        el('div.kv', {}, text(`${w.name} (${w.x}, ${w.z})`))) : [el('div.kv', {}, text('Keine gesetzt — klicke einen Ort an.'))])
    ));
    return bar;
  }

  markWaypoint(point) {
    this.waypoints.push({ name: point.name, x: point.x, z: point.z });
    if (this.waypoints.length > 8) this.waypoints.shift();
    this.game.setWaypoint?.({ x: point.x, z: point.z, name: point.name });
    toast(`Wegpunkt: ${point.name}`, 'info');
    this.draw();
    this.render();
  }

  attachInteraction() {
    const c = this.canvas;
    let start = null;
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.scale = Math.max(0.5, Math.min(4, this.scale * (e.deltaY > 0 ? 0.9 : 1.1)));
      this.draw();
    }, { passive: false });

    c.addEventListener('pointerdown', (e) => {
      start = { x: e.clientX, y: e.clientY, ox: this.offsetX, oy: this.offsetY };
      c.setPointerCapture(e.pointerId);
      this.dragging = true;
    });
    c.addEventListener('pointermove', (e) => {
      if (!start) return;
      this.offsetX = start.ox + (e.clientX - start.x);
      this.offsetY = start.oy + (e.clientY - start.y);
      this.draw();
    });
    c.addEventListener('pointerup', (e) => {
      const moved = start ? Math.hypot(e.clientX - start.x, e.clientY - start.y) : 0;
      this.dragging = false;
      start = null;
      if (moved < 5) this.handleClick(e);
    });
  }

  handleClick(e) {
    const rect = this.canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const world = this.screenToWorld(cx, cy);
    const zone = zoneAt(world.x, world.z);
    if (!zone) {
      toast('Unbekanntes Gebiet — dort war noch niemand.', 'warn');
      return;
    }
    this.game.setWaypoint?.({ x: world.x, z: world.z, name: zone.name });
    this.waypoints.push({ x: world.x, z: world.z, name: `${zone.name} (${Math.round(world.x)}, ${Math.round(world.z)})` });
    if (this.waypoints.length > 8) this.waypoints.shift();
    this.draw();
  }

  worldToScreen(x, z) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const sx = WORLD_EXTENT.width / Math.min(W, H * 1.4);
    const cx = W / 2 + this.offsetX;
    const cy = H / 2 + this.offsetY;
    return [
      cx + (x - WORLD_EXTENT.width / 2 - WORLD_EXTENT.minX) * this.scale / 1.6,
      cy + (z - WORLD_EXTENT.depth / 2 - WORLD_EXTENT.minZ) * this.scale / 1.6
    ];
  }

  screenToWorld(sx, sy) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const cx = W / 2 + this.offsetX;
    const cy = H / 2 + this.offsetY;
    const x = (sx - cx) * 1.6 / this.scale + WORLD_EXTENT.width / 2 + WORLD_EXTENT.minX;
    const z = (sy - cy) * 1.6 / this.scale + WORLD_EXTENT.depth / 2 + WORLD_EXTENT.minZ;
    return { x, z };
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.fillStyle = '#0a0d12';
    ctx.fillRect(0, 0, W, H);

    // Zonenflächen
    for (const id of ZONE_ORDER) {
      const zone = ZONES[id];
      const biome = biomeOf(zone);
      const [x0, y0] = this.worldToScreen(zone.bounds.minX, zone.bounds.minZ);
      const [x1, y1] = this.worldToScreen(zone.bounds.maxX, zone.bounds.maxZ);
      const w = x1 - x0;
      const h = y1 - y0;
      const visited = this.game.visitedZones?.has?.(id) || id === 'ashenfall' || this.showAll;
      ctx.globalAlpha = visited ? 1 : 0.28;
      const grad = ctx.createLinearGradient(x0, y0, x0 + w, y0 + h);
      grad.addColorStop(0, biome.ground[0]);
      grad.addColorStop(1, biome.ground[1]);
      ctx.fillStyle = grad;
      ctx.fillRect(x0, y0, w, h);

      // Gitterlinien
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let gx = x0; gx < x1; gx += 40 * this.scale) {
        ctx.beginPath(); ctx.moveTo(gx, y0); ctx.lineTo(gx, y1); ctx.stroke();
      }
      for (let gy = y0; gy < y1; gy += 40 * this.scale) {
        ctx.beginPath(); ctx.moveTo(x0, gy); ctx.lineTo(x1, gy); ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(220,200,150,0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x0, y0, w, h);

      // Zonenname
      ctx.globalAlpha = visited ? 0.85 : 0.4;
      ctx.fillStyle = '#e8e0c8';
      ctx.font = `${Math.round(18 * Math.max(0.7, this.scale))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(zone.name, x0 + w / 2, y0 + 26 * Math.max(0.7, this.scale));

      // Orte
      if (visited) {
        for (const p of zone.points) {
          const [px, py] = this.worldToScreen(p.x, p.z);
          ctx.font = '20px system-ui, sans-serif';
          ctx.fillText(ICONS[p.kind] || '•', px, py);
          ctx.font = '12px system-ui, sans-serif';
          ctx.fillStyle = 'rgba(240,236,220,0.8)';
          ctx.fillText(p.name, px, py + 16);
          ctx.fillStyle = '#e8e0c8';
        }
      }
    }
    ctx.globalAlpha = 1;

    // Wege zwischen verbundenen Orten
    ctx.strokeStyle = 'rgba(220,190,120,0.35)';
    ctx.setLineDash([8, 6]);
    for (const zone of Object.values(ZONES)) {
      const town = zone.points.find(p => p.kind === 'town');
      if (!town) continue;
      for (const p of zone.points) {
        if (p.kind === 'dungeon' || p.kind === 'raid' || p.kind === 'camp') {
          const [ax, ay] = this.worldToScreen(town.x, town.z);
          const [bx, by] = this.worldToScreen(p.x, p.z);
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        }
      }
    }
    ctx.setLineDash([]);

    // Übergänge zwischen Zonen. Sie werden nur für die eigene Zone beschriftet:
    // Wo man steht, weiß man; ein Dutzend fremder Namen auf einer Karte wäre
    // Rauschen. Unbekannte Zonen zeigen ihre Empfehlungsstufe statt des Namens
    // — sonst läuft man ahnungslos in eine Zone, die einen sofort umlegt.
    for (const zone of Object.values(ZONES)) {
      for (const link of zone.links || []) {
        const target = ZONES[link.to];
        if (!target) continue;
        const [ax, ay] = this.worldToScreen(link.at.x, link.at.z);
        const here = zone.id === (this.game.currentZone?.id || 'ashenfall');
        ctx.fillStyle = here ? '#d8b060' : 'rgba(216,176,96,0.45)';
        ctx.beginPath();
        ctx.arc(ax, ay, here ? 5 : 3, 0, Math.PI * 2);
        ctx.fill();
        if (!here) continue;
        // Der Sperrstatus kommt vom Server (`zoneLinks`), die Stufe aus der
        // Zonendefinition. `link.level` gibt es NICHT — die Übergänge in
        // `data/zones.js` tragen nur `to`, `at` und `direction`.
        const blocked = this.game.zoneLinks?.find?.(l => l.to === link.to)?.blocked;
        const need = target.recommendedLevel ?? link.levelHint;
        const label = blocked && need ? `${target.name} (Stufe ${need})` : target.name;
        ctx.font = '11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = blocked ? '#c87070' : '#e8d8b0';
        ctx.fillText(label, ax, ay - 9);
        ctx.textAlign = 'left';
      }
    }

    // Wegpunkte
    for (const wp of this.waypoints) {
      const [wx, wy] = this.worldToScreen(wp.x, wp.z);
      ctx.strokeStyle = '#ffd060';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(wx, wy - 10);
      ctx.lineTo(wx + 8, wy);
      ctx.lineTo(wx, wy + 10);
      ctx.lineTo(wx - 8, wy);
      ctx.closePath();
      ctx.stroke();
    }

    // Spieler
    const player = this.game.playerPosition;
    if (player) {
      const [px, py] = this.worldToScreen(player.x, player.z);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(this.game.cameraYaw || 0);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(7, 7);
      ctx.lineTo(0, 3);
      ctx.lineTo(-7, 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      // Blickkreis
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.arc(px, py, 26, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Maßstab
    ctx.fillStyle = 'rgba(230,220,200,0.7)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    const metersPerPx = 1.6 / this.scale;
    ctx.fillText(`1 Kästchen ≈ ${Math.round(40 * metersPerPx)} m`, 18, H - 20);
  }
}

function kindLabel(kind) {
  return ({
    town: 'Stadt', dungeon: 'Verlies', boss: 'Boss', raid: 'Raid',
    camp: 'Lager', shrine: 'Schrein', landmark: 'Ort', ruin: 'Ruine'
  })[kind] || kind;
}

/* =========================================================
   Minikarte (Canvas, im HUD genutzt)
   ========================================================= */

export class MinimapRenderer {
  constructor(game) {
    this.game = game;
    this.zoom = 1;
    this.rotationLock = false;
  }

  /**
   * Zeichnet die Umgebung in ein Canvas.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} size Kantenlänge in Pixeln
   */
  draw(ctx, size) {
    const game = this.game;
    const zone = game.currentZone || ZONES.ashenfall;
    const biome = biomeOf(zone);
    const p = game.playerPosition || { x: 0, z: 0 };
    const range = 55 / this.zoom;
    const scale = (size / 2 - 6) / range;

    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
    ctx.clip();

    // Grundfläche
    ctx.fillStyle = biome.ground[0];
    ctx.fillRect(0, 0, size, size);

    const toS = (x, z) => [
      size / 2 + (x - p.x) * scale,
      size / 2 + (z - p.z) * scale
    ];

    // Biomflecken
    ctx.globalAlpha = 0.35;
    for (let i = 0; i < 22; i++) {
      const a = i * 2.399;
      const r = 8 + i * 2.1;
      const [sx, sy] = toS(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r);
      ctx.fillStyle = i % 2 === 0 ? biome.ground[1] : biome.accent;
      ctx.beginPath();
      ctx.arc(sx, sy, 22 * scale / 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Orte
    for (const point of zone.points) {
      const [sx, sy] = toS(point.x, point.z);
      if (sx < -40 || sy < -40 || sx > size + 40 || sy > size + 40) continue;
      ctx.fillStyle = point.kind === 'town' ? '#e0c070'
        : point.kind === 'dungeon' ? '#a08ac8'
          : point.kind === 'boss' ? '#d84a4a'
            : point.kind === 'raid' ? '#ff7a2a' : '#c8c0a0';
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Gegner
    for (const e of game.nearbyEnemies || []) {
      const [sx, sy] = toS(e.x, e.z);
      ctx.fillStyle = e.boss ? '#ff4a4a' : e.elite ? '#ff9a3a' : '#d64545';
      ctx.beginPath();
      ctx.arc(sx, sy, e.boss ? 6 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Verbündete
    for (const m of game.nearbyAllies || []) {
      const [sx, sy] = toS(m.x, m.z);
      ctx.fillStyle = '#5ad0ff';
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ressourcen
    for (const r of game.nearbyResources || []) {
      const [sx, sy] = toS(r.x, r.z);
      if (sx < 0 || sy < 0 || sx > size || sy > size) continue;
      ctx.fillStyle = r.color || '#8ad86a';
      ctx.fillRect(sx - 2, sy - 2, 4, 4);
    }

    // Wegpunkt
    if (game.waypoint) {
      const [sx, sy] = toS(game.waypoint.x, game.waypoint.z);
      ctx.strokeStyle = '#ffd060';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 8);
      ctx.lineTo(sx + 6, sy);
      ctx.lineTo(sx, sy + 8);
      ctx.lineTo(sx - 6, sy);
      ctx.closePath();
      ctx.stroke();
    }

    // Spieler
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(game.cameraYaw || 0);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#1a2a3a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Blickfeldkegel
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(size / 2, size / 2);
    ctx.arc(size / 2, size / 2, size / 2, -Math.PI / 3 + (game.cameraYaw || 0), Math.PI / 3 + (game.cameraYaw || 0));
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.restore();

    // Rand
    ctx.strokeStyle = 'rgba(210,190,140,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
    ctx.stroke();
  }
}
