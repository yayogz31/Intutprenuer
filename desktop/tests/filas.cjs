// SOLO PRUEBAS: cómo se arman las filas de la transcripción (errores reales de la prueba del usuario, 0.3.5).
// - Una oración que se pausa a la mitad ("…the DTaP, IPV," + "MMR and chickenpox vaccines.") queda en UNA fila.
// - "which will take one to two days." (continuación en minúscula) no se marca como pregunta y se une a su fila.
// - El modelo preciso que repite el número anterior ("19" + "19 At his age") no duplica el número,
//   pero un número que de verdad se dijo dos veces ("555" + "555 1234") se conserva.
// - Pronombres: si se habla de un niño ("his tonsils"), "give her" → "give him".
// Uso: node filas.cjs
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const root = path.join(__dirname, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9400 + Math.floor(Math.random() * 90), BASE = `http://127.0.0.1:${PORT}`;
const res = []; const check = (k, ok, info) => { res.push(!!ok); console.log(`${ok ? "✔" : "✘"} ${k}${info !== undefined ? " — " + JSON.stringify(info).slice(0, 240) : ""}`); };
(async () => {
  const bridge = spawn(path.join(root, "target/release/inturp-bridge"), [String(PORT), path.join(root, "tests/audio/en_seguros.wav")], { env: { ...process.env, MALLOC_ARENA_MAX: "1", INTURP_HOME: process.env.INTURP_HOME || "/home/user/inthome" }, stdio: ["ignore", "ignore", "inherit"] });
  await sleep(800);
  const browser = await chromium.launch(); const page = await browser.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    const call = (cmd, args) => fetch("/invoke/" + cmd, { method: "POST", body: JSON.stringify(args || {}) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.result; });
    window.__TAURI__ = { core: { invoke: call }, event: { listen: (n, cb) => { if (n === "core") window.__core = (ev) => cb({ payload: ev }); return Promise.resolve(() => {}); } } };
    window.__INTURP_BOOT = { cfg: {}, modelsBase: "/models/" };
  });
  await page.goto(BASE + "/", { timeout: 30000 }).catch(() => page.goto(BASE + "/", { timeout: 60000 }));
  page.on("dialog", (d) => d.dismiss());
  const rows = () => page.$$eval("#transcript .trow", (r) => r.map((x) => ({ text: x._text, tags: [...x._tags] })));
  const say = (t, l, o) => page.evaluate(([t, l, o]) => window.__inturp.handleFinalOpts(t, l, o), [t, l, o]);

  // 1) oración abierta (termina en coma) + continuación con otro grupo del núcleo y pausa de ~3 s
  await page.evaluate(() => window.__inturp.wipe());
  await say("Do you remember the names?", "en", { group: 1 });
  await sleep(2700);
  await say("At his age, he should have received the BTAP, IPV,", "en", { group: 2 });
  await sleep(3000);
  await say("MMR and chickenpox vaccines.", "en", { group: 3 });
  let r = await rows();
  check("Oración pausada después de una coma: una sola fila", r.length === 2 && /IPV, MMR and chickenpox/.test(r[1].text), r);
  check("BTAP se corrige a DTaP (llamada médica)", /DTaP/.test(r[1].text) && !/BTAP/.test(r[1].text), r[1] && r[1].text);

  // 2) continuación en minúscula que empieza con "which": no es pregunta y va en la misma fila
  await page.evaluate(() => window.__inturp.wipe());
  await say("We'll send one specimen to a lab so they can do a culture.", "en", { group: 1 });
  await sleep(2000);
  await say("which will take one to two days.", "en", { group: 2 });
  r = await rows();
  check("\"which will take…\" se une a su oración", r.length === 1 && /culture\. which|culture, which|culture which/.test(r[0].text), r);
  check("\"which will take…\" no se marca como pregunta", r.every((x) => !x.tags.includes("duda")), r);
  const q = await page.evaluate(() => window.__inturp.analyze("Which pharmacy do you use?").question);
  check("\"Which pharmacy do you use?\" sí es pregunta", q === true, q);

  // 3) número repetido por el modelo preciso
  const d = await page.evaluate(() => [
    window.__inturp.dropOverlap("19", "19 At his age, he should", "At his age he should"),
    window.__inturp.dropOverlap("My number is 555", "555 1234", "555 1234"),
    window.__inturp.dropOverlap("He said no", "No, I don't", "No I don't"),
    window.__inturp.dropOverlap("25", "25", "25"),
  ]);
  check("\"19\" + \"19 At his age\" → \"At his age\"", d[0] === "At his age, he should", d[0]);
  check("\"555\" + \"555 1234\" se conserva (se dijo dos veces)", d[1] === "555 1234", d[1]);
  check("Palabras normales repetidas se conservan", d[2] === "No, I don't", d[2]);

  // 3b) alfabeto fonético (0.3.19): deletreos en Key info
  const ph = await page.evaluate(() => {
    const ex = (t) => { const n = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return (window.KeyInfo.extract(t, n, { now: Date.now() }).items || []).map((i) => i.label + ":" + i.value).join("|"); };
    return [ex("My last name is Sierra Mike India Tango Hotel."), ex("It's S as in Sam, M as in Mary, I as in Ida."), ex("Policy is Bravo Charlie 4 7 2 9."), ex("B de burro, A de Ana, R de Roberto."), ex("My sons are Victor and Oscar.")];
  });
  check("Alfabeto fonético: Sierra Mike India Tango Hotel → Smith", ph[0] === "Name:Smith", ph[0]);
  check("S as in Sam, M as in Mary… → SMI", ph[1] === "Spelled:SMI", ph[1]);
  check("Póliza Bravo Charlie 4 7 2 9 → BC4729", ph[2] === "Policy #:BC4729", ph[2]);
  check("B de burro, A de Ana… → BAR", ph[3] === "Spelled:BAR", ph[3]);
  check("Nombres como Victor y Oscar no se toman por deletreo", ph[4] === "", ph[4]);

  // 3c) direcciones sin "address" y memoria de la dirección (0.3.19)
  const st = await page.evaluate(() => {
    const ex = (t) => { const n = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return (window.KeyInfo.extract(t, n, { now: Date.now() }).items || []).filter((i) => i.type === "address").map((i) => i.value).join("|"); };
    return [ex("A unit will be dispatched to 4417 Mabel Road."), ex("Take 2 pills a day.")];
  });
  check("\"dispatched to 4417 Mabel Road\" → Address", st[0] === "4417 Mabel Road", st[0]);
  check("\"Take 2 pills a day\" no es dirección", st[1] === "", st[1]);
  const pe = await page.evaluate(() => {
    const ex = (t) => { const n = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return (window.KeyInfo.extract(t, n, { now: Date.now() }).items || []).map((i) => i.label + ":" + i.value).join("|"); };
    return [ex("Ok, va a ser 555-201-3344"), ex("lupitagmz4417@gmail.com")];
  });
  check("Teléfono dictado sin decir \"phone\" → Phone", pe[0] === "Phone:(555) 201-3344", pe[0]);
  check("Correo dictado sin decir \"email\" → Email", pe[1] === "Email:lupitagmz4417@gmail.com", pe[1]);
  // placas con letras (0.3.22): "su placa, es K.M. 3815 RT" → KM3815RT (antes solo "3815")
  const pl = await page.evaluate(() => {
    const ex = (t) => { const n = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return (window.KeyInfo.extract(t, n, { now: Date.now() }).items || []).map((i) => i.label + ":" + i.value).join("|"); };
    return [ex("Ya veo su placa, es K.M. 3815 RT."), ex("La placa es K M 3815 R T y el carro es azul"), ex("License plate 6TRW482.")];
  });
  check("Placa con letras con punto → KM3815RT", pl[0] === "Plate:KM3815RT", pl[0]);
  check("Placa deletreada letra por letra → KM3815RT", pl[1] === "Plate:KM3815RT", pl[1]);
  check("Placa pegada → 6TRW482", pl[2] === "Plate:6TRW482", pl[2]);
  await page.evaluate(() => window.__inturp.wipe());
  await say("La dirección es 4417 Maple Road.", "es", { group: 1 });
  await sleep(2700);
  await say("A unit will be dispatched to 4417 Mabel Road.", "en", { group: 2 });
  await sleep(2700);
  const ak = await page.evaluate(() => [...document.querySelectorAll(".key")].map((e) => e.textContent.replace(/\s+/g, " ").trim()).filter((t) => /^Address/.test(t)));
  check("La dirección corregida reemplaza a la anterior y avisa (sin duplicar)", ak.length === 1 && /4417 Mabel Road/.test(ak[0]) && /Earlier: 4417 Maple Road/.test(ak[0]), ak);

  // 3d) en Auto, una frase marcada inglés que es claramente español va a la columna ES (llamada del usuario)
  await page.evaluate(() => window.__inturp.wipe());
  await say("Yo soy el chofer, yo manejo el carro.", "en", { group: 1, auto: true });
  await say("Thank you, I will check that for you.", "en", { group: 2, auto: true });
  await say("No, not any.", "es", { group: 3, auto: true });
  await say("No, ninguno.", "es", { group: 4, auto: true });
  const lg = await page.evaluate(() => [...document.querySelectorAll("#transcript .trow")].map((r) => r._lang));
  check("Frase claramente en español marcada EN → columna ES; la inglesa sigue en EN", lg[0] === "es" && lg[1] === "en", lg);
  check("Frase claramente en inglés marcada ES (\"No, not any.\") → columna EN; \"No, ninguno\" sigue en ES", lg[2] === "en" && lg[3] === "es", lg);
  await sleep(4000);
  const tt = await page.evaluate(() => window.__inturp.transcriptText());
  check("Copy transcript: hora, idioma, original y traducción de cada fila", /ES\nYo soy el chofer, yo manejo el carro\.\n\S/.test(tt) && /EN\nThank you, I will check that for you\.\n\S/.test(tt), tt.slice(0, 200));

  // 3e) buscador: lo que se escribe siempre se traduce, en los dos sentidos (reporte del usuario, 0.3.21)
  const busca = async (w) => { await page.fill("#glossSearch", w); await sleep(4000); return page.evaluate(() => { const r = document.querySelector("#lookupRow"); return r ? r.textContent.replace(/\s+/g, " ") : ""; }); };
  const b1 = await busca("perro"), b2 = await busca("dog"), b3 = await busca("cosigner");
  check("Buscador: \"perro\" (sin acento) → dog", /ES → EN.*dog/i.test(b1), b1);
  check("Buscador: \"dog\" → perro", /EN → ES.*perro/i.test(b2), b2);
  check("Buscador: traduce aunque haya fichas (\"cosigner\" → aval)", /aval/i.test(b3), b3);
  await page.fill("#glossSearch", "");

  // 4) oraciones cortas aparte para el traductor
  const sp = await page.evaluate(() => window.__inturp.splitSentences("Could you open your mouth for me, please? Say ah. Very nice job."));
  check("\"Say ah.\" va en su propia oración", sp.length === 3 && sp[1] === "Say ah.", sp);

  // 5) pronombres
  await page.evaluate(() => window.__inturp.wipe());
  await say("Is he up to date with all his immunizations?", "en", { group: 1 });
  await sleep(2700);
  await say("His tonsils are also swollen.", "en", { group: 2 });
  const pr = await page.evaluate(() => [
    window.__inturp.fixPronouns("And you're gonna give her some fever medicine?", "¿Y le va a dar medicamento para la fiebre?"),
    window.__inturp.fixPronouns("My wife says she is tired.", "Mi esposa dice que está cansada."),
  ]);
  check("\"give her\" → \"give him\" cuando se habla de un niño", pr[0] === "And you're gonna give him some fever medicine?", pr[0]);
  check("Si el español nombra a una mujer, no se toca", pr[1] === "My wife says she is tired.", pr[1]);

  // 6) "lid" que el reconocimiento escribe "list" (reporte del usuario, 0.3.6) y horas con punto
  await page.evaluate(() => window.__inturp.wipe());
  await say("Make sure you close the list on the pill bottle tightly.", "en", { group: 1 });
  await sleep(2700);
  await say("Here is a list of your medications.", "en", { group: 2 });
  r = await rows();
  check("\"close the list\" → \"close the lid\"", /close the lid on the pill bottle/.test(r[0] && r[0].text), r[0] && r[0].text);
  check("\"a list of your medications\" no se toca", /a list of your medications/.test(r[1] && r[1].text), r[1] && r[1].text);
  const hr = await page.evaluate(() => [window.__inturp.fixHours("The conference is at 3.15 in the afternoon."), window.__inturp.fixHours("It costs 3.15 dollars.")]);
  check("\"3.15 in the afternoon\" → \"3:15\"; \"3.15 dollars\" no cambia", hr[0] === "The conference is at 3:15 in the afternoon." && hr[1] === "It costs 3.15 dollars.", hr);

  // 7) número repetido por Whisper ("5 5 Oh, I'm sorry", reporte del usuario: el narrador lo dice UNA vez) y
  //    "six" en minúscula después de una pregunta (otro turno)
  const cr = await page.evaluate(() => [
    window.__inturp.collapseRepeatNum("5 5 Oh, I'm sorry to hear that.", "5 Oh, I'm sorry to hear that."),
    window.__inturp.collapseRepeatNum("3 3", "3"),
    window.__inturp.collapseRepeatNum("My zip code is 3 3 1 0 1.", "My zip code is 33101."),
  ]);
  check("\"5 5 Oh, I'm sorry\" → \"5 Oh, I'm sorry\"; \"3 3\" → \"3\"", cr[0] === "5 Oh, I'm sorry to hear that." && cr[1] === "3", cr);
  check("Dígitos dictados \"3 3 1 0 1\" no se tocan", cr[2] === "My zip code is 3 3 1 0 1.", cr[2]);
  await page.evaluate(() => window.__inturp.wipe());
  await say("Has he had any other symptoms besides the sore throat?", "en", { group: 1 });
  await sleep(1500);
  await say("six", "en", { group: 2 });
  r = await rows();
  check("\"six\" después de una pregunta va en su propia fila", r.length === 2 && !/throat\? six/i.test(r[0].text), r);

  // 8) número dictado en pedazos con pausas largas (número inventado): una sola fila
  await page.evaluate(() => window.__inturp.wipe());
  await say("And just to confirm, the policy number that you were given is 4-2-", "en", { group: 1 });
  await sleep(3000);
  await say("318", "en", { group: 2 });
  await sleep(3000);
  await say("Seven, six.", "en", { group: 3 });
  await sleep(2500);
  await say("Yes.", "en", { group: 4 });
  r = await rows();
  check("Número de póliza dictado en pedazos: una sola fila (y \"Yes.\" aparte)", r.length === 2 && /4-2- 318 Seven, six/.test(r[0].text), r);

  const keysText = () => page.$eval("#keys", (k) => k.textContent.replace(/\s+/g, " "));
  check("Key info: el número de póliza en pedazos se guarda completo (42318 76)", /4231\s?876|42318\s?76|4231 876/.test((await keysText()).replace(/[•-]/g, "")), (await keysText()).slice(0, 300));

  // 8b) teléfono con un grupo en bucle (0.3.29, número inventado): se muestra una vez y no se pierde lo que sigue;
  //     una fila con solo un punto no aparece
  await page.evaluate(() => window.__inturp.wipe());
  await say("555 214. 214. 214. 214. 214. 214.", "en", { group: 1 });
  await say("214. 214. 214. 21 9-9-3-6.", "en", { group: 1 });
  await say(".", "en", { group: 2 });
  r = await rows();
  check("Grupo de teléfono en bucle: una sola vez, en una fila, sin perder lo que sigue", r.length === 1 && /^555 214\.? 21 9-9-3-6\.?$/.test(r[0].text), r);
  check("Key info: el teléfono en bucle no guarda el grupo repetido", !/214\D*214/.test(await keysText()), (await keysText()).slice(0, 300));
  await page.evaluate(() => window.__inturp.wipe());
  await say("My number is 555 214. 214. 9936.", "en", { group: 1 });
  r = await rows();
  check("Un grupo dicho dos veces se conserva", /214\D+214\D+9936/.test(r[0].text), r);

  // 9) dirección en pedazos (dirección inventada): misma fila, formato "2nd St" y Key info completo
  await page.evaluate(() => window.__inturp.wipe());
  await say("Yeah, I got the, the address is 482, 3RD.", "en", { group: 1 });
  await sleep(4000);
  await say("ST apartment number 5", "en", { group: 2 });
  await sleep(2700);
  await say("What's the city, state, and zip code?", "en", { group: 3 });
  await sleep(2700);
  await say("Springfield Illinois", "en", { group: 4 });
  await sleep(3000);
  await say("62704", "en", { group: 5 });
  r = await rows();
  check("Dirección en pedazos: \"482, 3rd St apartment number 5\" en una fila", r.length === 3 && /482, 3rd St apartment number 5/.test(r[0].text), r);
  check("Ciudad + código postal en una fila", r[2] && /Springfield Illinois 62704/.test(r[2].text), r[2]);
  const kt = await keysText();
  check("Key info: dirección completa (sin juntar 482 y 3 en \"4823\")", /482,? 3rd St Apartment Number 5/i.test(kt) && !/4823/.test(kt), kt.slice(0, 300));
  check("Key info: Springfield, Illinois 62704", /Springfield, Illinois 62704/i.test(kt), kt.slice(0, 300));

  // 10) temas de fila (llamada de policía del usuario, 0.3.14): "statements" de los derechos no es de banco,
  //     y un deletreo no tiene tema
  const dm = await page.evaluate(() => [
    window.__inturp.analyze("You can decide any time to exercise your rights and not answer any questions or make any statements.").doms,
    window.__inturp.analyze("Interpreter, do not say the opening statement disclosure on this call.").doms,
    window.__inturp.analyze("G-E-R-A-R-D-O").doms,
    window.__inturp.analyze("Can I get a copy of my bank statement?").doms,
  ]);
  check("\"exercise your rights … statements\": tema legal, no banco", dm[0].includes("legal") && !dm[0].includes("bancario"), dm[0]);
  check("\"opening statement\" no es de banco", !dm[1].includes("bancario"), dm[1]);
  check("Deletreo sin tema", dm[2].length === 0, dm[2]);
  check("\"bank statement\" sigue siendo de banco", dm[3].includes("bancario"), dm[3]);

  // 11) mesa de ayuda (0.3.30): el modelo preciso no puede meter inglés en una fila en español, y el ruido no llena la
  //     pantalla de "Thank you." repetidos; "Bem, correcto." es español (frases inventadas)
  const core = (ev) => page.evaluate((e) => window.__core(e), ev);
  const fin = (seg, group, lang, text) => core({ type: "final", seg, group, lang, text, conf: 0.9, words: [] });
  const ref = (seg, lang, text) => core({ type: "refined", seg, lang, text, margin: 0.5 });
  const cols = () => page.$$eval("#transcript .trow", (r) => r.map((x) => ({ text: x._text, lang: x._lang })));
  await page.evaluate(() => { window.__inturp.wipe(); window.__inturp.handleFinalOpts("Hello, sir.", "en", {}); });
  await fin(901, 901, "es", "Deme un momento,");
  await fin(902, 901, "es", "cuarenta y uno");
  await ref(902, "es", "I'm going to put that in 41, you need to get that to me please.");
  r = await cols();
  check("Fila en español con dos partes: el preciso no la cambia por inglés", r.length === 2 && r[1].lang === "es" && !/going to put/.test(r[1].text), r);
  await core({ type: "refined", seg: 902, group_segs: [901, 902], lang: "es", text: "Give me a moment, I'm going to put that in 41 for you please.", margin: 0.5 });
  r = await cols();
  check("Fila completa: tampoco", r.length === 2 && !/moment, I'm/.test(r[1].text), r);
  await page.evaluate(() => window.__inturp.wipe());
  await page.evaluate(() => window.__inturp.handleFinalOpts("Is it working now?", "en", {}));
  await fin(911, 911, "en", "Thank you.");
  await fin(912, 912, "en", "Think.");
  await ref(912, "en", "Thank you.");
  r = await cols();
  check("Ruido corregido a otro \"Thank you.\" igual al anterior: una sola fila", r.length === 2 && r[1].text === "Thank you.", r);
  await fin(913, 913, "en", "The password is ready.");
  await fin(914, 914, "en", "Thank you.");
  r = await cols();
  check("Un \"Thank you.\" después de otra frase se conserva", r.length === 4, r);
  await page.evaluate(() => window.__inturp.wipe());
  await say("Bem, correcto.", "en", { auto: true });
  r = await cols();
  check("\"Bem, correcto.\" va a la columna de español como \"Bien, correcto.\"", r[0].lang === "es" && r[0].text === "Bien, correcto.", r);

  // 12) control de tránsito (0.3.30): oración cortada en "as long as he's" + "Agrees…" = una fila; y una fila dudosa que
  //     se corrige a otro "Thank you." igual al anterior no se queda
  await page.evaluate(() => window.__inturp.wipe());
  await say("I'm not going to tow it as long as he's", "en", { group: 1 });
  await sleep(1500);
  await say("Agrees to leave it on the side of the road.", "en", { group: 2 });
  r = await cols();
  check("\"as long as he's\" + \"Agrees…\": una sola fila", r.length === 1, r);
  await page.evaluate(() => window.__inturp.wipe());
  await core({ type: "engine", accurate: "Whisper small · CPU", fast: "Whisper base · CPU", gpu: null });
  await page.evaluate(() => window.__inturp.handleFinalOpts("Is he the owner?", "en", {}));
  await fin(921, 921, "en", "Thank you.");
  await core({ type: "final", seg: 922, group: 922, lang: "en", text: "Tank a view", conf: 0.2, words: [] });
  const antes = (await cols()).length;
  await ref(922, "en", "Thank you.");
  r = await cols();
  check("Fila dudosa corregida a otro \"Thank you.\": se quita", antes === 3 && r.length === 2, [antes, r]);

  // 13) banco (0.3.31): un pedazo de solo cifras marcado inglés sigue en la fila en español del número dictado (inventado)
  await page.evaluate(() => window.__inturp.wipe());
  await say("más 39, 3, 4, 7,", "es", { group: 1, auto: true });
  await say("26,", "en", { group: 2, auto: true });
  await say("5188", "es", { group: 3, auto: true });
  r = await cols();
  check("\"26,\" en medio de un número en español: misma fila y columna", r.length === 1 && r[0].lang === "es" && /3, 4, 7, 26, 5188/.test(r[0].text), r);

  check("Sin errores de JavaScript", errors.length === 0, errors.slice(0, 3));
  await browser.close(); bridge.kill();
  const ok = res.filter(Boolean).length;
  console.log(`\nResultado: ${ok}/${res.length}`);
  process.exit(ok === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
