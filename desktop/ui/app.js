/* Inturpreneur — asistente de interpretación en vivo (aplicación de escritorio).
 * La interfaz es la de la página, empaquetada dentro de la app. El audio y el reconocimiento los hace el
 * núcleo nativo (whisper.cpp) y llegan por el IPC interno (native.js). Nada del texto de la llamada se guarda:
 * vive solo en memoria y en pantalla, y se borra al presionar End o cerrar la app.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const DOMS = ["medico", "legal", "bancario", "seguros", "escolar"];
  const DOM_LABEL = { medico: "Medical", legal: "Legal", bancario: "Banking", seguros: "Insurance", escolar: "School", duda: "Question", general: "General", aviso: "Disclosure", tarjeta: "Card", confirm: "Read back", verify: "Verify", policy: "Not allowed", interp: "To interpreter" };
  const TAB_FOR_DOM = { medico: "Medical", legal: "Legal", bancario: "Banking", seguros: "Insurance", escolar: "School" };

  // ───────────────── Utilidades ─────────────────
  const strip = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** Normaliza conservando un mapa de posiciones normalizado→original (para resaltar). */
  function normMap(s) {
    let out = ""; const map = [];
    for (let i = 0; i < s.length; i++) {
      const n = strip(s[i]);
      for (let k = 0; k < n.length; k++) { out += n[k]; map.push(i); }
    }
    map.push(s.length);
    return { out, map };
  }
  // Preferencias, vocabulario y tarjetas: un solo archivo de configuración en la carpeta de la app.
  const store = window.Native.store;
  let toastT;
  function toast(msg, ms) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), ms || 1300);
  }
  function notice(msg, isErr) {
    const n = $("notice");
    if (!msg) { n.hidden = true; n.textContent = ""; return; }
    n.textContent = msg; n.className = "notice" + (isErr ? " err" : ""); n.hidden = false;
  }
  async function copy(text) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; }
    catch {
      // dentro de una ventana abierta (diálogo) el resto de la página está bloqueada: el texto se pone en la ventana
      const host = document.querySelector("dialog[open]") || document.body;
      const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      host.appendChild(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      ta.remove();
    }
    toast(ok ? "Copied" : "Could not copy automatically — select the text and press Ctrl+C");
    return ok;
  }

  // ───────────────── Configuración (solo preferencias, nunca texto de llamadas) ─────────────────
  const cfg = Object.assign({ name: "", id: "", local: false, lang: "auto", source: "system", light: false, translate: true, audience: "provider", precise: true, mask: true, fontSize: 15, collapsed: {}, perf: "auto", whisperSmall: true, cols: "orig", usted: true, theme: "system" }, store.get("inturp.cfg", {}));

  // ───────────────── Perfil de rendimiento (se adapta a cada dispositivo) ─────────────────
  // Lite: sin Whisper, menos trabajo en vivo (equipos modestos).  Balanced: Whisper solo corrige frases dudosas.
  // Max: Whisper corrige todas las frases. "auto" elige según núcleos y memoria del equipo.
  const PERF = {
    lite:     { label: "Lite",     whisper: "off", interimMs: 150, interimTrMs: 1200, threads: 1 },
    balanced: { label: "Balanced", whisper: "low", interimMs: 80,  interimTrMs: 550,  threads: 3 },
    max:      { label: "Max",      whisper: "all", interimMs: 40,  interimTrMs: 250,  threads: 4 },
  };
  function detectPerf() {
    const c = navigator.hardwareConcurrency || 4, m = navigator.deviceMemory || 8;
    if (c <= 2 || m <= 4) return "lite";
    if (c >= 8 && m >= 8) return "max";
    return "balanced";
  }
  const perfKey = () => (PERF[cfg.perf] ? cfg.perf : detectPerf());
  const P = () => PERF[perfKey()];
  const LOW_CONF = 0.85, UNCLEAR_CONF = 0.55;
  const saveCfg = () => store.set("inturp.cfg", cfg);

  // ───────────────── Glosario e índice de términos ─────────────────
  let glossary = [];
  let termIndex = new Map();   // clave normalizada → entrada
  let termRe = null;
  const kwRe = {};

  function normDom(d) {
    d = strip(String(d || "")).trim();
    if (/^(med|salud|health|clin)/.test(d)) return "medico";
    if (/^(leg|jur|law|court)/.test(d)) return "legal";
    if (/^(ban|fin|bank|money|credit)/.test(d)) return "bancario";
    if (/^(seg|ins|auto|car|veh|tran)/.test(d)) return "seguros";
    if (/^(esc|sch|edu|colegio)/.test(d)) return "escolar";
    return "general";
  }
  // "My terms": palabras propias con su traducción preferida (tienen prioridad y se aplican a la traducción automática)
  let myTerms = store.get("inturp.myterms", []);
  // Correcciones de transcripción aprendidas ("carrot her" → "character"): se aplican a todo texto nuevo
  let fixes = store.get("inturp.fixes", []);
  let fixRes = [];
  const fixRe = (heard) => new RegExp(`(?<![\\p{L}\\p{N}])${reEsc(heard.trim()).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "giu");
  function buildFixes() {
    fixRes = fixes.filter((f) => f.heard && f.correct).map((f) => ({ re: fixRe(f.heard), to: f.correct.trim(), dom: f.dom || null }));
  }
  /** Correcciones guardadas (las que tienen tema solo se aplican en llamadas de ese tema) y, durante la llamada,
   *  las correcciones rápidas que hiciste en ella (viven solo en memoria y se borran con End). */
  function applyFixes(t) {
    const dom = session ? leadDomain() : null;
    for (const f of fixRes) if (!f.dom || f.dom === dom) t = t.replace(f.re, f.to);
    if (session && session.quick) for (const q of session.quick.values()) {
      if (q.re.test(t)) { q.re.lastIndex = 0; t = t.replace(q.re, q.correct); q.n++; }
      q.re.lastIndex = 0;
    }
    return t;
  }
  function loadGlossary() {
    const extra = store.get("inturp.gloss", null);
    const base = (window.GLOSARIO_BASE || []).map((e) => ({ ...e, dom: normDom(e.dom) }));
    const mine = myTerms.map((m) => ({ t: m.en, tr: m.es, d: m.note || (m.acronym ? "Your acronym" : "Your preferred translation"), dom: normDom(m.dom), mine: true }));
    glossary = mine.concat(extra ? (extra.replace ? extra.items : base.concat(extra.items)) : base);
    buildIndex();
    mtCache.clear(); prefCache = null; trCache.clear();
  }
  /** Cómo traduce la máquina un término suelto (para luego cambiarlo por tu traducción preferida). */
  const mtCache = new Map();
  /** Traducción de cada oración de la llamada (solo memoria; se borra con End). Ver fillTranslation. */
  const trCache = new Map();
  function mtRendering(term, from, call) {
    const k = from + ":" + term;
    // modo normal (no "en vivo"): una traducción en vivo se puede interrumpir y aquí el resultado se guarda
    if (!mtCache.has(k)) mtCache.set(k, translateRaw(term, from, false, call).then((t) => { const r = (t || "").replace(/[.!?¡¿"]/g, "").trim(); if (!r) mtCache.delete(k); return r; }).catch(() => { mtCache.delete(k); return ""; }));
    return mtCache.get(k);
  }
  /** Traducciones que se deben respetar: tus términos (Vocabulary), las integradas y los términos de varias
   *  palabras de tu glosario. Variantes alineadas por posición (inglés "a / b" ↔ español "A, B"). */
  let prefCache = null;
  function prefCandidates(from) {
    if (!prefCache) {
      const list = []; const seen = new Set();
      // mal: traducciones equivocadas que el traductor suele dar, por variante ("a, b / c" = a y b para la 1.ª, c para la 2.ª)
      const add = (en, es, src, dir, mal) => {
        const enV = String(en).split(" / ").map((x) => x.replace(/\(.*?\)/g, "").trim()).filter((x) => x.length > 1);
        const esV = String(es).split(/[,/]/).map((x) => x.trim()).filter((x) => x.length > 1);
        const malV = mal ? String(mal).split(" / ").map((g) => g.split(",").map((x) => x.trim()).filter(Boolean)) : null;
        if (!enV.length || !esV.length) return;
        if (seen.has(strip(enV[0]))) { const ex = list.find((e) => strip(e.enV[0]) === strip(enV[0])); if (ex && malV && !ex.mal) ex.mal = malV; return; }
        seen.add(strip(enV[0])); list.push({ enV, esV, src, dir, mal: malV });
      };
      myTerms.forEach((m) => add(m.en, m.es, "mine"));
      (window.TRADUCCIONES_PREFERIDAS || []).forEach((b) => add(b.en, b.es, "builtin"));
      (window.FRASES_HECHAS || []).forEach((b) => add(b.en, b.es, "builtin", b.dir, b.mal));
      // del glosario: términos del tema (los nombres de medicamentos y sus marcas no se cambian: el traductor los conserva)
      for (const g of window.GLOSARIO_BASE || []) if ((g.dom !== "general" || g.tema === "Government") && !g.med) add(g.t, g.tr, "gloss");
      prefCache = list;
    }
    const cands = [];
    for (const e of prefCache) {
      if (e.dir && e.dir !== from) continue;
      const srcV = from === "en" ? e.enV : e.esV, dstV = from === "en" ? e.esV : e.enV;
      srcV.forEach((v, i) => {
        // del glosario solo se fuerzan términos de 2+ palabras (las palabras sueltas el traductor ya las resuelve bien)
        if (e.src === "gloss" && v.split(/\s+/).length < 2) return;
        let want = dstV[i] || dstV[0];
        if (e.src === "gloss" && from === "es" && !/^[A-Z]{2,}$/.test(want)) want = want.charAt(0).toLowerCase() + want.slice(1);
        cands.push({ v, want, src: e.src, mal: from === "en" && e.mal ? e.mal[i] || [] : [] });
      });
    }
    // desambiguación según el tema de la llamada (data/desambiguacion.js); tu vocabulario tiene prioridad
    const dom = session ? leadDomain() : null;
    {
      const have = new Set(cands.map((c) => strip(c.v)));
      for (const e of window.DESAMBIGUACION || []) {
        if ((e.dom !== "*" && e.dom !== dom) || (e.dir && e.dir !== from)) continue;
        const enV = String(e.en).split(" / ").map((x) => x.trim()), esV = String(e.es).split(",").map((x) => x.trim());
        const srcV = from === "en" ? enV : esV, dstV = from === "en" ? esV : enV;
        const ctx = from === "en" ? e.enCtx : e.esCtx;
        const malV = String((from === "en" ? e.malEs : e.malEn) || "").split(",").map((x) => x.trim()).filter(Boolean);
        srcV.forEach((v, i) => { if (!have.has(strip(v))) { have.add(strip(v)); cands.push({ v, want: dstV[i] || dstV[0], src: "topic", ctx: ctx ? new RegExp(ctx, "i") : null, mal: malV }); } });
      }
    }
    return cands.sort((a, b) => b.v.length - a.v.length);   // los más largos primero ("comprehensive insurance" antes que "insurance")
  }
  /** Palabras del otro idioma dentro de la frase ("the seguro didn't pay", "el adjuster dijo"): ya están en el
   *  idioma de destino, así que se protegen para que el traductor no las deforme. */
  let mixSets = null;
  function mixedWords(text, from) {
    if (!mixSets) { const m = window.PALABRAS_MEZCLA || {}; mixSets = { es: new Set(strip(m.es || "").split(/\s+/).filter(Boolean)), en: new Set(strip(m.en || "").split(/\s+/).filter(Boolean)) }; }
    const other = mixSets[from === "en" ? "es" : "en"], own = from === "en" ? EN_W : ES_W;
    const out = [];
    for (const w of text.match(/[\p{L}']+/gu) || []) {
      const k = strip(w);
      if (other.has(k) && !own.has(k) && !out.includes(w)) out.push(w);
    }
    return out;
  }
  const ctxOk = (c, text) => !c.ctx || c.ctx.test(strip(text));
  /** Nombre de la persona después de "mi nombre es", "me llamo", "my name is" (y, con mayúscula, "this is", "soy",
   *  "le habla"): 1–3 palabras. Se protegen al traducir y se escriben con mayúscula. */
  const NAME_STOP = new Set("y and de del from calling llamando con with en in at on the el la por for but pero que who quien i yo es is".split(" "));
  const NAME_INTRO = /(mi nombre es|me llamo|my name is|this is|soy|le habla|habla)\s+([\p{L}'-]+(?:\s+[\p{L}'-]+){0,2})/giu;
  function nameSpans(text) {
    const out = []; let m; NAME_INTRO.lastIndex = 0;
    while ((m = NAME_INTRO.exec(text))) {
      const strict = !/^(mi nombre es|me llamo|my name is)$/i.test(m[1]);
      const ws = [];
      for (const w of m[2].split(/\s+/)) {
        const k = strip(w);
        if (NAME_STOP.has(k) || (strict && !/^\p{Lu}/u.test(w)) || (!strict && (EN_W.has(k) || ES_W.has(k)) && !ws.length && k.length < 3)) break;
        if (strict && (EN_W.has(k) || ES_W.has(k))) break;
        ws.push(w);
      }
      if (ws.length) out.push({ start: m.index + m[0].length - m[2].length, words: ws });
    }
    return out;
  }
  const nameWords = (text) => nameSpans(text).flatMap((x) => x.words).filter((w) => w.length > 1);
  /** "mi nombre es elizabeth ríos" → "mi nombre es Elizabeth Ríos" */
  function capNames(text) {
    for (const sp of nameSpans(text).reverse()) {
      let pos = sp.start, t = text;
      for (const w of sp.words) { const i = t.indexOf(w, pos); if (i < 0) break; t = t.slice(0, i) + w.charAt(0).toUpperCase() + w.slice(1) + t.slice(i + w.length); pos = i + w.length; }
      text = t;
    }
    return text;
  }
  /** Desambiguación según el tema, después de traducir: la frase se traduce completa y luego se cambia solo la
   *  palabra con el significado equivocado ("política" → "póliza"), con su artículo. */
  async function applyTopic(src, out, from, call) {
    const applied = [];
    for (const c of prefCandidates(from)) {
      if (c.src !== "topic" || !ctxOk(c, src) || !looseRe(c.v).test(src)) continue;
      // "insurance" no toca lo que ya resolvió "insurance company" (se procesan de más largo a más corto)
      if (applied.some((a) => looseRe(c.v).test(a.v))) continue;
      const wrong = (c.mal || []).slice();
      const mt = await mtRendering(c.v, from, call);
      if (mt && mt.length > 1 && strip(mt) !== strip(c.want)) wrong.push(mt);
      wrong.push(c.v);   // término sin traducir
      // ya está bien (y cubre los términos más cortos), salvo que además quede una forma equivocada ("the prescription the recipe")
      const hasWrong = wrong.some((w) => new RegExp(`(?<![\\p{L}])${reEsc(w)}(?![\\p{L}])`, "iu").test(out) && !looseRe(w).test(c.want));
      if (looseRe(c.want).test(out) && !hasWrong) { applied.push({ ...c, ok: true }); continue; }
      for (const w of wrong) {
        const re = new RegExp(`(?<![\\p{L}])${reEsc(w)}(?![\\p{L}])`, "giu");
        if (re.test(out)) {
          re.lastIndex = 0;
          // todas las veces que aparece ("la receta la receta" → "the prescription the prescription")
          out = out.replace(re, (m) => (m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase() ? c.want.charAt(0).toUpperCase() + c.want.slice(1) : c.want));
          applied.push(c); break;
        }
      }
    }
    const changed = applied.filter((a) => !a.ok);
    if (!changed.length) return out;
    return from === "en" ? fixArticles(out, changed) : fixEnArticles(out, changed);
  }
  /** Conserva la mayúscula inicial de lo que se reemplaza ("Estás listo" → "Ya está todo listo"). */
  // una sigla ("UTI") a mitad de oración no hace mayúscula la traducción ("una infección urinaria", no "una Infección")
  const keepCase = (m, want, off, str) => {
    if (/^[A-Z]{2,}s?$/.test(m) && typeof off === "number" && !/(^|[.!?¿¡]\s*)$/.test(String(str).slice(0, off))) return want;
    return m[0] !== m[0].toLowerCase() && !/^[A-Z]{2,}/.test(want) ? want.charAt(0).toUpperCase() + want.slice(1) : want;
  };
  async function enforceMyTerms(src, out, from, call) {
    const cands = prefCandidates(from);
    if (!cands.length || !out) return out;
    const n = strip(src);
    const done = new Set(), used = [], hit = [];
    for (const c of cands) {
      if (!ctxOk(c, src) || !looseRe(c.v).test(src) || done.has(strip(c.want))) continue;
      // "medication" no se aplica si ya se aplicó "brand name medication"
      if (used.some((u) => looseRe(c.v).test(u))) continue;
      done.add(strip(c.want)); used.push(c.v); hit.push(c);
      const srcTerm = c.v, want = c.want;
      if (strip(out).includes(strip(want))) continue;
      const mt = await mtRendering(srcTerm, from, call);
      let fixed = false;
      for (const w of [mt].concat(c.mal || []).filter((x) => x && x.length > 1)) {
        const re = new RegExp(`(?<![\\p{L}])${reEsc(w)}(?![\\p{L}])`, "iu");
        if (re.test(out)) { out = out.replace(re, (m, off, str) => keepCase(m, want, off, str)); fixed = true; break; }
      }
      if (fixed) continue;
      // los traductores suelen dejar acrónimos y nombres sin traducir: si el término aparece tal cual, se cambia
      const same = new RegExp(`(?<![\\p{L}])${reEsc(srcTerm).replace(/\s+/g, "[\\s.]*")}(?![\\p{L}])`, "iu");
      if (same.test(out)) out = out.replace(same, (m, off, str) => keepCase(m, want, off, str));
    }
    // concordancia solo para los términos de esta frase (no para palabras sueltas como "alta" en "un poco alta")
    return from === "en" ? fixArticles(out, hit) : fixEnArticles(out, hit);
  }
  /** Concordancia de género en español: si el término preferido es femenino ("medicación") y el traductor
   *  dejó "el/un/del/al/este" delante, se corrige ("la medicación"), y al revés para los masculinos. */
  /** Inglés: "a"/"an" delante de un término cambiado ("an shot" → "a shot", "a injection" → "an injection"). */
  function fixEnArticles(out, cands) {
    for (const w of new Set(cands.map((c) => c.want))) {
      if (!/^[a-z]/i.test(w)) continue;
      const vowel = /^(hour|honest|honor|heir)/i.test(w) || (/^[aeiou]/i.test(w) && !/^(uni|use|usu|eu|one|once)/i.test(w));
      out = out.replace(new RegExp(`(?<![\\p{L}])([Aa])n? (${reEsc(w)})(?![\\p{L}])`, "gu"), (m, a, t) => `${a}${vowel ? "n" : ""} ${t}`);
    }
    return out;
  }
  function nounGender(w) {
    const x = strip(w.split(/\s+/)[0]);
    if (/^(problema|sistema|programa|dia|mapa|idioma|tema|clima)s?$/.test(x)) return "m";
    // terminados en -e (o excepciones) cuyo género no se deduce de la terminación
    if (/^(informe|reporte|accidente|incidente|expediente|cheque|coche|nombre|deducible|ajuste|aceite|puente|diente|pie|viaje|paquete|importe|transporte|vehiculo|cliente|agente|presidente|juez|comprobante|documento|titulo|registro|contrato)s?$/.test(x)) return "m";
    if (/^(orden|mano|foto|moto|radio|imagen|razon|piel|ley|parte|sangre|clave|fuente|muerte|noche|calle|tarde|gente|suerte|llave|base|fase|frase|leche|clase|carne|corte|tos|fiebre|vez|cruz|voz|luz|nariz|raiz|sal|col|miel|carcel|labor|flor)(es|s)?$/.test(x)) return "f";
    if (/(cion|sion|dad|tad|tud|umbre|ez|a)s?$/.test(x)) return "f";
    if (/(o|or|ento|aje|an)s?$/.test(x)) return "m";
    return "";
  }
  // determinantes por forma: [masc. sing., fem. sing., masc. pl., fem. pl.]
  const DETS = [["el", "la", "los", "las"], ["un", "una", "unos", "unas"], ["del", "de la", "de los", "de las"], ["al", "a la", "a los", "a las"],
    ["este", "esta", "estos", "estas"], ["ese", "esa", "esos", "esas"], ["aquel", "aquella", "aquellos", "aquellas"], ["su", "su", "sus", "sus"],
    ["mi", "mi", "mis", "mis"], ["tu", "tu", "tus", "tus"], ["nuestro", "nuestra", "nuestros", "nuestras"], ["todo", "toda", "todos", "todas"],
    ["otro", "otra", "otros", "otras"], ["nuevo", "nueva", "nuevos", "nuevas"], ["mismo", "misma", "mismos", "mismas"], ["mucho", "mucha", "muchos", "muchas"],
    ["poco", "poca", "pocos", "pocas"], ["primer", "primera", "primeros", "primeras"], ["algún", "alguna", "algunos", "algunas"], ["ningún", "ninguna", "ningunos", "ningunas"], ["cualquier", "cualquier", "cualesquiera", "cualesquiera"]];
  const DET_OF = new Map(); DETS.forEach((row) => row.forEach((f) => { if (!DET_OF.has(f)) DET_OF.set(f, row); }));
  const DET_RE = [...DET_OF.keys()].sort((a, b) => b.length - a.length).map(reEsc).join("|");
  function fixArticles(out, cands) {
    if (!out) return out;
    const wants = [...new Set(cands.map((c) => c.want))].filter((w) => /^[a-záéíóúñü]/i.test(w) && !/^[A-Z]{2,}/.test(w) && out.toLowerCase().includes(w.toLowerCase()));
    for (const w of wants) {
      const g = nounGender(w); if (!g) continue;
      const plural = /s$/i.test(strip(w.split(/\s+/)[0]));
      const k = (g === "f" ? 1 : 0) + (plural ? 2 : 0);
      // hasta dos determinantes seguidos delante del término ("todos sus medicamentos")
      const re = new RegExp(`(?<![\\p{L}])((?:(?:${DET_RE})\\s+){1,2})(${reEsc(w)})(?![\\p{L}])`, "giu");
      out = out.replace(re, (m, dets, term) => dets.replace(new RegExp(`(?<![\\p{L}])(${DET_RE})(?![\\p{L}])`, "giu"), (d) => {
        const row = DET_OF.get(d.toLowerCase()); if (!row) return d;
        let r = row[k];
        if (d[0] !== d[0].toLowerCase()) r = r.charAt(0).toUpperCase() + r.slice(1);
        return r;
      }) + term);
    }
    return out;
  }
  /** Saca las formas buscables de un texto: "ATM (Automated Teller Machine)" → atm, automated teller machine;
   *  "copago, pago compartido / co-pay" → cada variante; "beneficiario(a)" → beneficiario; "to renew" → renew. */
  function keyVariants(text) {
    const out = [];
    const add = (v) => {
      v = strip(v).replace(/^\s*(to|the|el|la|los|las|un|una)\s+/, "").replace(/[“”"']/g, "").replace(/\s+/g, " ").trim();
      v = v.replace(/-/g, " ").replace(/\s+/g, " ").trim();   // "no-fault" = "no fault"
      if (v.length < 2) return;
      out.push(v);
      if (v.includes(".")) { const d = v.replace(/\./g, "").replace(/\s+/g, " ").trim(); if (d.length >= 2) out.push(d); }
    };
    for (const part of String(text).split(/[,;/]/)) {
      const ac = part.trim().replace(/[()]/g, "");
      if (/^[A-Z]{2,6}$/.test(ac)) { const l = ac.toLowerCase().split(""); out.push(l.join(" "), l.join(".") + ".", l.join(". ") + "."); }
      const inner = [...part.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]);
      add(part.replace(/\([^)]*\)/g, " "));
      for (const i of inner) if (i.trim().split(/\s+/).length >= 2 || /^[a-z]{4,}$/i.test(i.trim())) add(i);
    }
    return out;
  }
  function buildIndex() {
    termIndex = new Map();
    const ignore = new Set((window.GLOSARIO_IGNORAR || []).map((w) => strip(w)));
    for (const e of glossary) {
      for (const k of [e.t, e.tr]) {
        if (!k) continue;
        for (const key of keyVariants(k)) {
          if (ignore.has(key) || (key.length < 3 && !/^[a-z]{2}$/.test(key) )) continue;
          if (!termIndex.has(key)) termIndex.set(key, e);
        }
      }
    }
    const keys = [...termIndex.keys()].sort((a, b) => b.length - a.length).map(reEsc);
    termRe = keys.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${keys.join("|")})(?:es|s)?(?![\\p{L}\\p{N}])`, "gu") : null;
    const KW = window.KEYWORDS || {};
    for (const d of DOMS) {
      const list = (KW[d] || []).map((w) => reEsc(strip(w)));
      kwRe[d] = list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${list.join("|")})(?:es|s)?(?![\\p{L}\\p{N}])`, "gu") : null;
    }
    $("glossInfo").textContent = `Active glossary: ${glossary.length} entries.`;
  }

  // ───────────────── Análisis de frase (sin IA, reglas + diccionario) ─────────────────
  const QUESTION_RE = /(\?|^(que|como|cuando|donde|por que|porque|cual|cuales|quien|cuanto|cuanta|cuantos|puedo|puede|podria|tengo que|debo|necesito saber|what|how|when|where|why|which|who|can|could|does|did|will|would|should|may i)\b|\b(no entiendo|no entendi|tengo una (duda|pregunta)|una pregunta|i don'?t understand|i have a question)\b)/;
  const NUM_RE = /\$\s?\d[\d,.]*|\d+(?:[.,:/-]\d+)*(?:\s?(?:dolares|dollars|pesos|usd|%|por ciento|percent|am|pm|a\. ?m\.|p\. ?m\.))?/g;

  function analyze(text) {
    const { out: n, map } = normMap(text);
    const terms = []; const spans = [];
    if (termRe) {
      termRe.lastIndex = 0; let m;
      const nT = n.replace(/-/g, " ").replace(/\b(opening statements?|(?:make|making|made|give|any) (?:any |a )?statements?|(?:me|te|se|nos|le|les|no) acuerd[oaá]\w*|de acuerdo|ponerse de acuerdo|pongamos de acuerdo)\b/g, (m) => " ".repeat(m.length));
      while ((m = termRe.exec(nT))) {
        const e = termIndex.get(m[1]);
        if (e) { terms.push(e); spans.push({ a: m.index, b: m.index + m[0].length, kind: "term", e }); }
      }
    }
    const nums = []; NUM_RE.lastIndex = 0; let m2;
    while ((m2 = NUM_RE.exec(n))) {
      const raw = text.slice(map[m2.index], map[m2.index + m2[0].length]).trim();
      if (/\d{2,}|\$|%|[:/]/.test(raw) || /dolar|dollar|peso|usd|ciento|percent/i.test(raw)) nums.push(raw);
      spans.push({ a: m2.index, b: m2.index + m2[0].length, kind: "num" });
    }
    const score = { medico: 0, legal: 0, bancario: 0, seguros: 0, escolar: 0 };
    // un deletreo ("G-E-R-A-R-D-O", "R E L") no dice nada del tema
    if (/^[\s\p{P}]*(?:\p{L}[\s.,-]+){2,}\p{L}[\s\p{P}]*$/u.test(text)) { terms.length = 0; spans.length = 0; } else {
      for (const d of DOMS) { if (kwRe[d]) score[d] += (n.match(kwRe[d]) || []).length; }
      for (const e of terms) if (score[e.dom] !== undefined) score[e.dom] += 2;
    }
    const max = Math.max(...Object.values(score));
    const doms = max > 0 ? DOMS.filter((d) => score[d] > 0 && score[d] >= max * 0.5) : [];
    // una frase que empieza en minúscula continúa la anterior ("…do a culture," + "which will take one to two days"):
    // solo es pregunta si lleva "?" o una frase como "tengo una pregunta"
    const question = /^[a-z]/.test(text.trim()) ? /\?|\b(no entiendo|tengo una (duda|pregunta)|i don'?t understand|i have a question)\b/.test(n) : QUESTION_RE.test(n.trim());

    return { text, n, map, spans, terms, nums, score, doms, question, html: renderHtml(text, map, spans) };
  }
  /** HTML resaltado (sin solapamientos; la información clave tiene prioridad). */
  function renderHtml(text, map, spans) {
    const pri = { key: 0, term: 1, num: 2 };
    const sorted = spans.slice().sort((x, y) => x.a - y.a || (pri[x.kind] - pri[y.kind]) || y.b - x.b);
    let html = "", pos = 0, last = -1;
    for (const s of sorted) {
      if (s.a < last) continue;
      const oa = map[s.a], ob = map[s.b];
      html += esc(text.slice(pos, oa));
      const frag = esc(text.slice(oa, ob));
      html += s.kind === "term" ? `<mark class="hl-term" title="${esc(`${s.e.t} = ${s.e.tr} · ${s.e.d}`)}">${frag}</mark>`
        : s.kind === "key" ? `<mark class="hl-key" data-k="${esc(s.label)}" title="${esc(s.label)}">${frag}</mark>`
        : `<mark class="num">${frag}</mark>`;
      pos = ob; last = s.b;
    }
    return html + esc(text.slice(pos));
  }

  // El hablante en inglés pide datos personales → recordatorio de política para el intérprete
  const PII_REQ = /\b((can|could|may) i (have|get|confirm|verify)|what('s| is| are)|please (provide|give|confirm|verify|spell)|i (need|will need)|tell me|give me|confirm)\b[^.?!]{0,40}\b(your|ur|the patient'?s|his|her|their|the caller'?s)\b[^.?!]{0,25}\b(full name|last name|first name|name|address|phone|number|date of birth|birthday|dob|social|ssn|e-?mail|card|account|routing|policy|member|zip|location|pin|password)\b|\bwhere (are you|do you live|are you calling from)\b|\binterpreter,? (what is|what's|can i have) your\b/;
  function suggestionsFor(a) {
    const out = []; const seen = new Set();
    const push = (s, dom) => { const k = s.es; if (!seen.has(k)) { seen.add(k); out.push({ ...s, dom }); } };
    if (a.lang === "en" && PII_REQ.test(a.n)) push({
      en: "Personal information request — interpret the question to the LEP. As the interpreter, you are not allowed to provide or confirm personal information yourself.",
      es: "Solicitud de datos personales: interprete la pregunta al LEP. Como intérprete, no tiene permitido proporcionar ni confirmar datos personales.",
      titulo: "Not allowed" }, "policy");
    const rules = (window.REGLAS || []).slice().sort((x, y) => (y.prio || 0) - (x.prio || 0));
    for (const r of rules) {
      r.re.lastIndex = 0;
      if (r.re.test(a.n)) for (const s of r.s) push({ es: fill(s.es), en: fill(s.en) }, r.dom);
    }
    for (const c of allCards()) {
      if (c._re && (c._re.lastIndex = 0, c._re.test(a.n))) push({ es: fill(c.es), en: fill(c.en), titulo: c.titulo }, c.cat === "Disclosures" ? "aviso" : "tarjeta");
    }
    for (const it of (a.keyItems || [])) {
      if (!it.read || it.type === "number" && !it.check) continue;
      const v = it.read.includes(": ") ? it.read.split(": ").slice(1).join(": ") : it.read;
      const vEs = it.readEs ? it.readEs : null;
      push({ en: `Just to confirm, your ${it.read.includes(": ") ? it.read.replace(": ", " is ") : "information is " + v}?`,
             es: vEs ? `Para confirmar, su ${vEs.replace(": ", " es ")}, ¿correcto?` : `Para confirmar: ${v}, ¿correcto?`, titulo: "Read back" }, it.check ? "verify" : "confirm");
      if (it.check && /digits/.test(it.note || "")) push({ en: "Could you please repeat the number slowly, digit by digit?", es: "¿Podría repetir el número despacio, dígito por dígito?" }, "verify");
    }
    if (a.question && !out.some((s) => s.dom === "duda"))
      push({ es: "Buena pregunta, permítame verificarlo.", en: "Good question, let me check that for you." }, "duda");
    if (!out.length) {
      const lead = leadDomain();
      for (const s of (window.SUGERENCIAS_DEFECTO || {})[lead || "general"] || []) push(s, lead || "general");
    }
    // primero: verificar datos, luego avisos (disclosures)
    const rank = (d) => (d === "policy" ? 5 : d === "interp" ? 4 : d === "verify" ? 3 : d === "aviso" ? 2 : d === "confirm" ? 1 : 0);
    // el intérprete SÍ puede dar su nombre e ID: en ese caso no aplica la alerta de datos personales
    if (out.some((x) => x.dom === "interp" && /^My name is/.test(x.en || ""))) for (let i = out.length - 1; i >= 0; i--) if (out[i].dom === "policy") out.splice(i, 1);
    // si hay una sugerencia específica para el intérprete, la genérica sobra
    const spec = out.filter((x) => x.dom === "interp" && !/^\(Addressed/.test(x.en || ""));
    if (spec.length) for (let i = out.length - 1; i >= 0; i--) if (out[i].dom === "interp" && /^\(Addressed/.test(out[i].en || "")) out.splice(i, 1);
    out.sort((x, y) => rank(y.dom) - rank(x.dom));
    return out.slice(0, 7);
  }

  // ───────────────── Estado de la sesión (solo memoria) ─────────────────
  let session = null;
  // nombres de lugares de esta llamada ("Sunset Park"): solo en memoria y se borran con End
  const seenPlaces = new Map();
  const PLACE_RE = /\b((?:[A-Z][\p{L}'.-]*\s+){1,3})(Park|Avenue|Street|Road|Boulevard|Drive|Lane|Bridge|Heights|Hills|Beach|Square|Plaza|Parkway|Expressway|Highway|Mall|Gardens|Village)\b/gu;
  const PLACE_STOP = /^(The|A|An|In|At|On|To|Did|Is|Was|And|Or|But|Okay|Ok|So|Yes|No|Said|You|He|She|They|We|I|Near|By|From|Of|It|That|This|Your|His|Her|My|Our|Their|Go|Going|Wait|First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh|Twelfth|Main)$/;
  /** "Sunset Park", "Kingsbridge Road": nombres de lugares que no se traducen ("el parque de la puesta del sol").
   *  Las calles con número u ordinal ("6th Avenue", "Sixth Avenue") sí se traducen ("la 6.ª Avenida"). */
  function placeNames(text) {
    const out = []; let m; PLACE_RE.lastIndex = 0;
    while ((m = PLACE_RE.exec(text))) {
      const ws = m[1].trim().split(/\s+/);
      while (ws.length && PLACE_STOP.test(ws[0])) ws.shift();
      if (!ws.length) continue;
      const p = ws.join(" ") + " " + m[2];
      out.push(p);
      if (session) seenPlaces.set(p.toLowerCase(), p);
    }
    return out;
  }
  /** "is it in sunset park?" → "is it in Sunset Park?" si ese lugar ya se nombró en la llamada */
  function capPlaces(text) {
    for (const [low, p] of seenPlaces) text = text.replace(new RegExp(`(?<![\\p{L}])${reEsc(low)}(?![\\p{L}])`, "giu"), p);
    return text;
  }
  let callSeq = 1;   // cambia con cada End (ver translate)
  const freshSession = () => ({
    acc: { medico: 0, legal: 0, bancario: 0, seguros: 0, escolar: 0 },
    termsSeen: new Map(),   // entrada → contador
    recent: [],             // últimas frases (contexto para sugerencias)
    keys: [], keySeq: 0, rowSeq: 0, partSeq: 0, expect: null,   // información clave (solo memoria)
    liveTerms: new Set(),   // términos ya contados en la frase en curso
    zx: new Set(),          // términos que el traductor cambió en esta llamada: se piden ya protegidos (más rápido)
    quick: new Map(),       // correcciones rápidas de esta llamada: "oído→correcto|tema" → { heard, correct, dom, n, re }
    gender: { m: 0, f: 0 }, // ¿de quién se habla: "él" o "ella"? (solo contadores; para los pronombres al traducir)
    it: false,              // ¿es una llamada de soporte? (contraseñas, mesa de ayuda)
    traf: false,            // ¿es un control de tránsito? (placas, multa, grúa)
    work: false,            // ¿se ha hablado del trabajo? ("compañero" = co-worker, no "partner")
    count: 0,
  });
  const leadDomain = () => {
    if (!session) return null;
    const best = DOMS.reduce((a, b) => (session.acc[a] >= session.acc[b] ? a : b));
    return session.acc[best] > 0 ? best : null;
  };

  // ───────────────── Render ─────────────────
  const fmtTime = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

  function renderSuggestions(list) {
    const box = $("suggestions");
    if (!list.length) return;
    const [p1, p2] = primaryOrder();
    box.innerHTML = list.map((s) => `
      <div class="sugg${s.older ? " older" : ""}${s.dom === "policy" ? " policy-s" : s.dom === "interp" ? " interp-s" : ""}" data-${p1}="${esc(s[p1] || "")}" data-${p2}="${esc(s[p2] || "")}">
        <span class="src tag ${s.dom}">${esc(s.titulo && s.dom === "tarjeta" ? s.titulo : (DOM_LABEL[s.dom] || s.dom))}</span>
        <div class="pri" data-l="${p1}">${esc(s[p1] || s[p2])}</div>${s[p2] && s[p1] ? `<div class="sec" data-l="${p2}">${esc(s[p2])}</div>` : ""}
      </div>`).join("");
  }

  function renderMeter() {
    const total = DOMS.reduce((t, d) => t + session.acc[d], 0) || 1;
    const lead = leadDomain();
    for (const el of $("domainMeter").children) {
      const d = el.dataset.dom;
      const pct = Math.round((session.acc[d] / total) * 100);
      el.querySelector("b").textContent = pct + "%";
      el.classList.toggle("lead", d === lead);
      el.hidden = pct === 0;
    }
    for (const b of $("cardTabs").children) b.textContent = b.dataset.cat + (TAB_FOR_DOM[lead] === b.dataset.cat ? " ●" : "");
  }

  function termHTML(e, n) {
    return `<div class="term ${e.dom}">${n ? `<span class="n">×${n}</span>` : ""}
      <span class="w">${e.mine ? `<span class="mine" title="Your term">★</span> ` : ""}${esc(String(e.t).split(" / ")[0])}</span> → <span class="tr">${esc(e.tr || "")}</span>${e.tema && e.tema !== "General" ? ` <span class="tema">${esc(e.tema)}</span>` : ""}
      <div class="d">${esc(e.d || "")}</div></div>`;
  }
  function renderTerms() {
    const arr = [...session.termsSeen.entries()].sort((a, b) => b[1].t - a[1].t);
    $("termCount").textContent = arr.length;
    $("terms").innerHTML = arr.length ? arr.map(([e, v]) => termHTML(e, v.n)).join("") : `<p class="empty">Glossary terms will appear here when they are heard.</p>`;
  }
  // ───────────────── Información clave ─────────────────
  const KEY_ICON = {};   // diseño sobrio: sin íconos
  /** Guarda los datos de una frase: si llega el resto de un número dictado en partes, actualiza el mismo dato. */
  function storeKeys(items, rowId) {
    const now = Date.now();
    const houseNo = (v) => (String(v || "").match(/^\s*(\d{1,6})\b/) || [])[1];
    for (const it of items) {
      // la misma dirección repetida (el operador la confirma: "dispatched to 2828 Hayes Road"): se actualiza la que ya
      // estaba con la versión más reciente y se anota la anterior ("Earlier: 2828 Highest Road"), sin duplicarla
      if (it.type === "address" && houseNo(it.value)) {
        const same = session.keys.find((k) => k.type === "address" && houseNo(k.value) === houseNo(it.value));
        if (same) {
          if (strip(same.value) !== strip(it.value)) {
            const earlier = same.earlier || same.value;
            Object.assign(same, it, { id: same.id, t: now, rows: [...new Set([...(same.rows || []), rowId])], earlier, note: `Earlier: ${earlier} — confirm`, before: { ...same } });
          } else same.rows = [...new Set([...(same.rows || []), rowId])];
          continue;
        }
      }
      const prev = session.keys.find((k) => k.type === it.type && k.digits && it.digits && it.digits.startsWith(k.digits) && it.digits !== k.digits && now - k.t < 30000)
        || session.keys.find((k) => k.type === it.type && k.value === it.value);
      // dato dictado en partes: se guarda cómo estaba antes, por si luego se corrige la frase que lo completó
      if (prev) { const before = { ...prev }; Object.assign(prev, it, { id: prev.id, t: now, rows: [...new Set([...(prev.rows || []), rowId])], before: prev.part !== it.part ? before : prev.before }); continue; }
      session.keys.push({ ...it, id: ++session.keySeq, t: now, rows: [rowId], time: fmtTime(elapsed()) });
    }
  }
  /** Quita los datos que salieron de estas frases (para volver a leerlos de su texto corregido). Si un dato se
   *  completó con una de ellas pero empezó en otra frase, vuelve a como estaba antes (nunca se pierde). */
  function dropPartKeys(ids) {
    session.keys = session.keys.flatMap((k) => {
      if (k.confirmed || !ids.has(k.part)) return [k];
      let b = k.before; while (b && ids.has(b.part)) b = b.before;
      return b ? [{ ...b, id: k.id }] : [];
    });
  }
  function keyValueShown(k) { return cfg.mask && k.sensitive && !k.revealed ? KeyInfo.mask(k.type, k.value) : k.value; }
  function keyLine(k) { return `${k.label}: ${k.value}`; }
  let seenKeys = 0;
  function renderKeys() {
    const box = $("keys");
    const list = session ? session.keys.filter((k) => !k.hidden) : [];
    $("keyCount").textContent = list.length;
    // en pantallas medianas, aviso en la pestaña cuando hay datos nuevos sin ver
    const hiddenSide = $("grid").classList.contains("t-assist") && getComputedStyle($("sideTabs")).display !== "none";
    if (!hiddenSide) seenKeys = list.length;
    $("keysDot").textContent = hiddenSide && list.length > seenKeys ? String(list.length - seenKeys) : "";
    if (!list.length) { box.innerHTML = `<p class="empty">Names, numbers, dates, amounts and IDs will appear here, organized by what was asked.</p>`; return; }
    // los datos con contexto (SSN, teléfono…) primero; números sueltos al final
    const order = (k) => (k.type === "number" ? 1 : 0);
    box.innerHTML = list.slice().sort((x, y) => order(x) - order(y) || y.t - x.t).map((k) => `
      <div class="key ${k.check ? "check" : ""} ${k.confirmed ? "ok" : ""} ${k.type}" data-id="${k.id}">
        <div class="key-top">
          <span class="key-label">${esc(k.label)}</span>
          <span class="key-acts">
            ${k.sensitive && cfg.mask ? `<button type="button" data-act="reveal" title="Show / hide">${k.revealed ? "Hide" : "Show"}</button>` : ""}
            <button type="button" data-act="copy" title="Copy">Copy</button>
            <button type="button" data-act="note" title="Add to notes">Note</button>
            <button type="button" data-act="ok" title="Mark as confirmed">✓</button>
            <button type="button" data-act="del" title="Discard">×</button>
          </span>
        </div>
        <div class="key-val">${esc(keyValueShown(k))}${k.alt ? ` <small>${esc(k.alt)}</small>` : ""}</div>
        ${k.note ? `<div class="key-note">${k.check ? "⚠ " : ""}${esc(k.note)}</div>` : ""}
        <div class="key-heard" title="What was heard">${k.time} · “${esc(k.raw || "")}”</div>
      </div>`).join("");
  }
  function addToNotes(line) {
    const n = $("notes");
    n.value += (n.value && !n.value.endsWith("\n") ? "\n" : "") + line + "\n";
    n.scrollTop = n.scrollHeight;
  }
  /** Extrae la información clave de una frase final y la integra (resaltado + panel + sugerencias). */
  function extractKeys(a, rowId, ctxExpect) {
    if (!window.KeyInfo) return [];
    const r = KeyInfo.extract(a.text, a.n, { expect: ctxExpect, now: Date.now(), map: a.map });
    a.keyItems = r.items;
    if (r.spans.length) a.html = renderHtml(a.text, a.map, a.spans.concat(r.spans.map((x) => ({ ...x, kind: "key" }))));
    return r;
  }


  // ───────────────── Traducción (todo en el dispositivo, sin internet ni API keys) ─────────────────
  // Traductor local del núcleo (opus-mt de la Universidad de Helsinki, en CTranslate2): corre en este equipo,
  // por el IPC interno de la ventana. Se carga al empezar la llamada y se libera con End.
  /** Regex que encuentra un término sin importar acentos ni mayúsculas ("cobertura" = "cobertúra"). */
  function looseRe(term) {
    const map = { a: "[aáàä]", e: "[eéèë]", i: "[iíìï]", o: "[oóòö]", u: "[uúùü]", n: "[nñ]" };
    const body = strip(term).trim().split("").map((ch) => (/\s/.test(ch) ? "[\\s-]+" : map[ch] || reEsc(ch))).join("").replace(/(\[\\s-\]\+)+/g, "[\\s-]+");
    return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "giu");
  }
  /** Traducción con tus términos preferidos: antes de traducir, cada término se cambia por una marca (ZX1, ZX2…)
   *  que el traductor deja intacta; después la marca se reemplaza por tu traducción. Si se perdiera una marca,
   *  se traduce normal y se corrige con el método anterior. */
  // call: número de la llamada en que nació la traducción (0 = fuera de una llamada). Si esa llamada ya terminó (End),
  // los pedazos que falten no se piden al núcleo: así no vuelve a cargar el traductor y la memoria baja al instante.
  async function translate(text, from, quick, call = session ? callSeq : 0) {
    // una frase que solo son números ("425-475-7475.") no se traduce: el traductor a veces la devolvía vacía y el
    // teléfono desaparecía de la traducción
    if (/\d/.test(text) && /^[\s\d().,:;\/+#$%-]+$/.test(text)) return text.trim();
    const out0 = await translateBase(text, from, quick, call);
    if (!out0) return out0;
    let out = bancoOut(text, transitoOut(text, soporteOut(text, await applyTopic(text, out0, from, call), from), from), from);
    // "tengo la del registro" en una llamada de un carro = la tarjeta de circulación (registration), no "log/record"
    if (from === "es" && /\bregistro\b/i.test(text) && (/\b(carro|vehículo|vehiculo|título|titulo|grúa|grua|placas|troca)\b/i.test(text)
      || (session && session.recent.some((a) => /\b(vehicle|car|title|registration|tow|towed|vehiculo|carro|titulo|grua|placas)\b/.test(a.n || ""))))) {
      out = out.replace(/\bthe one from the (?:log|record|registry|register)\b/gi, "the registration").replace(/\bthe (?:log|registry|register)\b/g, "the registration");
    }
    // "hay que ponerle las esposas / pararlo con grillo" (policía): esposas = handcuffs, grillos = restraints (no "wife", "cricket")
    if (from === "es" && /\bgrillos?\b/i.test(text)) {
      out = out.replace(/\bcrickets?\b/gi, "restraints");
      if (/\besposas?\b/i.test(text)) out = out.replace(/\b(?:the |a |his |her )?wi(?:fe|ves)\b/gi, "handcuffs");
      out = out.replace(/\bhandcuffs (?:in|with|on) (?:a |the )?restraints\b/gi, "handcuffs and restraints").replace(/\b(with|in) a restraints\b/gi, "$1 restraints").replace(/\bgotta stick handcuffs\b/gi, "gotta put handcuffs");
    }
    // llamada del 911 (0.3.22): "teniendo relaciones íntimas" = "being intimate" (no "having intimate relationships");
    // "pago mi parqueo" = "pay for my parking" (no "pay my parking lot"); "color rojo" = "red" (no "red colour")
    if (from === "es") {
      out = out.replace(/\b(were|was|are|is|been|be)\s+having\s+intimate\s+relat(?:ionship|ion)s\b/gi, "$1 being intimate").replace(/\bhaving intimate relat(?:ionship|ion)s\b/gi, "being intimate")
        .replace(/\bpay(s|ing)?\s+(?:for\s+)?(my|the|his|her|your|our|their)\s+parking(?:\s+lot)?\b/gi, (m, e, d) => `pay${e || ""} for ${d} parking`)
        .replace(/\bcolour(s?)\b/g, "color$1").replace(/\bColour(s?)\b/g, "Color$1")
        .replace(/\b(red|blue|white|black|gr[ae]y|silver|green|yellow|orange|brown|purple|gold|beige)\s+colou?r(?!s)\b/gi, "$1")
        .replace(/\b(red|blue|white|black|gr[ae]y|silver|green|yellow|orange|brown|purple|gold|beige)\s+in\s+colou?r\b/gi, "$1");
      // "el seguro de la puerta / ventana" = the lock (no "insurance"): robo o alguien que entró por el balcón
      const LOCK = /\b(puertas?|ventanas?|balc[oó]n|cerraduras?|candados?|chapas?|portón|porton|entr[oó]|entraron|meti[oó]|forz[oó]|forzaron|quebr[oó]|rompi[oó]|abri[oó]|robo|robaron|ladr[oó]n)\b/i;
      if (/\bseguros?\b/i.test(text) && /\binsurances?\b/i.test(out) && !/\b(p[oó]liza|reclamo|aseguradora|deducible|cobertura|m[eé]dico|carro|auto)\b/i.test(text)
        && (LOCK.test(text) || (/\b(el|los|ese|este)\s+seguros?\b/i.test(text) && !/\b(llam|pag|cubr|aseguradora)/i.test(text) && session && session.recent.some((a) => /\b(balcony|window|door|lock|broke in|break in|burglar|intruder|exited|balcon|ventana|puerta|entro)\b/.test(a.n || ""))))) {
        out = out.replace(/\binsurances\b/g, "locks").replace(/\binsurance\b/g, "lock").replace(/\bInsurance\b/g, "Lock");
        // "Pienso que el seguro sí, porque…" = "I think it was the lock, because…"
        if (/\bel seguro s[ií](?![\p{L}])/iu.test(text)) out = out.replace(/\bthe lock (?:does|is|did|was|yes)\b,?/, "it was the lock,");
      }
      // "dónde había quedado el carro para bajar mi cartera" = "the car… to get my wallet" (no "the cart… to lower my wallet");
      // "quedó en el carro" (la cartera) = "it was left in the car" (no "I'm in the car"); "me puedo marcar" = "I can call"
      if (/\b(carro|coche|auto)\b/i.test(text)) out = out.replace(/\bthe cart\b/g, "the car").replace(/\bThe cart\b/g, "The car");
      out = out.replace(/\bto (?:lower|take down|bring down) (my|his|her|your|the) (wallet|purse|bag|ID|documents|things|stuff)\b/gi, "to get $1 $2");
      if (/\bbajar (?:mi|la|su|sus|mis|las|los) (?:cartera|billetera|bolsa|mochila|cosas|documentos|identificación)/i.test(text))
        out = out.replace(/\bto (?:put|take|bring|lower|get) (my|his|her|your|the) (wallet|purse|bag|backpack|things|stuff|documents|ID)(?: down| off| out)?\b/gi, "to get $1 $2");
      if (/\bqued[oó] en el (carro|coche|auto|vehículo|vehiculo)\b/i.test(text) && !/\b(yo|me) qued/i.test(text)) out = out.replace(/\bI(?:'m| am| was| stayed| got left| was left) (?:still )?in the car\b/g, "it was left in the car");
      out = out.replace(/\b(?:I can|I'll|I will) dial myself(?: up)?\b/g, (m) => m.replace(/ dial myself(?: up)?/, " call"));
      // "en la app me salió como que no se hizo la reserva" / "me sale que sí" = "it showed / it shows…" (no "I didn't make", "I find that yes")
      if (/\bme sal(?:e|ió|io|ía)\s+(?:como\s+)?que\b/i.test(text)) {
        out = out.replace(/\bI (?:find|get|come out|see) that yes\b/g, "it shows that it did").replace(/\bI (?:find|get|come out|see) that\b/g, "it shows that")
          .replace(/\bI (?:kind of |sort of )?(?:didn't|did not) make the (reservation|booking|payment|purchase|transfer)\b/g, "it showed as if the $1 didn't go through");
      }
      // acoso en el trabajo (0.3.29): "él te rozó" = brushed against you (no "grazed"); "workmate" → co-worker; "ella y yo" = she and I
      if (/\broz(?:ó|o|ado|ando|ándome|andome|aron)(?![\p{L}])/iu.test(text)) out = out.replace(/\b(?:grazed|rubbed|brushed)(?: against| up against)?\b/g, "brushed against").replace(/\b(?:grazing|rubbing|brushing)(?: up)?(?: against)?(?: me)?\b/g, "brushing against me");
      if (/\btrabajo\b|\bcompañer/i.test(text)) out = out.replace(/\b(?:workmate|colleague|coworker)(s?)\b/g, "co-worker$1").replace(/\bco-worker of\b/g, "co-worker from").replace(/\bex-co-?worker/g, "former co-worker").replace(/\ban former\b/g, "a former");
      if (/\bpas[oó] por mi lado\b/i.test(text)) out = out.replace(/\b([Hh]e|[Ss]he) (?:came|went|passed|walked) by (?:me|my side)\b/g, "$1 walked past me");
      if (/\ble la atención\b|\b(?:ll[aá]me|llama|llámen)le la atención\b/i.test(text)) out = out.replace(/\bRe(?:pent|proach|buke)\b/g, "Reprimand").replace(/\bre(?:pent|proach|buke)\b/g, "reprimand");
      out = out.replace(/(^|[.!?]\s+)Me and (she|he)\b(?!')/g, (m, pre, p) => pre + p[0].toUpperCase() + p.slice(1) + " and I");
      // "terminó su turno" (trabajo) = shift; "se cree más que el manager" = acts like he's above; smack = golpe con la mano
      if (/\bturno\b/i.test(text)) out = out.replace(/\bturn (ended|was over|finished|is over)\b/g, "shift $1");
      out = out.replace(/\b(?:believes|thinks) (?:himself|herself|he's|she's) (?:to be )?(?:more|better|bigger|greater) than the (manager|boss|supervisor)\b/g, "acts like more than the $1").replace(/\ba harassment\b/g, "harassment");
      // "¿Lo vamos a poder sacar?" (de la cárcel) = "get him out" (no "get him")
      if (/\bsacar(?:lo|la|los|las)?\b|\b(?:lo|la|los|las) (?:\p{L}+ )?(?:sacar|saque|saquen)\b/iu.test(text)) out = out.replace(/\bget (him|her|them)\b(?! out| back)/g, "get $1 out");
      // "Debería estar, porque…" sin sujeto = "It should be" (no "I should be")
      if (/^\s*[Dd]ebería (estar|ser)\b/.test(text)) out = out.replace(/^(\s*)(?:I|He|She) should be\b/, "$1It should be");
      // fechas en inglés de EE. UU.: "12 October 1996" → "October 12, 1996"
      out = out.replace(/\b(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(January|February|March|April|May|June|July|August|September|October|November|December),?\s+(?:of\s+)?(\d{4})\b/g, "$2 $1, $3");
      // "policía" en una llamada profesional = officer / police (no "cop", que suena informal)
      if (/\bpolic[ií]as?\b/i.test(text)) out = out.replace(/\bcops\b/g, "officers").replace(/\bcop\b/g, "officer").replace(/\bCops\b/g, "Officers").replace(/\bCop\b/g, "Officer");
      // "placa" en una llamada de un carro = license plate (no "badge")
      if (/\bplacas?\b/i.test(text) && /\bbadges?\b/i.test(out) && !/\b(polic[ií]a|oficial|agente|sheriff|guardia)\b/i.test(text)
        && (/\b(carro|coche|auto|vehículo|vehiculo|troca|camioneta|toyota|honda|ford|nissan|chevy|dodge|[A-Z]{1,3}\.?\s?\d{3,})\b/i.test(text) || /\d/.test(text)
          || (session && session.recent.some((a) => /\b(vehicle|car|truck|toyota|honda|ford|nissan|plate|carro|coche|troca|vehiculo|placas?)\b/.test(a.n || ""))))) {
        out = out.replace(/\bbadges\b/g, "license plates").replace(/\bbadge\b/g, "license plate").replace(/\bBadge\b/g, "License plate");
      }
    }
    // los nombres de personas no se traducen ("se llama Juan" no es "John")
    if (from === "es") for (const [e, i] of [["Juan", "John"], ["Miguel", "Michael"], ["José", "Joseph"], ["Jose", "Joseph"], ["María", "Mary"], ["Maria", "Mary"], ["Pedro", "Peter"], ["Pablo", "Paul"], ["Jorge", "George"], ["Carlos", "Charles"], ["Antonio", "Anthony"]])
      if (new RegExp(`(?<![\\p{L}])${e}(?![\\p{L}])`, "u").test(text) && !new RegExp(`\\b${i}\\b`).test(text)) out = out.replace(new RegExp(`\\b${i}\\b(?! the Baptist)`, "g"), e);
    // nombres con significado: "Juan Bautista" no es "John the Baptist"
    if (from === "es" && /\bJuan Bautista\b/.test(text)) out = out.replace(/\bJohn the Baptist\b/g, "Juan Bautista");
    // "cita" en una llamada de intérprete casi siempre es "appointment" (no "date"), salvo que se hable de pareja
    if (from === "es" && /\bcitas?\b/i.test(text) && !/\b(novi[oa]|pareja|amor|romántic|romantic|fechas?)/i.test(text)) out = out.replace(/\b(a|the|my|your|his|her|our|their)\s+date\b/gi, (m, d) => (/^a$/i.test(d) ? d + "n" : d) + " appointment").replace(/\bdates\b/g, "appointments");
    if (from === "es") out = out.replace(/\btextes\b/g, "texts").replace(/\b(ones?) \1\b/g, "$1");
    // "Sí" → "Yes" (no "Yeah"/"Yep": suena informal en una llamada profesional); "Nope" → "No"
    if (from === "es") out = out.replace(/\b(?:Yeah|Yep|Yup)\b/g, "Yes").replace(/\b(?:yeah|yep|yup)\b/g, "yes").replace(/\bNope\b/g, "No").replace(/\bnope\b/g, "no").replace(/(^|\s)'[Cc]ause\b/g, "$1because").replace(/\bgonna\b/g, "going to").replace(/\bGonna\b/g, "Going to").replace(/\bwanna\b/g, "want to");
    // deletreo en español ("B de Víctor y D de dedo") → "B as in Victor and D as in dedo"
    if (from === "es" && /(^|[\s,.])[A-ZÑ] de [A-Za-záéíóúñ]+/.test(text)) out = out.replace(/\b([A-Z]),? (?:of|from|for|de) (?:the )?([A-Za-z]+)\b/g, "$1 as in $2");
    // la palabra de cada letra se conserva como se dijo ("B de burro" → "B as in burro", no "B as in donkey")
    if (from === "es") {
      const ws = [...text.matchAll(/(?:^|[\s,.])[A-ZÑ] de ([\p{L}-]+)/gu)].map((m) => m[1]);
      let k = 0;
      if (ws.length) out = out.replace(/\b([A-Z]) as in ([\p{L}-]+)/gu, (m, L) => (k < ws.length ? `${L} as in ${ws[k++]}` : m));
    }
    if (from === "en") {
      // "S as in Sam" → "S de Sam" (no "S como en Sam"; "I as in Ida" no es "yo")
      if (/\b[A-Z] (?:as in|like|for) [A-Z]/.test(text)) {
        const ls = [...text.matchAll(/\b([A-Z]) (?:as in|like|for) ([\p{L}-]+)/gu)];
        let k = 0;
        out = out.replace(/(^|[\s,¿¡])(?:[A-ZÑ]|yo|Yo) (?:como(?: en)?|de|para|por) ([\p{L}-]+)/gu, (m, p) => (k < ls.length ? `${p}${ls[k][1]} de ${ls[k++][2]}` : m));
      }
      // alfabeto fonético: las palabras se dicen igual ("Echo", no "Eco")
      if (window.KeyInfo && /\b(Alpha|Bravo|Charlie|Delta|Echo|Foxtrot|Golf|Hotel|India|Juliet|Kilo|Lima|Mike|November|Oscar|Papa|Quebec|Romeo|Sierra|Tango|Uniform|Victor|Whiskey|X-ray|Yankee|Zulu)\b.*\b(Alpha|Bravo|Charlie|Delta|Echo|Foxtrot|Golf|Hotel|India|Juliet|Kilo|Lima|Mike|November|Oscar|Papa|Quebec|Romeo|Sierra|Tango|Uniform|Victor|Whiskey|X-ray|Yankee|Zulu)\b/.test(text)) {
        const PH = { Eco: "Echo", Julieta: "Juliet", Uniforme: "Uniform", "Papá": "Papa", "Rayos X": "X-ray", "Rayos x": "X-ray", "Rayo X": "X-ray", "Noviembre": "November", "Golfo": "Golf", "Whisky": "Whiskey" };
        out = out.replace(/\b(Eco|Julieta|Uniforme|Papá|Rayos? [Xx]|Noviembre|Golfo|Whisky)\b/g, (m) => PH[m] || m);
      }
    }
    if (from === "en") {
      // un mes suelto ("March.") no es un verbo ("Marcha")
      const mes = /^\s*(January|February|March|April|May|June|July|August|September|October|November|December)([.!?]?)\s*$/.exec(text);
      if (mes) return { January: "Enero", February: "Febrero", March: "Marzo", April: "Abril", May: "Mayo", June: "Junio", July: "Julio",
        August: "Agosto", September: "Septiembre", October: "Octubre", November: "Noviembre", December: "Diciembre" }[mes[1]] + (mes[2] || ".");
      // "Thank you" sin punto: el traductor inventa "Gracias por su interés / evaluación / calificación" (llamada del usuario, 0.3.18)
      if (!/\b(for|interest|rating|evaluation|feedback|review)\b/i.test(text)) out = out.replace(/\b(Gracias|gracias) por (?:sus?|tus?) (?:interés|evaluación|calificación|valoración|comprensión|comentarios?)\b/g, "$1");
      // "I'm going to go ahead and add…" → "Voy a agregar…" (no "Voy a seguir adelante y añadir")
      if (/\bgo(?:ing)? ahead and\b/i.test(text)) out = out.replace(/\b([Vv]oy|[Vv]amos) a seguir adelante y (\p{L}+r(?:le|les|lo|la|los|las)?)\b/gu, "$1 a $2")
        .replace(/\b([Vv]oy|[Vv]amos) a seguir adelante y les haré saber\b/g, (m, v) => (v[0] === "V" ? "Les" : "les") + " voy a avisar")
        .replace(/\b([Vv]oy) a seguir adelante y (?:agrego|añado|agregué|añadí|he añadido|he agregado)(?![\p{L}])/gu, "Ya agregué").replace(/\b[Ss]eguiré adelante y /g, "");
      // letras deletreadas sueltas: "T. E. I." no es "T. E. Yo."; una fila que solo son letras se deja igual
      if (/^\s*(?:(?:Oh|Uh|Okay|So),?\s+)?(?:[A-Z](?:[.,-]\s*|\s+|$)){1,}\s*$/.test(text)) return text.trim();
      out = out.replace(/((?:\b[A-Z][.,-]\s*){1,})\bYo\b(?=[.,-]|\s+[A-Z]\b|$)/g, "$1I");
      // "Awesome. …" → no se pierde ("Excelente. …")
      if (/^\s*(?:Awesome|Great|Perfect|Excellent)[.!,]\s+\S/.test(text) && !/^\s*(?:Excelente|Genial|Perfecto|Muy bien|Estupendo|Fantástico|Increíble)\b/i.test(out)) out = "Excelente. " + out.trim().replace(/^(?:Sí|Bueno),\s*/, (m) => m);
      // "Okay, did anybody…?" → no se pierde el "Okay" ("De acuerdo. ¿Alguien…?")
      if (/^\s*(?:Okay|OK|Ok|All right|Alright)[,.]\s+\S/.test(text) && !/^\s*(?:De acuerdo|Está bien|Bien|Muy bien|Ok|Okay|Vale|Bueno)\b/i.test(out)) out = "De acuerdo. " + out.trim();
      // "They are outside of 639 Crofton" → "Están afuera de…" (no "Se encuentra fuera de")
      if (/^\s*(?:They are|They're)\b/i.test(text)) out = out.replace(/^(\s*)Se encuentra\s+(?:fuera|afuera)\s+de\b/, "$1Están afuera de").replace(/^(\s*)Se encuentra\b/, "$1Se encuentran");
      // "the music is still going" → "sigue sonando" (no "sigue yendo")
      if (/\b(music|radio|tv|alarm)\b[^.?!]*\bstill going\b/i.test(text)) out = out.replace(/\bsigue yendo\b/g, "sigue sonando");
      // "Can I get the address…?" → "¿Me puede dar la dirección…?" (no "¿Puedo obtener…?")
      out = out.replace(/¿Puedo obtener (su|el|la|los|las|un|una|sus)\b/g, "¿Me puede dar $1").replace(/\bla dirección a la ubicación\b/g, "la dirección del lugar");
      // términos de la práctica: cosigner = aval (no "cosignatario"); fishtail = colearse; disciplinary segregation =
      // segregación disciplinaria; "a 4 wheel drive" = "de tracción en las 4 ruedas" (no "es una tracción");
      // "the most dangerous peril" = "el riesgo más peligroso" (no "el peligro más peligroso")
      if (/\bco-?signers?\b/i.test(text)) out = out.replace(/(?:\b(un|una|el|la|al|del)\s)?\b(?:co-?signatari[oa]|co-?firmante|cofiador)(s?)\b/gi, (m, a, pl) => (a ? ({ un: "un", una: "un", el: "el", la: "el", al: "al", del: "del" }[a.toLowerCase()] || a) + " " : "") + (pl ? "avales" : "aval"));
      if (/\bfish-?\s?tail/i.test(text)) out = out.replace(/\b(comenzó|empezó|empieza|comienza|empezaba|comenzaba) a (?:hacer )?(?:la )?cola de (?:pescado|pez)\b/g, "$1 a colearse")
        .replace(/\bhizo (?:una )?cola de (?:pescado|pez)\b/g, "se coleó").replace(/\bcolear(?:se)? de pez\b/g, "colearse");
      out = out.replace(/\bsegregación disciplinar\b/g, "segregación disciplinaria").replace(/\b(es|o|vehículo|carro|auto) una tracción\b/g, "$1 de tracción").replace(/\b[Aa]valo fiador\b/g, (m) => m[0] + "val o fiador")
        .replace(/\bel peligro más peligroso\b/g, "el riesgo más peligroso")
        .replace(/\bhabía sostenido (?:los|las) (?:intermitentes|direccionales)\b/g, "tenía puestas las direccionales")
        .replace(/\b(un|el) tubo de respiración\b/g, "$1 tubo respiratorio");
      // "Are there any weapons?" → "¿Hay alguna arma?" (no "¿Existe la alguna arma?"); "Is he being violent?" → "¿Está violento?"
      out = out.replace(/¿Existen? (?:la |el |las |los )?(algun[oa]s?|algún)\b/g, "¿Hay $1").replace(/¿Está siendo (violent[oa]|agresiv[oa])\b/g, "¿Está $1")
        .replace(/¿Cómo es que es (violent[oa]|agresiv[oa])\?/g, "¿Qué está haciendo? ¿Cómo está $1?")
        .replace(/\b(una?|la|el) casa privada\b/g, "$1 casa particular").replace(/\bcasa privada\b/g, "casa particular")
        // "Is this an apartment, private home or business?" → "¿Es un apartamento, una casa particular o un negocio?"
        .replace(/\bun apartamento, (?:una )?casa (?:privada|particular),? o (?:un )?negocio\b/g, "un apartamento, una casa particular o un negocio")
        .replace(/¿Es (?:este|esto|esta) (un apartamento|una casa)\b/g, "¿Es $1")
        // "Could I get your personal code?" → "¿Me podría dar su código…?" (no "¿Podría obtener su…?")
        .replace(/¿Podría obtener (su|el|la|los|las|un|una|sus)\b/g, "¿Me podría dar $1")
        // "any thoughts about suicide" → "pensamientos suicidas" (no "alguna idea sobre el suicidio")
        .replace(/\b(?:alguna idea|algún pensamiento|ideas?|pensamientos?) (?:sobre|de|acerca del?) (?:el )?suicidio\b/g, "pensamientos suicidas")
        // "first district court" → "la corte del Primer Distrito" (no "la primera corte de distrito")
        .replace(/\b(la|a la) primera corte (?:de|del) distrito\b/g, (m, a) => `${a} corte del Primer Distrito`).replace(/\bal primer distrito\b/g, "al Primer Distrito")
        // "he'll be okay to stay the night until he's transported…" → "pasar la noche hasta que lo trasladen"
        .replace(/\b(quedarse|permanecer) (?:en )?la noche\b/g, "pasar la noche").replace(/^(\s*)(?:Permanecerá|Permanezca|Quédese) (?:en )?la noche\b/, "$1Pasará la noche")
        .replace(/^(\s*)(?:Quédese|Permanezca|Se quedará|Permanecerá) hasta\b/, (m, sp) => (/\bstay the night\b/i.test(text) ? `${sp}Pasará la noche hasta` : m))
        .replace(/\bhasta que (?:sea|él sea|esté) (?:transportado|trasladado)\b/g, "hasta que lo trasladen").replace(/\bhasta que (?:sea|ella sea) (?:transportada|trasladada)\b/g, "hasta que la trasladen")
        // "what's a good phone number for him?" → "¿cuál es un número… donde se lo pueda localizar?" (no "qué es… para él")
        .replace(/\b([Yy]) lo que es (un número)/g, "$1 cuál es $2")
        .replace(/(¿(?:Y )?)[Qq]ué es (un número)/g, (m, a, b) => `${a}${a === "¿" ? "C" : "c"}uál es ${b}`)
        .replace(/\bdonde se le pueda localizar para (él|ella)\b/g, (m, p) => `donde se ${p === "él" ? "lo" : "la"} pueda localizar`)
        // "towed by Mary's Towing" → "remolcado por Mary's Towing" (el nombre de la grúa no se traduce)
        .replace(/\b(?:por |de |a |en )?(?:el |la |un |una )?(?:remolque|grúa|servicio de (?:remolque|grúa)|remolcador)(?:es)? de [\p{Lu}][\p{L}]+\b/gu, (m) => {
          const t = /\b([A-Z][\w]*(?:\s[A-Z][\w]*)?'s\s+Towing)\b/.exec(text); if (!t) return m;
          const pre = (/^(por|de|a|en) /.exec(m) || [""])[0]; return pre + t[1];
        })
        // llamada de banco (0.3.28): "dispute" = reclamación (más fácil de entender que "disputa"), salvo "domestic dispute"
        .replace(/\b(crear|plantear|levantar|presentar|abrir|iniciar|hacer)(le)? (la|una|su) disputa\b/g, (m, v, le, a) => (/\bdisputes?\b/i.test(text) && !/\bdomestic dispute/i.test(text) ? `abrir${le || ""} ${a} reclamación` : m))
        .replace(/\bdisputa(s?)\b/g, (m, pl) => (/\bdisputes?\b/i.test(text) && !/\bdomestic dispute/i.test(text) ? (pl ? "reclamaciones" : "reclamación") : m))
        .replace(/\bDisputa(s?)\b/g, (m, pl) => (/\bdisputes?\b/i.test(text) && !/\bdomestic dispute/i.test(text) ? (pl ? "Reclamaciones" : "Reclamación") : m))
        .replace(/\bdisputar\b/g, (m) => (/\bdispute\b/i.test(text) ? "reclamar" : m))
        // cargo "posted" = registrado (no "publicado"); "on their end" = por su parte; "from our end" = de nuestra parte
        .replace(/\b(aún |todavía )?no (?:está|esté|ha sido|se ha) publicad[oa]\b/g, (m, a) => (/\bposted\b/i.test(text) && /\b(charge|pending|transaction|it's not posted|not posted)/i.test(text) ? `${a || ""}no se ha registrado` : m))
        .replace(/\bse (publique|publiquen|publica|publican)\b/g, (m, v) => (/\b(?:charges?|transactions?)\b[^.?!]*\bposted\b|\bposted\b[^.?!]*\b(?:charges?|transactions?)\b/i.test(text) ? "se " + { publique: "registre", publiquen: "registren", publica: "registra", publican: "registran" }[v] : m))
        .replace(/\b(?:en|desde|de|por) su extremo\b/g, "por su parte").replace(/\b(?:desde|en|de|por) nuestro (?:lado|extremo)\b/g, "de nuestra parte")
        .replace(/\b(?:desde|en|de|por) (?:nuestro|nuestra) (?:final|fin|lado|extremo|parte)\b/g, (m) => (/\b(?:on|from|at) our end\b/i.test(text) ? "de nuestra parte" : m))
        .replace(/\b(?:(?:desde|en|de|por|a) (?:su|tu) (?:final|fin|lado)|al final|en el final|a su fin)\b/g, (m) => (/\b(?:on|from|at) (?:their|your|his|her) end\b/i.test(text) ? "por su parte" : m))
        .replace(/\bse muestra (?:bajo|como|en) pendiente\b/g, "aparece como pendiente")
        // "you can simply reach out to us" → "comunicarse con nosotros" (no "llegar a nosotros")
        .replace(/\b(puede|puedes|pueden|podrá|podrás) llegar a nosotros\b/g, "$1 comunicarse con nosotros")
        // "card members" (American Express) = titular(es) de la tarjeta
        .replace(/\b(?:los |el )?miembros? de (?:la )?tarjeta\b/g, "el titular de la tarjeta")
        // "May I know your name?" → "¿Me puede decir su nombre?" (no "¿Puedo saber…?")
        .replace(/¿Puedo saber (su|sus|tu|tus|el|la|los|las|cuál|cuánto|cuándo|dónde)\b/g, "¿Me puede decir $1")
        .replace(/¿Debería seguir adelante y (\p{L}+r)\b/gu, "¿Debería $1")
        // llamada de acoso en el trabajo (0.3.29)
        .replace(/\b(?:(la|una|su) )?(?:divulgación|revelación) (?:de|en|sobre|para) esta llamada\b/gi, (m, a) => (a ? { la: "el ", una: "un ", su: "su " }[a.toLowerCase()] : "") + "aviso para esta llamada")
        .replace(/\bun acoso potencial\b/g, "un posible acoso").replace(/\bacoso potencial\b/g, "posible acoso").replace(/\bex[ -]compañer/g, "excompañer")
        // "I got a call over the phone to Rosa Medina" (hay que llamarla) = una llamada para ella (no "recibí… de")
        .replace(/\b[Rr]ecibí una llamada (?:por teléfono|telefónica) (?:a|de|para) (?=\p{Lu})/gu, (m) => (/\bgot a (?:phone )?call(?: over the phone)? to [A-Z]/.test(text) ? (m[0] === "R" ? "T" : "t") + "engo una llamada telefónica para " : m))
        .replace(/¿Es (?:un )?(?:hombre|varón|masculino),? (?:o )?(?:una )?(?:mujer|femenina|femenino)\?/g, "¿Es hombre o mujer?")
        // "he still works at the same job": en español hay que decir de quién se habla
        .replace(/\b(?:(él|ella) )?(?:actualmente )?(?:todavía|sigue|aún) (?:trabaja|trabajando)(?: actualmente)? en el mismo (?:trabajo|empleo)\b/g, (m, p) => { const w = /\b(he|she)\b[^.?!]*\bworks?\b/i.exec(text); const q = p || (w ? (/^he$/i.test(w[1]) ? "él" : "ella") : ""); return (q ? q + " " : "") + "todavía trabaja en el mismo lugar"; })
        .replace(/\b(?:ha|has) hecho eso o (?:está|estás) pensando en hacerlo\b/g, "ya lo hizo o está pensando en hacerlo")
        .replace(/\bun montón de\b/g, (m) => (/\ba lot of\b/i.test(text) ? "muchos" : m)).replace(/\bmuchos (cosas|preguntas|personas|veces|llamadas)\b/g, "muchas $1")
        .replace(/\s+[-–—]\s*(?=\.{3})/g, "")
        .replace(/^(\s*)Está (?=(?:reportando|denunciando)\b)/, (m, sp) => { const w = /^\s*(?:(?:um|uh),?\s+)?(she|he)\b/i.exec(text); return w ? sp + (/^she$/i.test(w[1]) ? "Ella" : "Él") + " está " : m; })
        .replace(/\b(?:una bofetada|un bofetón|una cachetada)\b/g, (m) => (/\bsmack\b/i.test(text) && !/\bface\b/i.test(text) ? "un manotazo" : m))
        .replace(/\bfaltarte\b/g, "faltarle")
        .replace(/\besto es c[oó]mo se gana la vida\b/g, "así es como se gana la vida")
        .replace(/\bde (?:una )?(?:manera|forma) sexual(?:mente)? gratificante\b/g, "para obtener gratificación sexual")
        // llamada de policía (0.3.27): términos legales y frases del oficial
        // false imprisonment = privación ilegal de la libertad; aggravated assault = agresión agravada
        .replace(/\b(?:el |un )?(?:encarcelamiento|encarcelado|encarcelación|prisión|aprisionamiento) (?:falso|falsamente|falsa|ilegal)\b|\b(?:falso|falsa) (?:encarcelamiento|prisión|aprisionamiento)\b/g, (m) => (/\bfalse imprisonment\b/i.test(text) ? "privación ilegal de la libertad" : m))
        .replace(/\bagresión con agravantes\b/g, (m) => (/\baggravated assault\b/i.test(text) ? "agresión agravada" : m))
        // "this is Officer Burke" → "soy el oficial Burke"
        .replace(/\b([Ss]oy|[Ee]s|[Hh]abla) (?:el )?Officer (\p{Lu}[\p{L}'-]+)/gu, "$1 el oficial $2").replace(/\bOfficer (\p{Lu}[\p{L}'-]+)/gu, "el oficial $1")
        // "process the booking" = el registro de ingreso (no "la reserva"); "bonded out" = salir bajo fianza (no "expulsado")
        .replace(/\b(procesen|procesar|proceser|procese|terminen|hagan) (?:la|su) reserva\b/g, (m, v) => (/\bbooking\b/i.test(text) ? `${v} el registro de ingreso` : m))
        .replace(/\bpara ser (?:expulsado|expulsada|unido|unida|vinculado|vinculada|bonificado|bonificada|liberado con bonos)\b/g, (m) => (/\bbond(?:ed)? out\b/i.test(text) ? "para salir bajo fianza" : m))
        // "It's not up to us to find guilt" → "determinar la culpabilidad" (no "encontrar la culpa")
        .replace(/\b(?:encontrar|hallar|buscar) (?:la )?culpa(?:bilidad)?\b/g, (m) => (/\b(find|determine) guilt\b/i.test(text) ? "determinar la culpabilidad" : m))
        // "She has to be able to leave at her own will" → "Ella tiene que poder irse por su propia voluntad"
        .replace(/\btiene que ser capaz de\b/g, "tiene que poder").replace(/\b(?:a|de) su propia voluntad\b/g, "por su propia voluntad")
        .replace(/\bsu lado de la historia\b/g, "su versión de los hechos")
        // "I'm going to get out of here" (el oficial se despide) → "me voy a retirar" (no "que me vaya de aquí")
        .replace(/\by que me vaya de aquí(?![\p{L}])/gu, (m) => (/\bI'?m going to get out of here\b|\bI am going to get out of here\b/i.test(text) ? "y yo me retiro" : m))
        // "he will get to explain…" = "podrá explicar" (no "tendrá que")
        .replace(/\b(tendrá que|va a tener que)\b/g, (m) => (/\b(?:will|'ll|going to) get to\b/i.test(text) && !/\b(?:have|has) to\b/i.test(text) ? (m === "tendrá que" ? "podrá" : "va a poder") : m))
        // "the story she provided us, and the story he provided us" → "que ella nos dio" / "que él nos dio"
        .replace(/\bque (?:él |ella )?nos (?:proporcionó|dio|brindó)(?![\p{L}])/gu, (() => { const who = [...text.matchAll(/\b(she|he) (?:provided|gave)(?: us)?\b/gi)].map((m) => m[1].toLowerCase()); let k = 0; return (m) => (who.length > 1 && k < who.length ? `que ${who[k++] === "she" ? "ella" : "él"} nos dio` : m); })())
        // "give us a call back" = "vuelva a llamarnos" (no "devuélvenos una llamada")
        .replace(/\b([Dd])evuélve(nos|me|le|les)(?: una| la)? llamada\b/g, (m, D, c) => (D === "D" ? "V" : "v") + "uelva a llamar" + c)
        .replace(/\b([Dd])evuélva(nos|me|le|les)(?: una| la)? llamada\b/g, (m, D, c) => (D === "D" ? "V" : "v") + "uelva a llamar" + c).replace(/\bVoy a tocar un poco en espera\b/g, "Lo voy a poner en espera");
      // "Can I get his name?" → "¿Me puede dar su nombre?" (no "¿Puedo conseguir…?")
      out = out.replace(/¿Puedo conseguir(?:le)? (su|el|la|los|las|un|una|sus)\b/g, "¿Me puede dar $1")
        // "if the vehicle was stolen" → "fue robado" (no "era robado"); "we would not be able to" → "no podríamos"
        .replace(/\b(era|eran) robad(o|a|os|as)\b/g, (m, v, e) => (v === "era" ? "fue" : "fueron") + " robad" + e)
        // "el 2021 Dodge Charger blanco" → "el Dodge Charger blanco 2021"
        .replace(/\b(el|un|su|mi|ese|este)\s+((?:19|20)\d\d)\s+((?:[A-Z][\w-]*)(?:\s+[A-Z][\w-]*){0,2})((?:\s+(?:blanco|negro|gris|plateado|rojo|azul|verde|dorado|café|marrón|beige|anaranjado|amarillo|morado|guinda))?)\b/g, "$1 $3$4 $2")
        .replace(/\b(su|tu) (?:identificación|ID)(?= de intérprete|\?|\.|,|$)(?: de intérprete)?/g, (m, p) => (/\binterpreter\b/i.test(text) && /\bID\b/.test(text) ? `${p} número de intérprete` : m))
        .replace(/\b([Ss])erá capaz de\b/g, (m, S) => (S === "S" ? "P" : "p") + "odrá").replace(/\bserán capaces de\b/g, "podrán")
        .replace(/\bseríamos capaces de\b/g, "podríamos").replace(/\bsería capaz de\b/g, "podría").replace(/\bserían capaces de\b/g, "podrían");
      // "allergic to any medication" → "alérgico a alguna medicación" (no "a cualquier medicación")
      out = out.replace(/\ba cualquier (medicación|medicina|vacuna|alimento|comida)\b/g, (m, w) => (/^(alimento)$/.test(w) ? "a algún " : "a alguna ") + w).replace(/\ba cualquier (medicamento|fármaco)\b/g, "a algún $1");
      // "What country were you born in, again?" → "¿En qué país nació?" (el "again" de recordar no es "de nuevo")
      if (/^\s*(what|where|when|who|which|how)\b[^?]*\b(again|one more time)\?\s*$/i.test(text)) out = out.replace(/,?\s+(?:de nuevo|otra vez|nuevamente|una vez más|una vez mas)\s*\?/g, "?");
      // guion de diálogo al inicio que el traductor agrega ("- Mira.")
      if (!/^\s*[-–—]/.test(text)) out = out.replace(/^\s*[-–—]\s+/, "");
      // trato de "usted" con el paciente o cliente (data/usted.js), como un intérprete profesional
      if (cfg.usted !== false && window.Usted) out = Usted.usted(out);
      out = out.replace(/(^|[.!?¿¡]\s*)Vale([,.])/g, "$1Está bien$2").replace(/¿vale\?/g, "¿de acuerdo?").replace(/\bllama o humo\b/g, "llamas o humo");
      out = out.replace(/\bno me aparece nada para mí\b/g, "no me aparece nada").replace(/\bvoy a ir a (tomarle|palparle|revisarle)\b/g, "voy a $1")
      // "I'm going to check" → "Voy a revisar" (no "Voy a ir a revisar"): el "ir" solo si el original dice "go"
      if (!/\b(go|going to go|gonna go)\s+(?!to\b)/i.test(text.replace(/\bgoing to\b/gi, "").replace(/\bgonna\b/gi, ""))) out = out.replace(/\b([Vv]oy|[Vv]amos) a ir a (revisar|tomar|medir|checar|ver|hacer|poner|ponerle|tomarle|revisarle|medirle|examinar|examinarle|hablar|llamar|preguntarle|darle|sacar|sacarle|ponerlo|ponerla|ponerle|ponerlos|transferirlo|transferirla|comunicarlo|comunicarla)\b/g, "$1 a $2");
      // "slim, medium, or heavy" (complexión) → "delgada, mediana o robusta" (no "pesada")
      if (/\b(slim|thin|skinny|medium)\b/i.test(text) && /\bheavy\b/i.test(text)) out = out.replace(/\bpesad([oa]s?)\b/g, "robust$1");
      // farmacia: una receta se "surte", no se "llena" ("fill it" → "surtirla"; "refill" → "resurtir")
      if (/\b(re)?fill(s|ed|ing)?\b/i.test(text)) out = out.replace(/\bvolver a (?:llenar|rellenar)(lo|la|los|las)?\b/g, "resurtir$1")
        .replace(/\b(?:re)?llenar(lo|la|los|las)?\b/g, "surtir$1").replace(/\brellen(o|a|ar)\b/g, (m, x) => (x === "ar" ? "resurtir" : "resurtid" + x));
      out = out.replace(/\b((?:la|su|esta|esa)\s+(?:medicación|receta|pastilla|medicina|crema|vacuna|inyección|insulina)(?:\s+[\p{L}]+)?\s+(?:está|estará|quedó))\s+agotado\b/giu, "$1 agotada");
      // montos como se dijeron: "$10" (no "10 dólares") cuando el original decía "$10"
      out = out.replace(/(\d[\d,]*(?:\.\d{2})?) d[oó]lares\b/g, (m, n) => (text.includes("$" + n) ? "$" + n : m));
      // teléfono: "This is Amanda calling from…" → "Le habla Amanda, de…" (no "Esta es Amanda llamando desde")
      out = out.replace(/\b[EeÉé]st[ae] es ([A-ZÁÉÍÓÚÑ][\p{L}'-]+(?: [A-ZÁÉÍÓÚÑ][\p{L}'-]+)?) llamando (?:desde|de) /gu, "Le habla $1, de ")
        .replace(/\b[EeÉé]st[ae] es ([A-ZÁÉÍÓÚÑ][\p{L}'-]+(?: [A-ZÁÉÍÓÚÑ][\p{L}'-]+)?) llamándo(le|lo|la)\b/gu, "Le habla $1, llamándo$2")
        .replace(/(^|[.!?¿¡]\s*)Grandioso([.!,])/g, "$1Excelente$2")
        .replace(/\bvaya a (encierre|guarde|aleje|quite|saque)\b/g, "$1")
        .replace(/(^|[.!?]\s+|¿)Es capaz de\b/g, "$1Puede").replace(/¿es capaz de\b/g, "¿puede")
        .replace(/\b(él|ella|usted) es capaz de\b/g, "$1 puede").replace(/\b(ellos|ellas|ustedes) son capaces de\b/g, "$1 pueden")
        .replace(/¿Qué es (el|la|su) (dirección|nombre|número|emergencia|apellido|fecha|código)/g, "¿Cuál es $1 $2")
        .replace(/\b([Ll])o se([.!?,]|$)/g, "$1o sé$2").replace(/\bAdios\b/g, "Adiós")
        .replace(/(^|[.!?]\s+)([¿¡])(\p{Ll})/gu, (m, p, q, c) => p + q + c.toUpperCase())
        // "de el Programa" → "del Programa" (no toca "de él")
        .replace(/\b([Dd])e el\b/g, "$1el")
        // "¿Está bien, me puede dar…?" → "Está bien, ¿me puede dar…?" (la pregunta empieza después de la muletilla)
        .replace(/(,\s*)?\b[Ee]st[eoa] es (?:el |la )?(?:Operator|operador|operadora) (\d+)( me desconecto)?/g, (m, c, n, d) => (c ? c + "le" : "Le") + " habla el operador " + n + (d ? "," + d : ""));
      out = out.replace(/\b([Ss])e le arde\b/g, (m, s) => (s === "S" ? "Le" : "le") + " arde");
      // concordancia: "mis piernas se sienten entumecidos" → "entumecidas" (sustantivos femeninos del cuerpo)
      out = out.replace(/\b((?:las|mis|sus|ambas)\s+(?:piernas|manos|rodillas|caderas|muñecas|pantorrillas|rodillas|uñas|encías))(\s+(?:se\s+)?(?:sienten|están|estan|quedan|se ponen|parecen)\s+(?:muy\s+|tan\s+|un poco\s+)?)([a-záéíóúñ]+)os\b/giu, (m, n, mid, adj) => n + mid + adj + "as");
      // pregunta sin "¿" de apertura: se agrega al inicio de esa oración
      // ("Sr. Suárez?" no es inicio de oración: no se pone "¿" después de una abreviatura)
      out = out.replace(/(^|(?<!\b(?:Sr|Sra|Srta|Dr|Dra|Lic|Ing|Ud|Uds|St|No))[.!]\s+)([^¿.!?]+\?)/g, (m, pre, q) => pre + "¿" + q);
      // "Que tenga un buen día!" → "¡Que tenga un buen día!"
      out = out.replace(/(^|[.!?]\s+)([^¡¿.!?]+!)/g, (m, pre, s) => pre + "¡" + s.replace(/^\s+/, ""));
      // "Ms. Plaza" → "la Sra. Plaza"
      out = out.replace(/\b(a|de|con|para|por) (?:Ms|Mrs)\.\s/g, (m, p) => (p === "a" ? "a la" : p === "de" ? "de la" : p + " la") + " Sra. ").replace(/\b(?:Ms|Mrs)\.\s/g, "la Sra. ");
      // "¿Está bien, me puede dar…?" → "Está bien, ¿me puede dar…?" (después de poner los "¿" que faltaban)
      out = out.replace(/¿(Está bien|De acuerdo|Bien|Bueno|Muy bien|Perfecto|Excelente|Gracias|Sí|Entendido|Oh, espere|Ah, espere|Oh|Ah|Espere|Perdón|Disculpe|Perdone),\s*([^?]+\?)/g, "$1, ¿$2");
      // "Yo soy la Dra. Jones" → "Soy la Dra. Jones"; "Hola, Yo soy" → "Hola, soy"; "Yo claro que sí" → "Claro que sí"
      out = out.replace(/(^|[.!?¡¿]\s*|,\s*)Yo\s+(soy|estoy|tengo|voy|puedo|quiero|necesito|claro que)(?![\p{L}])/gu, (m, pre, v) => pre + (/,\s*$/.test(pre) ? v : v.charAt(0).toUpperCase() + v.slice(1)));
    }
    return out;
  }
  // Frases de cortesía sueltas: se traducen con esta tabla, sin el traductor (con frases tan cortas inventaba cosas:
  // "Bye-bye! Thank you!" → "Gracias por su calificación").
  const CORTESIA = {
    "um": "Eh", "uh huh": "Ajá", "fantastic": "Fantástico", "awesome": "Excelente", "excellent": "Excelente", "wonderful": "Maravilloso", "uh": "Eh", "uhm": "Eh", "start with there": "Empiece por ahí", "start there": "Empiece por ahí", "disclosure on this call": "Su aviso de intérprete para esta llamada",
    "thank you": "Gracias", "thanks": "Gracias", "thank you so much": "Muchas gracias", "thank you very much": "Muchas gracias",
    "thanks so much": "Muchas gracias", "thank you thank you": "Gracias, gracias", "bye": "Adiós", "bye bye": "Adiós", "bye-bye": "Adiós",
    "goodbye": "Adiós", "good bye": "Adiós", "okay": "De acuerdo", "ok": "De acuerdo", "all right": "Está bien", "alright": "Está bien",
    "have a good day": "Que tenga un buen día", "have a nice day": "Que tenga un buen día", "have a great day": "Que tenga un excelente día",
    "have a good one": "Que le vaya bien", "you're welcome": "De nada", "good morning": "Buenos días", "good afternoon": "Buenas tardes",
    "good evening": "Buenas noches", "good night": "Buenas noches", "take care": "Cuídese", "yes": "Sí", "yeah": "Sí", "yep": "Sí",
    "no": "No", "nope": "No", "sure": "Claro", "perfect": "Perfecto", "great": "Excelente", "you too": "Igualmente",
    "you as well": "Igualmente", "hello": "Hola", "hello sir": "Hola, señor", "hello ma'am": "Hola, señora", "hello sir hello": "Hola, señor, hola", "same to you": "Igualmente", "mm-hmm": "Mm-hmm", "uh-huh": "Ajá",
    "sure sure": "Claro, claro", "yes yes": "Sí, sí", "yeah yeah": "Sí, sí", "no no": "No, no", "okay okay": "Está bien, está bien",
    "pardon": "Perdón", "pardon me": "Perdón", "you're right": "Tiene razón", "that's right": "Así es", "yes that's right": "Sí, así es",
    "what was that": "Cómo dijo", "what was that again": "Me lo repite", "come again": "Cómo dijo", "thank you thank you thank you": "Gracias, gracias, gracias",
    "oh thank you": "Ay, gracias", "hello caller": "Hola, ¿sigue en la línea?", "caller": "¿Sigue en la línea?", "hello hello": "Hola, hola", "beep": "Bip", "keep going": "Continúe", "go ahead": "Adelante", "please go ahead": "Adelante, por favor", "all right thank you": "Está bien, gracias", "okay thank you": "Está bien, gracias", "thank you so much bye": "Muchas gracias, adiós",
  };
  const CORTESIA_ES = { "buenos días": "Good morning", "buenas tardes": "Good afternoon", "buenas noches": "Good evening", "gracias": "Thank you", "muchas gracias": "Thank you very much",
    "hasta luego": "Goodbye", "adiós": "Goodbye" };
  function cortesia(text) {
    const parts = text.trim().match(/[^.!?]+[.!?]*/g);
    if (!parts) return null;
    const out = [];
    for (const p of parts) {
      const k = p.trim().replace(/[.!?,]+$/, "").replace(/,/g, "").replace(/\s+/g, " ").toLowerCase();
      const v = CORTESIA[k];
      if (!v) return null;
      const end = (p.match(/[.!?]+$/) || ["."])[0][0];
      out.push(/[?!]$/.test(v) ? v : end === "!" ? `¡${v}!` : end === "?" ? `¿${v}?` : v + ".");
    }
    return out.join(" ");
  }
  async function translateBase(text, from, quick, call) {
    if (!cfg.translate || !text) return null;
    // "Thank you" + "Bye." unidos en una fila sin punto: el traductor lo convertía en "Gracias por su evaluación"
    if (from === "en") text = capPlaces(text).replace(/\b(Thank you|Thanks)\s+(Okay|OK|Ok|Bye|Yes|Yeah|All right|Alright|I'm sorry|Sorry|No)\b/g, "$1. $2")
      // "Thank you so much Thank you" sin punto: el traductor inventaba "Muchas gracias por su comentario"
      .replace(/\b(Thank you|Thanks)((?: so much| very much| a lot)?)\s+(Thank you|Thanks)\b/g, "$1$2. $3");
    if (from === "en") { const c = cortesia(text); if (c) return c; }
    else { const v = CORTESIA_ES[text.trim().replace(/^¡|[.!]+$/g, "").toLowerCase()]; if (v) return v + (/!\s*$/.test(text) ? "!" : "."); }
    // términos que hay que respetar en esta frase (los largos primero: "insurance" no cuenta dentro de "comprehensive insurance")
    const terms = []; let scan = text;
    for (const c of prefCandidates(from)) {
      if (terms.length >= 6) break;
      if (c.src === "topic") continue;   // el tema se aplica después de traducir (applyTopic)
      if (ctxOk(c, text) && looseRe(c.v).test(scan)) { scan = scan.replace(looseRe(c.v), " "); terms.push(c); }
    }
    // inglés dentro de una frase en español ("el adjuster dijo"): ya está en el idioma de destino y se conserva;
    // y los nombres propios nunca se traducen ("mi nombre es Elizabeth Ríos" → no "Rivers")
    const mixed = (from === "es" ? mixedWords(text, from) : []).concat(nameWords(text), from === "en" ? placeNames(text) : []);
    // cómo traduce la máquina cada término preferido de la frase: se pide junto con la frase (una sola pasada)
    if (!quick) {
      let k = 0;
      for (const c of prefCandidates(from)) {
        if (k >= 8) break;
        if (c.src !== "topic" && ctxOk(c, text) && looseRe(c.v).test(text)) { mtRendering(c.v, from, call); k++; }
      }
    }
    // términos que en esta llamada el traductor ya cambió: a la vez se pide la versión con el término protegido
    // (ZX1…); si vuelve a cambiarlo se usa esa y no hay que esperar una segunda traducción
    const zx = !quick && session && session.zx ? session.zx : null;
    const known = zx ? terms.filter((c) => zx.has(strip(c.v))) : [];
    const mask = (list) => {
      const holders = []; let src = text;
      for (const c of list) { const tok = "ZX" + (holders.length + 1); src = src.replace(looseRe(c.v), tok); holders.push({ tok, want: c.want, c }); }
      return { src, holders };
    };
    const spec = known.length ? mask(known) : null;
    const specP = spec ? translateRaw(spec.src, from, quick, call) : null;
    let out = await translateRaw(text, from, quick, call);
    if (!out) return out;
    // 1) la frase se traduce completa y solo se cambia la palabra (así se conserva la gramática del traductor)
    out = await enforceMyTerms(text, out, from, call);
    const has = (w) => looseRe(w).test(out);
    const missing = terms.filter((c) => !has(c.want));
    const lost = mixed.filter((w) => !has(w));
    if ((!missing.length && !lost.length) || quick) return out;
    if (zx) missing.forEach((c) => zx.add(strip(c.v)));
    // 2) si algún término no quedó: se traduce otra vez con esos términos protegidos por una marca (ZX1, ZX2…)
    let holders, src, out2;
    if (spec && !lost.length && missing.every((c) => known.includes(c))) {
      // ya se pidió a la vez (términos que el traductor cambia en esta llamada)
      ({ holders, src } = spec); out2 = await specP;
    }
    if (!holders || !out2 || !holders.every((h) => new RegExp(`\\b${h.tok}\\b`, "i").test(out2))) {
      ({ holders, src } = mask(missing));
      for (const w of lost) {
        const tok = "ZX" + (holders.length + 1);
        src = src.replace(new RegExp(`(?<![\\p{L}])${reEsc(w)}(?![\\p{L}])`, "gu"), tok); holders.push({ tok, want: w });
      }
      out2 = await translateRaw(src, from, quick, call);
    }
    if (!out2 || !holders.every((h) => new RegExp(`\\b${h.tok}\\b`, "i").test(out2))) return out;
    for (const h of holders) out2 = out2.replace(new RegExp(`\\b${h.tok}\\b`, "gi"), h.want);
    out2 = from === "es" ? fixEnArticles(out2, holders) : fixArticles(out2, holders);
    // esta traducción es nueva: se vuelven a aplicar los cambios de palabra del paso 1 ("ajustador" → "perito de seguros")
    out2 = await enforceMyTerms(text, out2.charAt(0).toUpperCase() + out2.slice(1), from, call);
    return out2;
  }

  async function mtCall(text, from, quick, call) {
    if (call === undefined) call = session ? callSeq : 0;
    if (call && call !== callSeq) return null;   // su llamada ya terminó
    // call: frase de la llamada (el núcleo la descarta si se presiona End mientras espera)
    if (quick) { try { return await window.Native.invoke("translate", { text, from, quick: true, call: !!call }); } catch { return null; } }
    // las traducciones pedidas al mismo tiempo (las oraciones de una fila y sus términos preferidos) van juntas en UNA
    // sola pasada del traductor: antes iban una tras otra y cada una esperaba su turno (la traducción tardaba en salir)
    return new Promise((resolve) => {
      const k = from + "|" + (call ? 1 : 0);
      let q = mtQueue.get(k);
      if (!q) { q = []; mtQueue.set(k, q); setTimeout(() => flushMt(k, from, !!call), 0); }
      q.push({ text, resolve });
    });
  }
  const mtQueue = new Map();
  async function flushMt(k, from, call) {
    const q = mtQueue.get(k) || []; mtQueue.delete(k);
    const texts = [...new Set(q.map((x) => x.text))];
    let outs = null;
    try {
      outs = texts.length === 1 ? [await window.Native.invoke("translate", { text: texts[0], from, quick: false, call })]
        : await window.Native.invoke("translate_many", { texts, from, call });
    } catch { outs = null; }
    if (!Array.isArray(outs) || outs.length !== texts.length) outs = null;
    for (const x of q) x.resolve(outs ? outs[texts.indexOf(x.text)] ?? null : null);
  }
  /** Números: el traductor nunca puede perder, cambiar ni inventar cifras. Se comparan los dígitos de la frase
   *  original y de la traducción; si no coinciden, se traduce otra vez con cada número protegido por una marca
   *  y se devuelven exactamente como se dijeron ("$3,482.17", "2:45 p.m.", "021000021"). */
  const NUM_TOKEN = /\$?\d[\d,.:/-]*\d(?:\s?%)?|\$?\d(?:\s?%)?/g;
  const digitsOf = (t) => (String(t).match(NUM_TOKEN) || []).map((x) => x.replace(/\D/g, "")).filter(Boolean).sort();
  const sameNumbers = (a, b) => { const x = digitsOf(a), y = digitsOf(b); return x.length === y.length && x.every((d, i) => d === y[i]); };
  const EN_SMALL = { eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const EN_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const EN_UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
  /** "fifteen hundred dollars" → "1,500 dollars", "twenty-five hundred" → "2,500" (solo para el traductor:
   *  esa forma de decir montos la traducía mal, p. ej. "quinientos"). */
  function spokenHundreds(text) {
    const re = new RegExp(`\\b(?:(${Object.keys(EN_TENS).join("|")})[\\s-](${Object.keys(EN_UNITS).join("|")})|(${Object.keys(EN_SMALL).join("|")}))\\s+hundred\\b`, "gi");
    return text.replace(re, (m, t, u, sm) => {
      const v = (sm ? EN_SMALL[sm.toLowerCase()] : EN_TENS[t.toLowerCase()] + EN_UNITS[u.toLowerCase()]) * 100;
      return v.toLocaleString("en-US");
    });
  }
  /** "a mi hermana también le dan" (sin decir qué): el traductor inventa un objeto ("gets hit", "is given").
   *  Solo para el traductor se agrega "eso": "My sister gets that, too" / "Yeah, they give him that". */
  const DAR_SOLO = /(?<![\p{L}])(me|te|le|nos|les)\s+(da|dan|daba|daban|dio|dieron|dará|darán|va a dar|van a dar)(?![\p{L}])(?=\s*(?:(?:también|tambien|a veces|seguido|mucho|siempre|todavía|todavia|cada rato|de vez en cuando|igual)\s*)?(?:[.,!?;…]|$|\s+(?:y|pero|porque|cuando|si|o)(?![\p{L}])))/giu;
  /** "¿Y si puedo comer de todo?" casi siempre es "¿Y sí puedo…?" (pide permiso), no "¿Y qué tal si…?":
   *  el traductor daba "What if I can eat everything?". Solo preguntas cortas, sin coma ni otra pregunta dentro. */
  const SI_ENF = /¿\s*(y\s+)si(\s+(?:no\s+)?(?:puedo|puede|podemos|pueden|podría|debo|debe)\s+[^,¿?]*\?)/giu;
  const darSolo = (t) => esAcentos(esModismos(esTransito(esSoporte(t))).replace(DAR_SOLO, (m) => m + " eso").replace(SI_ENF, (m, y, rest) => `¿${y}sí${rest}`));
  /** Modismos del español hablado que el traductor entendía al revés (solo para el traductor; la fila no cambia).
   *  "yo nomás estoy tomando…" = "solo" (salía "I'm not taking"); "tengo harta gripa" = "mucha" (salía "enough flu");
   *  "ya tenía unos tres meses que fui" = "hacía tres meses" (salía "I was three months old");
   *  "me pico la sangre / el dedo" = medirse el azúcar (salía "drink my blood"). */
  /** Llamada a la mesa de ayuda (0.3.30): contraseñas, inicio de sesión y menús telefónicos. */
  const IT_RE = /\b(service desk|help desk|passwords?|log(?:ging)? ?in|username|user account|contraseñas?|iniciar sesión|cuenta de red|mesa de (?:ayuda|servicio)|cuenta está bloqueada)(?![\p{L}])/iu;
  const esIT = (t) => IT_RE.test(t) || !!(session && session.it);
  /** Español → antes de traducir. */
  function esSoporte(t) {
    // el menú saluda por el nombre: "Gracias por llamar Marta Ruiz" = "Thank you for calling, Marta Ruiz"
    t = t.replace(/\b(gracias por llamar)\s+(?=\p{Lu}\p{Ll})/giu, "$1, ").replace(/\bpara efectos de calidad en el servicio\b/gi, (m) => (m[0] === "P" ? "Para" : "para") + " fines de calidad")
      // "entre octubre, el 14 de octubre" = "(entré) en octubre" (salía "between October 14th")
      .replace(/\bentre (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre),?\s+(?:el|del?)\s+(\d{1,2} de \1)(?![\p{L}])/giu, "en $1, el $2");
    if (/\b(contraseña|clave)\b/i.test(t)) t = t.replace(/\b(?:se )?(?:me )?venció(?![\p{L}])/giu, "expiró").replace(/\bvencida\b/gi, "expirada");
    if (esIT(t) || /\bclave es\s+\d/i.test(t)) t = t.replace(/\b(la|mi|su|una|esa|esta) clave\b/gi, "$1 contraseña")
      .replace(/\b(desbloquear|restablecer|resetear) el usuario\b/gi, "$1 mi cuenta de usuario");
    return t;
  }
  /** Inglés → antes de traducir. */
  function enSoporte(t) {
    return t.replace(/^(\s*)interpreter,?\s+(?=(?:please\s+)?(?:do not|don't)\b)/i, "$1Interpreter, ")
      .replace(/\bopening (?:statement )?disclosure\b/gi, "opening notice")
      .replace(/\b(contacting|calling|reached|to|from) (\p{Lu}[\p{L}-]+) (service|help) desk\b/giu, (m, v, n, k) => (/^(the|our|your|an?|my|this|IT)$/i.test(n) ? m : `${v} the ${k.toLowerCase()} desk of ${n}`))
      .replace(/\bIT (help|service) desk\b/gi, "technical $1 desk")
      .replace(/\bwill (?:this|that) be your (.{3,40}?) password reset\b/gi, "is this to reset your $1 password")
      .replace(/\b(only|just)(?: the)? date and(?: the)? month\b/gi, "$1 the day and the month")
      .replace(/\bnational ID social security number\b/gi, "national ID, social security number,")
      .replace(/\b[Ii]s (the|your|my) password case[\s-]sensitive\b/g, "Does $1 password distinguish between uppercase and lowercase letters")
      .replace(/\bpasswords? is case[\s-]sensitive\b/gi, "password distinguishes between uppercase and lowercase letters");
  }
  /** Después de traducir. */
  function soporteOut(text, out, from) {
    if (from === "es") {
      // "tecla numeral", "tecla de gato", "signo de número" (#) = pound key
      if (/\btecla (?:de )?(?:numeral|n[uú]mero|gato)\b|\bsigno (?:de )?(?:n[uú]mero|gato|numeral)\b/i.test(text))
        out = out.replace(/\b(?:numeral|number|cat|hash|gato) key\b/gi, "pound key").replace(/\b(?:numeral|number|cat|hash) sign\b/gi, "pound sign").replace(/\bCheck (?=the pound)/g, "Press ");
      if (!esIT(text)) return out;
      // en la mesa de ayuda, "está entrando / ya entró / no me deja entrar" habla del sistema, no de una persona
      if (!/\b(él|ella|hij[oa]|esposo|esposa|hermano|hermana|compañer[oa]|señora?|casa|cuarto)(?![\p{L}])/iu.test(text)) {
        if (/(^|[.!?,¿¡]\s*)(?:ya )?est[aá] entrando(?![\p{L}])/iu.test(text)) out = out.replace(/\b(?:He|She|It|You)(?:'s| is|'re| are) (?:already )?(?:coming in|entering|getting in|going in)\b/gi, "It's logging in");
        if (/(^|[.!?,¿¡]\s*)(?:ok,? |okay,? |sí,? )?ya entr[oó](?![\p{L}])/iu.test(text)) out = out.replace(/\b(?:He's|She's|It's) (?:already )?in\b|\b(?:He|She|It)(?:'s| has)? (?:already )?(?:came in|come in|entered|got in|went in|walked in)(?: already)?\b|\bI(?:'m| am| already)? (?:already )?(?:in|came in|entered|got in)\b/g, "It logged in");
        if (/\bme deja (?:entrar|ingresar|iniciar|cambiar|poner)/i.test(text)) out = out.replace(/\b(?:He|She) (won't|doesn't|didn't|wouldn't) let\b/g, "It $1 let").replace(/\b(?:he|she) (won't|doesn't|didn't|wouldn't) let\b/g, "it $1 let").replace(/\blet me in\b/g, "let me log in");
      }
      if (/\bme sale que\b/i.test(text)) out = out.replace(/\bI (?:find|get|see)(?: that)?\b/g, "It says").replace(/\bit shows that\b/g, "It says");
      if (/\bcorreos?\b/i.test(text) && !/\b(postal|carta|paquete|por correo)\b/i.test(text)) out = out.replace(/\b(a|my|your|his|her|the) mail\b/gi, (m, d) => (d === "a" ? "an" : d) + " email");
      return out;
    }
    // "service desk" / "help desk" = mesa de servicio / mesa de ayuda (no "mostrador" ni "escritorio")
    if (/\b(service|help) desk\b/i.test(text)) {
      const n = (/\bhelp desk\b/i.test(text) ? "mesa de ayuda" : "mesa de servicio") + (/\bIT (?:help|service) desk\b/.test(text) ? " técnica" : "");
      out = out.replace(/\b(al|del|el|un) ((?:mostrador|escritorio|servicio|centro|departamento) (?:de (?:servicios?|ayuda|asistencia|atención|soporte)(?: técnic[oa])?|técnico))(?![\p{L}])/giu, (m, a) => ({ al: "a la ", del: "de la ", el: "la ", un: "una " })[a.toLowerCase()] + n)
        .replace(/\b(?:mesa|escritorio|mostrador) de (?:servicios?|ayuda|asistencia)(?: técnic[oa])?(?![\p{L}])/giu, n);
      if (!/\bcustomer\b/i.test(text)) out = out.replace(/\b(mesa de servicio|servicio) al cliente\b/gi, "$1");
    }
    // aviso inicial del intérprete ("opening statement disclosure")
    if (/\bopening (?:statement )?disclosure\b/i.test(text)) out = out.replace(/\b(?:la|el) (?:\p{L}+ )?(?:declaración|nota|aviso|información|notificación) (?:inicial|de apertura)(?![\p{L}])/giu, "el aviso inicial");
    // número de reporte de soporte: "ticket" (no "billete", "boleto" ni "multa")
    if (/\btickets?\b/i.test(text) && esIT(text) && !/\b(parking|traffic|speeding|plane|bus|train|lottery|court)\b/i.test(text))
      out = out.replace(/\b(una|la) (?:multa|entrada)\b/gi, (m, a) => (a.toLowerCase() === "una" ? "un" : "el") + " ticket").replace(/\b(?:billete|boleto|multa|entrada)(s?)\b/gi, "ticket$1");
    if (/\bcall\b/i.test(text)) out = out.replace(/\besta convocatoria\b/g, "esta llamada");
    return out;
  }
  /** Control de tránsito (0.3.30): placa, multa, grúa. Funciones por paso, como las de la mesa de ayuda. */
  const TRAF_RE = /\b(license plates?|traffic|tow(?:ed|ing)?|DMV|Department of Motor Vehicles|vehicle|driver'?s? license|registration|placas?|emplac(?:ado|ó|aron)|remolc\p{L}+|grúa|troca|licencia de manejo)(?![\p{L}])/iu;
  const esTraf = (t) => TRAF_RE.test(t) || !!(session && session.traf);
  function esTransito(t) {
    // "me tiene emplacado" / "me emplacó el carro" = quien tramita las placas (salía "has me on board")
    t = t.replace(/\bque me tiene emplacad[oa]\b/gi, "que me tramita las placas").replace(/\bme emplacó(?: el (?:carro|vehículo|coche))?(?![\p{L}])/giu, "me tramitó las placas del carro")
      .replace(/(^|[\s,])ve que (metieron|pusieron|sacaron|cambiaron|salió)(?![\p{L}])/giu, "$1usted sabe que $2");
    if (esTraf(t)) t = t.replace(/(^|[.!?¿]\s*)([EÉ]s[eoa]|[EÉ]ste|[EÉ]sta) le sirve(?=[\s,.!?]|$)/gu, "$1$2 le sirve a usted")
      .replace(/\bel (vehículo|carro|coche) lo tengo que dejar\b/gi, "tengo que dejar el $1").replace(/\bhacer todo el trámite\b/gi, "completar todos los trámites");
    return t;
  }
  function enTransito(t) {
    t = t.replace(/\b(he|she|it|that|they|we|you|I)(?:'s|'re|'m)\s*$/i, "$1...")   // cortada en "as long as he's": inventaba el final
      .replace(/\b(he|she)'s (agrees|wants|needs|has)\b/gi, (m, a, v) => a + " " + v.toLowerCase())
      .replace(/\bgoing to get receiv(?:ed?|ing)\b/gi, "going to receive")
      .replace(/\b(verify|confirm|spell|repeat) ((?:his|her|your|their|the) [\p{L} ]{3,30}?) for me\b/giu, "$1 $2")
      .replace(/\bgo ahead and\s+(Thank you|Thanks)\b/g, "go ahead. $1").replace(/\b([Tt]ell (?:him|her|them)) to just ([^.]*?) (tell (?:him|her|them)) to\b/g, "$1 to just $2. T$3 to").replace(/\. Ttell /g, ". Tell ")
      // "Let him know to the DMV because his license plate is suspended It's requiring that I take…"
      .replace(/\b(know|tell (?:him|her|them)) (?:to )?the (Department of Motor Vehicles|DMV),? because (.{5,60}? suspended)[.,]?\s+[Ii]t's requiring\b/g, "$1 that, because $3, the $2 is requiring");
    // "If he don't, that's fine" después de "if he has insurance": = si no lo tiene (no "si no lo hace")
    if (/\b(?:has|have|got)\b/i.test(trCtx)) t = t.replace(/^(\s*If (?:he|she|they|you)) (?:don't|doesn't|do not|does not)(?=,)/i, "$1 don't have it");
    if (esTraf(t)) t = t.replace(/\b(new|expired|your|his|her|the|my|current) tags\b/gi, (m, a) => (/\b(clothes|clothing|price|name|dog|gift)\b/i.test(t) ? m : a + " license plates"))
      .replace(/\bpull off (?=(?:a few|about|another|\d|two|three|four|five|six|ten)\b[^.]*\bfeet\b)/gi, "move off the road ");
    return t;
  }
  function transitoOut(text, out, from) {
    if (from === "es") {
      if (esTraf(text)) out = out.replace(/\b(That one|This one|That|This) (?:serves|does serve) you\b/g, "$1 works for you").replace(/\b([Dd]oes (?:that one|this one|that|this)) serve you\b/g, "$1 work for you");
      if (/\bno me l[oa]s? ha (?:enviado|mandado)\b/i.test(text)) out = out.replace(/\b(he|she) (?:didn't|did not) (?:send|mail) (it|them) to me\b/gi, "$1 hasn't sent $2 to me");
      return out;
    }
    // "our policy to…" = política (norma), aunque la llamada también hable de seguros
    if (/\b(?:our|company|department|city|state|store|office) policy\b/i.test(text) && !/\binsurance policy\b/i.test(text)) out = out.replace(/\b(nuestra|la|una) póliza\b/gi, "$1 política");
    if (/\b(?:license )?plates?\b/i.test(text) || (/\btags\b/i.test(text) && esTraf(text))) out = out.replace(/\bplacas? de matr[ií]cula\b/gi, (m) => (/^placas/i.test(m) ? "placas" : "placa")).replace(/\bmatr[ií]cula(s?)\b/gi, "placa$1");
    if (/\btraffic (?:citation|ticket)s?\b/i.test(text)) out = out.replace(/\b(citaci(?:ón|ones)|multas?|boletos?|infracci(?:ón|ones)) de tráfico\b/gi, (m) => (/(?:nes|tas|tos) de/i.test(m) ? "multas" : "multa") + " de tránsito").replace(/\bun multa\b/g, "una multa");
    if (/\binsurance with (?:him|her|them)\b/i.test(text)) out = out.replace(/\b(seguro(?: \p{L}+)?) con (?:él|ella|ellos)(?![\p{L}])/giu, "$1 consigo");
    if (/\bfeet\b/i.test(text) && !/\bmeters?\b/i.test(text)) out = out.replace(/\bmetros\b/g, "pies");
    if (/\bon the shoulder\b/i.test(text) && esTraf(text) && !/\b(pain|hurts?|hit|touch\p{L}*)\b/iu.test(text)) out = out.replace(/\ben el hombro\b/g, "en el acotamiento");
    return out;
  }
  /** Llamada del banco (0.3.31): presentación, verificación por mensaje de texto. */
  function enBanco(t) {
    return t.replace(/\bI appreciate\s*[.]?\s*$/, "I appreciate it.")
      .replace(/\bclarify your calling because\b/gi, "confirm that you are calling because")
      .replace(/\bLet (?:me|you) provide (?:to )?me (one more time |again )?(the|your) ([\p{L} ]{3,25}?)(?= just| to |[,.?]|$)/giu, (m, k, d, n) => `Please give me ${d} ${n}${k ? " " + k.trim() : ""}`)
      .replace(/\btext message and they have the code\b/gi, "text message and it has the code")
      .replace(/\b(?:talking|speaking) on mute\b/gi, "talking with my microphone muted").replace(/\b(you're|you are|I'm|I am|I was|you were) on mute\b/gi, (m, a) => a + " with the microphone muted")
      .replace(/\bI'll get another\b/g, "I will request another").replace(/\b(cell|phone) number for a text\b/gi, "cell phone number for a text message");
  }
  function bancoOut(text, out, from) {
    if (from === "es") {
      if (/\bno (?:lo |la |le )?(entendí|entendi)\b/iu.test(text) || /\bno (?:lo |la |le )?entendí/i.test(text)) out = out.replace(/\bdidn't get (?:it|that|you) (?:right|well)\b/gi, "didn't quite understand");
      return out;
    }
    // "this is Nina from Acme Bank" = habla Nina (no "esta es Nina"); "This is Laura from my office" al presentar a otra persona es raro por teléfono
    if (/\b[Tt]his is \p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]+)? (?:from|with|at|calling)\b/u.test(text)) out = out.replace(/(^|[^\p{L}])([EeÉé]st[ea]) es (?=\p{Lu})/gu, (m, p, w) => p + (/^[EÉ]/.test(w) ? "Le habla " : "le habla "));
    // "por favor, proporciona / confirma…" = usted (solo tras "por favor": suelto puede ser "él proporciona")
    out = out.replace(/\b([Pp]or favor,? )(proporciona|confirma|espera|indica|verifica|revisa|llama|contesta|deletrea)(?![\p{L}])/gu, (m, p, v) => p + v.replace(/fica$/, "fique").replace(/dica$/, "dique").replace(/a$/, "e"));
    if (/\bone[- ]time (?:code|passcode|password|pin)\b/i.test(text)) out = out.replace(/\bde una sola vez\b/g, "de un solo uso").replace(/\bde una vez\b/g, "de un solo uso").replace(/\bcódigo único\b/g, "código de un solo uso");
    return out;
  }
  let trCtx = "";   // fila completa que se está traduciendo (una oración corta depende de la anterior)
  const WORK_RE = /\b(co-?workers?|workplace|compañer[oa]s? de(?:l)? trabajo)\b/i;
  /** Llamada de acoso en el trabajo (0.3.29): frases que el traductor entendía al revés. */
  function esTrabajo(t) {
    // de quién se habla en la llamada (para no poner "él" si se habla de una mujer)
    const quien = session && session.gender.f > session.gender.m ? "ella" : "él";
    // "compañero" en una llamada del trabajo = co-worker (no "partner", que en una llamada de policía es la pareja)
    if ((WORK_RE.test(t) || (session && session.work)) && !/\bparejas?\b/i.test(t))
      t = t.replace(/(?<![\p{L}])(compañer[oa]s?)(?![\p{L}])(?!\s+de(?:l|\s+(?:trabajo|cuarto|clase|vida|piso|casa|habitación|celda|escuela|la\s+escuela))(?![\p{L}]))/giu, "$1 de trabajo");
    // palabras de enlace repetidas al hablar ("para la para los nervios", "a a a la policía")
    t = t.replace(/(?<![\p{L}])(a|de|en|el|la|que|y|con|por)(?:\s+\1(?![\p{L}]))+/gu, "$1").replace(/\bpara la para (los|las|el)\b/gi, "para $1");
    // "agarra y se ríe", "yo agarré, dije…": "agarrar" es muletilla (salía "he grabs", "I grabbed")
    t = t.replace(/(?<![\p{L}])(él |ella |yo )?agarr(?:a|é|ó|e)(?:\s+y|,)\s+(?=(?:se|me|le|dije|dijo|fui|fue)(?![\p{L}]))/giu, "$1")
      // "riéndose como al decir ni tú sabes" = como diciendo; "no me apretó como al decir, o sea" = muletilla
      .replace(/\s+como al decir(?=\s*,)/gi, "").replace(/\bcomo al decir\s+/gi, "como diciendo: ")
      .replace(/(?<![\p{L}])él pasando me pasó la mano(?![\p{L}])/giu, "él me tocó con la mano mientras caminaba a mi lado").replace(/^(\s*)y pasó la mano\b/i, "$1Y me tocó con la mano")
      .replace(/\bme toca a m[ií] trabajar\b/gi, "tengo que trabajar").replace(/\bhoy me tocó en la misma línea\b/gi, "hoy me pusieron en la misma línea,")
      .replace(/\bando batallando\b/gi, "estoy teniendo problemas").replace(/\bmás antes\b/gi, "antes de eso")
      .replace(/\ben lo caliente o en lo fr[ií]o(?![\p{L}])/giu, "en el lado caliente o en el lado frío").replace(/\bya recién luego yo ya\b/gi, ", y luego yo")
      .replace(/\bme dice,? tú\s*$/i, "y me dice: tú...").replace(/(?<![\p{L}])(\p{Lu}\p{Ll}+) lo que me dice es\b/gu, "lo que $1 me dice es")
      .replace(/\bme (estaba|está|anda|andaba) faltando el respeto (\p{Lu}\p{Ll}+)/gu, "$2 me $1 faltando el respeto").replace(/\bme puse mal sentimental\b/gi, "me puse muy sentimental")
      .replace(/\bparece más que el manager\b/gi, "se cree más que el manager,").replace(/\bme tuvieron que dar\b/gi, "ellos tuvieron que darme")
      .replace(/\bde dónde me tengo que quejar\b/gi, "de dónde tengo que presentar una queja").replace(/\bpasaron como(?=\s*(?:\.|…|\d|dos|tres))/gi, "han pasado como")
      .replace(/\bterminó su turno\b/gi, (m) => (/\b(muchach[oa]s|ell[oa]s|compañer[oa]s|se fueron)\b/i.test(t) ? "terminó el turno de ellos" : m))
      .replace(/(^|[.!?]\s*)Pero trabaja, trabaja(?=[.!]|$)/g, "$1Pero póngase a trabajar, a trabajar");
    return t.replace(/\bcompañer([oa]) de trabajo que yo trabajo en\b/gi, "compañer$1 de trabajo. Yo trabajo en")
      // "se me juntó todo" = it all piled up (salía "I got it all together"); "agarré" suelto al final es muletilla ("I grabbed")
      .replace(/\b(?:como que )?se me junt[oó] todo(?![\p{L}])/giu, "todo se me acumuló").replace(/\bcrisis\s*(?:\.{2,}|…)\s*de nervios\b/gi, "crisis de nervios")
      .replace(/([\p{L}]),?\s+(?:y\s+)?agarr[eé]\s*[.,]?\s*$/iu, "$1.")
      .replace(/\btemblar bien(?=\s*(?:[.,;]|$))/gi, "temblar mucho")
      // "me puse mal" al llorar = got very upset (no "I got sick")
      .replace(/\bme puse mal\b/gi, (m) => (/\b(llor|nervios|grit|coraje)/i.test(t) ? "me alteré mucho" : m))
      .replace(/\b(ll[aá])m(e|en)le la atención\b/gi, (m, l, n) => (l[0] === "L" ? "R" : "r") + (n === "en" ? "epréndanlo" : "epréndalo"))
      .replace(/\bponerme quejas\b/gi, (m) => (m[0] === "P" ? "Poner una queja" : "poner una queja"))
      // "me anda faltando" (el respeto) = disrespecting me (no "he's missing me")
      .replace(/\bme (anda|está|estás|andaba|estaba) faltando(?=\s*[,.;]|\s*$)/gi, "me $1 faltando el respeto")
      .replace(/\binvitando a tomar(?=\s*[,.;]|\s*$)/gi, "invitando a tomar unas copas").replace(/\bhasta all[aá] est[aá] tocándome\b/gi, "hasta me está tocando")
      // "yo se lo dije, no puedes estar…" / "yo le dije mira…": cita de lo que le dijo a él (salía "I told you")
      .replace(/\bse lo dije,? (?=no puedes?\b)/gi, "le dije: ").replace(/\b(le dije),? mira,? /gi, "$1: mira, ")
      .replace(/\bes[eo] es un acoso\b/gi, "eso es acoso").replace(/\bes un acoso\b/gi, "es acoso")
      .replace(/\bsoy una persona que tengo,? (?=mi )/gi, "yo tengo ")
      .replace(/\bdice que yo no(?:,? (?:que )?no)*,? (?:que )?no lo hizo(?![\p{L}])/giu, "dice que no lo hizo")
      .replace(/\bhay cámaras,? (?=pueden ver)/gi, "hay cámaras, ").replace(/\bpueden ver las cámaras\b/gi, "ellos pueden revisar las cámaras").replace(/\bpero lo hiciste,? hay cámaras\b/gi, "pero lo hiciste, hay cámaras")
      .replace(/\blas partes de las nalgas\b/gi, "las nalgas").replace(/\by me dice,? cuándo,? cómo,? (?:a )?qué hora,?(?:\s+(yo)(?![\p{L}]))?/giu, (m, y) => `, y ${quien} me dice: ¿cuándo, cómo, a qué hora?` + (y ? " Yo" : ""))
      .replace(/\bno sé,? pasado unas cuantas dos semanas,? tres semanas atrás\b/gi, "no sé, hace unas dos o tres semanas")
      .replace(/\beso lo hizo hace,? no hace mucho\b/gi, quien + " hizo eso no hace mucho")
      .replace(/\b(yo )lo (vi|vio) que él\b/gi, "$1$2 que él").replace(/\b[Yy]o y (ella|él) (?=\p{L}+mos\b)/gu, (m, p) => (m[0] === "Y" ? p[0].toUpperCase() + p.slice(1) : p) + " y yo ")
      .replace(/\bcomo que piensa que no\s*(?:\.{2,}|…)\s*no iba a llegar hasta esto\b/gi, "piensa que esto no iba a llegar tan lejos")
      .replace(/^(\s*)Y no\s*(?:\.{2,}|…)\s*(él se ríe) y no\s*(?:\.{2,}|…)\s*/i, "$1Y $2, ");
  }
  function esModismos(t) {
    t = esTrabajo(t);
    // "Mano," / ", mano" = "hermano" (salía "Hand"); "no me puedo parar" = "levantar" (salía "I can't stop")
    t = t.replace(/(^|[.!?¿¡]\s*)Mano(?=,)/g, "$1Hermano").replace(/(,\s*)mano(?=\s*[,.!?]|\s*$)/g, "$1hermano")
      .replace(/(?<![\p{L}])(me|te|nos)\s+(puedo|puede|puedes|podía|podia|pude|podemos|pudo)\s+parar(?![\p{L}])/giu, "$1 $2 levantar")
      .replace(/(?<![\p{L}])pararme(?![\p{L}])/giu, "levantarme");
    // muletillas: "ok este pues yo tengo el cómo se llama" (el traductor ponía "this one" y "the name of it");
    // "va a ser este 970" → "va a ser 970"
    t = t.replace(/(?<![\p{L}])(ok|okay|pues|bueno|y|sí|si|entonces)(,?)\s+este(,?)\s+(?=[\p{L}\d])/giu, "$1$2 ")
      .replace(/(?<![\p{L}])(ser|es|son|sería|seria|fue)\s+este,?\s+(?=\d)/giu, "$1 ")
      .replace(/(^|[.!?¿¡]\s*)(?:Esa|Ese)\s+(?=\d)/g, "$1Es ")
      .replace(/(?<![\p{L}])(tengo|tiene|traigo|es|son|necesito)\s+(?:el|la|los|las)\s+c[oó]mo se llama,?\s+/giu, "$1, eh, ");
    // "trae a los toditos" = todos; "Ok, atienda" = escuche (salía "get it")
    t = t.replace(/(?<![\p{L}])todit([oa]s)(?![\p{L}])/giu, "tod$1").replace(/(^|[.!?¿¡,]\s*)(atienda|atiéndame|atiendame)(?=[,.!?])/giu, (m, p, w) => p + (w[0] === "A" ? "Escuche" : "escuche"));
    // "bulla" = ruido (salía "run")
    t = t.replace(/(?<![\p{L}])bulla(?![\p{L}])/giu, "ruido");
    // "A ver, …" = "Let's see" (salía "To see")
    t = t.replace(/(^|[.!?¿¡]\s*)(a ver)(?=[,.!?]|\s*$)/giu, (m, p, w) => p + (w[0] === "A" ? "Veamos" : "veamos"));
    return t.replace(/(?<![\p{L}])nom[aá]s(?![\p{L}])(?!\s+que)/giu, (m) => (m[0] === "N" ? "Solamente" : "solamente"))
      .replace(/(?<![\p{L}])((?:tengo|tiene|tenía|tenia|tenemos|tienen|hay|había|habia|con|me da|me dio|le da)\s+)hart([oa]s?)(?=\s+[\p{L}])/giu, "$1much$2")
      .replace(/(?<![\p{L}])(?:ya\s+)?(tengo|tiene|tenemos|tienen|tenía|tenia|teníamos)\s+((?:unos|unas|como|más de|casi)\s+)?([\p{L}\d]+)\s+(meses|años|días|dias|semanas|horas)\s+que(?![\p{L}])/giu,
        (m, v, q, n, u) => (/^ten[ií]a/i.test(v) ? "hacía " : "hace ") + (q || "") + n + " " + u + " que")
      // "hacía unos tres meses que fui" → "fui hace unos tres meses" (así el traductor da "I went about three months ago")
      .replace(/(?<![\p{L}])(?:hac[ií]a|hace)\s+((?:(?:unos|unas|como|más de|casi)\s+)?[\p{L}\d]+\s+(?:meses|años|días|dias|semanas|horas))\s+que\s+(fui|vine|fuimos|vinimos|[\p{L}]+(?:é|ió|ó))(?![\p{L}])/giu, (m, t, v) => v + " hace " + t)
      .replace(/(?<![\p{L}])(me|se|le)\s+pic(o|a|aba|ó)\s+(?:la\s+sangre|el\s+dedo)/giu, (m, p, e) => `${p} pinch${e === "ó" ? "ó" : e} el dedo`)
      .replace(/((?:sangre|dedo)(?:\s+[\p{L}]+){0,3}\s+para\s+)ducharme/giu, "$1checarme");
  }
  /** Preguntas en español que el reconocimiento escribe sin acento ni "¿": "y que cree que este causando estos síntomas"
   *  se traducía "and you think it's causing…" (perdía el "what"). Solo combinaciones que siempre son pregunta. */
  const Q_START = "(^|[,.;¿¡]\\s*|(?<![\\p{L}])(?:y|pero|entonces|oh|ok|okay|bueno|ah|pues|doctor|doctora)[,]?\\s+)";
  const ES_QUE = new RegExp(Q_START + "que(\\s+(?:cree|creen|piensa|piensan|opina|significa|quiere decir|pasa|pasó|hago|hacemos|me recomienda|recomienda|otra cosa|tipo de|clase de|hora|día)(?![\\p{L}]))", "giu");
  // "cómo/dónde/cuánto" solo al inicio de la frase (después de un punto o "¿"): a la mitad pueden no ser pregunta ("como está enfermo…")
  const ES_COMO = /(^|[.;¿¡]\s*)(como|donde|cuanto|cuanta|cuantos|cuantas)(\s+(?:se siente|se llama|le fue|queda|vive|tiempo|cuesta|le debo|debo pagar)(?![\p{L}]))/giu;
  const TILDE = { como: "cómo", donde: "dónde", cuanto: "cuánto", cuanta: "cuánta", cuantos: "cuántos", cuantas: "cuántas" };
  function esAcentos(t) {
    const cap = (w, r) => (w[0] !== w[0].toLowerCase() ? r.charAt(0).toUpperCase() + r.slice(1) : r);
    t = t.replace(ES_QUE, (m, pre, rest) => pre + cap(m.slice(pre.length), "qué") + rest);
    t = t.replace(ES_COMO, (m, pre, w, rest) => pre + cap(w, TILDE[w.toLowerCase()] || w) + rest);
    // "qué cree que este causando" → "esté" (subjuntivo después de "cree que")
    return t.replace(/(qué\s+(?:cree|creen|piensa|piensan)\s+que\s+)este(\s+[\p{L}]+ndo)/giu, "$1esté$2");
  }
  /** Dígitos dictados en palabras ("starts with the one nine", "seven two"): solo para el traductor se escriben con
   *  cifras ("19", "72"); así quedan protegidos y nunca se pierde uno (antes "the one nine" → "el nueve"). Solo
   *  secuencias de 2+ dígitos seguidos sin coma. */
  const DIG = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
  const DIG_RE = new RegExp(`\\b(?:${Object.keys(DIG).join("|")})(?:[\\s-]+(?:${Object.keys(DIG).join("|")}))+\\b`, "gi");
  const spokenDigits = (t) => t.replace(DIG_RE, (m) => (/^oh\b/i.test(m) ? m : m.split(/[\s-]+/).map((w) => DIG[w.toLowerCase()]).join("")));
  const LETTER_RE = /\b(said|says|say|is|it's|not|letter|one|an|the|with|with an?)\s+([B-HJ-Z])\b(?![.'-]|\s+(?:as in|for|like [A-Z]|de)\b)/g;
  /** Muletillas y tartamudeos del inglés, solo para el traductor ("she's, she's reporting a, uh, A potential…" →
   *  "she's reporting a potential…"). Solo se quitan palabras de enlace repetidas, nunca contenido. */
  function enMuletillas(t) {
    if (!/\p{L}{2,}.*\s.*\p{L}/u.test(t)) return t;
    const f = t.replace(/(^|[.!?]\s+)(?:um+|uh+|uhm)\b[,.]*\s+(\p{L})/giu, (m, p, c) => p + c.toUpperCase()).replace(/,?\s+(?:um+|uh+|uhm)\b(?!-),?(?=\s)/gi, "");
    return f.replace(/\b(a|an|the|she's|he's|it's|I|I'm|and|is|she|he|it|we|they|to|of|in|my|your|her|his)(?:,?\s+\1\b(?!'))+/gi, (m, w, off) => (w === "A" && off > 0 ? m : w))   // "vitamin A a day" no se toca
      .replace(/\byour place to work\b/gi, "your workplace").replace(/\bhow you make money\b/gi, "how you make a living")
      // "like a squeeze of like in terms of like a sexual pattern", "a smack of more of a like disrespect" ("like" = muletilla)
      .replace(/\bof like in terms of like\b/gi, "in terms of").replace(/\b(of|and|a) like(?=\s+(?:a |an |cause\b|disrespect))/gi, "$1").replace(/\ba smack of more of a disrespect and cause\b/gi, "a smack, more to disrespect you and cause")
      .replace(/\bcrimes that could be here\b/gi, "crimes that could apply here").replace(/\bJust want to make sure we're clear and kind of what happened\b/gi, "I just want to make sure we are clear on what happened")
      .replace(/\b(?:a different|that's a|a) (harassment |assault )?path\b/gi, (m, k) => (k ? (/^that/i.test(m) ? "that's " : "") + "a " + k + "case" : /different/i.test(m) ? "a different type of case" : m));
  }
  async function translateRaw(text, from, quick, call) {
    // una oración que solo son números ("425-475-7475. And that guy's name is Marcos."): el traductor la borraba
    // (desaparecía el teléfono). Esa oración se deja tal cual y el resto se traduce aparte.
    const isNum = (p) => /\d/.test(p) && /^[\s\d().,:;\/+#$%-]+$/.test(p);
    const parts = text.split(/(?<=[.!?])\s+/);
    if (parts.length > 1 && parts.some(isNum)) {
      const outs = await Promise.all(parts.map((p) => (isNum(p) ? Promise.resolve(p.trim()) : translateRaw(p, from, quick, call))));
      return outs.some((o) => o == null) ? null : outs.join(" ");
    }
    let src = from === "en" ? spokenDigits(spokenHundreds(enBanco(enTransito(enSoporte(enMuletillas(text)))))) : darSolo(text);
    // una letra suelta ("He said E like five times", "it's not E") se perdía al traducir: va entre comillas para el
    // traductor y después se quitan las comillas
    // frase cortada en un artículo ("I'm contacting you regarding a...", "calling about the..."): el traductor inventaba
    // una frase entera ("Me encanta la combinación de colores"). La palabra suelta del final no aporta nada: se quita.
    if (from === "en") src = src.replace(/(\p{L})\s+(?:a|an|the|your|my|his|her|their|our|some|this|that|these|those)\s*(?:\.{2,}|…)/giu, "$1...");
    else src = src.replace(/(\p{L})\s+(?:un|una|el|la|los|las|su|sus|mi|mis|tu|tus|este|esta|ese|esa|unos|unas)\s*(?:\.{2,}|…)/giu, "$1...");
    // los puntos suspensivos ("regarding...") también lo hacían inventar: al traductor le llega una raya y después vuelven
    const dots = from === "en" && /\p{L}\s*(?:\.{2,}|…)(?=\s|$)/u.test(src);
    if (dots) src = src.replace(/(\p{L})\s*(?:\.{2,}|…)(?=\s|$)/gu, "$1 —");
    const quoted = from === "en" && new RegExp(LETTER_RE.source).test(src);
    if (quoted) src = src.replace(LETTER_RE, '$1 "$2"');
    let out = await mtCall(src, from, quick, call);
    if (out && dots) out = out.replace(/\s*[—–]\s*(?=[\p{Lu}¿¡]|$)/gu, (m) => (/\S$/.test(m) || m.endsWith(" ") ? "... " : "...")).replace(/\.\.\. $/, "...").replace(/\s*[—–]\s*/g, "... ");
    if (out && dots && /(?:\.{2,}|…)\s*$/.test(text) && !/(?:\.{2,}|…)\s*$/.test(out)) out = out.replace(/[.,;:]?\s*$/, "...");
    if (out && quoted) out = out.replace(/[“"«]\s?([A-Z])\s?[”"»]/g, "$1");
    if (!out || sameNumbers(src, out)) return out;
    const nums = [];
    const masked = src.replace(NUM_TOKEN, (m) => { nums.push(m); return "NUM" + nums.length; });
    const out2 = await mtCall(masked, from, quick, call);
    if (out2 && nums.every((_, i) => new RegExp(`\\bNUM${i + 1}\\b`).test(out2))) {
      return out2.replace(/\bNUM(\d+)\b/g, (m, k) => nums[+k - 1] || m).replace(/\$\s+(?=\d)/g, "$");
    }
    return out;   // la marca se perdió: se deja la primera traducción (Key info conserva el dato exacto)
  }
  const langOf = () => (cfg.lang.startsWith("en") ? "en" : "es");

  // ───────────────── Motor nativo (whisper.cpp dentro de la app) ─────────────────
  // El núcleo escribe el texto al instante (modelo rápido) y luego cada frase la corrige el modelo preciso
  // (GPU, o procesador si no hay). Aquí solo se recibe el resultado.
  let aiReady = false, aiMode = "", engineInfo = null;
  function setEngineChip(text, kind) { const c = $("engineChip"); c.textContent = text; c.className = "engine-chip " + (kind || ""); c.hidden = !text; }
  function renderEngineInfo() {
    const d = engineInfo;
    if (!d || (!d.fast && !d.accurate)) { $("engineInfo").textContent = "The speech engine starts when you press Start."; setEngineChip("", ""); return; }
    const gpu = /GPU/.test(d.accurate || "");
    $("engineInfo").textContent = `Fast engine: ${d.fast || "—"} · Accuracy engine: ${d.accurate || (state === "idle" ? "off" : "loading…")}`
      + (d.gpu ? ` · Graphics card: ${d.gpu}` : " · No compatible graphics card found") + (d.vram_mb ? ` · Using ${d.vram_mb} MB of video memory` : "");
    setEngineChip(d.accurate ? (gpu ? "Accuracy: GPU" : "Accuracy: CPU") : "", gpu ? "best" : "");
    $("btnFreeGpu").disabled = !gpu;
  }
  const aiJobs = new Map();   // seg → frase en pantalla que espera su corrección
  function onAiMessage(e) {
    const m = e.data || {};
    if (m.type === "asr" || m.type === "error") {
      const job = aiJobs.get(m.id); aiJobs.delete(m.id);
      if (!job) return;
      job.row.classList.remove("refining", "langcheck");
      // si el texto del motor rápido es claramente de un idioma, Whisper no puede cambiarlo (evita que "traduzca" el español al inglés)
      const fastLang = job.part ? detectTextLang(job.part.text) : null;
      if (m.lang && m.lang !== job.lang && !(m.text && !/\p{L}/u.test(m.text)) && !job.unclear && job.row._lang === job.lang) {
        const w = (job.part && job.part.vwords) || [];
        const fastConf = w.length ? w.reduce((t, x) => t + (x.conf || 0), 0) / w.length : 0.5;
        // se respeta el idioma del motor rápido si su texto es claro y tenía buena confianza, salvo que Whisper esté MUY seguro
        // hacia español: se acepta (el worker ya exigió margen); hacia inglés: solo si el texto no era claramente español
        if (m.lang === "en" && (fastLang === "es" || (fastLang === job.lang && fastConf >= 0.8 && (m.margin || 0) < 5))) { job.keepLang = true; }
        else { flipRowLang(job.row, true); job.lang = m.lang; job.forced = true; }
      } else if (m.text && job.row._lang === "en" && job.lang === "en" && !job.unclear && job.row._parts && job.row._parts.length === 1 && detectTextLang(m.text) === "es" && fastLang !== "en") {
        // el texto corregido es claramente español aunque la fila se marcó inglés ("ok va a ser a María"): se pasa a español
        flipRowLang(job.row); job.lang = "es"; job.forced = true;
      }
      if (job.unclear) {
        const pr = job.row.previousElementSibling;
        // ruido dudoso que se corrige a otro "Thank you." justo después de uno igual: la fila sobra
        if (m.text && job.row.isConnected && STOCK_RE.test(m.text) && pr && pr._text && words(pr._text).join(" ") === words(m.text).join(" ") && (job.row._t || 0) - (pr._t || 0) < 20000) {
          withStableScroll(() => job.row.remove());
        } else if (m.text && session && job.row.isConnected) { session.count--; handleFinal(m.text, m.lang || job.lang, null, 1, { replace: job.row, refined: true }); }
        else if (job.row.isConnected) { const tg = job.row.querySelector(".unclear-tag"); if (tg) tg.textContent = "Unclear audio"; }
        return;
      }
      if (m.text) applyRefinement(job, m.text);
    }
  }
  const words = (t) => strip(t).replace(/[^\p{L}\p{N}\s']/gu, " ").split(/\s+/).filter(Boolean);
  /** Idioma de un texto por palabras frecuentes (para detectar cuando Whisper "oyó" el otro idioma). */
  const ES_W = new Set("el la los las de del que y en un una es por con para mi su no se lo me le al pero como muy tambien tengo esta estoy fue hay porque cuando donde usted senor senora gracias hola si ya mas yo nos les sus este esto eso ella va van ser son era estaba voy vamos quiero puedo tiene tienen hace ahorita bueno pues entonces nada todo aqui ahi ahora bien dijo digo sea soy eres somos duerme nada todos todo esta estan".split(" "));
  const EN_W = new Set("the and to of a in is it you i my that for on with have was this are be your me we he she they not do did can will would what when where there here hello thank thanks yes no please an at as but so if or from just".split(" "));
  /** Claramente español: 3+ palabras frecuentes del español y ninguna del inglés (o acentos/ñ/¿ y 2+). */
  const ES_SOLO = new Set("bem bien correcto correcta exacto claro perfecto gracias bueno si sale okay ok".split(" "));
  function clearlySpanish(t) {
    // respuestas cortas ("Bem, correcto."): todas las palabras son del español, y al menos una no es "ok"
    const w0 = strip(t).replace(/[^\p{L}\s']/gu, " ").split(/\s+/).filter(Boolean);
    if (w0.length && w0.length <= 4 && w0.every((w) => ES_SOLO.has(w)) && w0.some((w) => !/^ok(ay)?$/.test(w))) return true;
    let es = 0, en = 0;
    for (const w of strip(t).replace(/[^\p{L}\s']/gu, " ").split(/\s+/)) { if (ES_W.has(w)) es++; if (EN_W.has(w)) en++; }
    return en === 0 && (es >= 3 || (es >= 2 && /[ñáéíóú¿¡]/i.test(t)));
  }
  // lo contrario: una frase marcada español que es claramente inglés ("No, not any.") va a la columna EN
  const EN_X = new Set("any none nothing never okay sure yeah all right sir don't didn't i'm it's that's".split(" "));
  function clearlyEnglish(t) {
    if (/[ñáéíóú¿¡]/i.test(t)) return false;
    let es = 0, en = 0;
    for (const w of strip(t).replace(/[^\p{L}\s']/gu, " ").split(/\s+/)) { if (!w || w === "no" || w === "a") continue; if (ES_W.has(w)) es++; if (EN_W.has(w) || EN_X.has(w)) en++; }
    return es === 0 && en >= 2;
  }
  function detectTextLang(t) {
    let es = 0, en = 0;
    for (const w of strip(t).replace(/[^\p{L}\s']/gu, " ").split(/\s+/)) { if (ES_W.has(w)) es++; if (EN_W.has(w)) en++; }
    if (es + en < 2) return null;
    if (en >= es * 2 + 1) return "en";
    if (es >= en * 2 + 1) return "es";
    return null;
  }
  /** ¿La corrección del modelo preciso es segura? En la app el modelo preciso (large-v3-turbo) es mucho mejor que el
   *  rápido, así que puede completar palabras que el rápido no oyó. Se rechaza solo si: sale vacía, crece de forma absurda
   *  (alucinación; el núcleo ya filtra bucles y frases inventadas), deja fuera muchas palabras que el rápido oyó con
   *  seguridad, o pierde/cambia dígitos. Agregar dígitos que el rápido no oyó sí se acepta (en orden, sin cambiar los demás). */
  /** Dígitos de un texto, con los números dichos en palabras ("three three" → "33"). */
  const digitsIn = (t) => (window.KeyInfo ? KeyInfo.numberGroups(strip(t).replace(/(\d)(st|nd|rd|th)\b/g, "$1")).map((g) => g.digits).join("") : (t.match(/\d/g) || []).join(""));
  function safeRefinement(part, newText) {
    const W = (t) => strip(t).replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/[^\p{L}\p{N}\s']/gu, " ").split(/\s+/).filter(Boolean);
    const digitsOf = (t) => (window.KeyInfo ? KeyInfo.numberGroups(strip(t).replace(/(\d)(st|nd|rd|th)\b/g, "$1")).map((g) => g.digits).join("") : (t.match(/\d/g) || []).join(""));
    const wo = W(part.text), wn = W(newText);
    if (!wn.length || wn.length > wo.length * 3 + 12) return false;             // alucinación
    const isNum = (w) => window.KeyInfo && KeyInfo.numberGroups(w).length > 0;
    const sure = (part.vwords ? part.vwords.filter((x) => (x.conf || 0) >= 0.9).map((x) => strip(x.word).replace(/[^\p{L}\p{N}']/gu, "")) : wo).filter((w) => !isNum(w) && w.length > 1);
    const have = new Set(wn);
    // palabra conservada, o cambiada por otra que suena parecido (corrección por contexto: "proxy" → "project")
    const near = (w) => have.has(w) || wn.some((x) => (w.length >= 4 && Math.abs(x.length - w.length) <= 2 && lev(x, w) <= 2) || (w.length >= 3 && x.length >= 3 && x.slice(0, 3) === w.slice(0, 3)));
    const missing = sure.filter((w) => !near(w)).length;
    if (missing > Math.max(2, Math.round(sure.length * 0.5))) return false;    // dejó fuera demasiadas palabras seguras
    const dOld = digitsOf(part.text), dNew = digitsOf(newText);
    const subseq = (a, b) => { let i = 0; for (const c of b) if (c === a[i]) i++; return i === a.length; };
    // dígitos escritos tal cual ("$1,250 and 75 cents" → "$1,250.75": 125075 en ambos)
    const rOld = (part.text.match(/\d/g) || []).join(""), rNew = (newText.match(/\d/g) || []).join("");
    // el modelo preciso puede CORREGIR dígitos que el rápido oyó mal ("4578931" → "4578921": misma cantidad, la mayoría
    // igual), pero nunca quitar dígitos: si tiene menos, se queda el texto que ya estaba
    const lcs = (a, b) => { const d = Array(b.length + 1).fill(0); for (const c of a) { let prev = 0; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = c === b[j - 1] ? prev + 1 : Math.max(d[j], d[j - 1]); prev = t; } } return d[b.length]; };
    const fixesDigits = dNew.length >= dOld.length && lcs(dOld, dNew) >= Math.ceil(dOld.length * 0.6);
    if (dOld.length >= 1 && !subseq(dOld, dNew) && !fixesDigits && !(rOld.length >= 1 && subseq(rOld, rNew) && subseq(rOld, dNew + rNew))) return false;   // perdió o cambió un dígito
    // dígitos que el rápido sí escribió aunque en forma rara ("3.3.71") cuentan como oídos, no como agregados
    const heard = Math.max(dOld.length, (part.text.match(/\d/g) || []).length);
    if (dOld.length >= 1 && dNew.length - heard > Math.max(3, Math.ceil(heard * 0.5))) return false;
    return true;
  }
  /** Quita del inicio de `text` las palabras que repiten el final de `prev`: números ("19" + "19 At his age") o
   *  4+ palabras seguidas, y solo si el motor rápido (`fast`) no las oyó al inicio: es el modelo preciso repitiendo
   *  el final de su contexto. Unas pocas palabras normales se respetan: una persona sí puede repetirlas ("no, no"). */
  function dropOverlap(prev, text, fast) {
    const tok = (t) => String(t || "").split(/\s+/).filter(Boolean);
    const nrm = (w) => strip(w).replace(/[^\p{L}\p{N}]/gu, "");
    const pw = tok(prev).map(nrm).filter(Boolean), tw = tok(text);
    const tn = tw.map(nrm), fn = tok(fast).map(nrm).filter(Boolean);
    for (let k = Math.min(6, pw.length, tw.length - 1); k >= 1; k--) {
      if (pw.slice(-k).join(" ") !== tn.slice(0, k).join(" ")) continue;
      if (k < 4 && !tn.slice(0, k).every((w) => /^\d+$/.test(w))) continue;
      // el motor rápido no usa el contexto anterior: si él también lo oyó al inicio, se dijo de verdad ("555" + "555 1234")
      if (fn.slice(0, k).join(" ") === tn.slice(0, k).join(" ")) return text;
      const rest = tw.slice(k).join(" ").replace(/^[\s,.]+/, "");
      return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : text;
    }
    return text;
  }
  /** Whisper repite a veces un número corto dicho solo ("Five." → "5 5 Oh, I'm sorry", "3 3"): el narrador lo dijo
   *  UNA vez (verificado por el usuario). Si el texto nuevo tiene un número repetido seguido de otra palabra o del
   *  final, y el texto anterior no lo tenía repetido, se deja uno. Nunca se toca un número dictado por dígitos
   *  ("3 3 1 0 1": después viene otro dígito) ni una repetición que ya estaba en el texto anterior. */
  function collapseRepeatNum(text, prev) {
    return String(text).replace(/(^|[.!?]\s+)(\d+)([.,]?)\s+\2([.,]?)(?=\s+\D|\s*$)/g, (m, pre, n, p1, p2, off) => {
      const twice = new RegExp(`(^|\\D)${n}[.,]?\\s+${n}(?!\\d)`).test(String(prev || ""));
      return twice ? m : pre + n + (p2 || p1);
    });
  }
  function lev(a, b) {
    const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 3;
    const d = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  const STOCK_RE = /^\s*(?:thank you(?: so much| very much)?|thanks|gracias|muchas gracias)[.!]?\s*$/i;
  function applyRefinement(job, text) {
    if (!session || !job.row.isConnected || !job.part) return;
    const row = job.row, part = job.part;
    const det = detectTextLang(text);
    const fastLang = detectTextLang(part.text);
    if (det && det !== job.lang) {
      // Whisper devolvió el otro idioma: si el motor rápido era claramente de su idioma, Whisper tradujo → se descarta
      if (job.keepLang || (fastLang === job.lang && !job.forced)) return;
      // en una fila con varias partes no se puede cambiar de columna: se conserva lo que oyó el motor rápido
      // (antes quedaba una frase en inglés dentro de la columna de español)
      if (row._lang !== job.lang || row._parts.length !== 1) return;
      flipRowLang(row, true); job.lang = det; job.forced = true;
    }
    text = fixHours(contextFixes(applyFixes(text), det || job.lang));
    // el modelo preciso a veces repite al inicio el final de la parte anterior ("19" + "19 At his age")
    const pi = row._parts.indexOf(part);
    const before = pi > 0 ? row._parts[pi - 1].text : (row.previousElementSibling && row.previousElementSibling._text) || "";
    text = collapseRepeatNum(dropOverlap(before, text, part.text), part.text);
    if (text.trim() === part.text.trim()) return;
    // solo acentos, comas o mayúsculas ("credito" → "crédito"): siempre seguro
    const sameWords = words(text).join(" ") === words(part.text).join(" ");
    if (!sameWords && !job.forced && !safeRefinement(part, text)) return;
    // ruido que el modelo preciso convierte en otro "Thank you." justo después de uno igual: la fila sobra
    const prevRow = row.previousElementSibling;
    if (!sameWords && row._parts.length === 1 && !STOCK_RE.test(part.text) && STOCK_RE.test(text) && words(part.text).length <= 2 && prevRow && prevRow._text
      && words(prevRow._text).join(" ") === words(text).join(" ") && (row._t || 0) - (prevRow._t || 0) < 20000) {
      dropPartKeys(new Set([part.id])); withStableScroll(() => row.remove()); return;
    }
    const a = analyze(text);
    const now = Date.now();
    for (const e of a.terms) if (!job.terms.has(e)) {
      job.terms.add(e);
      const v = session.termsSeen.get(e) || { n: 0, t: 0 }; v.n++; v.t = now; session.termsSeen.set(e, v);
    }
    part.text = text;
    // vuelve a extraer los datos de esta parte con el texto corregido
    const kr = extractKeys(a, +row.dataset.rid, part.ctx);
    if (kr.items && kr.items.length) {
      dropPartKeys(new Set([part.id]));
      storeKeys(kr.items.map((k) => ({ ...k, part: part.id })), +row.dataset.rid); renderKeys(); renderStrip();
    }
    part.html = a.html;
    const orig = row.querySelector(".cell.orig");
    withStableScroll(() => { renderRow(row); orig.classList.add("refined", "flash"); });
    setTimeout(() => orig.classList.remove("flash"), 900);
    orig.title = "Corrected by the high-accuracy engine";
    fillTranslation(row, row._text, row._lang);
    renderTerms();
    if (row === $("transcript").lastElementChild) renderSuggestions(suggestionsFor(a));
  }

  /** Corrección de una fila completa: la frase se pausó a la mitad y el núcleo transcribió todas sus partes
   *  juntas (con el contexto completo, p. ej. un número dictado en partes). Reemplaza las partes de la fila. */
  function applyRowRefinement(segs, text, lang) {
    let row;
    // solo si la fila tiene exactamente esas frases (si la interfaz no las unió, cada una ya tiene su propia corrección)
    row = [...$("transcript").querySelectorAll(".trow")].find((r) => r._segs && r._segs.length === segs.length && segs.every((sg) => r._segs.includes(sg))) || null;
    if (!row || !session || !row.isConnected || !row._parts) return;
    row.classList.remove("refining", "langcheck");
    if (!text || lang !== row._lang) return;
    const det = detectTextLang(text);
    if (det && det !== lang) return;   // el modelo preciso tradujo la fila en vez de transcribirla
    text = fixHours(contextFixes(applyFixes(text), lang));
    text = collapseRepeatNum(dropOverlap((row.previousElementSibling && row.previousElementSibling._text) || "", text, row._text), row._text);
    if (words(text).join(" ") === words(row._text).join(" ")) return;
    const vw = row._parts.flatMap((p) => p.vwords || []);
    if (!safeRefinement({ text: row._text, vwords: vw.length ? vw : null }, text)) return;
    // reemplazar una fila entera exige más: no puede perder palabras que ya estaban en pantalla (información cortada)
    const wOld = words(row._text).filter((w) => !/\d/.test(w) && w.length > 2), have = new Set(words(text));
    const lost = wOld.filter((w) => !have.has(w) && ![...have].some((x) => x.length > 3 && lev(x, w) <= 2));
    const nw = (t) => words(t).filter((w) => !/\d/.test(w)).length;   // sin contar números ("2 0 24" → "2024")
    // dígitos nuevos en la fila: solo si reemplazan palabras mal oídas ("Pre 3 71" → "3371"); si no, serían inventados
    const extra = digitsIn(text).length - digitsIn(row._text).length;
    if (extra > lost.length) return;
    if (lost.length > 1 || nw(text) + Math.max(0, extra) < nw(row._text) * 0.85) return;
    const a = analyze(text);
    const now = Date.now();
    for (const e of a.terms) { const v = session.termsSeen.get(e) || { n: 0, t: 0 }; if (!row._parts.some((p) => p.terms && p.terms.has(e))) v.n++; v.t = now; session.termsSeen.set(e, v); }
    const ids = new Set(row._parts.map((p) => p.id));
    const part = { id: ++session.partSeq, text, vwords: null, terms: new Set(a.terms), ctx: row._parts[0].ctx, question: a.question };
    const kr = extractKeys(a, +row.dataset.rid, part.ctx);
    dropPartKeys(ids);
    storeKeys((kr.items || []).map((k) => ({ ...k, part: part.id })), +row.dataset.rid);
    part.html = a.html;
    row._parts = [part];
    const orig = row.querySelector(".cell.orig");
    withStableScroll(() => { renderRow(row); orig.classList.add("refined", "flash"); });
    setTimeout(() => orig.classList.remove("flash"), 900);
    orig.title = "Corrected by the high-accuracy engine";
    fillTranslation(row, row._text, row._lang);
    renderTerms(); renderKeys(); renderStrip();
  }

  /** Corrección rápida en la llamada en curso (solo memoria). */
  function quickFix(row, heard, correct) {
    const dom = leadDomain() || "general";
    const key = strip(heard) + "→" + strip(correct) + "|" + dom;
    let q = session.quick.get(key);
    if (!q) { q = { heard, correct, dom, n: 0, re: fixRe(heard) }; session.quick.set(key, q); }
    q.n++;
    for (const p of row._parts || []) { q.re.lastIndex = 0; if (q.re.test(p.text)) { q.re.lastIndex = 0; p.text = p.text.replace(q.re, correct); p.html = analyze(p.text).html; } }
    q.re.lastIndex = 0;
    withStableScroll(() => renderRow(row));
    fillTranslation(row, row._text, row._lang);
    toast(`Corrected in this call: ${heard} → ${correct}`, 2500);
  }
  /** Al terminar: si una corrección se repitió en el mismo tema, pregunta si se guarda (solo el par de palabras). */
  function offerLearned(pairs) {
    if (!pairs.length) return;
    const box = $("learnList");
    box.innerHTML = pairs.map((p, i) => `<label class="row"><input type="checkbox" data-i="${i}" checked> <b>${esc(p.heard)}</b> → <b>${esc(p.correct)}</b> <small>(${esc(DOM_LABEL[p.dom] || "General")})</small></label>`).join("");
    $("btnLearnSave").onclick = () => {
      for (const cb of box.querySelectorAll("input:checked")) {
        const p = pairs[+cb.dataset.i];
        fixes = fixes.filter((f) => !(strip(f.heard) === strip(p.heard) && (f.dom || "general") === p.dom)).concat([{ heard: p.heard, correct: p.correct, dom: p.dom === "general" ? null : p.dom }]);
      }
      store.set("inturp.fixes", fixes); buildFixes();
      $("dlgLearn").close(); toast("Saved to your vocabulary", 2500);
    };
    $("btnLearnLater").onclick = () => $("dlgLearn").close();
    $("dlgLearn").showModal();
  }

  // ───────────────── Scroll estable de la transcripción ─────────────────
  // Solo se baja sola si estás al final. Si subiste a leer, se queda quieta aunque lleguen frases nuevas
  // o se corrijan/traduzcan otras (se "ancla" a la fila que estás viendo), y aparece "↓ Live".
  let pinned = true, unseenRows = 0;
  function isAtBottom() { const t = $("transcript"); return t.scrollHeight - t.scrollTop - t.clientHeight < 48; }
  function updateJump() {
    const j = $("jumpLive");
    j.hidden = pinned;
    j.textContent = unseenRows ? `↓ ${unseenRows} new` : "↓ Live";
  }
  function withStableScroll(fn) {
    const t = $("transcript");
    if (pinned) { fn(); t.scrollTop = t.scrollHeight; return; }
    let anchor = null, off = 0;
    for (const r of t.children) { if (r.offsetTop + r.offsetHeight > t.scrollTop) { anchor = r; off = r.offsetTop - t.scrollTop; break; } }
    fn();
    if (anchor && anchor.isConnected) t.scrollTop = anchor.offsetTop - off;
  }

  /** Corrige el idioma de una frase: la mueve de columna, la vuelve a traducir y (si hay audio) Whisper la re-transcribe. */
  function flipRowLang(row, quiet) {
    if (!session || !row._lang) return;
    const lang = row._lang === "es" ? "en" : "es";
    row._lang = lang; lastLang = lang;
    const orig = row.querySelector(".cell.orig"), xl = row.querySelector(".cell.xl");
    withStableScroll(() => {
      row.querySelector(".lang").textContent = lang.toUpperCase();
      orig.setAttribute("lang", lang); xl.setAttribute("lang", lang === "es" ? "en" : "es");
      if (lang === "en") row.insertBefore(orig, xl); else row.insertBefore(xl, orig);
      xl.textContent = "";
    });
    if (quiet) { lastLang = lang; return; }
    fillTranslation(row, row._text, lang);
    if (row._seg && row._parts && row._parts.length === 1 && cfg.precise && aiReady) {
      const seg = row._seg;
      aiJobs.set(seg, { row, part: row._parts[0], lang, terms: new Set(), forced: true });
      row.classList.add("refining");
      window.Native.invoke("retranscribe", { seg, lang }).then((ok) => { if (!ok) { aiJobs.delete(seg); row.classList.remove("refining"); } }).catch(() => row.classList.remove("refining"));
    }
    toast(`Moved to ${lang === "en" ? "English" : "Español"}`);
  }

  // ───────────────── Transcripción a dos columnas: English | Español ─────────────────
  // Traducciones por oración (solo en memoria; se borran con End): cuando una fila crece o el motor preciso
  // corrige una palabra, solo se traduce la oración nueva o cambiada, no toda la fila otra vez.
  const ABBR = /^(dr|mr|mrs|ms|sr|sra|st|no|a\.m|p\.m|u\.s|etc|vs|apt)\.$/i;
  const SHORT_SENT = /^(okay|ok|alright|all right|yes|yeah|no|nope|sure|great|good|perfect|thanks|thank you|hmm+|oh|well|fantastic|awesome|excellent|wonderful|say a+h+)[.!]$/i;   // solo inglés: en español, "Está bien." pegado a la siguiente pregunta ayuda al traductor
  // en español solo las de cortesía ("Buenos días. Mi nombre es…" perdía el saludo)
  const SHORT_ES = /^(buenos días|buenas tardes|buenas noches|gracias|muchas gracias|hasta luego|adiós)[.!]$/i;
  function splitSentences(t, lang) {
    // el reconocimiento a veces no pone el punto antes de "So …" / "And then …" ("…or to lower So see how…"): el
    // traductor juntaba las dos oraciones y perdía una. Se separan solo con esas palabras, en mayúscula, tras una letra.
    t = String(t).replace(/(\p{Ll})\s+(?=(?:So|And then|But then|Okay|Alright|All right)\s)/gu, "$1. ");
    if (lang === "en") t = t.replace(/(\p{Ll})\s+(?=(?:And (?:we|I|then|you)|Could you|Can you|Would you|Do you|May I|Please|Normal|Standard)\s)/gu, "$1. ");
    // lo mismo en español ("y pasó la mano O sea, me rozó", "insistiendo Pero yo le dije"): se perdía una de las dos
    if (lang === "es") t = t.replace(/(\p{Ll})\s+(?=(?:O sea|Pero|Entonces|Y también|Y yo|Y él|Y ella|Al final)[\s,])/gu, "$1. ");
    const out = []; let cur = "";
    const ch = [...t];
    for (let i = 0; i < ch.length; i++) {
      cur += ch[i];
      if (/[.?!]/.test(ch[i]) && ch[i + 1] === " ") {
        const next = ch[i + 2] || "";
        const word = cur.trim().split(/\s+/).pop();
        // oraciones cortas como "Okay." o "Say ah." también van aparte: pegadas a la siguiente, el traductor las omitía
        if (!ABBR.test(word) && (/[A-ZÁÉÍÓÚÑ¿¡]/.test(next)) && (cur.trim().split(/\s+/).length >= (lang === "es" ? 3 : 2) || SHORT_SENT.test(cur.trim()) || (lang === "es" && SHORT_ES.test(cur.trim())) || ch[i] === "?")) { out.push(cur.trim()); cur = ""; }
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function translateSentence(sentence, lang) {
    // comas y punto final no cambian la traducción: si el motor preciso solo agrega puntuación, no se vuelve a traducir
    const k = [lang, leadDomain() || "", cfg.usted !== false ? "u" : "t", sentence.replace(/,/g, "").replace(/\s+/g, " ").replace(/[.!]+$/, "").trim()].join("|");
    if (!trCache.has(k)) {
      const p = translate(sentence, lang).then((t) => { if (!t) trCache.delete(k); return t; }, () => { trCache.delete(k); return null; });
      trCache.set(k, p);
      if (trCache.size > 600) trCache.delete(trCache.keys().next().value);
    }
    return trCache.get(k);
  }
  // Cola de traducción: una oración a la vez y la fila más reciente primero (es la que el intérprete necesita ya);
  // las filas anteriores se terminan cuando el traductor queda libre. Así, si el equipo va lento, las frases no se
  // acumulan delante de la actual. End vacía la cola.
  const trJobs = new Map();   // fila → { text, lang, seq }
  let trBusy = false, trGen = 0;
  const translating = () => trBusy || trJobs.size > 0;
  function fillTranslation(row, text, lang) {
    const cell = row.querySelector(".cell.xl");
    if (!cfg.translate) { cell.textContent = ""; return; }
    cell.classList.add("pending");
    const seq = (row._trSeq = (row._trSeq || 0) + 1);
    setTimeout(() => { if (seq === row._trSeq) cell.classList.remove("pending"); }, 30000);
    trJobs.set(row, { text, lang, seq });
    pumpTranslations();
  }
  const rid = (r) => +r.dataset.rid || 0;
  async function pumpTranslations() {
    if (trBusy) return;
    trBusy = true;
    const gen = trGen;
    try {
      while (gen === trGen) {
        let row = null, job = null;
        for (const [r, j] of trJobs) {
          if (!r.isConnected) { trJobs.delete(r); continue; }
          if (!row || rid(r) > rid(row)) { row = r; job = j; }
        }
        if (!job) break;
        const cell = row.querySelector(".cell.xl");
        const parts = splitSentences(job.text, job.lang);
        // todas las oraciones de la fila se piden a la vez (van juntas al traductor); se muestran en orden
        trCtx = job.text;
        parts.forEach((p) => translateSentence(p, job.lang));
        const outs = [];
        let done = true;
        for (let i = 0; i < parts.length; i++) {
          const t = await translateSentence(parts[i], job.lang);
          if (gen !== trGen) return;
          if (row._trSeq !== job.seq || !row.isConnected) { done = false; break; }   // el texto cambió: se vuelve a tomar
          outs.push(job.lang === "es" ? fixPronouns(t || "", parts[i]) : t || "");
          const shown = outs.filter(Boolean).join(" ");
          if (i < parts.length - 1) {
            if (shown) withStableScroll(() => { cell.textContent = shown + " …"; });
            // llegó una fila más nueva: se atiende primero y esta se termina después (lo ya traducido queda guardado)
            if ([...trJobs.keys()].some((r) => rid(r) > rid(row))) { done = false; break; }
          } else {
            cell.classList.remove("pending");
            withStableScroll(() => { cell.textContent = shown; });
          }
        }
        if (done && trJobs.get(row) === job) trJobs.delete(row);
      }
    } finally {
      if (gen === trGen) trBusy = false;
    }
  }



  /** Procesa una frase final. lang = "es" | "en" (idioma en que se dijo). audio = Float32Array 16 kHz (opcional). */
  /** Arreglos comunes del motor rápido: "three d" → "3D", "two d" → "2D". */
  // Confusiones típicas del motor rápido que se corrigen según el contexto de la llamada
  const INS_CTX = /\b(insurance|policy|claim|accident|car|vehicle|adjuster|coverage|deductible|damage|tow|crash|agent|seguro|poliza|reclamo)\b/i;
  // dígitos dictados uno por uno ("seven, seven, six, zero" / "siete, siete, seis, cero") → "7, 7, 6, 0" (3 o más seguidos)
  const DIG_W = { en: { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 },
    es: { cero: 0, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9 } };
  const DIG_SEQ = {};
  for (const l of ["en", "es"]) { const w = Object.keys(DIG_W[l]).filter((x) => x !== "oh" && x !== "uno").join("|"); DIG_SEQ[l] = new RegExp(`(?<![\\p{L}])(?:${w}|\\d)(?:[\\s,-]+(?:${w}|oh|uno|\\d)(?![\\p{L}])){2,}`, "giu"); }
  const digitWords = (t, l) => t.replace(DIG_SEQ[l], (m) => (m.match(new RegExp(`[\\p{L}]+`, "gu")) || []).length < 2 ? m : m.replace(/[\p{L}]+/gu, (w) => { const d = DIG_W[l][w.toLowerCase()]; return d === undefined ? w : String(d); }));
  /** Datos dictados que el reconocimiento parte (llamada del usuario, 0.3.19), en los dos idiomas:
   *  - teléfono con puntos: "970. 379 98.54" → "970-379-9854"
   *  - correo dictado: "maria rmz5529 arroba gmail punto com" → "mariarmz5529@gmail.com"
   *  - ciudad, estado y ZIP: "Rifle colorado 81-650" → "Rifle, Colorado 81650" */
  const US_STATES = "alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|nuevo méxico|nuevo mexico|new york|nueva york|north carolina|carolina del norte|north dakota|ohio|oklahoma|oregon|pennsylvania|pensilvania|rhode island|south carolina|carolina del sur|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming";
  const STATE_ZIP = new RegExp(`(?<![\\p{L}])([\\p{L}][\\p{L}'.-]*)\\s+(${US_STATES})[,.]?\\s+(\\d{2})[-\\s.]?(\\d{3})(?!\\d)`, "giu");
  const EMAIL_SP = /(?<![\p{L}\d@])((?:[a-z][\p{L}\d._-]*|\d+)(?:\s+(?:[a-z][\p{L}\d._-]*\d[\p{L}\d._-]*|\d+))?)\s+(?:arroba|at)\s+(gmail|yahoo|hotmail|outlook|icloud|aol|live|msn|protonmail)\s*(?:punto|dot|\.)\s*(com|net|org|edu|es|mx)\b/giu;
  const cap1 = (w) => w.split(/\s+/).map((x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()).join(" ");
  function commonFixes(text) {
    return text
      // "Aval og Feador", "Aval, ofiador" = "aval o fiador" (cosigner)
      .replace(/\b(aval),?\s*(?:og?\s*|o\s+)?(?:fiador|feador|ofiador|ofeador|og\s*feador)\b/gi, "$1 o fiador")
      // "Toyota Rackford / Rav for / Rav 4" = RAV4 (llamada del usuario, 0.3.22)
      .replace(/\b(Toyota)\s+(?:Rackford|Rack\s?ford|Rav\s?for|Rav[\s-]?4|Rab\s?for|Rav\s?four|Raff\s?for)\b/gi, (m, t) => cap1(t.toLowerCase()) + " RAV4")
      .replace(/(?<![\d.,$])(\d{3})\.?\s+(\d{3})[\s.-]+(\d{2})[.\s]?(\d{2})(?![\d.,]*\d)/g, "$1-$2-$3$4")
      .replace(EMAIL_SP, (m, user, dom, tld) => user.replace(/\s+/g, "").toLowerCase() + "@" + dom.toLowerCase() + "." + tld.toLowerCase())
      .replace(STATE_ZIP, (m, city, st, a, b) => (/^(en|in|de|of|to|a|the|el|la)$/i.test(city) ? `${city} ${cap1(st)} ${a}${b}` : `${cap1(city)}, ${cap1(st)} ${a}${b}`));
  }
  function contextFixes(text, lang) {
    // mesa de ayuda (0.3.30): "siate siate 4" = siete siete 4; "lo que escúteré fue" = escuché; "Bem" = Bien
    if (lang === "es") text = text.replace(/\bhasta aqu[ií] el regres[oe]\b/gi, "hasta que él regrese").replace(/(?<![\p{L}])siate(?![\p{L}])/giu, (m) => (m[0] === "S" ? "Siete" : "siete")).replace(/(?<![\p{L}])esc[uú]t[eé]r[eé](?![\p{L}])/giu, "escuché")
      .replace(/(^|[.!?]\s*)Bem(?=\s*[,.!]|\s*$)/g, "$1Bien");
    // dígitos dictados pegados con coma ("5 4 8 9,1 9"): el traductor los volvía decimal ("9.1")
    if (lang === "en" || lang === "es") text = text.replace(/(?<=(?<![\d.,])\d[\s,]+)(\d),(\d)(?=(?:[\s,]+\d)(?!\d)|\s*[.]?\s*$)/g, "$1, $2");
    if (lang === "en" || lang === "es") text = commonFixes(digitWords(text, lang));
    // dígitos dictados que el reconocimiento junta con punto ("5.8, 24, 11" → "5, 8, 24, 11"): en español un
    // decimal de un dígito seguido de una lista de números es un dictado
    // fecha dictada en números: "12 del 10, 96" = 12 de octubre de 1996 (día y mes, como se dice en español)
    if (lang === "es") text = text.replace(/(?<![\d.,/])(\d{1,2})\s+del\s+(\d{1,2}),?\s+(?:del?\s+)?(\d{4}|\d{2})(?![\d.,/]*\d)/g, (m, d, mo, y) => {
      if (+d < 1 || +d > 31 || +mo < 1 || +mo > 12) return m;
      const M = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][+mo - 1];
      return `${+d} de ${M} de ${y.length === 2 ? (+y > 30 ? "19" : "20") + y : y}`;
    });
    if (lang === "es") text = text.replace(/(^|[\s,])(\d)\.(\d)(?=,\s*\d)/g, "$1$2, $3")
      // "road" dicho con acento en español se escribe "SOAT", "roud" o "rout" ("SOAT 5864" → "Road 5864")
      .replace(/\b(?:soat|roud|rout|rod|rood)\s+(\d{2,5})\b/gi, "Road $1")
      // "el bra" (brasier) que el reconocimiento escribe "BRAB" / "brah"
      .replace(/\b(el|en el|del|mi|su|al)\s+(?:brab|brah|braa)\b/gi, "$1 bra")
      // "metformina" que el reconocimiento escribe "menformina", "metformin" o "mejor mina" (llamada del usuario, 0.3.18)
      .replace(/\b(?:menformina|metformin|metfomina|metformida)\b/gi, (m) => (m[0] === "M" ? "M" : "m") + "etformina")
      .replace(/\b(tomando|tomo|tomaba|tomé|tome|la|mi|su|de)\s+(?:la\s+)?mejor\s+mina\b/gi, "$1 metformina")
      .replace(/¿\s*A[ií]\s*\?/g, "¿Ah, sí?")
      // 911 (llamada del usuario): "psicofenia / enciclofenia / sincrofénico" = esquizofrenia; "bipolo / baipolo" = bipolar;
      // "bebiendo roma y alicoy" = ron y alcohol; "brevoy / revolve" = revólver; "no dueme" = no duerme; "Evautista" = Bautista
      .replace(/\b(?:psicofenia|sicofenia|psicofrenia|sicofrenia|esquizofenia|esquisofrenia|enciclofenia|sincrofenia|psychophenia|eskizofrenia)\b/gi, "esquizofrenia")
      .replace(/\b(?:sincrof[eé]nic|psicof[eé]nic|sicofr[eé]nic|esquizof[eé]nic|esquisofr[eé]nic)(o|a|os|as)\b/gi, "esquizofrénic$1")
      .replace(/\b(?:bipolo|baipolo|baipolar|bipola)\b/gi, "bipolar")
      .replace(/\b(bebiendo|tomando|toma|bebe|tomaba|bebía|tomó)\s+roma\b/gi, "$1 ron").replace(/\b(?:alicoy|alcol|alcól|alicol)\b/gi, "alcohol")
      .replace(/\b(un|el|su|con)\s+(?:brevoy|brevol|revolve|rebolber|revolber|revólve)\b/gi, "$1 revólver")
      .replace(/\bno\s+dueme\b/gi, "no duerme").replace(/\b(Juan|San)\s+Evautista\b/g, "$1 Bautista")
      // teléfono dictado como "9.17 5.64" = 917 564
      .replace(/(?<![\d.,$])(\d)\.(\d{2})\s+(\d)\.(\d{2})(?![\d.,]*\d)/g, "$1$2 $3$4")
      // "en la ad de américa express" = "en la app de American Express"
      .replace(/\b(la|esta|su|mi)\s+(?:ad|ap|apt|aps)\s+de\b/gi, "$1 app de").replace(/\b[Aa]m[eé]rica[n]?\s+[Ee]xpress\b/g, "American Express")
      // número de serie del carro: "los 8 números del BIN" = VIN
      .replace(/\b(del|el|al|su|mi|tu|número|numero|números|numeros)\s+BIN\b/gi, "$1 VIN")
      // "apartamento" mal escrito ("No aportamento" = "No, apartamento"); "mucha huya" = "mucha bulla" (ruido)
      .replace(/(^|[.!?¿¡]\s*)No\s+(?:aportamento|apartamiento|apartamento)\b/g, "$1No, apartamento").replace(/\b(?:aportamento|apartamiento)\b/gi, "apartamento")
      .replace(/\b(mucha|una|la|tanta|esa)\s+(?:huya|buya|bulla|guya)\b/gi, "$1 bulla")
      // "estómago" mal escrito ("el estombo"), "me doli" = "me dolió"
      .replace(/\b(el|mi|su|del|al)\s+(?:estombo|estomo|estóbago|estomago)\b/gi, (m, a) => a + " estómago").replace(/\b(me|le|te|nos)\s+doli\b/gi, "$1 dolió")
      // llamada de acoso en el trabajo (0.3.29): "Tacovell" = Taco Bell; "tocando mes" = tocándome; "Paso por mi lado
      // rozándome" = pasó (él); "un compañero trabaja." = compañero de trabajo; "no sé, la primera mujer, hay dos más" = no soy la primera
      .replace(/\bTaco\s?(?:vell?|bel|bell)\b/gi, "Taco Bell").replace(/\btocando mes(?![\p{L}])/giu, "tocándome")
      .replace(/\b([Pp])aso por mi lado\b/g, "$1asó por mi lado")
      .replace(/\b(un|mi|el|ese|este|una|la|esa|esta) (compañer[oa]) trabaja(?=\s*(?:[.,;]|$))/gi, "$1 $2 de trabajo")
      .replace(/\bno sé,? la primera (mujer|persona)(?=,? hay (?:otras? )?[\p{L}\d]+ (?:mujer|persona)(?:es|s)? más)/giu, "no soy la primera $1")
      // "me rosó" = rozó; "dry through" = drive-thru; "la mana, ¿Yerme?" = la manager; "estimar en lo caliente" = estar en;
      // "me estaba dando respeto a Miguel" = me estaba faltando el respeto Miguel (al revés de lo que se dijo)
      .replace(/\b([Mm]e|[Tt]e|[Ll]e) ros[oó](?![\p{L}])/gu, "$1 rozó").replace(/\bdr(?:y|ive)[\s-]+(?:through|thru|true)\b/gi, "drive-thru")
      .replace(/\bla mana,?\s*¿?\s*yer(?:me)?\s*\?/gi, "la manager.").replace(/\bestimar en lo (caliente|fr[ií]o)\b/gi, "estar en lo $1")
      .replace(/\bme (estaba|está|anda|andaba) dando respeto(?: a)?(?=\s+\p{Lu})/gu, "me $1 faltando el respeto").replace(/\bno sé si me entiendo\b/gi, "no sé si usted me entiende")
      // "A ver, Antonio" que el reconocimiento escribe "Para ver, Antonio" (al inicio, con coma)
      .replace(/(^|[.!?¿¡]\s*)Para ver,/g, "$1A ver,");
    if (lang !== "en") return text;
    // "Thank you Okay." sin pausa: el traductor lo convertía en otra cosa ("Gracias por su evaluación")
    text = text.replace(/\b(Thank you|Thanks)\s+(Okay|OK|Ok|Bye|Yes|Yeah|All right|Alright)\b/g, "$1. $2");
    // mesa de ayuda (0.3.30): "the server's desk" = service desk; "going to the service desk" = calling;
    // "when we rehired, month and year" = when were you hired; "the Thank you." = Thank you
    text = text.replace(/\bserver(?:'?s|s')? desk\b/gi, "service desk").replace(/\b([Tt]hank you for) going to (the (?:service|help) desk)\b/g, "$1 calling $2")
      .replace(/\bwhen we (?:re-?)?hired(?=,?\s+(?:the\s+)?(?:month|day|date|year)\b)/gi, "when were you hired").replace(/\b(when were you hired,?\s+(?:the\s+)?(?:month|day|date|year)(?: and (?:the )?(?:month|day|year))?)\.?\s*$/i, "$1?").replace(/^\s*(?:the|a)\s+(?=thank you[.!]?\s*$)/i, "");
    // banco (0.3.31): "maybe my third or recorded" = may be monitored or recorded; "Can I read it back to me the code" = Can you
    // read back to me; "You're fully mean" = your full name
    text = text.replace(/\bmaybe my third or recorded\b/gi, "may be monitored or recorded").replace(/(call),? (?=may be monitored)/gi, "$1 ")
      .replace(/\b([Cc])an I read (?:it )?back to me\b/g, "$1an you read back to me")
      .replace(/\b(provide|give|state|confirm)( me)?( the)?( information)?[.,]?\s+(?:You're|your) full(?:y)? mean\b/gi, "$1$2$3$4, your full name").replace(/\b(?:You're|your) full(?:y)? mean\b/gi, "your full name");
    // control de tránsito (0.3.30): "wait in his death" / "held the weight and it's vehicle" = wait in his vehicle
    text = text.replace(/\bwait in (his|her|the|your) (?:death|deaf|debt)\b/gi, "wait in $1 vehicle")
      .replace(/\b(?:I )?just (?:held|hell|tell|told) the weight (?:and|in|on) (?:it's|its|his|her) (vehicle|car)\b/gi, (m, v) => (session && session.gender && session.gender.f > session.gender.m ? "just tell her to wait in her " : "just tell him to wait in his ") + v);
    const ins = INS_CTX.test(text) || (session && leadDomain() === "seguros");
    if (ins) {
      text = text.replace(/\b(file|filed|filing|open|opened|submit|submitted|my|the|a|your|new|this|that|same|insurance)\s+games?\b/gi, (m, w) => `${w} claim`)
                 .replace(/\bgames?\s+(number|status|adjuster|department|form|representative|process)\b/gi, (m, w) => `claim ${w}`);
    }
    // "mortgage loan" se oye como "mortgage alone" / "more gage loan" (nadie dice "mortgage alone" en una llamada)
    text = text.replace(/\b(?:mortgage|more\s?gage|mort\s?gage)\s+(?:alone|a\s+loan|lone|loans?)\b/gi, (m) => (m[0] === "M" ? "M" : "m") + (/loans$/i.test(m) ? "ortgage loans" : "ortgage loan"))
               .replace(/\bmore\s?gage\b/gi, "mortgage");
    // términos médicos que el reconocimiento parte o confunde ("electrons A hologram" → "electroencephalogram")
    text = text.replace(/\belectr(?:ons?|o|ic)\s*(?:-|\s)?\s*(?:(?:a|an|and|in|the)\s+)?(?:holograms?|hologram|cephalograms?|encephalograms?|kephalograms?)\b/gi, (m) => (m[0] === "E" ? "E" : "e") + "lectroencephalogram" + (/s$/i.test(m) ? "s" : ""));
    const med = /\b(doctor|patient|medication|seizure|blood|test|results?|mri|scan|clinic|hospital|nurse|exam)\b/i.test(text) || (session && leadDomain() === "medico");
    // "labs" se oye como "laughs": "all of your laughs are fine", "your laughs came back"
    if (med) text = text.replace(/\b(your|the|my|his|her|their|all|these|those|blood|recent)(\s+(?:of\s+)?(?:your\s+|the\s+)?)laughs\b/gi, "$1$2labs")
      .replace(/\blaughs\s+(are|were|came back|look|show|showed|results)\b/gi, "labs $1");
    // vacunas y pruebas que el reconocimiento escribe mal (prueba del usuario, 0.3.5): "BTAP" → "DTaP", "rapid strap test" → "strep"
    const vax = med || /\b(vaccines?|shots?|immuniz\w*|vaccinat\w*|IPV|MMR|polio|chickenpox|varicella|tetanus)\b/i.test(text);
    if (vax) text = text.replace(/\b[BDT]\.?\s?T\.?\s?A\.?\s?P\b|\bD\.?\s?TAP\b/gi, "DTaP").replace(/\bT\.?\s?DAP\b/gi, "Tdap")
      .replace(/\bM\.\s?M\.\s?R\.?(?=\W|$)/g, "MMR").replace(/\bI\.\s?P\.\s?V\.?(?=\W|$)/g, "IPV");
    if (med || /\b(throat|tonsils?|swab|fever)\b/i.test(text)) text = text.replace(/\b(rapid\s+)?(strap|strapped|strip)(\s+(?:test|throat|culture|infection|bacteria))\b/gi, (m, r, w, rest) => (r || "") + (w[0] === "S" ? "Strep" : "strep") + rest);
    // intake médico (llamada del usuario, 0.3.18): "bio signs" / "your Bible" → "vital signs" / "vitals"; "a tampon of urine" →
    // "a sample of urine"; "check your bloodstream" → "blood sugar"; "quite hay" → "quite high"; "I just needed a sign here"
    if (med) text = text.replace(/\b(?:bio|vile|vial|vitle)\s+signs\b/gi, "vital signs")
      .replace(/\b(check|checking|take|taking|get|getting|do|doing)\s+(your|his|her|the)\s+(?:Bibles?|vital|vitas|vidals?)\b(?!\s+signs)/gi, "$1 $2 vitals")
      .replace(/\b(check|checking|test|testing)\s+(your|his|her|the)\s+bloodstream\b/gi, "$1 $2 blood sugar")
      .replace(/\b(quite|very|too|a little|a bit|really|kind of|pretty|so)\s+hay\b/gi, "$1 high");
    text = text.replace(/\b(?:tampons?|tampa)\s+of\s+(?:a\s+)?(your\s+)?urine\b/gi, (m, y) => "sample of " + (y || "") + "urine")
      .replace(/\burine\s+tampons?\b/gi, "urine sample")
      .replace(/\bI (?:just )?need(?:ed)? a sign (here|right here|there|at the bottom)\b/gi, (m) => m.replace(/need(?:ed)? a sign/i, "need you to sign"));
    // "He's just going to the bathroom interpreter." → "…bathroom, interpreter." (le hablan al intérprete al final de la frase)
    text = text.replace(/\b([a-z][\w']*)\s+(interpreter)(\s*[.?!]|\s*$)/g, (m, w, i, end) => (/^(the|a|an|your|my|our|medical|spanish|phone|video|language|certified|court|sign)$/i.test(w) ? m : `${w}, ${i}${end}`));
    // "What country were you born again?" → "…born in, again?"
    text = text.replace(/\b(were you|was he|was she) born again\?/gi, "$1 born in, again?");
    // "lid" (tapa) se oye como "list": solo donde "list" no tiene sentido ("close the list", "the list of the bottle")
    text = text.replace(/\b(eye)\s?lists?\b/gi, (m, e) => e + "lid" + (/s$/i.test(m) ? "s" : ""))
      .replace(/\b(put|close|open|twist|screw|take off|took off|remove|removed|tighten|loosen|pop|lift|snap|press down on|push down on|keep|kept)(\s+(?:the|a|its|this|that|your|his|her)\s+)list\b(?!\s+of\s+(?:all|your|the\s+(?:medications|names|items|things|documents)|medications|names|documents|items|questions|people))/gi, "$1$2lid")
      .replace(/\b(the|a|its|this|that)\s+list(\s+(?:of|on|off|from)\s+(?:the|a|this|that|your|my|his|her)\s+(?:bottle|container|jar|cup|box|can|pot|pan|toilet|trash can|cooler|pill bottle))\b/gi, "$1 lid$2")
      .replace(/\b(child[-\s]?proof|childproof|safety|plastic|metal|bottle|jar|pot|toilet)\s+list\b/gi, "$1 lid")
      .replace(/\blist\s+(is|was)\s+(loose|open|stuck|broken|off|on tight|tight)\b/gi, "lid $1 $2");
    // advertencia de derechos (Miranda) que el reconocimiento escribe mal (llamada del usuario, 0.3.14)
    text = text.replace(/\b(?:Do|Did)\s+you have the right to remain silent\s*\?/gi, "You have the right to remain silent.")
      .replace(/(\bused against you in a court of law)\s*\?/gi, "$1.")
      .replace(/\b(?:D\s+)?you'?re right,? (?:at )?this time,? (?:I|to) talk to a lawyer\b/gi, "You have the right at this time to talk to a lawyer")
      .replace(/\bwith you or while you are being questioned\b/gi, "with you while you are being questioned")
      .replace(/(\bquestioned\.)\s*You cannot afford to hire (?:a )?lawyer\b/gi, "$1 If you cannot afford to hire a lawyer")
      .replace(/\bprimeiro\s+(?:numero|nome|nombre)\b/gi, "first name");
    // 911 (llamada del usuario, 0.3.19): "callback nine 9-2-1" = "callback number 9-2-1"; "house, department, or business"
    // = "apartment"; "hungover, would you…" = "Hang on, would you…"
    // "Do you need police, fire, or medical?" que el reconocimiento escribe "police via medical"; "operating number" = "operator number"
    text = text.replace(/\bpolice,?\s+(?:via|fire|five|fly),?\s+(?:or\s+)?medical\b/gi, "police, fire, or medical").replace(/\b(my|the|his|her)\s+operating\s+number\b/gi, "$1 operator number");
    // "a house apartment or business" (sin coma: el traductor perdía "casa"); "same page disturbance" = "noise disturbance";
    // "The music is still going right." = "…still going, right?"
    text = text.replace(/\b(house|home)\s+(apartment|condo)\s+or\s+(business)\b/gi, "$1, $2, or $3")
      .replace(/\b(?:page|pays|peace|niece)\s+disturbance\b/gi, "noise disturbance")
      .replace(/\b(still going|still playing|still happening|still there|still on)\s+right\s*\.?\s*$/i, "$1, right?");
    text = text.replace(/\b(call\s?back|phone|telephone|contact|cell)\s+nine\b(?=[\s,.:-]*\d)/gi, "$1 number")
      .replace(/\b(house|home),?\s+(a\s+)?department\b(?=,?\s+(?:or\s+)?(?:a\s+)?(?:business|condo|townhouse|trailer|mobile home))/gi, "$1, $2apartment")
      .replace(/(^|[.!?]\s+)(?:hungover|hang over|hangover),/gi, "$1Hang on,");
    // práctica de terminología (sesión del usuario): "Co-siigner" = co-signer; "the ILEP" = LEP; "had held blinkers on" =
    // "had their blinkers on"; "birthmarks… Art harmless" = "are harmless"; "today's goals are noticed crazy as" = "calls are not as crazy as"
    text = text.replace(/\bco-?si+gn(er|ers)\b/gi, (m, e) => (m[0] === "C" ? "C" : "c") + "o-sign" + e).replace(/\bILEP\b/g, "LEP")
      .replace(/\bhad\s+held\s+(?:his\s+|her\s+|their\s+|the\s+)?blinkers?\s+on\b/gi, "had their blinker on")
      .replace(/(^|[.!?]\s+)Art\s+(harmless|safe|normal|common|benign)\b/g, "$1Are $2")
      .replace(/\b(today's|todays)\s+(?:goals|calls)\s+are\s+(?:noticed|not\s+as|noticed\s+as)\s+crazy\s+as\b/gi, "$1 calls are not as crazy as");
    // llamada del 911 (0.3.22): "Statement disclosure on this call" = "State your disclosure…"; "I know that'll be all" (respuesta) =
    // "No, that'll be all"; "this car has been sent out for dispatch" = "this call…"; "Do 26." (número de departamento) = "226"
    text = text.replace(/(^|[.!?]\s+)Statement (?:of )?(?:your )?disclosure\b/g, "$1State your disclosure")
      .replace(/^(\s*)I know,? (that'?ll|that will|that's|that is|it'?ll|it will) be (all|it)\b/i, (m, sp, v) => `${sp}No, ${v.toLowerCase()} be all`)
      .replace(/\b(this|the|your)\s+car\s+(has been|was|is being|is|will be|'s been)\s+(sent out|sent|forwarded|transferred|put out)\s+(for|to)\s+dispatch\b/gi, (m, d, v, s2, p2) => `${d} call ${v} ${s2} ${p2} dispatch`)
      .replace(/^\s*Do (\d{2})([.?]?)\s*$/, "2$1$2")
      // "he'll be okay to save the night" = "stay the night"; "transported to It's the first district" = "to the first district"
      .replace(/\b(okay|ok|fine|able|going) to save the night\b/gi, "$1 to stay the night").replace(/\bto It's the (first|second|third|\w+ district)\b/g, "to the $1")
      // "apartment one" → "apartment 1": el traductor se comía el número ("¿Era ese apartamento?")
      .replace(/\b(apartment|apt\.?|unit|room|suite|building|lot|space|trailer)\s+(one|two|three|four|five|six|seven|eight|nine|ten)\b/gi, (m, w, n) => `${w} ${["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].indexOf(n.toLowerCase()) + 1}`)
      // "Intervary / Interpeter / Inner preter" = Interpreter (cuando el operador le habla al intérprete)
      .replace(/\b(?:Intervary|Interpeter|Interpritter|Inner\s?preter|Interpreting)(?=,)/g, "Interpreter");
    // "Mountlake Terrace" (ciudad) que el reconocimiento escribe "mountain lake parrots / terrace"; "Mary's towing" = nombre
    // de la grúa (Mary's Towing), no "remolque de María"
    text = text.replace(/\b[Mm]ount(?:ain)?\s?lake\s+(?:parrots|parrot|terrace|terrors|tears|terris|terrence)\b/g, "Mountlake Terrace")
      .replace(/\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)?'s)\s+towing\b/g, "$1 Towing");
    // aviso de grabación: "recorded. Monitoring and lies for compliance" = "recorded, monitored and analyzed for compliance";
    // "this is show under pending" = "this is showing as pending"
    text = text.replace(/\b(recorded)\.?\s+[Mm]onitor(?:ing|ed)\s+and\s+(?:lies|lice|lies?d|analy[sz]ed|analy[sz]ing)\b/g, "$1, monitored and analyzed")
      .replace(/\b[Mm]onitoring and lies\b/g, "monitored and analyzed")
      .replace(/\b(is|it's|it is) (?:show|shown|showing) (?:under|as|in) pending\b/gi, "$1 showing as pending");
    // tono de la contestadora: "Bee!" = "Beep!" (salía "¡Abejorro!")
    text = text.replace(/^\s*Bee([.!]*)\s*$/, "Beep$1");
    // "put you on a brief hold post" = "…brief hold, please"
    text = text.replace(/\b(on (?:a )?(?:quick |brief |short )?hold)\s+post\b/gi, "$1, please");
    // "I'm going to play some on a quick hold" = "place you on a quick hold"
    text = text.replace(/\b(play|plays|plate|place)\s+(?:some|someone|you|them|him|her)\s+on\s+(a\s+)?(quick|brief|short)?\s*hold\b/gi, (m, v, a, q) => `place you on ${a || "a "}${q ? q + " " : ""}hold`);
    // deletreo: "M. for Mike" → "M for Mike"; "Arfer Romeo" = "R for Romeo" (llamada del usuario, 0.3.19)
    text = text.replace(/\b([A-Z])\.\s+(as in|for|like)\s+(?=[A-Z])/g, "$1 $2 ").replace(/\b(?:Arfer|Arefor|Are for|Our for)\s+(?=Romeo|Robert|Roger)/gi, "R for ")
      // "I do have that here just bear with me" → "…here. Just bear with me"
      .replace(/\b(here|that|it)\s+just bear with me\b/gi, "$1. Just bear with me")
      // "Can I give a two-spot number one more time?" = "Can I get a good phone number…"
      .replace(/\b(?:a\s+)?two[-\s]spot\s+number\b/gi, "a good phone number").replace(/\bCan I give (a good (?:phone|callback|contact) number)\b/gi, "Can I get $1")
      // "the 21 White Dodge Charger" = modelo 2021, color en minúscula (el traductor lo tomaba por nombre)
      .replace(/\b(the|a|an|his|her|my|your)\s+'?(\d{2})\s+(?:(White|Black|Silver|Gray|Grey|Red|Blue|Green|Gold|Brown|Beige|Maroon|Orange|Yellow|Purple)\s+)?(?=(?:Dodge|Ford|Toyota|Honda|Chevy|Chevrolet|Nissan|Hyundai|Kia|Jeep|GMC|Ram|Tesla|BMW|Mercedes|Audi|Volkswagen|VW|Subaru|Mazda|Lexus|Acura|Infiniti|Buick|Cadillac|Chrysler|Lincoln|Mitsubishi|Volvo)\b)/g,
        (m, d, yy, col) => `${d} ${+yy <= 30 ? "20" : "19"}${yy} ${col ? col.toLowerCase() + " " : ""}`);
    text = text.replace(/\bno emergency needed\b/gi, "no emergency")
      // "Franklin Dry" → "Franklin Drive" (calle); "her partners told me" → "her partner told me"
      .replace(/\b([A-Z][a-z]+),?\s+Dry\b/g, "$1 Drive").replace(/\b(her|his|my|your) partners (told|said)\b/gi, "$1 partner $2");
    text = text.replace(/\bthrow away (any|your|the) pets\b/gi, "put away $1 pets").replace(/\b(?:nywar|niwar|niwark|nuark|newar)\b/gi, "Newark").replace(/\bnymph\s+(nodes?|glands?)\b/gi, "lymph $1");
    // "back pain" que el reconocimiento escribe "backmeme" / "back meme" (prueba del usuario, 0.3.7)
    text = text.replace(/\bback\s?(?:meme|mean|pane)s?\b/gi, (m) => (m[0] === "B" ? "B" : "b") + "ack pain");
    text = text.replace(/\b(table|tea)\s+spoons?\b/gi, (m) => m.replace(/\s+/, ""));
    // "Say, ah." → "Say ah." (así se reconoce la frase hecha al traducir: "Diga «ah»")
    text = text.replace(/\b(say),?\s+(a+h+)\b/gi, "$1 $2");
    return text.replace(/\baccessors?\b/gi, (m) => (m.endsWith("s") ? "assessors" : "assessor"));
  }
  /** Horas escritas con punto ("3.15 in the afternoon", "a las 9.30") → "3:15", "9:30". Solo con una pista de hora
   *  al lado, para no tocar montos ni decimales ("3.15 dollars", "100.3 degrees"). */
  const HORA_EN = /\b((?:at|by|around|until|from|before|after)\s+)?([1-9]|1[0-2])\.([0-5]\d)(?=\s*(?:a\.?\s?m\.?|p\.?\s?m\.?|in the (?:morning|afternoon|evening)|at night|o'?clock)\b)/gi;
  const HORA_AT = /\b(at|by|around|until)\s+([1-9]|1[0-2])\.([0-5]\d)\b(?!\s*(?:%|percent|dollars?|degrees?|mg|miles?|pounds?))/gi;
  const HORA_ES = /\b(a las|a la|desde las|hasta las|antes de las|después de las|despues de las)\s+([1-9]|1[0-2])\.([0-5]\d)\b/gi;
  const fixHours = (t) => t.replace(HORA_EN, (m, pre, h, mi) => (pre || "") + h + ":" + mi).replace(HORA_AT, (m, pre, h, mi) => `${pre} ${h}:${mi}`).replace(HORA_ES, (m, pre, h, mi) => `${pre} ${h}:${mi}`);
  /** Pregunta en español sin "¿" de apertura ("Siente dolor en el abdomen?"): se agrega al inicio de esa oración. */
  const esPregunta = (t) => t.replace(/(^|[.!]\s+)([^¿.!?]+\?)/g, (m, pre, q) => pre + "¿" + q);
  /** "2ND." / "1ST" / "3RD" → "2nd", "1st", "3rd"; "ST"/"AVE" de una dirección → "St", "Ave". */
  const fixOrdinals = (t) => t.replace(/\b(\d+)(ST|ND|RD|TH)\b/g, (m, d, s) => d + s.toLowerCase())
    .replace(/\b(\d+(?:st|nd|rd|th))\.(?=\s+(?:ST|St|AVE|Ave|RD|Rd|DR|Dr|BLVD|Blvd|Street|Avenue)\b)/g, "$1")
    .replace(/(^|\d(?:st|nd|rd|th)?\s+)(ST|AVE|RD|DR|BLVD|LN|CT)\b\.?/g, (m, pre, w) => pre + w.charAt(0) + w.slice(1).toLowerCase());
  function tidy(text, lang) {
    text = capNames(fixOrdinals(fixHours(contextFixes(applyFixes(text), lang))));
    if (lang === "en") text = text.replace(/\b(two|three|four)[\s-]+d\b/gi, (m, w) => ({ two: "2", three: "3", four: "4" })[w.toLowerCase()] + "D");
    else text = esPregunta(text.replace(/\b(?:nywar|niwar|niwark|nuark|newar)\b/gi, "Newark")
      // "el VIN del carro" se oye como "el bien del cargo" (número de serie del vehículo, en llamadas de seguros)
      .replace(/\b(el|un|del|su|mi|ese|este)\s+(?:bien|vin|bin)\s+(del|de su|de mi)\s+(carro|cargo|coche|auto|vehículo|vehiculo|camioneta|troca)\b/gi, (m, a, de, c) => `${a} VIN ${de} ${/^cargo$/i.test(c) ? "carro" : c}`)
      .replace(/\bn[uú]mero\s+(?:de\s+)?(?:bien|bin)\b/gi, "número VIN")
      .replace(/\b(la|de la|contra la|vacuna anual de la|vacuna de la)\s+dipe\b/gi, "$1 gripe")
      .replace(/\bescalo\s+fr[ií]os\b/gi, (m) => (m[0] === "E" ? "E" : "e") + "scalofríos")).replace(/\b(dos|tres)[\s-]+de\b(?=\s*(?:$|[.,]|impres|anima|modelo|película|pelicula))/gi, (m, w) => (w.toLowerCase() === "dos" ? "2D" : "3D"));
    return text;
  }
  const TO_INTERP = /\b(interpreter|interprete|tell (her|him|them|the patient)|ask (her|him|them|the patient)|digale|preguntele|dile|preguntale)\b/;
  const MERGE_MS = 2600;
  const CONT_MS = 9000;
  const ADDR_START = /^(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|ct|court|way|pl|place|apt|apartment|unit|suite|ste|floor|calle|avenida|apartamento|depto|departamento|interior|colonia|numero de apartamento|apartment number)\b/;
  const ADDR_PREV = /\b(address|direccion|domicilio|street|st|ave|avenue|road|rd|drive|apartment|apt|unit|suite|calle|avenida|apartamento|vivo en|vive en|lives? (at|in|on))\b/;   // una oración que quedó abierta se une con su continuación hasta 9 s después   // pedazos de una misma oración separados por pausas cortas se juntan en una fila
  function handleFinal(text, lang, audio, conf, opts) {
    opts = opts || {};
    text = cutNumLoops(tidy(text.trim(), lang || langOf()));
    if (!text || !session) return;
    if (!opts.replace && !/[\p{L}\p{N}]/u.test(text)) return;   // una fila que solo tiene un punto (".") no dice nada
    lang = lang || langOf();
    // en Auto, una frase marcada inglés que es claramente español ("Yo soy driver. Yo soy driver.", "No duerme nada")
    // va a la columna ES desde el principio (antes quedaba en EN y se "traducía" al español)
    if (opts.auto && lang === "en" && clearlySpanish(text)) { lang = "es"; text = tidy(text, "es"); }
    else if (opts.auto && lang === "es" && clearlyEnglish(text)) lang = "en";
    // un pedazo que solo son cifras ("28,") no tiene idioma: sigue en la columna del número que se está dictando
    const soloNum = (t) => /\d/.test(t) && !/\p{L}/u.test(t);
    const prevR = $("transcript").lastElementChild;
    if (opts.auto && soloNum(text) && prevR && prevR._lang && prevR._lang !== lang && /\d[\s.,-]*$/.test(prevR._text || "") && Date.now() - (prevR._t || 0) < 20000) lang = prevR._lang;
    // audio poco claro (el motor rápido no está seguro): se muestra atenuado y Whisper lo revisa primero
    const nWords = text.split(/\s+/).length;
    if (conf !== undefined && conf !== null && conf < UNCLEAR_CONF && !opts.replace && !numericMostly(text)) {
      if (nWords < 2 && conf < 0.3) return;   // ruido
      return addUnclearRow(text, lang, opts.seg, conf);
    }
    const a = analyze(text);
    a.lang = lang;
    session.count++;
    for (const d of DOMS) session.acc[d] = session.acc[d] * 0.8 + a.score[d];
    const now = Date.now();
    for (const e of a.terms) {
      const v = session.termsSeen.get(e) || { n: 0, t: 0 };
      if (!session.liveTerms.has(e)) v.n++;   // ya contado mientras se hablaba
      v.t = now; session.termsSeen.set(e, v);
    }
    session.liveTerms.clear();

    const tr = $("transcript");
    if (!tr.querySelector(".trow")) tr.innerHTML = "";
    const last = tr.lastElementChild;
    // no se junta si lo anterior era una pregunta o si esto empieza como respuesta (otro turno de la conversación)
    const prevPart = last && last._parts && last._parts[last._parts.length - 1];
    const newTurn = /^(yes|yeah|yep|no|nope|okay|ok|sure|right|correct|exactly|hello|hi|thank|thanks|si|sí|claro|correcto|exacto|bueno|hola|gracias|perfecto|de acuerdo)\b/i.test(text) || a.question;
    // el núcleo marca con el mismo "group" la frase que continúa la anterior tras una pausa corta
    const sameGroup = !!last && (opts.group != null ? last._group === opts.group : now - last._t < MERGE_MS && !/[.?!…]\s*$/.test(last._text || ""));
    // la oración quedó abierta (termina en coma, "and", "the"…) o lo nuevo empieza en minúscula: es su continuación
    // aunque la pausa haya sido larga ("…the DTaP, IPV," + "MMR and chickenpox vaccines.")
    const openEnd = !!last && /(,|;|:|\b(and|or|but|the|a|an|of|to|with|for|your|his|her|y|o|pero|de|del|el|la|los|las|que|con|para|su|sus|mi|(?:he|she|it|that|there)'s|(?:they|we|you)'re|I'm))\s*$/i.test((last._text || "").trim());
    const lowerStart = /^[a-záéíóúñ]/.test(text) && lang === "en";
    // (después de una pregunta, lo que sigue en minúscula es otro turno: "…sore throat?" + "six" no se une)
    // número dictado en pedazos con pausas largas ("…the policy number is 1-9-" + "666" + "seven, two"): misma fila
    // mientras lo nuevo sea casi solo números y lo anterior termine en número o guion (hasta 20 s)
    const numCont = !!last && last._lang === lang && !(prevPart && prevPart.question) && numericMostly(text) && /(\d|-|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve))[.,]?\s*$/i.test((last._text || "").trim()) && now - last._t < 20000;
    // dirección dicha en pedazos ("…the address is 175, 2nd." + "St apartment number 2", "Newark New Jersey" + "07107")
    const lastT = strip((last && last._text) || "").trim();
    const addrCont = !!last && last._lang === lang && !(prevPart && prevPart.question) && now - last._t < 20000
      && (ADDR_START.test(strip(text).trim()) || /^\d{5}(-\d{4})?[.]?$/.test(text.trim()) || (window.KeyInfo && KeyInfo.STATE_RE && new RegExp("^" + KeyInfo.STATE_RE.source).test(strip(text).trim())))
      && (ADDR_PREV.test(lastT) || /\d(st|nd|rd|th)?[.,]?$/.test(lastT) || (window.KeyInfo && KeyInfo.STATE_RE && new RegExp(KeyInfo.STATE_RE.source + "[.,]?$").test(lastT)));
    const contin = !!last && (openEnd || (lowerStart && !(prevPart && prevPart.question)) || numCont || addrCont) && now - last._t < Math.max(CONT_MS, numCont || addrCont ? 20000 : 0);
    const merge = !opts.replace && last && last._parts && !last.classList.contains("unclear") && last._lang === lang
      && (sameGroup || contin) && last._parts.length < 8 && !(prevPart && prevPart.question && !contin) && (!newTurn || contin);
    // el punto se quita solo si lo que sigue continúa la oración (un número dictado en partes o minúscula);
    // si empieza otra oración ("… 457-892-1. The adjuster said…"), se conserva y la traducción no las junta
    const fwN = strip((text.match(/^[\p{L}\p{N}]+/u) || [""])[0]);
    const continues = /^[\p{N}]/u.test(text) || /^[a-záéíóúñ]/.test(text) || (fwN && window.KeyInfo && KeyInfo.numberGroups(fwN).length > 0);
    if (merge && prevPart && /[^.]\.$/.test(prevPart.text) && (continues || addrCont)) {
      // "The case number is 2024." + "3371." → una sola oración
      prevPart.text = prevPart.text.slice(0, -1); prevPart.html = analyze(prevPart.text).html;
      const fw = text.match(/^([A-ZÁÉÍÓÚÑ][a-záéíóúñ']+)\b/);
      if (fw && (EN_W.has(strip(fw[1])) || ES_W.has(strip(fw[1]))) && fw[1] !== "I") text = fw[1].toLowerCase() + text.slice(fw[1].length);
    }
    const rowId = merge ? +last.dataset.rid : ++session.rowSeq;
    const ctxExpect = session.expect;
    const part = { id: ++session.partSeq, text, vwords: opts.words || null, terms: new Set(a.terms), ctx: ctxExpect, question: a.question };
    const kr = extractKeys(a, rowId, ctxExpect);
    part.html = a.html;
    session.expect = kr.expect || null;
    storeKeys((kr.items || []).map((k) => ({ ...k, part: part.id })), rowId);

    let row;
    const tags = [...a.doms, ...(a.question ? ["duda"] : []), ...(TO_INTERP.test(a.n) ? ["interp"] : [])];
    if (merge) {
      row = last;
      // número o dirección en pedazos: Key info lee la fila completa ("1-9- 666 seven two…", "175, 2nd St apartment 2")
      if (numCont || addrCont) {
        const full = cutNumLoops(row._parts.map((p) => p.text).concat(text).join(" "));
        const kr2 = extractKeys(analyze(full), rowId, row._parts[0].ctx);
        if (kr2.items && kr2.items.length) {
          dropPartKeys(new Set(row._parts.map((p) => p.id).concat(part.id)));
          storeKeys(kr2.items.map((k) => ({ ...k, part: part.id })), rowId);
        }
      }
      withStableScroll(() => {
        row._parts.push(part);
        tags.forEach((t) => row._tags.add(t));
        renderRow(row);
      });
    } else {
      row = document.createElement("div");
      row.dataset.rid = rowId;
      row._lang = lang; row._parts = [part]; row._tags = new Set(tags); row._time = fmtTime(elapsed()); row._group = opts.group;
      row.className = "trow " + (a.doms[0] || "");
      row.innerHTML = `<div class="meta"></div><div class="cell orig" lang="${lang}"></div><div class="cell xl" lang="${lang === "es" ? "en" : "es"}"></div>`;
      if (lang !== "en") row.insertBefore(row.querySelector(".cell.xl"), row.querySelector(".cell.orig"));
      renderRow(row);
      withStableScroll(() => {
        if (opts.replace && opts.replace.isConnected) opts.replace.replaceWith(row);
        else tr.appendChild(row);
        while (tr.children.length > 400) tr.firstChild.remove();
      });
      if (!pinned && !opts.replace) { unseenRows++; updateJump(); }
    }
    row._t = now;
    if (opts.seg) row._segs = (row._segs || []).concat(opts.seg);
    if (opts.refined) { const o = row.querySelector(".cell.orig"); o.classList.add("refined", "flash"); setTimeout(() => o.classList.remove("flash"), 900); }
    clearInterim();
    fillTranslation(row, row._text, lang);   // se traduce la oración completa (no pedazos)

    // el núcleo ya está corrigiendo esta frase con el modelo preciso: se marca y se espera el resultado
    if (opts.seg && cfg.precise) {
      aiJobs.set(opts.seg, { row, part, lang, terms: part.terms });
      row.classList.add("refining");
      row._seg = row._parts.length === 1 ? opts.seg : null;
      if (opts.auto && row._parts.length === 1) row.classList.add("langcheck");
    }
    if (a.doms.length) sendHints();

    if (WORK_RE.test(text)) session.work = true;
    if (IT_RE.test(text)) session.it = true;
    if (TRAF_RE.test(text)) session.traf = true;
    session.recent.push(a); if (session.recent.length > 3) session.recent.shift();
    countGender(text, lang);
    updatePriority(a, kr.items || []);   // Routine / Important / Urgent
    renderSuggestions(contextSuggestions(a));
    renderMeter(); renderTerms(); renderKeys(); renderStrip();
  }
  // ── Pronombres de la persona de quien se habla ──
  // En español se omite el sujeto ("Tiene náuseas", "¿le va a dar medicina?") y el traductor adivina "she/her".
  // Si en la llamada se habla claramente de un hombre o niño ("his tonsils", "su hijo"), se usa he/him/his, y al revés.
  // Solo se cuentan las frases originales (no las traducciones); el conteo vive en memoria y se borra con End.
  const G_EN = { m: /\b(he|him|his|himself|he's|son|boy|husband|father|brother|grandfather|grandson)\b/g, f: /\b(she|her|hers|herself|she's|daughter|girl|wife|mother|sister|grandmother|granddaughter)\b/g };
  const G_ES = { m: /\b(el|mi|su|al|del) (hijo|nino|esposo|papa|padre|hermano|abuelo|nieto|bebe)\b|\bel\b(?= (tiene|esta|estuvo|tuvo|no|ya|fue|se))|\bel nino\b/g, f: /\b(la|mi|su) (hija|nina|esposa|mama|madre|hermana|abuela|nieta|bebita)\b|\bella\b/g };
  const SRC_F = /\b(ella|ellas|hija|nina|esposa|mama|madre|senora|abuela|hermana|tia|nieta|novia|doctora|enfermera|la paciente)\b/;
  const SRC_M = /\bel\b(?= (tiene|esta|estuvo|tuvo|no|ya|fue|se|dice|dijo))|\b(ellos|hijo|nino|esposo|papa|padre|senor|abuelo|hermano|tio|nieto|novio|doctor|medico|el paciente)\b/;
  function countGender(text, lang) {
    if (!session) return;
    // filas cortas (un número del narrador, "Okay.") no cuentan ni borran lo anterior
    if (String(text).trim().split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w)).length < 3) return;
    const g = session.gender, t = lang === "es" ? strip(text) : text.toLowerCase();
    const re = lang === "es" ? G_ES : G_EN;
    g.m *= 0.93; g.f *= 0.93;   // lo reciente pesa más (despacio: las filas cortas, como un "Six.", no borran lo anterior)
    g.m += (t.match(re.m) || []).length; g.f += (t.match(re.f) || []).length;
  }
  function fixPronouns(out, src) {
    if (!session || !out) return out;
    const { m, f } = session.gender;
    const want = m >= 1.5 && m >= 2 * f ? "m" : f >= 1.5 && f >= 2 * m ? "f" : null;
    if (!want) return out;
    // la frase en español nombra a alguien del otro género: no se toca
    const s = strip(src);
    if ((want === "m" && SRC_F.test(s)) || (want === "f" && SRC_M.test(s))) return out;
    const cap = (w, r) => (w[0] === w[0].toUpperCase() ? r.charAt(0).toUpperCase() + r.slice(1) : r);
    if (want === "m") {
      // "her" + sustantivo = posesivo (his); "give her some medicine", "tell her", al final = objeto (him)
      const OBJ = /^(some|a|an|the|any|this|that|these|those|it|to|for|with|at|in|on|up|down|out|off|back|now|again|here|there|too|yet|already|anything|something|more|and|or|but|if|when|because|so|right|first|today|tomorrow)$/i;
      return out.replace(/\b(she|herself|hers)\b/gi, (w) => cap(w, { she: "he", herself: "himself", hers: "his" }[w.toLowerCase()]))
        .replace(/\b(her)\b(\W*)(\w*)/gi, (mm, w, sp, next) => cap(w, !next || /[.,!?;]/.test(sp) || OBJ.test(next) ? "him" : "his") + sp + next);
    }
    return out.replace(/\b(he|himself|him|his)\b/gi, (w) => cap(w, { he: "she", himself: "herself", him: "her", his: "her" }[w.toLowerCase()]));
  }
  /** El mismo grupo de 3+ dígitos 4 o más veces seguidas ("503 753. 753. 753. 753. 75…") es un bucle del reconocimiento:
   *  se deja una vez. Con 2 o 3 repeticiones no se toca, y lo que sigue nunca se quita. (Igual que en el núcleo, text.rs;
   *  aquí hace falta porque la fila se arma con varios pedazos.) */
  const cutNumLoops = (t) => t.replace(/(?<![\d.,$-])(\d{3,})(?:[.,]?\s+\1(?![\d-]|[.,]\d)){3,}/g, "$1");
  /** Dibuja una fila a partir de sus partes. */
  function renderRow(row) {
    const joined = row._parts.map((p) => p.text).join(" ");
    row._text = cutNumLoops(joined);
    const meta = row.querySelector(".meta");
    meta.innerHTML = `<span class="time">${row._time}</span><button type="button" class="lang" title="Wrong language? Click to switch EN ⇄ ES">${row._lang.toUpperCase()}</button><button type="button" class="fix" title="Select a misheard word, then click to correct it from now on">Fix</button>${[...row._tags].map((t) => `<span class="tag ${t}">${DOM_LABEL[t]}</span>`).join("")}`;
    row.querySelector(".cell.orig").innerHTML = row._text === joined ? row._parts.map((p) => p.html).join(" ") : analyze(row._text).html;
  }
  /** Aplica las correcciones a las frases ya mostradas (y las vuelve a traducir). */
  function reapplyFixes() {
    if (!session) return;
    for (const row of [...$("transcript").querySelectorAll(".trow")].slice(-60)) {
      if (!row._parts) continue;
      let changed = false;
      for (const p of row._parts) {
        const t = applyFixes(p.text);
        if (t !== p.text) { p.text = t; const a = analyze(t); p.html = a.html; changed = true; }
      }
      if (changed) { withStableScroll(() => renderRow(row)); fillTranslation(row, row._text, row._lang); }
    }
  }
  /** Frases que son casi solo números: el motor rápido dicta dígitos mejor que Whisper; no se corrigen. */
  function numericMostly(t) {
    const w = strip(t).split(/\s+/).filter(Boolean);
    if (!w.length || !window.KeyInfo) return false;
    const nums = KeyInfo.numberGroups(strip(t)).reduce((n, g) => n + g.raw.split(/\s+/).length, 0);
    return nums / w.length >= 0.6;
  }
  // ───────────────── Importancia de la llamada ─────────────────
  const PRIORITY = [
    { lvl: 3, re: /\b(911|emergenc\w*|chest pain|dolor (de|en el) pecho|can'?t breathe|not breathing|no (puedo|puede) respirar|unconscious|inconsciente|bleeding|sangrando|overdose|sobredosis|suicid\w*|kill (myself|himself|herself)|quitarme la vida|dutch act|stroke|derrame|heart attack|infarto|ataque al corazon|gas leak|fuga de gas|huele a gas|fire|incendio|assault\w*|abus\w*|threat\w*|amenaz\w*|weapon|arma|pass(ed)? out|desmay\w*|seizure|convulsi\w*)\b/, why: "Possible emergency" },
    { lvl: 2, re: /\b(fraud|fraude|unauthori[sz]ed|no reconozco|stolen|robad\w*|identity theft|robo de identidad|accident\w*|choque|chocaron|injur\w*|lesionad\w*|herid\w*|arrest\w*|detenid\w*|court|corte|hearing|audiencia|lawsuit|demanda|deadline|fecha limite|eviction|desalojo|foreclosure|embargo|collections|cobranza|denied|denegad\w*|cancel\w*|complaint|queja|supervisor|pain|dolor|pregnan\w*|embarazad\w*|medication|medicamento|deportation|deportacion|custody|custodia)\b/, why: "Important matter" },
  ];
  function updatePriority(a, keyItems) {
    const p = session.priority || (session.priority = { lvl: 1, reasons: new Map() });
    for (const r of PRIORITY) {
      const m = a.n.match(r.re);
      if (m) { p.lvl = Math.max(p.lvl, r.lvl); p.reasons.set(m[0], r.lvl); }
    }
    if (keyItems.some((k) => k.sensitive)) { p.lvl = Math.max(p.lvl, 2); p.reasons.set("sensitive data", 2); }
    renderPriority();
  }
  function renderPriority() {
    const el = $("prio");
    const p = session && session.priority;
    const lvl = p ? p.lvl : 0;
    el.className = "prio " + (["", "routine", "important", "urgent"][lvl] || "");
    el.textContent = ["", "Routine", "Important", "Urgent"][lvl] || "";
    el.hidden = !lvl;
    el.title = p && p.reasons.size ? "Why: " + [...p.reasons.keys()].slice(-6).join(", ") : "No urgent signals so far";
  }

  /** Fila atenuada para audio poco claro. Si Whisper la entiende, se reemplaza por una frase normal. */
  function addUnclearRow(text, lang, seg, conf) {
    const tr = $("transcript");
    if (session.count === 0) tr.innerHTML = "";
    session.count++;
    const row = document.createElement("div");
    row.className = "trow unclear";
    row._lang = lang; row._text = text; row._t = Date.now();
    const canCheck = !!seg && cfg.precise && aiReady;
    row.innerHTML = `<div class="meta"><span class="time">${fmtTime(elapsed())}</span><span class="tag unclear-tag">${canCheck ? "Unclear audio · checking" : "Unclear audio"}</span></div>`
      + `<div class="cell unclear-text" title="Low confidence (${Math.round(conf * 100)}%) — the audio may be noisy, music, or another language">${esc(text)}</div>`;
    withStableScroll(() => { tr.appendChild(row); while (tr.children.length > 400) tr.firstChild.remove(); });
    clearInterim();
    if (canCheck) aiJobs.set(seg, { row, text, lang, terms: new Set(), unclear: true });
  }

  /** Sugerencias de la última frase primero, completadas con el contexto de las 2 anteriores. */
  function contextSuggestions(a) {
    const out = suggestionsFor(a);
    const seen = new Set(out.map((x) => x.es));
    for (const prev of session.recent.slice(0, -1).reverse()) {
      for (const s2 of suggestionsFor({ ...prev, keyItems: [] })) {
        if (out.length >= 7) break;
        if (!seen.has(s2.es) && s2.dom !== "general") { seen.add(s2.es); out.push({ ...s2, older: true }); }
      }
    }
    return out;
  }
  /** Franja de contexto bajo la transcripción (estilo subtítulos en vivo): datos clave y términos recientes. */
  function renderStrip() {
    const box = $("ctxStrip");
    if (!session) { box.innerHTML = ""; return; }
    const keys = session.keys.filter((k) => !k.hidden && k.type !== "number").map((k) => ({ t: k.t, html: `<button type="button" class="chip key-chip ${k.check ? "check" : ""}" data-copy="${esc(k.value)}" title="${esc(k.label)} — click to copy"><b>${esc(k.label)}</b> ${esc(keyValueShown(k))}</button>` }));
    const terms = [...session.termsSeen.entries()].map(([e, v]) => ({ t: v.t, html: `<button type="button" class="chip term-chip ${e.dom}" data-copy="${esc(e.tr)}" title="${esc(e.d || "")}"><b>${esc(String(e.t).split(" / ")[0])}</b> ${esc(String(e.tr || "").split(",")[0])}</button>` }));
    const all = keys.concat(terms).sort((x, y) => y.t - x.t).slice(0, 14);
    box.innerHTML = all.map((x) => x.html).join("");
    box.scrollLeft = 0;
  }

  function clearInterim() {
    const box = $("interim");
    box.querySelectorAll(".cell").forEach((c) => { c.innerHTML = ""; c.classList.remove("orig", "xl"); });
    box.classList.remove("on");
    interimSeq++;
  }
  let interimT, interimTrBusy = false, interimPending = null, interimSeq = 0;
  function handleInterim(text, lang) {
    if (!text) { clearInterim(); clearTimeout(interimT); return; }
    lang = lang || langOf();
    clearTimeout(interimT);
    interimT = setTimeout(() => {
      if (!session) return;
      text = fixHours(contextFixes(applyFixes(text), lang));
      const a = analyze(text);
      const box = $("interim"); box.classList.add("on");
      const o = box.querySelector(`.cell[data-l="${lang}"]`), x = box.querySelector(`.cell[data-l="${lang === "es" ? "en" : "es"}"]`);
      o.classList.add("orig"); o.classList.remove("xl"); x.classList.add("xl"); x.classList.remove("orig");
      o.setAttribute("lang", lang); x.setAttribute("lang", lang === "es" ? "en" : "es");
      o.innerHTML = a.html + " …";
      // términos y sugerencias en vivo, sin esperar a que termine la frase
      let changed = false; const now = Date.now();
      for (const e of a.terms) if (!session.liveTerms.has(e)) {
        session.liveTerms.add(e); changed = true;
        const v = session.termsSeen.get(e) || { n: 0, t: 0 }; v.n++; v.t = now; session.termsSeen.set(e, v);
      }
      if (changed) { renderTerms(); renderStrip(); }
      const s = suggestionsFor(a);
      if (a.terms.length || s.length > 1 || a.question) renderSuggestions(s);
      // traducción en vivo: una a la vez, siempre con el texto más reciente
      if (cfg.translate) { interimPending = { text, lang, seq: interimSeq }; pumpInterimTr(); }
    }, P().interimMs);
  }
  let lastInterimTr = 0, interimTrTimer = null, lastInterimDur = 0;
  async function pumpInterimTr() {
    if (interimTrBusy || !interimPending) return;
    // la traducción de las frases terminadas va primero: la de en vivo espera
    if (translating()) { clearTimeout(interimTrTimer); interimTrTimer = setTimeout(pumpInterimTr, 400); return; }
    // límite de traducciones en vivo: como mínimo 1.2 s entre una y otra y nunca más de la mitad del tiempo del
    // procesador (el traductor no debe frenar el texto inmediato)
    const wait = Math.max(P().interimTrMs, 1200, 2 * lastInterimDur) - (performance.now() - lastInterimTr);
    if (wait > 0) { clearTimeout(interimTrTimer); interimTrTimer = setTimeout(pumpInterimTr, wait); return; }
    lastInterimTr = performance.now();
    interimTrBusy = true;
    const job = interimPending; interimPending = null;
    const t0 = performance.now();
    const t = await translate(job.text, job.lang, true);
    lastInterimDur = performance.now() - t0;
    interimTrBusy = false;
    if (t && job.seq === interimSeq) {
      const x = $("interim").querySelector(`.cell[data-l="${job.lang === "es" ? "en" : "es"}"]`);
      if (x) x.textContent = t + " …";
    }
    pumpInterimTr();
  }

  // ───────────────── Tarjetas ─────────────────
  // Tarjetas base (data/tarjetas.js) + tarjetas propias (guardadas solo en este navegador).
  // "claves": palabras que, al escucharse, muestran la tarjeta como sugerencia.
  let activeCat = "Introduction", cardQuery = "";
  let customCards = store.get("inturp.cards", []);
  let cardsCache = null;
  const fill = (s) => String(s || "").replace(/\{nombre\}/g, cfg.name || "___").replace(/\{id\}/g, cfg.id || "___");
  function compileKeys(c) {
    const keys = String(c.claves || "").split(/[,;|]/).map((k) => strip(k).trim()).filter((k) => k.length >= 2);
    c._re = keys.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${keys.map(reEsc).join("|")})(?![\\p{L}\\p{N}])`, "u") : null;
    return c;
  }
  // ediciones de tarjetas base (o tarjetas base ocultas), guardadas solo en este navegador
  let cardOverrides = store.get("inturp.cardOverrides", {});
  const baseKey = (c) => c.cat + "|" + c.titulo;
  function allCards() {
    if (!cardsCache) {
      const base = [];
      for (const c of window.TARJETAS || []) {
        const k = baseKey(c), o = cardOverrides[k];
        if (o && o.hidden) continue;
        base.push(compileKeys({ ...c, ...(o || {}), _base: k, _edited: !!o }));
      }
      cardsCache = base.concat(customCards.map((c, i) => compileKeys({ ...c, _custom: i })));
    }
    return cardsCache;
  }
  function saveCustomCards() { store.set("inturp.cards", customCards); store.set("inturp.cardOverrides", cardOverrides); cardsCache = null; renderCards(); }
  /** To Provider: inglés principal, español como traducción. To LEP: español principal. */
  const primaryOrder = () => (cfg.audience === "lep" ? ["es", "en"] : ["en", "es"]);
  function renderCards() {
    const cards = allCards();
    const [p1, p2] = primaryOrder();
    for (const b of $("audience").children) b.classList.toggle("on", b.dataset.aud === cfg.audience);
    const cats = [...new Set(cards.map((c) => c.cat))];
    if (!cats.includes(activeCat)) activeCat = cats[0];
    const count = (c) => cards.filter((x) => x.cat === c).length;
    $("cardTabs").innerHTML = cats.map((c) => `<button type="button" data-cat="${esc(c)}" class="${c === activeCat && !cardQuery ? "on" : ""}">${esc(c)} <i>${count(c)}</i></button>`).join("");
    const q = strip(cardQuery);
    const shown = q ? cards.filter((c) => strip(`${c.titulo} ${c.en || ""} ${c.es || ""} ${c.cat}`).includes(q)) : cards.filter((c) => c.cat === activeCat);
    $("cards").innerHTML = shown.length ? shown.map((c) => `
      <div class="card" tabindex="0" data-custom="${c._custom !== undefined ? c._custom : ""}" data-base="${c._base ? esc(c._base) : ""}">
        <span class="card-acts"><button type="button" data-cact="edit" title="Edit this card">Edit</button><button type="button" data-cact="del" title="${c._custom !== undefined ? "Delete card" : "Hide card"}">×</button></span>
        <div class="title">${q ? `<span class="cat">${esc(c.cat)}</span> ` : ""}${esc(c.titulo)}${c.claves ? ` <span class="keys" title="Shows up as a suggestion when heard: ${esc(c.claves)}">auto</span>` : ""}</div>
        <div class="pri" data-copy="${esc(fill(c[p1] || c[p2]))}">${esc(fill(c[p1] || c[p2]))}</div>
        ${c[p1] && c[p2] ? `<div class="sec" data-copy="${esc(fill(c[p2]))}">${esc(fill(c[p2]))}</div>` : ""}</div>`).join("") : `<p class="empty">No cards match “${esc(cardQuery)}”.</p>`;
    $("cardCats").innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join("");
    if (session) renderMeter();
  }
  function parseCardsCSV(text) {
    const lines = text.trim().split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) return [];
    const first = lines[0];
    const sep = [["\t", (first.match(/\t/g) || []).length], [";", (first.match(/;/g) || []).length], [",", (first.match(/,/g) || []).length]].sort((x, y) => y[1] - x[1])[0][0];
    const rows = lines.map((l) => {
      const out = []; let cur = "", q = false;
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
        else if (c === sep && !q) { out.push(cur.trim()); cur = ""; } else cur += c;
      }
      out.push(cur.trim()); return out;
    });
    if (/^(categ|cat$)/.test(strip(rows[0][0] || ""))) rows.shift();
    // category;title;English;Spanish;keywords
    return rows.filter((r) => r[0] && (r[2] || r[3])).map((r) => ({ cat: r[0], titulo: r[1] || (r[2] || r[3]).slice(0, 30), en: r[2] || "", es: r[3] || "", claves: (r[4] || "").replace(/\|/g, ",") }));
  }

  // ───────────────── Estado de la llamada ─────────────────
  let state = "idle";        // idle | running | paused
  let t0 = 0, pausedMs = 0, pauseAt = 0, tick = null;
  const elapsed = () => (t0 ? (state === "paused" ? pauseAt : Date.now()) - t0 - pausedMs : 0);

  function setState(s) {
    state = s;
    if (s !== "running" && $("level")) $("level").firstElementChild.style.width = "0%";
    const st = $("status");
    st.className = "status " + ({ idle: "idle", running: "run", paused: "paused" }[s]);
    st.textContent = { idle: "Idle", running: "Listening", paused: "Paused" }[s];
    $("btnStart").disabled = s !== "idle";
    $("btnPause").disabled = s === "idle";
    $("btnStop").disabled = s === "idle";
    $("btnPause").innerHTML = s === "paused"
      ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg><span>Resume</span>'
      : '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/></svg><span>Pause</span>';
    $("selSource").disabled = s !== "idle";
  }

  // ───────────────── Audio y reconocimiento: núcleo nativo ─────────────────
  // Micrófono y audio del sistema (WASAPI loopback) los captura la app; no hace falta compartir pantalla.
  let lastLang = "es";
  function stopRecognition() { handleInterim(""); }
  function cleanupAudio() { /* el audio lo maneja el núcleo */ }
  const nativeLang = () => (cfg.lang === "auto" ? "auto" : cfg.lang.startsWith("en") ? "en" : "es");
  const ERRORS = {
    MIC_NOT_FOUND: "Microphone not found — connect one or choose “System audio” as the source.",
    MIC_FAILED: "The microphone could not be opened — check Windows privacy settings (Microphone access) and try again.",
    OUTPUT_NOT_FOUND: "No speakers or headphones found — connect them, or choose another device in Settings → System audio.",
    LOOPBACK_FAILED: "System audio could not be captured — choose another device in Settings → System audio, or use “Microphone”.",
    AUDIO_DEVICE_LOST: "The audio device stopped responding — press Pause and Resume.",
  };
  function friendly(err) {
    const msg = String((err && err.message) || err || "");
    const code = msg.split(":")[0].trim();
    if (ERRORS[code]) return ERRORS[code];
    if (/download|internet|network|connect/i.test(msg)) return "Could not download the speech engine — check your internet connection and press Start again.";
    return "Could not start — " + msg.slice(0, 120);
  }
  /** Términos que ayudan al modelo preciso a reconocer la terminología de esta llamada (no salen de la app). */
  let hintsKey = "";
  function sendHints() {
    const dom = session ? leadDomain() : null;
    const out = [];
    const add = (t) => { t = String(t || "").split(" / ")[0].trim(); if (t && t.length <= 40 && !out.includes(t)) out.push(t); };
    for (const m of myTerms) add(m.en);
    if (session) for (const [e] of [...session.termsSeen.entries()].sort((x, y) => y[1].t - x[1].t).slice(0, 12)) add(e.t);
    if (dom) for (const t of (window.TERMINOS_TEMA || {})[dom] || []) add(t);
    if (dom) for (const g of glossary) { if (out.length >= 40) break; if (g.dom === dom) add(g.t); }
    else for (const t of window.TERMINOS_BASE || []) add(t);   // aún sin tema: términos clave de todos los temas
    // y su versión en español (con "es:" delante): el núcleo se los da al modelo solo en las frases en español
    const esOut = [];
    const addEs = (t) => { t = String(t || "").split(/[,/]/)[0].trim(); if (t && t.length <= 40 && !esOut.includes("es:" + t)) esOut.push("es:" + t); };
    for (const m of myTerms) if (m.es) addEs(m.es);
    for (const t of (window.TERMINOS_TEMA_ES || {})[dom || "general"] || []) addEs(t);
    if (dom) for (const g of glossary) { if (esOut.length >= 30) break; if (g.dom === dom && g.tr) addEs(g.tr); }
    out.push(...esOut);
    const key = out.join("|");
    if (key === hintsKey) return;
    hintsKey = key;
    window.Native.invoke("set_hints", { terms: out }).catch(() => {});
  }
  // ── Actualizaciones (GitHub Releases): al abrir la app y con "Check for updates"; se instalan solo si aceptas ──
  let pendingUpdate = null;
  async function checkUpdate(manual) {
    try {
      const u = await window.Native.invoke("check_update");
      if (!u) { if (manual) toast("You have the latest version", 3000); return; }
      pendingUpdate = u;
      $("updateText").textContent = `Update available — Inturpreneur ${u.version} (${Math.max(1, Math.round(u.size / 1048576))} MB). Your models, vocabulary and settings are kept.`;
      $("btnUpdateNow").disabled = false; $("btnUpdateLater").disabled = false;
      $("updateBar").hidden = false;
    } catch (e) { if (manual) toast("Could not check for updates — check your internet connection", 4000); }
  }
  function onUpdate(ev) {
    if (ev.state === "downloading") $("updateText").textContent = `Downloading the update… ${ev.pct}%`;
    else if (ev.state === "installing") $("updateText").textContent = "Installing — the app will restart in a moment…";
    else if (ev.state === "error") { $("updateText").textContent = "Could not update — " + ev.message; $("btnUpdateNow").disabled = false; $("btnUpdateLater").disabled = false; }
  }
  function onCore(ev) {
    switch (ev.type) {
      case "partial":
        if (session && state === "running") { lastLang = ev.lang; handleInterim(ev.text, ev.lang); }
        break;
      case "final":
        if (session) { lastLang = ev.lang; handleFinal(ev.text, ev.lang, null, ev.conf, { seg: ev.seg, group: ev.group, words: ev.words, auto: cfg.lang === "auto" }); }
        break;
      case "refined":
        // frase que solo entendió el modelo preciso (el rápido no dio texto): se crea su fila
        if (ev.orphan) { if (session && !ev.skipped && ev.text) { lastLang = ev.lang; handleFinal(ev.text, ev.lang, null, 0.9, { group: ev.seg, refined: true }); } break; }
        if (ev.group_segs && ev.group_segs.length > 1) { applyRowRefinement(ev.group_segs, ev.skipped ? "" : ev.text, ev.lang); break; }
        onAiMessage({ data: { type: "asr", id: ev.seg, text: ev.skipped ? "" : ev.text, lang: ev.lang, margin: Math.abs(ev.margin || 0) } });
        break;
      case "engine":
        engineInfo = ev; aiReady = !!ev.accurate; aiMode = /GPU/.test(ev.accurate || "") ? "gpu" : "cpu"; renderEngineInfo();
        break;
      case "progress":
        if (ev.pct < 100) notice(`Downloading ${ev.label} — one time only (${ev.total_mb} MB)… ${ev.pct}%`);
        else notice("");
        break;
      case "notice":
        if (ev.level === "error") notice(ERRORS[ev.code] || ev.message, true);
        else { toast(ev.message, 6000); }
        break;
      case "level": {
        const bar = $("level").firstElementChild;
        bar.style.width = (state === "running" ? Math.round(Math.min(1, ev.level) * 100) : 0) + "%";
        break;
      }
      case "setup":
        if (ev.state === "done") { notice(""); toast("Ready — from now on everything works offline", 5000); }
        else if (ev.state === "error") notice("Could not finish the one-time download — check your internet connection, then press Start (it continues where it stopped).", true);
        break;
      case "state":
        if (ev.state === "loading") { $("status").textContent = "Starting…"; }
        break;
    }
  }
  window.Native.listen(onCore);

  async function start() {
    if (state !== "idle") return;
    notice("");
    session = freshSession();
    hintsKey = "";
    $("transcript").innerHTML = `<p class="empty">Starting…</p>`;
    setState("running");
    $("status").textContent = "Starting…";
    prepareModels();   // si quedó algo sin descargar, se retoma en segundo plano
    try {
      sendHints();
      await window.Native.invoke("start", { opts: { source: cfg.source, lang: nativeLang(), light: !!cfg.light, devices: { input: cfg.inDev || null, output: cfg.outDev || null } } });
    } catch (err) {
      session = null; setState("idle");
      $("transcript").innerHTML = `<p class="empty">Press <b>Start</b> to begin. Nothing is saved: everything is erased when the call ends.</p>`;
      notice(friendly(err), true);
      return;
    }
    if (!session) return;   // se presionó End mientras arrancaba
    setState("running");
    $("transcript").innerHTML = `<p class="empty">Listening…</p>`;
    t0 = Date.now(); pausedMs = 0;
    tick = setInterval(() => ($("timer").textContent = fmtTime(elapsed())), 500);
  }

  async function pause() {
    if (state === "running") {
      setState("paused"); pauseAt = Date.now();
      stopRecognition();
      window.Native.invoke("pause").catch(() => {});
    } else if (state === "paused") {
      try { await window.Native.invoke("resume", { source: cfg.source }); }
      catch (err) { notice(friendly(err), true); return; }
      pausedMs += Date.now() - pauseAt;
      notice("");
      setState("running");
    }
  }

  /** Termina la llamada y BORRA todo lo relacionado con ella. */
  function stop(skipConfirm) {
    if (state === "idle" && !session) return;
    // antes de borrar: aviso con la opción de copiar la conversación (solo al portapapeles; nada se guarda)
    if (!skipConfirm && ($("notes").value.trim() || $("transcript").querySelector(".trow"))) {
      const d = $("dlgEnd");
      if (!d.open) d.showModal();
      $("btnEndYes").focus();
      return;
    }
    stopRecognition();
    window.Native.invoke("end").catch(() => {});   // el núcleo borra audio y texto y libera la GPU
    clearInterval(tick); tick = null;
    // solo los pares de palabras corregidos 2+ veces (nunca frases); se ofrecen después de borrar la llamada
    const learned = session && session.quick ? [...session.quick.values()].filter((q) => q.n >= 2 && !fixes.some((f) => strip(f.heard) === strip(q.heard) && strip(f.correct) === strip(q.correct))).map((q) => ({ heard: q.heard, correct: q.correct, dom: q.dom })) : [];
    wipe();
    setState("idle");
    toast("Call ended · everything erased");
    offerLearned(learned);
  }

  /** La conversación como texto (hora, idioma, original y traducción, y las notas) para copiarla al portapapeles.
   *  Solo se copia cuando el usuario lo pide; la app nunca la guarda. */
  function transcriptText() {
    const rows = [...$("transcript").querySelectorAll(".trow")].map((r) => {
      const o = r.querySelector(".cell.orig"), x = r.querySelector(".cell.xl");
      const ot = o ? o.textContent.trim() : "", xt = x ? x.textContent.replace(/\s*…$/, "").trim() : "";
      if (!ot) return "";
      return `${r._time || ""} ${(r._lang || "").toUpperCase()}\n${ot}${xt ? "\n" + xt : ""}`.trim();
    }).filter(Boolean);
    const notes = $("notes").value.trim();
    return rows.join("\n\n") + (notes ? `${rows.length ? "\n\n" : ""}Notes:\n${notes}` : "");
  }
  function wipe() {
    $("ctxStrip").innerHTML = ""; $("prio").hidden = true;
    pinned = true; unseenRows = 0; updateJump();
    session = null; t0 = 0; pausedMs = 0; callSeq++; seenPlaces.clear();
    $("transcript").innerHTML = `<p class="empty">Call ended. All content was erased.</p>`;
    clearInterim();
    aiJobs.clear(); hintsKey = ""; trCache.clear(); trJobs.clear(); trGen++; trBusy = false;
    $("suggestions").innerHTML = `<p class="empty">Suggestions will appear here based on what is said.</p>`;
    $("terms").innerHTML = `<p class="empty">Glossary terms will appear here when they are heard.</p>`;
    $("termCount").textContent = "0";
    renderKeys(); seenKeys = 0; $("keysDot").textContent = "";
    $("notes").value = "";
    $("simInput").value = "";
    $("timer").textContent = "00:00";
    for (const el of $("domainMeter").children) { el.querySelector("b").textContent = "0%"; el.classList.remove("lead"); el.hidden = true; }
    renderCards();
  }

  function swapLang() {
    cfg.lang = cfg.lang.startsWith("es") ? "en-US" : cfg.lang.startsWith("en") ? "auto" : store.get("inturp.lastEs", "es-MX");
    applyLang();
  }
  function applyLang() {
    $("selLang").value = cfg.lang; saveCfg();
    if (cfg.lang.startsWith("es")) store.set("inturp.lastEs", cfg.lang);
    toast(cfg.lang === "auto" ? "Language: automatic (EN + ES)" : cfg.lang.startsWith("es") ? "Listening: Spanish" : "Listening: English");
    if (state !== "idle") window.Native.invoke("set_lang", { lang: nativeLang() }).catch(() => {});
  }

  async function renderStorage() {
    try {
      const st = await window.Native.invoke("storage");
      const mb = (b) => (b >= 1e9 ? (b / 1073741824).toFixed(1) + " GB" : Math.max(0, Math.round(b / 1048576)) + " MB");
      $("storageInfo").textContent = `App ${mb(st.app)} · Speech and translation models ${mb(st.models)} · Your settings ${Math.max(1, Math.round(st.config / 1024))} KB · Window cache ${mb(st.webview)} — folder: ${st.folder}`;
    } catch { $("storageInfo").textContent = ""; }
  }

  // ───────────────── Importación de glosario ─────────────────
  function parseGlossary(text) {
    text = text.trim();
    if (!text) return [];
    if (text[0] === "[" || text[0] === "{") {
      let j = JSON.parse(text); if (!Array.isArray(j)) j = j.items || [];
      return j.map((o) => ({ t: o.t || o.term || o.termino || o["término"], tr: o.tr || o.translation || o.traduccion || "", d: o.d || o.definition || o.definicion || "", dom: normDom(o.dom || o.domain || o.dominio) })).filter((e) => e.t);
    }
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const first = lines[0];
    const sep = [["\t", (first.match(/\t/g) || []).length], [";", (first.match(/;/g) || []).length], [",", (first.match(/,/g) || []).length]].sort((a, b) => b[1] - a[1])[0][0];
    const splitLine = (l) => {
      const out = []; let cur = "", q = false;
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
        else if (c === sep && !q) { out.push(cur.trim()); cur = ""; }
        else cur += c;
      }
      out.push(cur.trim()); return out;
    };
    const rows = lines.map(splitLine);
    if (/^(term|termino|palabra|word|es|spanish|espanol)/.test(strip(rows[0][0] || ""))) rows.shift();
    return rows.filter((r) => r[0]).map((r) => ({ t: r[0], tr: r[1] || "", d: r[2] || "", dom: normDom(r[3]) }));
  }

  // ───────────────── Eventos ─────────────────
  function bind() {
    $("selLang").value = cfg.lang; $("selSource").value = cfg.source;
    if (!["mic", "system", "mix"].includes(cfg.source)) cfg.source = "system";
    $("selSource").value = cfg.source;
    $("cfgName").value = cfg.name; $("cfgId").value = cfg.id;

    $("btnStart").onclick = start;
    $("btnPause").onclick = pause;
    $("btnStop").onclick = () => stop(false);
    $("btnEndNo").onclick = () => $("dlgEnd").close();
    $("btnEndCopy").onclick = () => copy(transcriptText());
    $("btnEndYes").onclick = () => { $("dlgEnd").close(); stop(true); };
    $("btnCopyTr").onclick = () => { const t = transcriptText(); if (t) copy(t); else toast("Nothing to copy yet"); };
    $("btnSwap").onclick = swapLang;
    $("selLang").onchange = (e) => { cfg.lang = e.target.value; applyLang(); };
    $("cfgPrecise").checked = cfg.precise;
    $("cfgPrecise").onchange = (e) => { cfg.precise = e.target.checked; saveCfg(); };
    $("cfgTranslate").checked = cfg.translate;
    $("cfgTranslate").onchange = (e) => { cfg.translate = e.target.checked; saveCfg(); };
    $("cfgUsted").checked = cfg.usted !== false;
    $("cfgTheme").value = cfg.theme || "system";
    $("cfgTheme").onchange = (e) => { cfg.theme = e.target.value; saveCfg(); if (window.Native.applyTheme) window.Native.applyTheme(cfg.theme); };
    $("cfgUsted").onchange = (e) => { cfg.usted = e.target.checked; saveCfg(); };
    $("trInfo").textContent = "Offline translator (opus-mt) running on this computer.";

    $("audience").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      cfg.audience = b.dataset.aud; saveCfg(); renderCards();
      if (session && $("suggestions").querySelector(".sugg")) $("suggestions").querySelectorAll(".sugg").forEach((el) => {
        const [p1, p2] = primaryOrder(); const pri = el.querySelector(".pri"), sec = el.querySelector(".sec");
        if (pri && sec) { pri.textContent = el.dataset[p1]; pri.dataset.l = p1; sec.textContent = el.dataset[p2]; sec.dataset.l = p2; }
      });
    };
    // tarjetas propias
    const renderMyTerms = () => {
      const row = (m, i) => `<div class="myterm"><span><b>${esc(String(m.en).split(" / ")[0])}</b>${m.acronym ? ` <small>(${esc(String(m.en).split(" / ").slice(1).join(" / "))})</small>` : ""} → ${esc(m.es)}</span><button type="button" data-i="${i}" title="Delete">×</button></div>`;
      $("myTermsList").innerHTML = myTerms.some((m) => !m.acronym) ? myTerms.map((m, i) => (m.acronym ? "" : row(m, i))).join("") : `<p class="hint">No terms yet.</p>`;
      $("acroList").innerHTML = myTerms.some((m) => m.acronym) ? myTerms.map((m, i) => (m.acronym ? row(m, i) : "")).join("") : `<p class="hint">No acronyms yet.</p>`;
    };
    const renderFixes = () => {
      $("fixList").innerHTML = fixes.length ? fixes.map((f, i) => `<div class="myterm"><span>${esc(f.heard)} → <b>${esc(f.correct)}</b>${f.dom ? ` <small>(${esc(DOM_LABEL[f.dom] || f.dom)} calls)</small>` : ""}</span><button type="button" data-i="${i}" title="Delete">×</button></div>`).join("") : `<p class="hint">No corrections yet.</p>`;
    };
    const showVocabTab = (t) => {
      for (const b of $("vocabTabs").children) b.classList.toggle("on", b.dataset.vt === t);
      $("vtFix").hidden = t !== "fix"; $("vtTr").hidden = t !== "tr"; $("vtAcro").hidden = t !== "acro";
    };
    $("btnSaveAcro").onclick = () => {
      const ac = $("acroAc").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ""), full = $("acroFull").value.trim(), es = $("acroEs").value.trim();
      if (!ac || !es) { $("acroInfo").textContent = "Write the acronym and how it should appear in Spanish."; return; }
      const en = full ? `${ac} / ${full}` : ac;
      myTerms = myTerms.filter((m) => strip(String(m.en).split(" / ")[0]) !== strip(ac)).concat([{ en, es, note: $("acroMeaning").value.trim() || full, dom: $("acroDom").value, acronym: true }]);
      store.set("inturp.myterms", myTerms); loadGlossary(); renderMyTerms();
      $("acroAc").value = ""; $("acroFull").value = ""; $("acroEs").value = ""; $("acroMeaning").value = "";
      $("acroInfo").textContent = `Saved: ${ac}${full ? " (" + full + ")" : ""} → ${es}`;
    };
    $("acroList").onclick = (e) => {
      const b = e.target.closest("button[data-i]"); if (!b) return;
      myTerms.splice(+b.dataset.i, 1); store.set("inturp.myterms", myTerms); loadGlossary(); renderMyTerms();
    };
    const openVocab = (tab, heard) => {
      $("termForm").reset(); $("termInfo").textContent = ""; $("fixInfo").textContent = "";
      renderMyTerms(); renderFixes(); showVocabTab(tab || "fix");
      if (heard) { $("fixHeard").value = heard; $("termEn").value = heard; }
      $("dlgTerm").showModal();
      setTimeout(() => (heard ? $("fixCorrect") : $("fixHeard")).focus(), 30);
    };
    $("btnAddTerm").onclick = () => openVocab("fix");
    $("btnVocab").onclick = () => openVocab("fix");
    $("vocabTabs").onclick = (e) => { const b = e.target.closest("button"); if (b) showVocabTab(b.dataset.vt); };
    $("btnSaveFix").onclick = () => {
      const heard = $("fixHeard").value.trim(), correct = $("fixCorrect").value.trim();
      if (!heard || !correct) { $("fixInfo").textContent = "Write what was heard and what it should be."; return; }
      fixes = fixes.filter((f) => strip(f.heard) !== strip(heard)).concat([{ heard, correct }]);
      store.set("inturp.fixes", fixes); buildFixes(); renderFixes(); reapplyFixes();
      $("fixHeard").value = ""; $("fixCorrect").value = ""; $("fixInfo").textContent = `Saved: “${heard}” → “${correct}”`;
    };
    $("fixList").onclick = (e) => {
      const b = e.target.closest("button[data-i]"); if (!b) return;
      fixes.splice(+b.dataset.i, 1); store.set("inturp.fixes", fixes); buildFixes(); renderFixes();
    };
    // botón Fix de cada fila: usa lo que tengas seleccionado en esa fila
    $("transcript").addEventListener("click", (e) => {
      const b = e.target.closest(".trow .fix"); if (!b) return;
      const row = b.closest(".trow");
      const sel = String(window.getSelection ? window.getSelection() : "").trim();
      const inRow = sel && row.contains(window.getSelection().anchorNode);
      openVocab("fix", inRow ? sel : "");
    });
    $("btnSaveTerm").onclick = () => {
      const en = $("termEn").value.trim(), es = $("termEs").value.trim();
      if (!en || !es) { $("termInfo").textContent = "Write the English term and your preferred Spanish translation."; return; }
      myTerms = myTerms.filter((m) => strip(m.en) !== strip(en)).concat([{ en, es, note: $("termNote").value.trim(), dom: $("termDom").value }]);
      store.set("inturp.myterms", myTerms); loadGlossary(); renderMyTerms();
      $("termForm").reset(); $("termInfo").textContent = `Saved: ${en} → ${es}`;
    };
    $("myTermsList").onclick = (e) => {
      const b = e.target.closest("button[data-i]"); if (!b) return;
      myTerms.splice(+b.dataset.i, 1); store.set("inturp.myterms", myTerms); loadGlossary(); renderMyTerms();
    };
    let editingCard = null;   // { custom: index } | { base: key } | null (nueva)
    const openCardDialog = (card) => {
      $("cardForm").reset(); $("cardInfo").textContent = "";
      editingCard = card ? (card._custom !== undefined ? { custom: card._custom } : { base: card._base }) : null;
      $("cardDlgTitle").textContent = card ? "Edit card" : "New card";
      $("cardBulkBox").hidden = !!card;
      $("btnResetCard").hidden = !(card && card._edited);
      if (card) { $("cardCat").value = card.cat; $("cardTitle").value = card.titulo || ""; $("cardEn").value = card.en || ""; $("cardEs").value = card.es || ""; $("cardKeys").value = card.claves || ""; }
      else $("cardCat").value = activeCat;
      $("dlgCard").showModal();
    };
    $("btnAddCard").onclick = () => openCardDialog(null);
    $("btnResetCard").onclick = () => {
      if (editingCard && editingCard.base) { delete cardOverrides[editingCard.base]; saveCustomCards(); $("dlgCard").close(); toast("Card restored to the original"); }
    };
    $("btnSaveCard").onclick = () => {
      const c = { cat: $("cardCat").value.trim() || "My cards", titulo: $("cardTitle").value.trim(), es: $("cardEs").value.trim(), en: $("cardEn").value.trim(), claves: $("cardKeys").value.trim() };
      if (editingCard) {
        if (!c.es && !c.en) { $("cardInfo").textContent = "Write at least the English or Spanish text."; return; }
        if (!c.titulo) c.titulo = (c.en || c.es).slice(0, 30);
        if (editingCard.custom !== undefined) customCards[editingCard.custom] = c;
        else cardOverrides[editingCard.base] = c;
        activeCat = c.cat; saveCustomCards(); $("dlgCard").close(); toast("Card updated"); editingCard = null;
        return;
      }
      const bulk = $("cardBulk").value.trim();
      const items = bulk ? parseCardsCSV(bulk) : (c.es || c.en ? [{ ...c, titulo: c.titulo || (c.en || c.es).slice(0, 30) }] : []);
      if (!items.length) { $("cardInfo").textContent = "Write at least the English or Spanish text (or paste CSV rows)."; return; }
      customCards = customCards.concat(items);
      activeCat = items[items.length - 1].cat;
      saveCustomCards();
      $("dlgCard").close();
      toast(items.length > 1 ? `${items.length} cards added` : "Card added");
    };
    $("selSource").onchange = (e) => { cfg.source = e.target.value; saveCfg(); };
    $("btnSettings").onclick = () => { renderEngineInfo(); renderStorage(); $("dlgSettings").showModal(); };
    $("cfgName").oninput = (e) => { cfg.name = e.target.value; saveCfg(); renderCards(); };
    $("cfgId").oninput = (e) => { cfg.id = e.target.value; saveCfg(); renderCards(); };

    $("suggestions").onclick = (e) => {
      const el = e.target.closest(".sugg"); if (!el) return;
      const l = (e.target.closest("[data-l]") || el.querySelector(".pri")).dataset.l;
      copy(el.dataset[l]);
    };
    $("cardTabs").onclick = (e) => { const b = e.target.closest("button"); if (b) { activeCat = b.dataset.cat; cardQuery = ""; $("cardFilter").value = ""; renderCards(); $("cards").scrollTop = 0; } };
    $("cards").onclick = (e) => {
      const act = e.target.closest("[data-cact]");
      if (act) {
        const el = act.closest(".card");
        const card = allCards().find((c) => (el.dataset.custom !== "" && c._custom === +el.dataset.custom) || (el.dataset.base && c._base === el.dataset.base));
        if (!card) return;
        if (act.dataset.cact === "edit") { openCardDialog(card); return; }
        if (card._custom !== undefined) { if (confirm("Delete this card?")) { customCards.splice(card._custom, 1); saveCustomCards(); } }
        else if (confirm("Hide this card? (You can restore all cards in Settings.)")) { cardOverrides[card._base] = { hidden: true }; saveCustomCards(); }
        return;
      }
      const el = e.target.closest("[data-copy]") || e.target.closest(".card")?.querySelector(".pri"); if (el) copy(el.dataset.copy);
    };
    $("transcript").addEventListener("scroll", () => {
      const was = pinned; pinned = isAtBottom();
      if (pinned) unseenRows = 0;
      if (was !== pinned || pinned) updateJump();
    }, { passive: true });
    $("transcript").addEventListener("click", (e) => { const b = e.target.closest(".trow .lang"); if (b) flipRowLang(b.closest(".trow")); });
    // corrección rápida: doble clic en una palabra mal reconocida → escribe la correcta.
    // Se aplica en esta llamada; si se repite, al terminar te pregunta si la guardas (solo el par de palabras).
    $("transcript").addEventListener("dblclick", (e) => {
      const cell = e.target.closest(".trow .cell.orig"); if (!cell || !session) return;
      const row = cell.closest(".trow");
      let heard = String(window.getSelection ? window.getSelection() : "").trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      if (!heard || heard.length > 40) return;
      const correct = (prompt(`Correct “${heard}” to:`, heard) || "").trim();
      if (!correct || correct === heard) return;
      quickFix(row, heard, correct);
    });
    $("jumpLive").onclick = () => { const t = $("transcript"); pinned = true; unseenRows = 0; t.scrollTop = t.scrollHeight; updateJump(); };
    // columnas: "orig" = izquierda lo que se dijo (cualquier idioma), derecha la traducción; "lang" = English | Español
    const applyCols = () => {
      const orig = cfg.cols !== "lang";
      $("trPanel").classList.toggle("layout-orig", orig); $("trPanel").classList.toggle("layout-lang", !orig);
      $("colLeft").textContent = orig ? "Original" : "English"; $("colRight").textContent = orig ? "Translation" : "Español";
      for (const b of $("colsMode").children) b.classList.toggle("on", b.dataset.cols === (orig ? "orig" : "lang"));
    };
    applyCols();
    $("colsMode").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; cfg.cols = b.dataset.cols; saveCfg(); applyCols(); };
    // tamaño de letra de la transcripción (accesibilidad)
    const applyFont = () => { document.documentElement.style.setProperty("--tsize", cfg.fontSize + "px"); };
    applyFont();
    $("btnFontDown").onclick = () => { cfg.fontSize = Math.max(12, cfg.fontSize - 1); saveCfg(); applyFont(); };
    $("btnFontUp").onclick = () => { cfg.fontSize = Math.min(28, cfg.fontSize + 1); saveCfg(); applyFont(); };
    // secciones plegables (se recuerda cuáles cerraste)
    for (const box of document.querySelectorAll(".box[data-box]")) {
      const id = box.dataset.box;
      box.classList.toggle("collapsed", !!cfg.collapsed[id]);
      box.querySelector(".collapse").onclick = () => {
        cfg.collapsed[id] = !cfg.collapsed[id]; saveCfg();
        box.classList.toggle("collapsed", cfg.collapsed[id]);
      };
    }
    $("cardFilter").oninput = (e) => { cardQuery = e.target.value.trim(); renderCards(); };
    $("ctxStrip").onclick = (e) => { const b = e.target.closest("[data-copy]"); if (b) copy(b.dataset.copy); };
    $("sideTabs").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      const g = $("grid"); g.classList.toggle("t-assist", b.dataset.t === "assist"); g.classList.toggle("t-side", b.dataset.t === "side");
      for (const x of $("sideTabs").children) x.classList.toggle("on", x === b);
      if (b.dataset.t === "side") { seenKeys = session ? session.keys.length : 0; $("keysDot").textContent = ""; }
    };
    $("keys").onclick = (e) => {
      const btn = e.target.closest("button[data-act]"); if (!btn || !session) return;
      const k = session.keys.find((x) => x.id === +btn.closest(".key").dataset.id); if (!k) return;
      const act = btn.dataset.act;
      if (act === "copy") copy(k.value);
      else if (act === "note") { addToNotes(keyLine(k)); toast("Added to notes"); }
      else if (act === "reveal") { k.revealed = !k.revealed; renderKeys(); renderStrip(); }
      else if (act === "ok") { k.check = false; k.confirmed = true; k.note = "Confirmed"; renderKeys(); }
      else if (act === "del") { k.hidden = true; renderKeys(); renderStrip(); }
    };
    $("btnKeysToNotes").onclick = () => {
      if (!session) return;
      const list = session.keys.filter((k) => !k.hidden && k.type !== "number");
      if (!list.length) return;
      addToNotes(list.map(keyLine).join("\n")); toast("Key information added to notes");
    };
    $("btnResetCards").onclick = () => { if (confirm("Restore all built-in cards to their original text (your own cards are kept)?")) { cardOverrides = {}; saveCustomCards(); toast("Built-in cards restored"); } };
    // diagnóstico: solo datos técnicos (modelos, tiempos, memoria); nunca texto de la llamada
    $("btnCopyDiag").onclick = async () => {
      let core = "";
      try { core = await window.Native.invoke("diagnostics"); } catch (e) { core = "core: " + e; }
      const info = [`Window: ${innerWidth}×${innerHeight} · ${navigator.userAgent}`, $("engineInfo").textContent, core].join("\n");
      const box = $("diagText"); box.hidden = false; box.value = info;
      box.focus(); box.select();
      copy(info);
    };
    // dispositivos de audio
    const fillDevices = async () => {
      try {
        const d = await window.Native.invoke("list_devices");
        const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
        $("selOutDev").innerHTML = opt("", "All speakers and headsets (recommended)") + d.outputs.map((n) => opt(n, n + (n === d.default_output ? " (default)" : ""))).join("");
        $("selInDev").innerHTML = opt("", "Windows default" + (d.default_input ? " — " + d.default_input : "")) + d.inputs.map((n) => opt(n, n)).join("");
        $("selOutDev").value = cfg.outDev || ""; $("selInDev").value = cfg.inDev || "";
      } catch { /* sin audio */ }
    };
    $("selOutDev").onchange = (e) => { cfg.outDev = e.target.value; saveCfg(); };
    $("selInDev").onchange = (e) => { cfg.inDev = e.target.value; saveCfg(); };
    $("btnSettings").addEventListener("click", fillDevices);
    $("btnRetryGpu").onclick = () => { window.Native.invoke("retry_gpu").then(() => toast("The graphics card will be tested again on the next call", 4000)).catch(() => {}); };
    $("versionInfo").textContent = `Inturpreneur ${window.Native.version || ""} — updates are only installed when you choose.`;
    $("btnCheckUpdate").onclick = () => checkUpdate(true);
    $("btnUpdateLater").onclick = () => { $("updateBar").hidden = true; };
    $("btnUpdateNow").onclick = () => {
      if (!pendingUpdate) return;
      if (state !== "idle") { toast("Finish the call before updating", 4000); return; }
      $("btnUpdateNow").disabled = true; $("btnUpdateLater").disabled = true;
      $("updateText").textContent = "Downloading the update…";
      window.Native.invoke("install_update", { info: pendingUpdate }).catch((e) => { $("updateText").textContent = "Could not update — " + e; $("btnUpdateNow").disabled = false; $("btnUpdateLater").disabled = false; });
    };
    $("cfgLight").checked = !!cfg.light;
    $("cfgLight").onchange = (e) => { cfg.light = e.target.checked; saveCfg(); toast(cfg.light ? "Light mode: applies from the next call" : "Full accuracy: applies from the next call", 3500); };
    $("btnFreeGpu").onclick = () => { window.Native.invoke("free_gpu").then(() => toast("Graphics card released — the call continues with the fast engine", 4000)).catch(() => {}); };
    $("btnCleanup").onclick = async () => {
      try { const r = await window.Native.invoke("cleanup"); toast(r.freed_mb ? `Cleaned up ${r.freed_mb} MB` : "Nothing to clean up", 3000); } catch { /* */ }
      renderStorage();
    };
    $("cfgMask").checked = cfg.mask;
    $("cfgMask").onchange = (e) => { cfg.mask = e.target.checked; saveCfg(); if (session) renderKeys(); };
    $("btnCopyNotes").onclick = () => $("notes").value.trim() && copy($("notes").value);

    $("simForm").onsubmit = (e) => {
      e.preventDefault();
      const v = $("simInput").value; if (!v.trim()) return;
      if (!session) { session = freshSession(); if (!t0) { t0 = Date.now(); pausedMs = 0; } }
      if (state === "idle") $("btnStop").disabled = false;
      handleFinal(v, cfg.lang === "auto" ? (/\b(the|and|my|is|you|i|to|of)\b/i.test(v) ? "en" : "es") : langOf()); $("simInput").value = "";
      $("btnStop").disabled = false;
    };

    // Buscador: cualquier palabra (aunque no se haya mencionado), tolera errores ("mortgag"), y si no está en el
    // glosario la traduce con el traductor offline y permite guardarla en tus términos.
    let searchT, searchSeq = 0;
    $("glossSearch").oninput = (e) => {
      clearTimeout(searchT);
      const raw = e.target.value.trim(), q = strip(raw);
      const box = $("glossResults");
      if (q.length < 2) { box.innerHTML = ""; return; }
      const qw = q.split(/\s+/).filter((w) => w.length >= 2);
      const scoreOf = (g) => {
        const words = strip(`${g.t} ${g.tr}`).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
        let sc = 0;
        for (const w of qw) {
          if (words.includes(w)) sc += 3;
          else if (words.some((x) => x.startsWith(w))) sc += 2;
          else if (w.length >= 5 && words.some((x) => Math.abs(x.length - w.length) <= 2 && lev(x, w) <= 2)) sc += 1;
          else if (strip(g.d || "").includes(w)) sc += 0.5;
          else return 0;
        }
        if (strip(String(g.t).split(" / ")[0]).startsWith(q) || strip(String(g.tr).split(",")[0]).startsWith(q)) sc += 2;
        return sc;
      };
      const res = glossary.map((g) => [g, scoreOf(g)]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 20).map((x) => x[0]);
      // lo escrito SIEMPRE se traduce con el traductor offline (arriba), y debajo las fichas del glosario que coinciden
      // (antes solo se traducía si no había fichas, y una palabra sin acento se tomaba siempre como inglés)
      const lookup = !!cfg.translate;
      box.innerHTML = (lookup ? `<div id="lookupRow" class="lookup"><span class="empty">Translating “${esc(raw)}”…</span></div>` : "") + res.map((g) => termHTML(g)).join("") + (!lookup && !res.length ? `<p class="empty">No results.</p>` : "");
      if (!lookup) return;
      const seq = ++searchSeq;
      searchT = setTimeout(async () => {
        // idioma: con acento/ñ es español; si no, se prueba el más probable y, si sale igual, el otro ("perro", "cosigner")
        const accent = /[ñáéíóú¿¡ü]/i.test(raw);
        const first = accent || detectTextLang(raw + " ") === "es" ? "es" : "en";
        let from = first, t = await translate(raw, from);
        if (!accent && (!t || strip(t).replace(/[^\p{L}\p{N}\s]/gu, "").trim() === q.replace(/[^\p{L}\p{N}\s]/gu, "").trim())) {
          const other = first === "en" ? "es" : "en";
          const t2 = await translate(raw, other);
          if (t2 && strip(t2).replace(/[^\p{L}\p{N}\s]/gu, "").trim() !== q.replace(/[^\p{L}\p{N}\s]/gu, "").trim()) { from = other; t = t2; }
        }
        const row = $("lookupRow");
        if (seq !== searchSeq || !row) return;
        if (!t || strip(t) === q) { row.innerHTML = res.length ? "" : `<p class="empty">No results.</p>`; return; }
        row.innerHTML = `<span class="lk-l">${from === "en" ? "EN → ES" : "ES → EN"}</span> <b>${esc(raw)}</b> → <span class="tr">${esc(t)}</span> <button type="button" class="btn ghost tiny" data-add="1" title="Save it with this (or your own) translation">+ My terms</button>`;
        row.querySelector("[data-add]").onclick = () => {
          openVocab("tr");
          $("termEn").value = from === "en" ? raw : t; $("termEs").value = from === "en" ? t : raw; $("termEs").focus();
        };
      }, 350);
    };

    $("fileGloss").onchange = async (e) => { const f = e.target.files[0]; if (f) $("pasteGloss").value = await f.text(); };
    $("btnImport").onclick = () => {
      try {
        const items = parseGlossary($("pasteGloss").value);
        if (!items.length) { $("glossInfo").textContent = "No valid rows found."; return; }
        const prev = store.get("inturp.gloss", null);
        const replace = $("cfgReplace").checked;
        const merged = replace ? items : (prev ? prev.items : []).concat(items);
        store.set("inturp.gloss", { replace: replace || !!(prev && prev.replace), items: merged });
        loadGlossary();
        $("glossInfo").textContent = `Imported ${items.length} entries · active glossary: ${glossary.length}.`;
        $("pasteGloss").value = ""; $("fileGloss").value = "";
      } catch (err) { $("glossInfo").textContent = "Read error: " + err.message; }
    };
    $("btnResetGloss").onclick = () => { store.del("inturp.gloss"); loadGlossary(); };

    document.addEventListener("keydown", (e) => {
      if (!e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "s") { e.preventDefault(); start(); }
      else if (k === "p") { e.preventDefault(); pause(); }
      else if (k === "e") { e.preventDefault(); stop(false); }
      else if (k === "l") { e.preventDefault(); swapLang(); }
    });
    // Si se cierra o recarga la pestaña, todo se descarta.
    window.addEventListener("pagehide", () => { stopRecognition(); session = null; $("notes").value = ""; });
  }

  buildFixes();
  loadGlossary();
  bind();
  renderCards();
  setState("idle");
  // Primer uso: descarga una sola vez los modelos de voz y traducción (con progreso). Después todo funciona sin internet.
  // La descarga corre en el núcleo; aquí solo se muestra el avance y el resultado (evento "setup").
  function prepareModels() {
    window.Native.invoke("models_ready", { light: !!cfg.light }).then((ok) => {
      if (ok) return;
      notice("Setting up for first use — downloading the speech and translation engines (one time only)…");
      window.Native.invoke("prepare_models", { light: !!cfg.light }).catch(() => {});
    }).catch(() => {});
  }
  prepareModels();
  window.Native.listen(onUpdate, "update");
  setTimeout(() => checkUpdate(false), 4000);   // una vez al abrir; nunca en segundo plano
  // ¿la sesión anterior se cerró de golpe? (solo se sabe la etapa, nunca el contenido)
  const lastStage = (window.__INTURP_BOOT || {}).lastStage;
  if (lastStage) notice(/graphics card/.test(lastStage)
    ? "The app closed unexpectedly last time while using the graphics card. For safety it now uses the processor. You can try the graphics card again in Settings."
    : /audio|microphone/.test(lastStage)
      ? `The app closed unexpectedly last time while ${lastStage}. Try another device in Settings → System audio, or choose “Microphone”.`
      : `The app closed unexpectedly last time (${lastStage}). If it happens again, open Settings → Copy diagnostics and send it.`, true);
  // Gancho mínimo para pruebas automáticas (no expone datos de llamadas).
  // Solo pruebas (CI de Windows, variable INTURP_TEST_REPORT): traduce dentro de la ventana real con el
  // traductor local y reporta el resultado o el error. Sin esa variable no se ejecuta.
  if ((window.__INTURP_BOOT || {}).testReport) {
    const errs = [];
    window.addEventListener("error", (e) => errs.push(String(e.message || e.error)));
    window.addEventListener("unhandledrejection", (e) => errs.push("promise: " + String(e.reason && (e.reason.stack || e.reason))));
    (async () => {
      const r = { native: !!(window.Native && window.Native.available), crossOriginIsolated: self.crossOriginIsolated, secure: self.isSecureContext, sab: typeof SharedArrayBuffer !== "undefined" };
      const t0 = performance.now();
      try {
        const out = await Promise.race([window.Native.invoke("translate", { text: "Hello, how are you today?", from: "en" }), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout 120 s")), 120000))]);
        r.en_es = out;
        r.es_en = await window.Native.invoke("translate", { text: "Mi seguro no pagó la cuenta del hospital.", from: "es" });
        r.ui = await translate("The adjuster will call you tomorrow.", "en");
      } catch (e) { r.error = String(e && (e.stack || e.message || e)); }
      r.ms = Math.round(performance.now() - t0);
      r.errors = errs;
      window.Native.invoke("test_report", { data: JSON.stringify(r, null, 2) }).catch(() => {});
    })();
  }

  window.__inturp = { transcriptText, leadDomain, prefCandidates, applyTopic, quickStats: () => (session && session.quick ? [...session.quick.values()].map((q) => ({ heard: q.heard, correct: q.correct, dom: q.dom, n: q.n })) : null), analyze, suggestionsFor, parseGlossary, translate, translateRaw, darSolo, handleFinalRaw: (t, l, c) => { if (!session) session = freshSession(); handleFinal(t, l, null, c); }, handleFinal: (t) => { if (!session) session = freshSession(); handleFinal(t); }, handleFinalOpts: (t, l, o) => { if (!session) session = freshSession(); handleFinal(t, l, null, 0.95, o || {}); }, dropOverlap, collapseRepeatNum, capNames, nameWords, splitSentences, fixPronouns, fixHours, fixOrdinals, wipe: () => { stop(true); wipe(); } };
})();
