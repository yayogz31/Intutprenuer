// Traduce el set de comparación (frases_mt.json) con la interfaz real de la app y guarda el resultado.
// Dos salidas: "raw" (el traductor solo) y "app" (con el tema de la llamada, tu vocabulario y la protección de datos).
// Uso: node app_mt.cjs <salida.json>      (necesita target/release/inturp-bridge y los modelos en INTURP_HOME)
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = process.argv[2] || path.join(__dirname, "salida_app.json");
const set = JSON.parse(fs.readFileSync(path.join(__dirname, "frases_mt.json"), "utf8")).casos;
const CTX = {
  seguros: { en: "I'm calling about my car insurance claim.", es: "Llamo por el reclamo de mi seguro de auto." },
  medico: { en: "This is the nurse from the doctor's office calling about your medication.", es: "Le llamo del consultorio del doctor por su medicamento." },
  bancario: { en: "Thank you for calling the bank, how can I help with your account?", es: "Llamo al banco por un cargo en mi tarjeta." },
  legal: { en: "I'm calling from your attorney's office about your court hearing.", es: "Llamo de parte de mi abogado por la audiencia en la corte." },
};
const PORT = 9400 + Math.floor(Math.random() * 90), BASE = `http://127.0.0.1:${PORT}`;
(async () => {
  const bridge = spawn(path.join(root, "target/release/inturp-bridge"), [String(PORT), path.join(root, "tests/audio/en_seguros.wav")], { env: { ...process.env, INTURP_HOME: process.env.INTURP_HOME || "/home/user/inthome" }, stdio: ["ignore", "ignore", "inherit"] });
  await sleep(800);
  const browser = await chromium.launch(); const page = await browser.newPage();
  await page.addInitScript(() => {
    const call = (cmd, args) => fetch("/invoke/" + cmd, { method: "POST", body: JSON.stringify(args || {}) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.result; });
    window.__TAURI__ = { core: { invoke: call }, event: { listen: () => Promise.resolve(() => {}) } };
    window.__INTURP_BOOT = { cfg: {}, modelsBase: "/models/" };
  });
  await page.goto(BASE + "/", { timeout: 30000 }).catch(() => page.goto(BASE + "/", { timeout: 60000 }));   // reintento: a veces el primer intento no carga
  page.on("dialog", (d) => d.dismiss());
  const res = { raw: {}, app: {}, ms: {} };
  for (const c of set) {
    await page.evaluate(() => window.__inturp.wipe());
    const ctx = CTX[c.tema] && CTX[c.tema][c.lang];
    if (ctx) { await page.evaluate(([t, l]) => window.__inturp.handleFinalRaw(t, l, 0.95), [ctx, c.lang]); await sleep(2700); }
    const t0 = Date.now();
    await page.evaluate(([t, l]) => window.__inturp.handleFinalRaw(t, l, 0.95), [c.src, c.lang]);
    let xl = "";
    for (let i = 0; i < 120; i++) {
      xl = await page.evaluate(() => { const r = [...document.querySelectorAll("#transcript .trow")].pop(); const x = r && r.querySelector(".cell.xl"); return x && !x.classList.contains("pending") ? x.textContent : ""; });
      if (xl) break; await sleep(50);
    }
    res.ms[c.id] = Date.now() - t0;
    res.app[c.id] = xl;
    res.raw[c.id] = await page.evaluate(([t, l]) => window.Native.invoke("translate", { text: t, from: l }), [c.src, c.lang]);
    process.stdout.write(".");
  }
  await browser.close(); bridge.kill();
  fs.writeFileSync(out, JSON.stringify(res, null, 1));
  console.log("\nGuardado en " + out);
})().catch((e) => { console.error(e); process.exit(2); });
