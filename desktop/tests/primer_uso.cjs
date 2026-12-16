// SOLO PRUEBAS: primer uso desde una carpeta vacía. La interfaz pide la descarga única de modelos
// (servidor local de prueba con cortes de conexión), espera "Ready", y luego hace una llamada completa.
// Uso: INTURP_HOME=<vacía> INTURP_TEST_MIRROR=http://127.0.0.1:PUERTO/ node primer_uso.cjs
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const root = path.join(__dirname, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9100 + Math.floor(Math.random() * 90), BASE = `http://127.0.0.1:${PORT}`;
const res = []; const check = (k, ok, info) => { res.push({ k, ok: !!ok }); console.log(`${ok ? "✔" : "✘"} ${k}${info !== undefined ? " — " + JSON.stringify(info).slice(0, 240) : ""}`); };
(async () => {
  const bridge = spawn(path.join(root, "target/release/inturp-bridge"), [String(PORT), path.join(root, "tests/audio/en_seguros.wav")], { env: process.env, stdio: ["ignore", "ignore", "inherit"] });
  await sleep(800);
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    const call = (cmd, args) => fetch("/invoke/" + cmd, { method: "POST", body: JSON.stringify(args || {}) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.result; });
    window.__TAURI__ = { core: { invoke: call }, event: { listen: (n, cb) => { if (n !== "core") return Promise.resolve(() => {}); let next = 0; (async () => { for (;;) { try { const r = await (await fetch("/poll?after=" + next)).json(); next = r.next; for (const ev of r.events) cb({ payload: ev }); } catch { await new Promise((z) => setTimeout(z, 300)); } } })(); return Promise.resolve(() => {}); } } };
    window.__INTURP_BOOT = { cfg: {}, modelsBase: "/models/" };
  });
  await page.goto(BASE + "/", { timeout: 30000 }).catch(() => page.goto(BASE + "/", { timeout: 60000 }));   // reintento: a veces el primer intento no carga
  await sleep(1500);
  const n1 = await page.$eval("#notice", (e) => (e.hidden ? "" : e.textContent));
  check("primer uso: aparece el aviso de preparación", /Setting up|Downloading/.test(n1), n1);
  let seen = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    const n = await page.$eval("#notice", (e) => (e.hidden ? "" : e.textContent));
    if (n) seen.add(n.replace(/\d+%/, "%"));
    const toast = await page.$eval("#toast", (e) => (e.hidden ? "" : e.textContent));
    if (/Ready/.test(toast) || /Could not finish/.test(n)) break;
    await sleep(300);
  }
  const ready = await page.evaluate(() => window.__TAURI__.core.invoke("models_ready", { light: false }));
  check("descarga completa (con cortes de conexión) y aviso 'Ready'", ready, [...seen].slice(0, 6));
  check("el aviso de descarga desaparece al terminar", !(await page.$eval("#notice", (e) => !e.hidden)));
  await page.click("#btnStart");
  await page.waitForFunction(() => document.querySelectorAll("#transcript .trow").length >= 2, null, { timeout: 90000 }).catch(() => {});
  await sleep(25000);
  const rows = await page.$$eval("#transcript .trow", (rs) => rs.map((r) => [(r.querySelector(".cell.orig") || r).textContent, (r.querySelector(".cell.xl") || {}).textContent]));
  check("llamada: hay texto", rows.length >= 2, rows.map((r) => r[0]));
  check("llamada: hay traducción (modelos de traducción recién descargados)", rows.some((r) => r[1] && r[1].trim()), rows.map((r) => r[1]));
  page.once("dialog", (d) => d.accept()); await page.click("#btnStop").then(() => page.click("#btnEndYes", { timeout: 1000 }).catch(() => {})); await sleep(1500);
  const diag = await page.evaluate(() => window.__TAURI__.core.invoke("diagnostics"));
  check("diagnóstico registra cada descarga verificada", (diag.match(/SHA-256 ok/g) || []).length >= 5, diag.split("\n").filter((l) => /download|setup/.test(l)).slice(0, 12));
  check("sin errores de JavaScript", errors.length === 0, errors);
  await browser.close(); bridge.kill();
  const bad = res.filter((r) => !r.ok); console.log(bad.length ? "FALLARON: " + bad.map((r) => r.k).join("; ") : "TODO OK"); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
