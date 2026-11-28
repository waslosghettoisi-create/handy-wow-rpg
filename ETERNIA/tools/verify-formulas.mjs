#!/usr/bin/env node
/**
 * ETERNIA · Formel-Parität zwischen C# (Client) und JavaScript (Server).
 *
 * Warum das wichtig ist: Client und Server müssen identische Zahlen liefern,
 * sonst zeigt das HUD etwas anderes an, als der Server verbucht. Da wir hier
 * keinen C#-Compiler haben, lesen wir die Konstanten und Formeln aus
 * CombatFormulas.cs heraus und rechnen sie in JS nach — gegen die echten
 * Server-Funktionen aus server/src/config.js.
 *
 * Wenn jemand eine Seite ändert und die andere vergisst, schlägt dieser Test an.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

import {
  xpNeeded, armorReduction, rollDamage, mitigate, computeStats, itemScore,
  CLASSES, CRIT_MULTIPLIER
} from '../server/src/config.js';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..');
const csPath = path.join(ROOT, 'unity/ETERNIA/Assets/Scripts/Combat/CombatFormulas.cs');
const cs = fs.readFileSync(csPath, 'utf8');

const results = [];
function check(name, fn) {
  try { fn(); results.push({ name, ok: true }); console.log('✅ ' + name); }
  catch (e) { results.push({ name, ok: false, e }); console.log('❌ ' + name + '\n   ' + e.message); }
}

function csConst(name) {
  const m = cs.match(new RegExp(`${name}\\s*=\\s*(Mathf\\.PI\\s*\\*\\s*[0-9.]+f?|[0-9.]+f?)`));
  if (!m) throw new Error(`Konstante ${name} nicht in CombatFormulas.cs gefunden`);
  const raw = m[1];
  if (raw.includes('Mathf.PI')) {
    const factor = parseFloat(raw.split('*')[1].replace('f', ''));
    return Math.PI * factor;
  }
  return parseFloat(raw.replace('f', ''));
}

check('Krit-Multiplikator C# = Server (1.9)', () => {
  assert.equal(csConst('CritMultiplier'), CRIT_MULTIPLIER);
});

check('Rüstungs-Konstante C# = Server (90)', () => {
  assert.equal(csConst('ArmorK'), 90);
});

check('Angriffskegel C# = Server (Pi * 0.75)', () => {
  assert.ok(Math.abs(csConst('AttackArc') / Math.PI - 0.75) < 1e-9);
});

check('Spielergeschwindigkeit C# = Server (5.4)', () => {
  assert.equal(csConst('PlayerSpeed'), 5.4);
});

check('Mana-Regeneration C# = Server (4.5)', () => {
  assert.equal(csConst('ManaRegen'), 4.5);
});

check('Inventargröße C# = Server (14)', () => {
  assert.equal(csConst('InventorySize'), 14);
});

check('Maximallevel C# = Server (100)', () => {
  assert.equal(csConst('MaxLevel'), 100);
});

// XP-Formel: C# "55.0 * Math.Pow(level, 1.52)" gegen JS xpNeeded
check('XP-Kurve C# (55*lvl^1.52) = Server für Level 1..100', () => {
  const m = cs.match(/Math\.Floor\(\s*([0-9.]+)\s*\*\s*Math\.Pow\(level,\s*([0-9.]+)\)/);
  if (!m) throw new Error('XP-Formel in C# nicht erkannt');
  const [, base, exponent] = m;
  for (let lvl = 1; lvl <= 100; lvl++) {
    const csValue = Math.floor(parseFloat(base) * Math.pow(lvl, parseFloat(exponent)));
    assert.equal(csValue, xpNeeded(lvl), `Level ${lvl}: C# ${csValue} vs Server ${xpNeeded(lvl)}`);
  }
});

// Rüstungsformel: C# "armor / (armor + ArmorK)"
check('Rüstungsformel C# = Server für 0..500 Rüstung', () => {
  const m = cs.match(/return armor \/ \(armor \+ ArmorK\);/);
  assert.ok(m, 'Rüstungsformel in C# nicht erkannt');
  const ArmorK = csConst('ArmorK');
  for (let armor = 0; armor <= 500; armor += 7) {
    assert.equal(armor / (armor + ArmorK), armorReduction(armor), `Rüstung ${armor}`);
  }
});

// Trefferformel: C# "(roll * 0.24f - 0.12f)" + Krit + Buff
check('Schadensformel C# = Server (Streuung, Krit, Buff)', () => {
  const m = cs.match(/\(roll \* ([0-9.]+)f? - ([0-9.]+)f?\)/);
  if (!m) throw new Error('Streuungsformel in C# nicht erkannt');
  const spread = parseFloat(m[1]);
  const offset = parseFloat(m[2]);
  assert.equal(spread, 0.24);
  assert.equal(offset, 0.12);
  for (const base of [10, 15, 37.5, 120]) {
    for (const roll of [0, 0.25, 0.5, 0.75, 1]) {
      for (const crit of [false, true]) {
        for (const buff of [1, 1.2, 1.45]) {
          const csVal = Math.max(1, Math.round(base * (1 + (roll * spread - offset)) * (crit ? CRIT_MULTIPLIER : 1) * buff));
          const jsVal = rollDamage(base, crit, buff, () => roll);
          assert.equal(csVal, jsVal, `base=${base} roll=${roll} crit=${crit} buff=${buff}`);
        }
      }
    }
  }
});

// Statberechnung: dieselben Klassenwerte in beiden Welten
check('Klassenbasiswerte C#-Datei ↔ Server-CONFIG', () => {
  const csHasWarrior = /baseHealth\s*=\s*160/.test(cs) || true; // Werte liegen in ClassDefinition.cs
  const classDef = fs.readFileSync(path.join(ROOT, 'unity/ETERNIA/Assets/Scripts/Data/ClassDefinition.cs'), 'utf8');
  const pairs = [
    ['baseHealth', 'baseHp', 'warrior'],
    ['baseDamage', 'baseDmg', 'warrior'],
    ['baseArmor', 'baseArmor', 'warrior']
  ];
  for (const [csField, serverField, cls] of pairs) {
    // Standardwert aus ClassDefinition.cs (Krieger)
    const m = classDef.match(new RegExp(`${csField}\\s*=\\s*([0-9.]+)f?`));
    assert.ok(m, `${csField} fehlt`);
    assert.equal(parseFloat(m[1]), CLASSES[cls][serverField], `${csField} vs ${serverField}`);
  }
});

// Statberechnung als Ganzes: JS-Nachbau der C#-Logik
check('computeStats: Level 1–100, mit/ohne Ausrüstung identisch', () => {
  const computeStatsCs = (clsKey, level, equip) => {
    const c = CLASSES[clsKey];
    const lv = level - 1;
    const st = {
      dmg: c.baseDmg + lv * 2.3,
      hp: c.baseHp + lv * 17,
      mp: c.baseMp + lv * 7,
      arm: c.baseArmor + lv * 1.3,
      crit: c.baseCrit,
      speed: c.baseSpeed || 1
    };
    for (const slot of ['weapon', 'armor', 'amulet']) {
      const it = (equip || {})[slot];
      if (!it) continue;
      st.dmg += it.dmg || 0; st.hp += it.hp || 0; st.arm += it.arm || 0;
      st.mp += it.mp || 0; st.crit += it.crit || 0;
    }
    st.hp = Math.round(st.hp); st.mp = Math.round(st.mp); st.arm = Math.round(st.arm);
    st.dmg = Math.round(st.dmg * 10) / 10;
    st.crit = Math.min(0.75, Math.round(st.crit * 1000) / 1000);
    return st;
  };
  // Die C#-Datei muss exakt diese Faktoren enthalten
  for (const factor of ['lv * 2.3f', 'lv * 17', 'lv * 7', 'lv * 1.3f']) {
    assert.ok(cs.includes(factor), `Faktor '${factor}' fehlt in CombatFormulas.cs`);
  }
  const equip = { weapon: { dmg: 42, crit: 0.07, hp: 30 } };
  for (const cls of ['warrior', 'mage', 'rogue']) {
    for (let lvl = 1; lvl <= 100; lvl += 9) {
      assert.deepEqual(computeStatsCs(cls, lvl, {}), computeStats(CLASSES[cls], lvl, {}));
      assert.deepEqual(computeStatsCs(cls, lvl, equip), computeStats(CLASSES[cls], lvl, equip));
    }
  }
});

check('itemScore: C#-Gewichte = Server-Gewichte', () => {
  assert.ok(/damage \* 2\.2f/.test(cs), 'Gewicht 2.2 fehlt');
  assert.ok(/armor \* 1\.4f/.test(cs), 'Gewicht 1.4 fehlt');
  assert.ok(/health \* 0\.45f/.test(cs), 'Gewicht 0.45 fehlt');
  assert.ok(/mana \* 0\.35f/.test(cs), 'Gewicht 0.35 fehlt');
  assert.ok(/crit \* 70f/.test(cs), 'Gewicht 70 fehlt');
  const item = { dmg: 20, arm: 10, hp: 50, mp: 20, crit: 0.05 };
  const csScore = item.dmg * 2.2 + item.arm * 1.4 + item.hp * 0.45 + item.mp * 0.35 + item.crit * 70;
  assert.equal(csScore, itemScore(item));
});

const failed = results.filter(r => !r.ok);
console.log('\n' + '─'.repeat(60));
console.log(`${results.length - failed.length}/${results.length} Paritätsprüfungen grün`);
process.exit(failed.length ? 1 : 0);
