// Set fijo de frases de prueba (CLAUDE.md §4c.1): corre cada frase por la interfaz real (con su tema),
// la traduce con el traductor real (Bergamot) y verifica lo que debe y no debe aparecer y que no se pierdan datos.
// Compara con la referencia (frases/referencia.json): si una frase que pasaba ahora falla, termina con error.
// Uso: node frases.cjs [--aceptar] [--solo=id,id] [--paralelo=2]   (--aceptar guarda este resultado como nueva referencia;
//      --paralelo: reparte las frases entre varias ventanas independientes, cada una con su propio puente)
// MALLOC_ARENA_MAX=1: solo Linux; sin eso, glibc retiene memoria por cada hilo del puente y el set largo la agota
// (medido: 1.4 GB en 31 frases frente a 250–360 MB estables).
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const solo = (process.argv.find((a) => a.startsWith("--solo=")) || "").slice(7).split(",").filter(Boolean);
const set = JSON.parse(fs.readFileSync(process.env.FRASES || path.join(__dirname, "frases/frases.json"), "utf8")).casos.filter((c) => !solo.length || solo.includes(c.id));
const refFile = path.join(__dirname, "frases/referencia.json");
const PARALELO = Math.max(1, +(process.argv.find((a) => a.startsWith("--paralelo=")) || "").slice(11) || 2);
const PORT0 = 9300 + Math.floor(Math.random() * 90);
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const has = (text, alts) => alts.split("|").some((a) => norm(text).includes(norm(a)));
async function correr(casos, PORT, results) {
  const BASE = `http://127.0.0.1:${PORT}`;
  const bridge = spawn(path.join(root, "target/release/inturp-bridge"), [String(PORT), path.join(root, "tests/audio/en_seguros.wav")], { env: { ...process.env, MALLOC_ARENA_MAX: "1", INTURP_HOME: process.env.INTURP_HOME || "/home/user/inthome" }, stdio: ["ignore", "ignore", "inherit"] });
  process.on("exit", () => bridge.kill());   // si algo falla a la mitad, el puente no se queda abierto ocupando memoria
  await sleep(800);
  const browser = await chromium.launch(); const page = await browser.newPage();
  await page.addInitScript(() => {
    const call = (cmd, args) => fetch("/invoke/" + cmd, { method: "POST", body: JSON.stringify(args || {}) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.result; });
    window.__TAURI__ = { core: { invoke: call }, event: { listen: () => Promise.resolve(() => {}) } };
    window.__INTURP_BOOT = { cfg: {}, modelsBase: "/models/" };
  });
  await page.goto(BASE + "/", { timeout: 30000 }).catch(() => page.goto(BASE + "/", { timeout: 60000 }));   // reintento: a veces el primer intento no carga
  page.on("dialog", (d) => d.dismiss());
  for (const c of casos) {
    await page.evaluate(() => window.__inturp.wipe());
    // contexto: "frase" (mismo idioma) o ["frase", "en"|"es"] (p. ej. el médico habla en inglés y el paciente en español)
    for (const ctx of c.contexto || []) await page.evaluate(([t, l]) => window.__inturp.handleFinalRaw(t, l, 0.95), Array.isArray(ctx) ? ctx : [ctx, c.lang]);
    await sleep(c.contexto && c.contexto.length ? 2700 : 50);   // filas separadas
    await page.evaluate(([t, l]) => window.__inturp.handleFinalRaw(t, l, 0.95), [c.texto, c.lang]);
    let xl = "";
    for (let i = 0; i < 80; i++) {
      xl = await page.evaluate(() => { const r = [...document.querySelectorAll("#transcript .trow")].pop(); const x = r && r.querySelector(".cell.xl"); return x && !x.classList.contains("pending") ? x.textContent : ""; });
      if (xl) break; await sleep(250);
    }
    const dom = await page.evaluate(() => window.__inturp.leadDomain());
    const fails = [];
    if (c.tema !== "general" && dom !== c.tema) fails.push(`tema detectado "${dom}" (esperado "${c.tema}")`);
    if (!xl) fails.push("sin traducción");
    for (const d of c.debe || []) if (!has(xl, d)) fails.push(`falta "${d}"`);
    for (const d of c.no_debe || []) if (has(xl, d)) fails.push(`no debe "${d}"`);
    for (const d of c.datos || []) if (!has(xl.replace(/\s+/g, " "), d)) fails.push(`dato perdido "${d}"`);
    results[c.id] = { ok: !fails.length, traduccion: xl, fallas: fails };
    console.log(`${fails.length ? "✘" : "✔"} ${c.id.padEnd(7)} ${c.texto}\n          → ${xl}${fails.length ? "\n          " + fails.join("; ") : ""}`);
  }
  await browser.close(); bridge.kill();
}
(async () => {
  const parcial = {};
  await Promise.all(Array.from({ length: PARALELO }, (_, i) => correr(set.filter((_c, k) => k % PARALELO === i), PORT0 + i, parcial)));
  const results = Object.fromEntries(set.map((c) => [c.id, parcial[c.id]]));   // siempre en el orden del archivo
  const ref = fs.existsSync(refFile) ? JSON.parse(fs.readFileSync(refFile, "utf8")) : {};
  const passed = Object.values(results).filter((r) => r.ok).length;
  const regress = Object.keys(results).filter((k) => ref[k] && ref[k].ok && !results[k].ok);
  if (solo.length) { console.log("(solo algunas frases: no se guarda el resultado)"); process.exit(regress.length ? 1 : 0); }
  const improved = Object.keys(results).filter((k) => ref[k] && !ref[k].ok && results[k].ok);
  console.log(`\nResultado: ${passed}/${set.length} frases correctas` + (Object.keys(ref).length ? ` (referencia: ${Object.values(ref).filter((r) => r.ok).length})` : ""));
  if (improved.length) console.log("Mejoraron: " + improved.join(", "));
  if (regress.length) console.log("EMPEORARON (no se entrega): " + regress.join(", "));
  fs.writeFileSync(path.join(__dirname, "frases/ultimo.json"), JSON.stringify(results, null, 1));
  if (process.argv.includes("--aceptar") && !solo.length) { fs.writeFileSync(refFile, JSON.stringify(results, null, 1)); console.log("Guardado como referencia."); }
  process.exit(regress.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
