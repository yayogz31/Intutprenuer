// SOLO PRUEBAS: capturas de la interfaz con una llamada simulada (datos inventados), en claro y oscuro y en varios
// anchos, para revisar el diseño. Uso: node capturas.cjs <carpeta_salida>
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const root = path.join(__dirname, "..");
const out = process.argv[2] || "/tmp";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9600 + Math.floor(Math.random() * 90), BASE = `http://127.0.0.1:${PORT}`;
(async () => {
  const bridge = spawn(path.join(root, "target/release/inturp-bridge"), [String(PORT), path.join(root, "tests/audio/en_seguros.wav")], { env: { ...process.env, MALLOC_ARENA_MAX: "1", INTURP_HOME: process.env.INTURP_HOME || "/home/user/inthome" }, stdio: ["ignore", "ignore", "ignore"] });
  await sleep(800);
  const browser = await chromium.launch();
  const problems = [];
  for (const scheme of ["light", "dark"]) {
    for (const [w, h] of [[1536, 842], [1280, 800], [1920, 1057], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 1 });
      page.on("pageerror", (e) => problems.push(`${scheme} ${w}: ${e}`));
      await page.addInitScript(() => {
        const call = (cmd, args) => fetch("/invoke/" + cmd, { method: "POST", body: JSON.stringify(args || {}) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.result; });
        window.__TAURI__ = { core: { invoke: call }, event: { listen: () => Promise.resolve(() => {}) } };
        window.__INTURP_BOOT = { cfg: {}, modelsBase: "/models/" };
      });
      await page.goto(BASE + "/", { timeout: 60000 });
      const say = (t, l) => page.evaluate(([t, l]) => window.__inturp.handleFinalRaw(t, l, 0.95), [t, l]);
      await say("Thank you for calling the pharmacy, this is Mark. How can I help you?", "en"); await sleep(2700);
      await say("Hola, llamo porque ya no me quedan resurtidos de mi receta de metformina.", "es"); await sleep(2700);
      await say("Sure. Can you give me the prescription number and your date of birth?", "en"); await sleep(2700);
      await say("Sí, es 4815162 y nací el 3 de enero de 1972.", "es"); await sleep(2700);
      await say("Your copay will be $20.23 and the delivery is free.", "en");
      await sleep(3500);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 1) problems.push(`${scheme} ${w}: desborde horizontal ${over}px`);
      await page.screenshot({ path: path.join(out, `ui_${scheme}_${w}.png`) });
      if (w === 1536) { await page.click("#btnSettings").catch(() => {}); await sleep(400); await page.screenshot({ path: path.join(out, `ui_${scheme}_settings.png`) }); }
      await page.close();
    }
  }
  await browser.close(); bridge.kill();
  console.log(problems.length ? "PROBLEMAS:\n" + problems.join("\n") : "Sin desbordes ni errores de JavaScript");
})().catch((e) => { console.error(e); process.exit(2); });
