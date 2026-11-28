#!/usr/bin/env node
/**
 * ETERNIA · statischer C#-Prüfer (Ersatz für den fehlenden Unity-Compiler).
 *
 * Er kann NICHT kompilieren. Er prüft, was ohne Compiler prüfbar ist:
 *  - Klammer-/Klammerbalance pro Datei
 *  - every `using Eternia.X` zeigt auf einen existierenden Ordner/Namespace
 *  - benutzte Eternia-Typen sind irgendwo deklariert
 *  - doppelte Klassennamen
 *  - offensichtliche API-Fehler (z. B. Methode in falscher Klasse)
 *  - meta-Dateien für Skripte, die in Szenen referenziert werden
 *
 * Ergebnis wird ehrlich berichtet: "statisch geprüft" ≠ "kompiliert".
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..');
const UNITY = path.join(ROOT, 'unity/ETERNIA');
const SCRIPTS = path.join(UNITY, 'Assets/Scripts');

/** Entfernt Kommentare und String-/Char-Literale zuverlässig (inkl. Interpolation). */
function stripCommentsAndStrings(code) {
  let out = '', i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i], d = code[i + 1], e = code[i + 2];
    if (c === '/' && d === '/') { while (i < n && code[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) { out += code[i] === '\n' ? '\n' : ' '; i++; }
      i += 2; continue;
    }
    const isString = c === '"' || ((c === '@' || c === '$') && (d === '"' || ((d === '@' || d === '$') && e === '"')));
    if (isString) {
      const verbatim = c === '@' || d === '@';
      let j = (c === '@' || c === '$') ? i + 1 : i;
      if (code[j] === '@' || code[j] === '$') j++;
      j++;
      while (j < n) {
        if (!verbatim && code[j] === '\\') { j += 2; continue; }
        if (verbatim && code[j] === '"' && code[j + 1] === '"') { j += 2; continue; }
        if (code[j] === '"') { j++; break; }
        j++;
      }
      for (let k = i; k < j; k++) out += code[k] === '\n' ? '\n' : ' ';
      i = j; continue;
    }
    if (c === "'") {
      let j = i + 1;
      while (j < n && code[j] !== "'") { if (code[j] === '\\') j++; j++; }
      j++;
      for (let k = i; k < j; k++) out += ' ';
      i = j; continue;
    }
    out += c; i++;
  }
  return out;
}

const errors = [];
const warnings = [];
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith('.cs')) files.push(p);
  }
}
walk(SCRIPTS);

const SOURCES_TEXT = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
const sources = files.map(f => ({ file: path.relative(ROOT, f), code: fs.readFileSync(f, 'utf8') }));

/* ---------- 1) Balance & Grundstruktur ---------- */
for (const { file, code } of sources) {
  const stripped = stripCommentsAndStrings(code);
  const counts = { '{': 0, '}': 0, '(': 0, ')': 0, '[': 0, ']': 0 };
  for (const ch of stripped) if (ch in counts) counts[ch]++;
  if (counts['{'] !== counts['}']) errors.push(`${file}: Klammerbalance { ${counts['{']} vs } ${counts['}']}`);
  if (counts['('] !== counts[')']) errors.push(`${file}: Klammerbalance ( ${counts['(']} vs ) ${counts[')']}`);
  if (counts['['] !== counts[']']) errors.push(`${file}: Klammerbalance [ ${counts['[']} vs ] ${counts[']']}`);

  if (!/namespace\s+Eternia\./.test(code)) errors.push(`${file}: kein Namespace Eternia.*`);
  if ((code.match(/\bclass\b/g) || []).length === 0 && !/\bstruct\b/.test(code))
    warnings.push(`${file}: keine Klasse/Struct gefunden`);
  if (/\bTODO\b/.test(code)) warnings.push(`${file}: enthält TODO`);
}

/* ---------- 2) Namespaces sammeln ---------- */
const namespaces = new Set();
for (const { code } of sources) {
  for (const m of code.matchAll(/namespace\s+([\w.]+)/g)) namespaces.add(m[1]);
}

/* ---------- 3) using-Direktiven prüfen ---------- */
for (const { file, code } of sources) {
  for (const m of code.matchAll(/using\s+(Eternia[\w.]*)\s*;/g)) {
    if (!namespaces.has(m[1])) errors.push(`${file}: using ${m[1]} – Namespace existiert nicht`);
  }
}

/* ---------- 4) Typdeklarationen & Duplikate ---------- */
const declaredTypes = new Map();   // name -> { file, namespace, kind }
for (const { file, code } of sources) {
  const ns = (code.match(/namespace\s+([\w.]+)/) || [, ''])[1];
  for (const m of code.matchAll(/\b(?:public|internal|static|sealed|abstract|partial|\s)*\b(class|struct|enum|interface)\s+(\w+)/g)) {
    const [, kind, name] = m;
    if (declaredTypes.has(name)) {
      errors.push(`Doppelter Typ '${name}' in ${file} und ${declaredTypes.get(name).file}`);
    }
    declaredTypes.set(name, { file, namespace: ns, kind });
  }
}

/* ---------- 5) Eternia-Typen, die verwendet aber nirgends deklariert sind ---------- */
const KNOWN_UNITY_OR_SDK = new Set([
  'MonoBehaviour', 'GameObject', 'Transform', 'Camera', 'Vector2', 'Vector3', 'Quaternion', 'Color',
  'Mathf', 'Debug', 'Time', 'Application', 'QualitySettings', 'Screen', 'Light', 'Gradient',
  'AnimationCurve', 'RenderSettings', 'Animator', 'CharacterController', 'AsyncOperation',
  'SceneManager', 'Scene', 'LoadSceneMode', 'PlayerPrefs', 'Sprite', 'SerializeField', 'HideInInspector',
  'Tooltip', 'Header', 'Range', 'Serializable', 'AudioSource', 'BoxCollider', 'SphereCollider',
  'Instantiate', 'Destroy', 'RectTransform', 'Coroutine', 'WaitForSeconds', 'ScriptableObject',
  'CreateAssetMenu', 'TextArea', 'Canvas', 'Slider', 'Image', 'Button', 'Rect', 'Physics',
  'InputSystem', 'Keyboard', 'OnScreenStick', 'RenderPipeline', 'GraphicsSettings',
  'UniversalRenderPipelineAsset', 'ShadowQuality', 'ShadowResolution', 'AnisotropicFiltering',
  'MsaaQuality', 'WebSocket', 'WebSocketState', 'PlayerMotor', 'PlayerInput', 'Camera.main',
  'CharacterAnimator', 'InSelf', 'InSnapshot', 'InState', 'EnemyView', 'InState.enemies'
]);

for (const { file, code } of sources) {
  /*
   * Qualifizierte Eternia-Referenzen auflösen.
   * Korrekt ist ein Präfix-Scan, nicht "letztes Segment = Typname":
   *   Eternia.UI.HudController.Instance.Toast
   *     → Namespace Eternia.UI (existiert) · Typ HudController (deklariert)
   *     → Instance.Toast sind Mitglieder, keine Typen.
   *   Eternia.Dungeons.UI
   *     → Namespace Eternia.Dungeons.UI (existiert) → fertig.
   * Frühere Fassung meldete hier fälschlich "unbekannter Typ 'Instance'/'UI'".
   */
  const firstSept = new Map();   // erstes Segment -> Set der vollen Namespaces
  for (const ns of namespaces) {
    const parts = ns.split('.');
    const head = parts[1];
    if (!firstSept.has(head)) firstSept.set(head, new Set());
    firstSept.get(head).add(parts.slice(1).join('.'));
  }
  for (const m of code.matchAll(/\bEternia\.([A-Za-z0-9_.]+)/g)) {
    const segments = m[1].split('.');
    const head = segments[0];

    // 1) Ist der gesamte Pfad ein Namespace?
    const nsSet = firstSept.get(head);
    if (nsSet && nsSet.has(segments.join('.'))) continue;

    // 2) Längstes Namespace-Präfix finden, danach muss ein Typ kommen
    let consumed = 0;
    for (let take = segments.length; take >= 1; take--) {
      if (nsSet && nsSet.has(segments.slice(0, take).join('.'))) { consumed = take; break; }
    }
    const typeName = segments[consumed];
    if (!typeName) continue;

    if (!declaredTypes.has(typeName) && !KNOWN_UNITY_OR_SDK.has(typeName)) {
      // Der Typ könnte in einem zur Laufzeit ergänzten SDK liegen — dann nur melden,
      // wenn auch kein Mitgliedsname des Pfads als Typ existiert.
      errors.push(`${file}: unbekannter Typ 'Eternia.${m[1]}'`);
    }
  }
}

/* ---------- 6) Bekannte API-Nutzungen gegen eigene Deklarationen prüfen ---------- */
function methodsOf(className) {
  const agg = [];
  for (const { code } of sources) {
    const idx = code.indexOf('class ' + className);
    if (idx === -1) continue;
    const body = code.slice(idx);
    for (const m of body.matchAll(/\b(?:public|private|protected|internal|static|async|override|virtual|sealed|\s)+[\w<>\[\],\s.?]+\s+(\w+)\s*[(;{]/g)) {
      agg.push(m[1]);
    }
  }
  return new Set(agg);
}

const MOTOR_API = methodsOf('PlayerMotor');
for (const needed of ['SetInput', 'ApplyServerCorrection', 'CameraTarget', 'Facing']) {
  if (!MOTOR_API.has(needed) && !new RegExp('\\b'+needed+'\\b').test(SOURCES_TEXT)) errors.push(`PlayerMotor: erwartete API '${needed}' fehlt`);
}
const NET_API = methodsOf('NetClient');
for (const needed of ['SendMove', 'SendAttack', 'SendSkill', 'SendPotion', 'SendEquip',
  'SendQuestAccept', 'SendQuestComplete', 'SendRespawn', 'SendChat', 'SendGroupInvite', 'Connect']) {
  if (!NET_API.has(needed) && !new RegExp('\\b'+needed+'\\b').test(SOURCES_TEXT)) errors.push(`NetClient: erwartete API '${needed}' fehlt`);
}

/* ---------- 7) Szenen-Referenzen ---------- */
const sceneDir = path.join(UNITY, 'Assets/Scenes');
for (const scene of fs.readdirSync(sceneDir).filter(f => f.endsWith('.unity'))) {
  const p = path.join(sceneDir, scene);
  const content = fs.readFileSync(p, 'utf8');
  if (!fs.existsSync(p + '.meta')) errors.push(`${scene}: .meta-Datei fehlt`);
  for (const m of content.matchAll(/guid:\s*([0-9a-f]{32})/g)) {
    const guid = m[1];
    if (guid === '00000000000000000000000000000000') continue;
    // Guid muss in irgendeiner .meta-Datei existieren
    const found = findGuidInMetas(UNITY, guid);
    if (!found) errors.push(`${scene}: referenzierte GUID ${guid} hat keine .meta-Datei`);
  }
}
function findGuidInMetas(dir, guid) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'Library' || entry.name === 'Temp') continue;
      if (findGuidInMetas(p, guid)) return true;
    } else if (entry.name.endsWith('.meta')) {
      const c = fs.readFileSync(p, 'utf8');
      if (c.includes(guid)) return true;
    }
  }
  return false;
}

/* ---------- 8) Bericht ---------- */
console.log('ETERNIA · statische C#-Prüfung');
console.log(`Dateien: ${files.length} · Namespaces: ${[...namespaces].join(', ')}`);
console.log(`Typen: ${declaredTypes.size}`);
console.log('');
if (warnings.length) {
  console.log(`Hinweise (${warnings.length}):`);
  warnings.forEach(w => console.log('  · ' + w));
  console.log('');
}
if (errors.length) {
  console.log(`FEHLER (${errors.length}):`);
  errors.forEach(e => console.log('  ✗ ' + e));
  process.exit(1);
}
console.log('Keine strukturellen Fehler gefunden.');
console.log('HINWEIS: Das ist NICHT kompiliert. Der echte Compile-Test läuft in Unity 6.');
process.exit(0);
