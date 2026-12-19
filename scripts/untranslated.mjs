/**
 * Lists the English a person would see on a screen in a Hindi or Marathi reader's Ordin.
 *
 *     node scripts/untranslated.mjs                        every screen
 *     node scripts/untranslated.mjs web/app/lab/page.tsx   only these files or folders
 *
 * Prints `file:line  [kind]  text` and exits 1 when there is any. It reads the source with
 * the TypeScript parser and runs nothing (ADR 0045; tests/test_every_screen_is_translated.py).
 *
 * What it looks for:
 *   text       words between tags
 *   attribute  placeholder, title, aria-label, alt, label, meta, eyebrow, ...
 *   string     a string that ends up rendered: a branch of a condition, a template
 *   copy       English prose held in a map, a list or a variable, wherever it is used
 *   no-lang    a shared label or piece asked for without the reader's language
 *   half       a translation whose Hindi or Marathi arm is missing or still English
 *   catalogue  words handed to tx(), rich() or msg() that lib/catalogue.json does not hold
 *   code       a raw API code shown with its underscores taken out
 *
 * What counts as translated: an object with Hindi and Marathi beside its English
 * ({en, hi, mr} or {label, hindi, marathi}), `<Bi en hi mr>`, and a call given Devanagari
 * beside the English - t(en, hi, mr), pick({...}), tr(lang, en, hi, mr).
 *
 * What it cannot see: English that arrives from the API at run time (`{role.about}`). The
 * functions for that are in web/app/lib/labels.ts.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = path.join(ROOT, "web", "app");

/**
 * Words that are the same in every language here: names, digests, file kinds. A string is
 * reported if it holds any Latin word that is not one of these.
 */
const SAME_IN_EVERY_LANGUAGE = new Map(Object.entries({
  "the product's name": "Ordin",
  "abbreviations officers write in Latin letters": "FIR CDR FSL IT SHO SI PP IO DIG SP SDPO NCRB POCSO QR ID",
  "digests, signatures and standards": "SHA SHA256 HMAC AES GCM Ed25519 Verhoeff ADR UTC IST AR",
  "file kinds and sizes": "PDF JPEG JPG PNG GIF TIFF BMP HEIC HEIF WEBP DOCX docx doc Word MP4 MP3 WAV KB MB GB DPI",
  "software names and interface terms": "OCR API JSON HTTP HTTPS https http URL Tesseract Postgres PostgreSQL FastAPI Fabric Argon2id",
  "document levels, versions and maturity codes": "L0 L1 L2 L3 v mvp",
  "a masked number": "XXXX",
}).flatMap(([why, words]) => words.split(" ").map((w) => [w, why])));

/**
 * Text that has to stay English, each with the reason. `file` is relative to web/app; `text`
 * is the whole string or a regular expression over it. An entry that no longer matches
 * anything is reported, so this list cannot outlive what it excuses. It is not the place
 * for a sentence somebody has not translated yet.
 */
const ALLOW = [
  { file: "lib/api.ts", text: /^(Your session has ended\.|Not available to you\.|The request was refused\.|The API did not respond\.)$/,
    why: "a code in words: labels.ts apiSentence() turns it into the reader's language" },
  { file: "lib/api.ts", text: /^(First Information Report|Statement|Forensic report|Charge sheet|Court order|Case diary|Call detail records|Other)$/,
    why: "DOC_CLASSES mirrors the API's list; screens show lib/docClass docClassLabel()" },
  { file: "settings/page.tsx", text: "choice.about.en",
    why: "each language choice describes itself in all three, so anyone can find their own" },
  { file: "lib/i18n.ts", text: "English",
    why: "a language is listed under its own name, whatever the reader's language" },
];

/** Shared functions that take the reader's language, and where in the call it goes. */
const NEEDS_LANG = {
  when: 1, relative: 1, elapsed: 1, formatDate: 1, stateLabel: 1, docClassLabel: 1, actionLabel: 1,
  levelLabel: 1, levelHint: 1, caseRegistrationError: 1, offenceTagLabel: 1, checklistLabel: 1,
  personRoleLabel: 1, roleTitle: 1, roleAbout: 1, rankLabel: 1, postTitle: 1, placeName: 1,
  jurisdictionLevelLabel: 1, lifecycleLabel: 1, fieldLabel: 1, anomalyText: 1, verificationLabel: 1,
  verificationDetail: 1, stageLabel: 1, jobStatusLabel: 1, custodyPlaceText: 1, refusalText: 1, stageErrorText: 1, notReadReason: 1,
  custodyStateLabel: 1, custodyMoveLabel: 1, reviewStateLabel: 1, reviewCheckLabel: 1,
  disposalBasisLabel: 1, apiSentence: 1,
};
/** Shared pieces that say something of their own. */
const NEEDS_LANG_PROP = new Set(["StateRail", "SealedTag", "TrustStrip", "Confidence", "NoPages", "NoPagesHere", "NewCase",
  "EvidenceUploader", "ProcessingPanel", "PeoplePanel"]);

const VISIBLE = new Set([
  "placeholder", "title", "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "alt",
  "label", "meta", "eyebrow", "hint", "summary", "kicker", "caption", "text", "heading", "subtitle",
  "description", "note", "message", "sub", "body", "lead", "confirm", "content", "word", "detail",
]);
/** Attributes and properties whose strings are never read by a person. */
const SILENT = /^(className|class|href|src|key|id|name|type|value|action|method|tone|tile|icon|returnTo|next|rel|target|role|lang|style|d|viewBox|fill|stroke\w*|transform|inputMode|pattern|accept|phrase|aliases|place|autoComplete|encType|htmlFor|htmlLang|color|card|chip|edge|ring|dot|bar|bg|tone\w*|border|href\w*|field|kind|method|headers|cache|credentials|permissions|runtime|dynamic|source|provider|styles?|variant|size|form|data-\w+|cache-control|content-type|aria-(live|hidden|current|labelledby|describedby|controls|expanded|haspopup|atomic|pressed|busy|valuenow|valuemin|valuemax|invalid|orientation|modal|selected))$/;
const ENGLISH_KEYS = new Set(["en", "label", "word", "title", "short", "name", "heading"]);

function loadTypescript() {
  const require = createRequire(import.meta.url);
  const places = [path.join(ROOT, "web", "node_modules", "typescript")];
  // A worktree has no node_modules of its own: its .git file names the main checkout.
  try {
    const link = /^gitdir: (.+)$/m.exec(fs.readFileSync(path.join(ROOT, ".git"), "utf8"))?.[1];
    if (link) places.push(path.join(path.resolve(ROOT, link), "..", "..", "..", "web", "node_modules", "typescript"));
  } catch { /* .git is a folder: the main checkout itself */ }
  const found = places.find((p) => fs.existsSync(p));
  if (!found) {
    console.error("TypeScript is not installed: run npm install in web/");
    process.exit(2);
  }
  return require(found);
}
const ts = loadTypescript();
const K = ts.SyntaxKind;

/** What lib/tr.tsx and lib/trClient.tsx can look up: English -> [Hindi, Marathi]. */
const CATALOGUE = Object.fromEntries(["catalogue.json", "catalogue.client.json"].map((f) =>
  [f, JSON.parse(fs.readFileSync(path.join(APP, "lib", f), "utf8"))]));
const LOOKED_UP = new Set(["tx", "rich", "msg", "txIn"]);

const DEVANAGARI = /[\u0900-\u097F]/;
const ENTITY = /&[a-zA-Z#0-9]+;/g;
/** Names a person copies rather than reads: SimulatedESignProvider, ORDIN_SIGNING_KEY,
 *  config/structure.yaml, MUM-COL/2026/0145, CP/Estt/1234/2026, name@example.org. */
const NAMES = /\b(?:[A-Z][a-z0-9]+){1,}(?:[A-Z][A-Za-z0-9]*)+\b|\b[A-Z]+(?:_[A-Z0-9]+)+\b|\b[\w-]+(?:\/[\w-]+)*\.(?:yaml|py|md|mjs|json)\b|\b[A-Z]{2,}[\w-]*(?:\/[\w-]+)*\/\d{3,}(?:\/\d+)?\b|\b\S+@\S+\.\w+\b/g;
/** The Latin words of a string that a Hindi or Marathi reader would meet as English. */
function english(text) {
  const words = text.replace(ENTITY, " ").replace(NAMES, " ").match(/[A-Za-z][A-Za-z0-9']*/g) ?? [];
  return words.filter((w) => !SAME_IN_EVERY_LANGUAGE.has(w) && !SAME_IN_EVERY_LANGUAGE.has(w.replace(/s$/, "")) && /[A-Za-z]{2}/.test(w));
}

const CLASSES = /(^|\s)(flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|truncate|uppercase|italic|underline|border|rounded|shadow|group|btn|chip|tile|panel|surface|field|hi|num|mono|dot|space|text|bg|from|via|to|ring|px|py|mt|mb|h|w|sm|md|lg|xl|hover|focus|animate|transition|opacity)(-|:|\s|$)/;
/** Prose, as opposed to a class list, a code, a path or a header: judged with no context. */
function reads(text, visibleKey) {
  const s = text.trim();
  if (DEVANAGARI.test(s) || english(s).length === 0) return false;
  if (/^[\w-]+$/.test(s) && !/^[A-Z][a-z]+$/.test(s)) return false; // one code-like token
  if (/^[./#?@]|^https?:|^\w+\/[\w.*+-]+/.test(s)) return false; // a path, an address, a media type
  if (/^[A-Z][a-z]+$/.test(s)) return visibleKey;
  if (!/\s/.test(s)) return false;
  if (/[\][{}=<>]|\w:\w|-\[/.test(s)) return false;
  if (CLASSES.test(s) && !/[.?!]$/.test(s) && !/^[A-Z]/.test(s)) return false;
  if ((s.match(/[A-Za-z]{2,}/g) ?? []).length < 2) return false;
  return visibleKey || /^["'(]?[A-Z]/.test(s) || /[.?!]$/.test(s);
}

const nameOf = (n) => (n && (ts.isIdentifier(n) || ts.isStringLiteralLike(n) || ts.isNumericLiteral(n)) ? n.text : undefined);
const isText = (n) => ts.isStringLiteralLike(n) || ts.isTemplateExpression(n);
/** A string's own words: the fixed parts of a template, with a gap where a value goes. */
const wordsOf = (n) => (ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(" … ") : n.text);

function some(node, test) {
  let hit = false;
  const walk = (n) => { if (hit) return; if (test(n)) { hit = true; return; } ts.forEachChild(n, walk); };
  walk(node);
  return hit;
}
const hasDevanagari = (node) => some(node, (n) =>
  (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) && DEVANAGARI.test(n.text));
/** Reads a regional field or asks for the regional text: the other half of a translation. */
const isRegionalRead = (node) => some(node, (n) =>
  (ts.isPropertyAccessExpression(n) && ["hi", "mr", "hindi", "marathi"].includes(n.name.text))
  || (ts.isCallExpression(n) && ["regionalText", "pick"].includes(callee(n))));
/** An argument that is itself the Hindi or Marathi, not a call that translates on its own:
 *  `add(n, "late", t("Late", "देर", "उशीर"))` takes no translation, `t` does. */
function regionalArgument(node) {
  if (isText(node)) return DEVANAGARI.test(wordsOf(node));
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return regionalArgument(node.expression);
  if (ts.isConditionalExpression(node)) return regionalArgument(node.whenTrue) || regionalArgument(node.whenFalse);
  if (ts.isBinaryExpression(node)) return regionalArgument(node.left) || regionalArgument(node.right);
  if (ts.isPropertyAccessExpression(node)) return ["hi", "mr", "hindi", "marathi"].includes(node.name.text);
  return ts.isCallExpression(node) && callee(node) === "regionalText";
}
const regional = (node) => hasDevanagari(node) || isRegionalRead(node);
const callee = (n) => (ts.isIdentifier(n.expression) ? n.expression.text : ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : "");

function check(file) {
  const source = fs.readFileSync(file, "utf8");
  const rel = path.relative(APP, file).split(path.sep).join("/");
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = new Map(); // by position, so one string is reported once
  const report = (node, kind, text) => {
    const at = node.getStart(tree);
    const clean = text.replace(/\s+/g, " ").trim();
    const allowed = ALLOW.find((a) => a.file === rel && (typeof a.text === "string" ? a.text === clean : a.text.test(clean)));
    if (allowed) { allowed.used = true; return; }
    if (!found.has(at)) found.set(at, { at, line: tree.getLineAndCharacterOfPosition(at).line + 1, kind, text: clean });
  };

  /** Follow an expression to the strings it can put on the screen. */
  function rendered(node, kind) {
    if (!node) return;
    if (isText(node)) {
      const words = wordsOf(node);
      if (!DEVANAGARI.test(words) && english(words.replace(/ … /g, " ")).length) report(node, kind, words);
    } else if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node)) {
      rendered(node.expression, kind);
    } else if (ts.isConditionalExpression(node)) {
      // `only ? regionalText(x, r) : x.en`, `r ? "हिंदी" : "English"`: the two halves of one translation.
      if (regional(node.whenTrue) !== regional(node.whenFalse) && /lang|only|regional|\br\b/i.test(node.condition.getText(tree))) return;
      rendered(node.whenTrue, kind);
      rendered(node.whenFalse, kind);
    } else if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === K.AmpersandAmpersandToken) rendered(node.right, kind);
      else if (op === K.PlusToken || op === K.BarBarToken || op === K.QuestionQuestionToken) { rendered(node.left, kind); rendered(node.right, kind); }
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach((e) => rendered(e, kind));
    } else if (ts.isPropertyAccessExpression(node) && node.name.text === "en") {
      report(node, kind, node.getText(tree));
    }
    if (ts.isTemplateExpression(node)) node.templateSpans.forEach((s) => rendered(s.expression, kind));
  }

  function attribute(node) {
    const name = node.name.getText(tree);
    if (!VISIBLE.has(name) || !node.initializer) return;
    if (name === "content" && node.parent.parent.tagName?.getText(tree) === "meta") return;
    rendered(ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer, "attribute");
  }

  /** The key or variable a string sits under, climbing through arrays, branches and joins. */
  function holder(node) {
    let n = node.parent;
    while (n && (ts.isParenthesizedExpression(n) || ts.isConditionalExpression(n) || ts.isBinaryExpression(n) || ts.isArrayLiteralExpression(n) || ts.isAsExpression(n))) n = n.parent;
    return n;
  }
  function silent(node) {
    for (let n = node.parent; n; n = n.parent) {
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isTypeNode(n) || ts.isThrowStatement(n)) return true;
      if (ts.isJsxAttribute(n)) return SILENT.test(n.name.getText(tree));
      if (ts.isPropertyAssignment(n) && SILENT.test(nameOf(n.name) ?? "")) return true;
      if (ts.isBinaryExpression(n) && [K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsToken].includes(n.operatorToken.kind)) return true;
      if (ts.isCallExpression(n) && /^(redirect|fetch|get|post|del|set|append|has|includes|startsWith|endsWith|split|replace|indexOf|test|match|querySelector\w*|getElementById|addEventListener|removeEventListener|log|warn|error|require|getAttribute|setAttribute|setProperty|closest|createElement|json)$/.test(callee(n)) && n.arguments.some((a) => a.pos <= node.pos && node.end <= a.end)) return true;
      if (ts.isStatement(n) || ts.isFunctionLike(n)) break;
    }
    return false;
  }

  /** An object that holds its own translation; returns whether it does. */
  function translatedObject(node) {
    const keys = new Map(node.properties.map((p) => [nameOf(p.name), p]));
    const hi = keys.get("hi") ?? keys.get("hindi");
    const mr = keys.get("mr") ?? keys.get("marathi");
    if (!hi && !mr) return null;
    if (!hi || !mr) report(node, "half", `${node.getText(tree).slice(0, 80)} (no ${hi ? "Marathi" : "Hindi"})`);
    return keys;
  }
  /** Each arm of t(en, hi, mr) that is written out must not still be English. */
  function arms(node) {
    for (const a of node.arguments) {
      // `${when(x)} तक`: a date or a label inside a Hindi sentence, asked for in English.
      if (hasDevanagari(a)) some(a, (n) => {
        if (ts.isCallExpression(n) && callee(n) in NEEDS_LANG && n.arguments.length <= NEEDS_LANG[callee(n)]) report(n, "no-lang", `${n.getText(tree).slice(0, 80)} in English inside a translated sentence`);
        return false;
      });
      if (!isText(a)) continue;
      const words = wordsOf(a);
      if (a === node.arguments.find(isText) || DEVANAGARI.test(words)) continue;
      if (english(words.replace(/ … /g, " ")).length) report(a, "half", words);
    }
  }

  /** tx("..."), rich("..."), msg("..."): the words must be in the catalogue of their side. */
  const held = CATALOGUE[/^\s*["']use client["']/m.test(source.slice(0, 400)) ? "catalogue.client.json" : "catalogue.json"];
  function lookedUp(node) {
    const whole = (n) => {
      if (isText(n)) {
        const entry = ts.isStringLiteralLike(n) ? held[n.text] : null;
        if (english(wordsOf(n)).length && !(entry && entry[0] && entry[1])) report(n, "catalogue", wordsOf(n));
      } else if (ts.isBinaryExpression(n)) { whole(n.left); whole(n.right); }
      else if (ts.isConditionalExpression(n)) { whole(n.whenTrue); whole(n.whenFalse); }
    };
    whole(node.arguments[0]);
    node.arguments.slice(1).forEach((a) => { rendered(a, "string"); walk(a); });
  }

  function walk(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && LOOKED_UP.has(node.expression.text) && node.arguments.length) return lookedUp(node);
    if (ts.isJsxText(node)) {
      if (english(node.text).length) {
        // Anchored at the first word rather than the line break before it.
        const text = node.text.replace(/\s+/g, " ").trim();
        const at = node.getStart(tree) + Math.max(0, node.text.search(/\S/));
        const allowed = ALLOW.find((a) => a.file === rel && (typeof a.text === "string" ? a.text === text : a.text.test(text)));
        if (allowed) allowed.used = true;
        else found.set(at, { at, line: tree.getLineAndCharacterOfPosition(at).line + 1, kind: "text", text });
      }
      return;
    }
    if (ts.isJsxElement(node) && ["style", "script"].includes(node.openingElement.tagName.getText(tree))) return;
    if (ts.isJsxOpeningLikeElement(node)) {
      const tag = node.tagName.getText(tree);
      const names = new Set(node.attributes.properties.map((a) => (ts.isJsxAttribute(a) ? a.name.getText(tree) : "...")));
      if (tag === "Bi") {
        if (!names.has("hi") || !names.has("mr")) report(node, "half", node.getText(tree).slice(0, 90));
        if (!names.has("lang")) report(node, "no-lang", "<Bi> without lang");
        return;
      }
      // Its own heading needs the language; a heading handed to it is judged as text.
      const speaks = NEEDS_LANG_PROP.has(tag) || (tag === "TechnicalDetails" && !names.has("summary"));
      if (speaks && !names.has("lang") && !names.has("...")) report(node, "no-lang", `<${tag}> without lang`);
    }
    if (ts.isJsxAttribute(node)) attribute(node);
    if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      rendered(node.expression, "string");
    }
    if (ts.isObjectLiteralExpression(node)) {
      const keys = translatedObject(node);
      if (keys) {
        for (const [key, p] of keys) {
          // The English side is what the other two translate; anything else is judged on its own.
          if (ENGLISH_KEYS.has(key ?? "") && !(key !== "en" && keys.has("en") && key !== "label" && key !== "short" && key !== "word")) continue;
          if (["hi", "mr", "hindi", "marathi"].includes(key ?? "")) continue;
          walk(p);
        }
        return;
      }
    }
    if (ts.isCallExpression(node)) {
      const name = callee(node);
      // t(en, hi, mr), tr(lang, en, hi, mr), tr(hi, mr): Devanagari given beside the English.
      const given = node.arguments.filter((a) => !ts.isFunctionLike(a) && !ts.isObjectLiteralExpression(a) && !ts.isArrayLiteralExpression(a));
      if (given.length >= 2 && given.some(regionalArgument) && !some(node.expression, ts.isCallExpression)) {
        arms(node);
        node.arguments.filter((a) => !given.includes(a)).forEach(walk);
        return;
      }
      if (ts.isIdentifier(node.expression) && name in NEEDS_LANG && node.arguments.length <= NEEDS_LANG[name] && !rel.startsWith("lib/")) {
        report(node, "no-lang", `${node.getText(tree).slice(0, 80)} without lang`);
      }
      if (file.endsWith(".tsx") && name === "replace" && /^\/_\/g?$/.test(node.arguments[0]?.getText(tree) ?? "")) {
        report(node, "code", node.getText(tree).slice(0, 90));
      }
    }
    if (ts.isConditionalExpression(node) && regional(node.whenTrue) !== regional(node.whenFalse)
        && /lang|only|regional|\br\b/i.test(node.condition.getText(tree)) && !some(node, (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n))) return;
    if (isText(node) && !silent(node)) {
      const words = wordsOf(node);
      const at = holder(node);
      const key = at && ts.isPropertyAssignment(at) ? nameOf(at.name) : undefined;
      const inMap = key !== undefined && (VISIBLE.has(key) || !/^(en|hi|mr)$/.test(key));
      if (!DEVANAGARI.test(words) && reads(words.replace(/ … /g, " 0 "), inMap)) report(node, "copy", words);
      if (ts.isTemplateExpression(node)) node.templateSpans.forEach((s) => walk(s.expression));
      return;
    }
    ts.forEachChild(node, walk);
  }
  walk(tree);
  return [...found.values()].sort((a, b) => a.line - b.line).map((f) => ({ rel, ...f }));
}

function filesUnder(target) {
  if (!fs.existsSync(target)) {
    console.error(`no such file: ${target}`);
    process.exit(2);
  }
  if (fs.statSync(target).isDirectory()) return fs.readdirSync(target).sort().flatMap((n) => (n === "node_modules" ? [] : filesUnder(path.join(target, n))));
  return /\.tsx?$/.test(target) && !target.endsWith(".d.ts") ? [target] : [];
}

const json = process.argv.includes("--json");
const asked = process.argv.slice(2).filter((a) => a !== "--json");
const files = asked.length ? asked.flatMap((a) => filesUnder(path.resolve(a))) : filesUnder(APP);
const all = files.flatMap(check);
if (json) {
  console.log(JSON.stringify(all));
  process.exit(0);
}
for (const f of all) console.log(`web/app/${f.rel}:${f.line}  [${f.kind}]  ${f.text.length > 160 ? `${f.text.slice(0, 157)}...` : f.text}`);

const checked = new Set(files.map((f) => path.relative(APP, f).split(path.sep).join("/")));
const stale = ALLOW.filter((a) => checked.has(a.file) && !a.used);
for (const a of stale) console.log(`scripts/untranslated.mjs  [allow]  ${a.file}: ${a.text} matches nothing any more; remove it`);

if (all.length || stale.length) {
  const perFile = new Map();
  for (const f of all) perFile.set(f.rel, (perFile.get(f.rel) ?? 0) + 1);
  console.log(`\n${all.length} untranslated in ${perFile.size} of ${files.length} files`);
  process.exit(1);
}
console.log(`nothing untranslated in ${files.length} files`);
