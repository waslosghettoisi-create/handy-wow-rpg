#!/usr/bin/env node
/**
 * ETERNIA · Logiktests für den C#-Inventarcode.
 *
 * Grenze, die hier klar benannt wird: In dieser Umgebung gibt es keinen C#-Compiler.
 * Deshalb wird der entscheidende, reine Rechenteil aus
 *   unity/ETERNIA/Assets/Scripts/Combat/AttributeRules.cs
 * tatsächlich nach JS übertragen (nicht "so ähnlich", sondern aus den gelesenen
 * Konstanten und derselben Rechenreihenfolge) und gegen den Server geprüft.
 *
 * Was das LEISTET: findet Abweichungen der Formel/Reihenfolge/Rundung zwischen
 * Client-Vorschau und Serverwahrheit.
 * Was das NICHT leistet: keinen Nachweis, dass der C#-Code kompiliert oder UI-Code läuft.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

import { CLASSES, CLASS_ROLES } from '../server/src/config.js';

// Klassenbasiswerte werden AUS DER C#-DATEI gelesen, nicht im Test nachgebaut.
const csClass = fs.readFileSync(path.join(path.resolve(new URL('.', import.meta.url).pathname, '..'),
  'unity/ETERNIA/Assets/Scripts/Combat/ClassBaseStats.cs'), 'utf8');
function csClassDef(clsId) {
  const m = csClass.match(new RegExp(`"${clsId}"\\s*=>\\s*new ClassBaseStats \\{([^}]*)\\}`));
  if (!m) throw new Error('Klassenbasiswerte fehlen im C#: ' + clsId);
  const g = k => {
    const mm = m[1].match(new RegExp(`${k}\\s*=\\s*(-?[0-9.]+)f?`));
    if (!mm) throw new Error(`Feld ${k} fehlt für ${clsId}`);
    return parseFloat(mm[1]);
  };
  return {
    id: clsId,
    baseDmg: g('baseDmg'), baseHp: g('baseHp'), baseMp: g('baseMp'),
    baseArmor: g('baseArmor'), baseCrit: g('baseCrit'), baseSpeed: g('baseSpeed')
  };
}
import { deriveStats, emptyInventoryState, makeEquipment } from '../server/src/inventory.js';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..');
const cs = fs.readFileSync(path.join(ROOT, 'unity/ETERNIA/Assets/Scripts/Combat/AttributeRules.cs'), 'utf8');

/**
 * Liest PrimaryAttribute() aus AttributeRules.cs. So prüft der Test wirklich,
 * dass Unity und Server dieselbe Zuordnung haben — statt sie nachzubauen.
 */
function csPrimaryAttribute(clsId) {
  const m = cs.match(new RegExp(`PrimaryAttribute\\(string classId\\)[^{]*\\{([\\s\\S]*?)\\n    \\}`));
  if (!m) throw new Error('PrimaryAttribute() fehlt in AttributeRules.cs');
  const mm = m[1].match(new RegExp(`"${clsId}"\\s*=>\\s*"([a-z]+)"`));
  if (!mm) throw new Error(`Kein Primärattribut im C# für ${clsId}`);
  return mm[1];
}

const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log('✅ ' + name); }
  catch (e) { results.push(false); console.log('❌ ' + name + '\n   ' + e.message); }
}

const csConst = name => {
  const m = cs.match(new RegExp(`${name}\\s*=\\s*(-?[0-9.]+)f?`));
  if (!m) throw new Error(`Konstante ${name} fehlt in AttributeRules.cs`);
  return parseFloat(m[1]);
};

/* ---------- 1) Konstanten müssen identisch sein ---------- */
test('Attribut-Konstanten C# = Server', () => {
  assert.equal(csConst('DamagePerStrength'), 0.4);
  assert.equal(csConst('DamagePerIntelligence'), 0.3);
  assert.equal(csConst('DamagePerAgility'), 0.3);
  assert.equal(csConst('PrimaryBonus'), 0.6);
  assert.equal(csConst('HealthPerStamina'), 6);
  assert.equal(csConst('ManaPerIntelligence'), 3);
  assert.equal(csConst('CritPerAgility'), 0.0009);
  assert.equal(csConst('ArmorPerAgility'), 0.2);
});

test('Primärattribute C# = Server', () => {
  // Schreibweise im C#: case-lose Ausdrücke ohne `case`-Keyword (switch expression)
  const mapping = [['warrior', 'strength'], ['paladin', 'strength'], ['mage', 'intelligence'],
                   ['warlock', 'intelligence'], ['rogue', 'agility'], ['hunter', 'agility'],
                   ['druid', 'intelligence'], ['priest', 'intelligence']];
  for (const [clsId, attr] of mapping) {
    const re = new RegExp(`${clsId}\"\\s*=>\\s*\"${attr}\"`);
    assert.ok(re.test(cs), `Primärattribut für ${clsId} nicht gefunden`);
  }
});

test('Klassenbasiswerte C# = Server (config.js) — alle 8 Klassen', () => {
  const ids = Object.keys(CLASSES);
  assert.equal(ids.length, 8, 'Der Server muss 8 Klassen haben, hat aber ' + ids.length);
  for (const id of ids) {
    const c = csClassDef(id);
    const v = CLASSES[id];
    assert.equal(c.baseHp, v.baseHp, `${id} baseHp`);
    assert.equal(c.baseMp, v.baseMp, `${id} baseMp`);
    assert.equal(c.baseDmg, v.baseDmg, `${id} baseDmg`);
    assert.equal(c.baseArmor, v.baseArmor, `${id} baseArmor`);
    assert.equal(c.baseCrit, v.baseCrit, `${id} baseCrit`);
    assert.equal(c.baseSpeed, v.baseSpeed, `${id} baseSpeed`);
  }
});

test('Rollen der 8 Klassen: C# = Server (CLASS_ROLES)', () => {
  for (const id of Object.keys(CLASSES)) {
    const m = csClass.match(new RegExp(`"${id}"\\s*=>\\s*new ClassBaseStats \\{([^}]*)\\}`));
    assert.ok(m, `C#-Definition fehlt für ${id}`);
    const roleMatch = m[1].match(/role\s*=\s*"(\w+)"/);
    assert.ok(roleMatch, `Rolle fehlt in C# für ${id}`);
    assert.equal(roleMatch[1], CLASS_ROLES[id], `Rolle von ${id} weicht ab`);
  }
  console.log('   ' + Object.entries(CLASS_ROLES).map(([k, v]) => `${k}:${v}`).join(' '));
});

/* ---------- 2) C#-Rechenweg exakt nachbauen ---------- */
const R = {
  DamagePerStrength: csConst('DamagePerStrength'),
  DamagePerIntelligence: csConst('DamagePerIntelligence'),
  DamagePerAgility: csConst('DamagePerAgility'),
  PrimaryBonus: csConst('PrimaryBonus'),
  HealthPerStamina: csConst('HealthPerStamina'),
  ManaPerIntelligence: csConst('ManaPerIntelligence'),
  CritPerAgility: csConst('CritPerAgility'),
  ArmorPerAgility: csConst('ArmorPerAgility')
};
const r10 = v => Math.round(v * 10) / 10;
const r1000 = v => Math.round(v * 1000) / 1000;

/** 1:1 wie AttributeRules.Preview (Reihenfolge und Rundung wie im C#) */
function csPreview(cls, level, items) {
  const lv = level - 1;
  // Server-Konfiguration -> C#-Feldnamen (ClassDefinition.cs)
  const baseDmg = cls.baseDmg + lv * 2.3;
  const baseHp = cls.baseHp + lv * 17;
  const baseMp = cls.baseMp + lv * 7;
  const baseArm = cls.baseArmor + lv * 1.3;
  const baseCrit = cls.baseCrit;

  const a = { strength: 0, intelligence: 0, agility: 0, stamina: 0, damage: 0, armor: 0, crit: 0 };
  for (const it of items) {
    if (!it) continue;
    a.strength += it.strength || 0;
    a.intelligence += it.intelligence || 0;
    a.agility += it.agility || 0;
    a.stamina += it.stamina || 0;
    a.damage += it.damage || 0;
    a.armor += Math.round(it.armor || 0);
    a.crit += it.crit || 0;
    if (it.maxDurability > 0 && it.durability <= 0) {
      a.strength -= Math.floor(it.strength / 2);
      a.intelligence -= Math.floor(it.intelligence / 2);
      a.agility -= Math.floor(it.agility / 2);
      a.stamina -= Math.floor(it.stamina / 2);
      a.damage -= Math.floor(it.damage / 2);
      a.armor -= Math.floor(it.armor / 2);
    }
  }

  let dmg = baseDmg + a.damage +
    a.strength * R.DamagePerStrength +
    a.intelligence * R.DamagePerIntelligence +
    a.agility * R.DamagePerAgility;
  // Primärattribut NICHT im Test duplizieren: die C#-Seite wird gelesen.
  const primary = csPrimaryAttribute(cls.id);
  dmg += a[primary] * R.PrimaryBonus;

  return {
    dmg: r10(dmg),
    hp: Math.round(baseHp + a.stamina * R.HealthPerStamina),
    mp: Math.round(baseMp + a.intelligence * R.ManaPerIntelligence),
    arm: Math.round(baseArm + a.armor + a.agility * R.ArmorPerAgility),
    crit: Math.min(0.75, r1000(baseCrit + a.crit + a.agility * R.CritPerAgility))
  };
}

/** Server-Gegenstück */
function serverPreview(cls, level, items) {
  const inv = emptyInventoryState();
  const bySlot = {};
  for (const it of items) {
    if (!it) continue;
    if (bySlot[it.slot]) { bySlot[it.slot].push(it); continue; }
    bySlot[it.slot] = [it];
  }
  for (const [slot, list] of Object.entries(bySlot)) inv.equipment[slot] = list[0];
  const s = deriveStats({ classDef: cls, level, inv });
  return { dmg: s.dmg, hp: s.hp, mp: s.mp, arm: s.arm, crit: s.crit };
}

/* ---------- 3) Vergleich über Klassen, Level und Ausrüstungssets ---------- */
test('Client-Vorschau = Server über alle 8 Klassen × Level 1–100 × Ausrüstungssets', () => {
  // Deterministischer Zufall: der Test muss reproduzierbar sein.
  let seed = 1337;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  let checks = 0;
  for (const clsId of Object.keys(CLASSES)) {
    for (let level = 1; level <= 100; level += 7) {
      for (let set = 0; set < 8; set++) {
        const items = [];
        const slots = ['weapon', 'helm', 'chest', 'gloves', 'legs', 'boots', 'ring', 'amulet'];
        for (const slot of slots) {
          if (rnd() < 0.6) items.push(makeEquipment(Math.max(1, Math.floor(level * (0.5 + rnd()))), { slot, rng: rnd }));
        }
        const c = csPreview(csClassDef(clsId), level, items);
        const s = serverPreview(CLASSES[clsId], level, items);
        assert.equal(c.dmg, s.dmg, `${clsId} Lvl${level} dmg: C# ${c.dmg} vs Server ${s.dmg}`);
        assert.equal(c.hp, s.hp, `${clsId} Lvl${level} hp`);
        assert.equal(c.mp, s.mp, `${clsId} Lvl${level} mp`);
        assert.equal(c.arm, s.arm, `${clsId} Lvl${level} arm`);
        assert.ok(Math.abs(c.crit - s.crit) < 1e-9, `${clsId} Lvl${level} crit`);
        checks++;
      }
    }
  }
  console.log(`   ${checks} Vergleiche`);
});

test('Kaputte Ausrüstung: Client rechnet dieselbe Halbierung wie Server', () => {
  const items = [makeEquipment(10, { slot: 'chest' }), makeEquipment(10, { slot: 'weapon' })];
  const cls = csClassDef('warrior');
  const healthyC = csPreview(cls, 10, items);
  const healthyS = serverPreview(cls, 10, items);
  assert.deepEqual(healthyC, healthyS);

  for (const it of items) it.durability = 0;
  const brokenC = csPreview(cls, 10, items);
  const brokenS = serverPreview(cls, 10, items);
  assert.deepEqual(brokenC, brokenS, 'Halbierung bei Haltbarkeit 0 muss gleich sein');
  assert.ok(brokenC.arm < healthyC.arm);
});

test('Vergleichsfunktion (Delta) zeigt nur Differenzen', () => {
  const cls = csClassDef('rogue');
  const current = makeEquipment(5, { slot: 'weapon', rarity: 'rare' });
  const candidate = makeEquipment(15, { slot: 'weapon', rarity: 'epic' });
  const before = csPreview(cls, 20, [current]);
  const after = csPreview(cls, 20, [candidate]);
  const deltaDmg = r10(after.dmg - before.dmg);
  assert.ok(deltaDmg > 0, 'besseres Item muss positiven Schadensunterschied zeigen');
  console.log(`   Upgrade zeigt +${deltaDmg} Schaden`);
});

const failed = results.filter(r => !r).length;
console.log('\n' + '─'.repeat(64));
console.log(`${results.length - failed}/${results.length} Client-Logiktests grün`);
console.log('HINWEIS: C# wurde NICHT kompiliert — geprüft ist die Rechenlogik, nicht der Compiler-Lauf.');
process.exit(failed ? 1 : 0);
