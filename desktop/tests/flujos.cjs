// SOLO PRUEBAS: flujos de uso real sobre la interfaz + núcleo (puente de prueba).
// Dos llamadas seguidas, Pause/Resume, corregir idioma de una fila, Free GPU, End mientras arranca, clics rápidos.
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const root = path.join(__dirname, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 8900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const res = []; const check = (k, ok, info) => { res.push({ k, ok: !!ok }); console.log(`${ok ? "✔" : "✘"} ${k}${info !== undefined ? " — " + JSON.stringify(info).slice(0, 220) : ""}`); };
(async () => {
  const bridge = spawn(path.join(root, "target/release/inturp-bridge"), [String(PORT), path.join(root, "tests/audio/mixto_banco.wav")], { env: { ...process.env, MALLOC_ARENA_MAX: "1", INTURP_HOME: process.env.INTURP_HOME || "/home/user/inthome" }, stdio: ["ignore", "ignore", "inherit"] });
  await sleep(800);
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; page.on("pageerror", (e) => errors.push(String(e))); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(() => {
    const call = (cmd, args) => fetch("/invoke/" + cmd, { method: "POST", body: JSON.stringify(args || {}) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.result; });
    window.__TAURI__ = { core: { invoke: call }, event: { listen: (n, cb) => { if (n !== "core") return Promise.resolve(() => {}); let next = 0; (async () => { for (;;) { try { const r = await (await fetch("/poll?after=" + next)).json(); next = r.next; for (const ev of r.events) cb({ payload: ev }); } catch { await new Promise((z) => setTimeout(z, 300)); } } })(); return Promise.resolve(() => {}); } } };
    window.__INTURP_BOOT = { cfg: {}, modelsBase: "/models/" };
  });
  await page.goto(BASE + "/", { timeout: 30000 }).catch(() => page.goto(BASE + "/", { timeout: 60000 }));   // reintento: a veces el primer intento no carga
  const rows = () => page.$$eval("#transcript .trow", (r) => r.length);
  const status = () => page.$eval("#status", (e) => e.textContent);
  page.on("dialog", (d) => d.accept());

  // 1) primera llamada: Start → texto → Pause → Resume → End
  await page.click("#btnStart");
  await page.waitForFunction(() => document.querySelectorAll("#transcript .trow").length >= 1, null, { timeout: 40000 }).catch(() => {});
  check("1ª llamada: aparece texto", (await rows()) >= 1, await rows());
  await page.click("#btnPause"); await sleep(600);
  check("Pause: estado Paused", (await status()) === "Paused", await status());
  const rp = await rows(); await sleep(2500);
  check("Pause: no llegan frases nuevas", (await rows()) <= rp + 1, [rp, await rows()]);
  await page.click("#btnPause"); await sleep(800);
  check("Resume: estado Listening", (await status()) === "Listening", await status());
  await sleep(9000);
  // corregir el idioma de una fila (botón EN/ES)
  const flip = await page.$("#transcript .trow .lang");
  if (flip) {
    const before = await flip.textContent(); await flip.click(); await sleep(400);
    const after = await page.$eval("#transcript .trow .lang", (e) => e.textContent);
    check("Corregir idioma de una fila (EN⇄ES)", before !== after, [before, after]);
  }
  await page.click("#btnStop").then(() => page.click("#btnEndYes", { timeout: 1000 }).catch(() => {})); await sleep(2500);
  check("End: todo borrado", (await rows()) === 0 && (await status()) === "Idle", [await rows(), await status()]);
  const rssEnd1 = await page.evaluate(() => window.__TAURI__.core.invoke("test_rss"));

  // 2) segunda llamada seguida (los modelos se vuelven a cargar desde el disco)
  await page.click("#btnStart");
  await page.waitForFunction(() => document.querySelectorAll("#transcript .trow").length >= 1, null, { timeout: 40000 }).catch(() => {});
  check("2ª llamada seguida: vuelve a transcribir", (await rows()) >= 1, await rows());
  // Free GPU durante la llamada: la llamada sigue
  await page.evaluate(() => window.__TAURI__.core.invoke("free_gpu")); await sleep(5000);
  check("Free GPU: la llamada sigue", (await status()) === "Listening", await status());
  await page.click("#btnStop").then(() => page.click("#btnEndYes", { timeout: 1000 }).catch(() => {})); await sleep(2000);

  // 3) End mientras arranca y clics rápidos
  await page.click("#btnStart"); await sleep(50); await page.click("#btnStop").then(() => page.click("#btnEndYes", { timeout: 1000 }).catch(() => {})).catch(() => {}); await sleep(2500);
  check("End justo después de Start: queda en Idle", (await status()) === "Idle" && (await rows()) === 0, [await status(), await rows()]);
  for (let i = 0; i < 3; i++) { await page.click("#btnStart").catch(() => {}); await sleep(300); await page.click("#btnStop").then(() => page.click("#btnEndYes", { timeout: 1000 }).catch(() => {})).catch(() => {}); await sleep(300); }
  await sleep(2500);
  check("Clics rápidos Start/End: sin bloqueo", (await status()) === "Idle", await status());
  await page.click("#btnStart");
  await page.waitForFunction(() => document.querySelectorAll("#transcript .trow").length >= 1, null, { timeout: 40000 }).catch(() => {});
  check("Después de los clics rápidos todavía transcribe", (await rows()) >= 1, await rows());
  await page.click("#btnStop").then(() => page.click("#btnEndYes", { timeout: 1000 }).catch(() => {})); await sleep(3000);
  const rssEnd2 = await page.evaluate(() => window.__TAURI__.core.invoke("test_rss"));
  check("Memoria tras varias llamadas no crece", rssEnd2 < rssEnd1 + 60, [rssEnd1, rssEnd2]);
  check("Sin errores de JavaScript", errors.length === 0, errors.slice(0, 4));
  await browser.close(); bridge.kill();
  const bad = res.filter((r) => !r.ok);
  console.log(bad.length ? "FALLARON: " + bad.map((r) => r.k).join("; ") : "TODO OK");
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
