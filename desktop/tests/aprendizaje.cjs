// SOLO PRUEBAS: aprendizaje local sin IA (CLAUDE.md §4c.6).
// Corrige "adjustor" → "adjuster" (una vez a mano y otra sola) (doble clic) en una llamada de seguros, presiona End y verifica que:
// pregunte si se guarda, guarde SOLO el par de palabras con su tema, y se aplique solo en llamadas de ese tema.
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const root = path.join(__dirname, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9500 + Math.floor(Math.random() * 90), BASE = `http://127.0.0.1:${PORT}`;
const res = []; const check = (k, ok, info) => { res.push({ k, ok: !!ok }); console.log(`${ok ? "✔" : "✘"} ${k}${info !== undefined ? " — " + JSON.stringify(info).slice(0, 260) : ""}`); };
(async () => {
  const bridge = spawn(path.join(root, "target/release/inturp-bridge"), [String(PORT), path.join(root, "tests/audio/en_seguros.wav")], { env: { ...process.env, MALLOC_ARENA_MAX: "1", INTURP_HOME: process.env.INTURP_HOME || "/home/user/inthome" }, stdio: ["ignore", "ignore", "inherit"] });
  await sleep(1500);
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    const call = (cmd, args) => fetch("/invoke/" + cmd, { method: "POST", body: JSON.stringify(args || {}) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.result; });
    window.__TAURI__ = { core: { invoke: call }, event: { listen: () => Promise.resolve(() => {}) } };
    window.__INTURP_BOOT = { cfg: {}, modelsBase: "/models/" };
  });
  await page.goto(BASE + "/", { timeout: 30000 }).catch(() => page.goto(BASE + "/", { timeout: 60000 }));   // reintento: a veces el primer intento no carga
  page.on("dialog", (d) => (d.type() === "prompt" ? d.accept("adjuster") : d.accept()));
  // como el usuario: escribe en "Test without audio" y presiona Enter (eso también habilita End)
  const say = async (t) => { await page.fill("#simInput", t); await page.press("#simInput", "Enter"); await sleep(150); };
  // doble clic sobre una palabra de la última fila (selecciona la palabra, como haría el usuario)
  const fixWord = (word) => page.evaluate((w) => {
    const row = [...document.querySelectorAll("#transcript .trow")].pop();
    const cell = row.querySelector(".cell.orig");
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    let n; while ((n = walker.nextNode())) { const i = n.textContent.indexOf(w); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); break; } }
    cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  }, word);
  // llamada de seguros
  await say("I had a car accident and I need to talk about my insurance policy.");
  await sleep(2800);
  await say("The adjustor will call you tomorrow");
  await sleep(300); await fixWord("adjustor"); await sleep(500);
  const row1 = await page.evaluate(() => [...document.querySelectorAll("#transcript .trow")].pop().querySelector(".cell.orig").textContent);
  check("corrección rápida con doble clic", /The adjuster will call/.test(row1), row1);
  await sleep(2800);
  await say("Your adjustor approved the estimate of 4578");
  await sleep(500);
  const row2 = await page.evaluate(() => [...document.querySelectorAll("#transcript .trow")].pop().querySelector(".cell.orig").textContent);
  check("en la misma llamada se aplica sola", /Your adjuster approved/.test(row2), row2);
  console.log("correcciones de la llamada:", JSON.stringify(await page.evaluate(() => window.__inturp.quickStats())));
  // End → pregunta si se guarda
  await page.click("#btnStop").then(() => page.click("#btnEndYes", { timeout: 1000 }).catch(() => {})); await sleep(800);
  const dlg = await page.evaluate(() => ({ open: document.getElementById("dlgLearn").open, text: document.getElementById("learnList").textContent.replace(/\s+/g, " ").trim() }));
  check("al presionar End pregunta si guarda la corrección repetida", dlg.open && /adjustor\s*→\s*adjuster/.test(dlg.text) && /Insurance/.test(dlg.text), dlg);
  const wiped = await page.evaluate(() => document.querySelectorAll("#transcript .trow").length);
  check("la llamada ya se borró mientras pregunta", wiped === 0, wiped);
  await page.click("#btnLearnSave"); await sleep(800);
  const saved = JSON.parse(await page.evaluate(() => window.__TAURI__.core.invoke("test_saved_config")) || "{}");
  const fx = saved["inturp.fixes"] || [];
  check("guarda solo el par de palabras con su tema", fx.length === 1 && fx[0].heard === "adjustor" && fx[0].correct === "adjuster" && fx[0].dom === "seguros" && Object.keys(fx[0]).length === 3, fx);
  const blob = JSON.stringify(saved);
  check("la configuración no contiene frases de la llamada", !/accident|tomorrow|4578|estimate|approved/i.test(blob));
  // nueva llamada de seguros: se aplica sola
  await say("This call is about my car insurance claim and the adjuster.");
  await sleep(2800);
  await say("The adjustor is on vacation");
  const r3 = await page.evaluate(() => [...document.querySelectorAll("#transcript .trow")].pop().querySelector(".cell.orig").textContent);
  check("en otra llamada del mismo tema se aplica sola", /The adjuster is on vacation/.test(r3), r3);
  await page.click("#btnStop").then(() => page.click("#btnEndYes", { timeout: 1000 }).catch(() => {})); await sleep(600);
  // llamada médica: no se aplica
  await say("The patient has chest pain and a fever, the doctor will see her.");
  await sleep(2800);
  await say("He works as an adjustor in another city");
  const r4 = await page.evaluate(() => [...document.querySelectorAll("#transcript .trow")].pop().querySelector(".cell.orig").textContent);
  check("en una llamada de otro tema NO se aplica", /an adjustor in/.test(r4), r4);
  await page.click("#btnStop").then(() => page.click("#btnEndYes", { timeout: 1000 }).catch(() => {})); await sleep(600);
  const noAsk = await page.evaluate(() => document.getElementById("dlgLearn").open);
  check("sin correcciones repetidas no pregunta nada", !noAsk);
  check("sin errores de JavaScript", errors.length === 0, errors);
  await browser.close(); bridge.kill();
  const bad = res.filter((r) => !r.ok); console.log(bad.length ? "FALLARON: " + bad.map((r) => r.k).join("; ") : "TODO OK"); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
