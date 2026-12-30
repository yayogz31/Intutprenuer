/*
 * Trato de "usted" en las traducciones al español (lo que usa un intérprete profesional con el paciente o cliente).
 * El traductor a veces tutea ("¿Estás tomando…?", "Voy a examinarte"); esto lo pasa a usted ("¿Está tomando…?",
 * "Voy a examinarle"). Solo cambia formas que en español no tienen otro significado. Se puede desactivar en
 * Settings → "Use “usted” in Spanish translations". Para ampliar: agrega pares "tú → usted".
 */
(function (root) {
  "use strict";
  // formas de "tú" → "usted" (siempre: no se confunden con otras palabras)
  const W = {
    // pronombres y posesivos
    "tú": "usted", "haz": "haga", "hazle": "hágale", "respondas": "responda", "contestes": "conteste", "recibas": "reciba", "hazles": "hágales", "díselo": "dígaselo", "díselos": "dígaselos", "pídeles": "pídales", "pídele": "pídale", "avísales": "avíseles", "llámale": "llámele", "tu": "su", "tus": "sus", "ti": "usted", "contigo": "con usted", "tuyo": "suyo", "tuya": "suya", "tuyos": "suyos", "tuyas": "suyas",
    // presente
    "estás": "está", "tienes": "tiene", "puedes": "puede", "quieres": "quiere", "necesitas": "necesita", "sabes": "sabe", "eres": "es",
    "vas": "va", "has": "ha", "debes": "debe", "entiendes": "entiende", "recuerdas": "recuerda", "tomas": "toma", "sientes": "siente",
    "vives": "vive", "trabajas": "trabaja", "hablas": "habla", "prefieres": "prefiere", "conoces": "conoce", "haces": "hace", "dices": "dice",
    "crees": "cree", "piensas": "piensa", "usas": "usa", "llamas": "llama", "sufres": "sufre", "padeces": "padece", "fumas": "fuma",
    "bebes": "bebe", "comes": "come", "duermes": "duerme", "ves": "ve", "pagas": "paga", "recibes": "recibe", "quedas": "queda",
    "acuerdas": "acuerda", "vaporizas": "vapea", "entendiste": "entendió", "comprendiste": "comprendió", "escuchaste": "escuchó", "oíste": "oyó", "vapeas": "vapea", "sacas": "saca", "consigues": "consigue", "surtes": "surte", "preocupas": "preocupa", "olvidas": "olvida", "cuidas": "cuida", "mides": "mide", "pesas": "pesa",
    // pasado
    "estabas": "estaba", "tenías": "tenía", "podías": "podía", "ibas": "iba", "querías": "quería", "sabías": "sabía", "eras": "era",
    "tuviste": "tuvo", "fuiste": "fue", "estuviste": "estuvo", "hiciste": "hizo", "pudiste": "pudo", "recibiste": "recibió", "tomaste": "tomó",
    "llamaste": "llamó", "presentaste": "presentó", "dijiste": "dijo", "pagaste": "pagó", "enviaste": "envió", "firmaste": "firmó",
    "notaste": "notó", "sentiste": "sintió", "comiste": "comió", "perdiste": "perdió", "hablaste": "habló", "empezaste": "empezó",
    "llegaste": "llegó", "viste": "vio", "caíste": "cayó", "lastimaste": "lastimó", "olvidaste": "olvidó", "mudaste": "mudó",
    "casaste": "casó", "quisiste": "quiso", "supiste": "supo", "diste": "dio", "pusiste": "puso", "trajiste": "trajo",
    // futuro, condicional y subjuntivo
    "podrías": "podría", "quisieras": "quisiera", "deberías": "debería", "tendrías": "tendría", "gustaría": "gustaría",
    "tendrás": "tendrá", "estarás": "estará", "recibirás": "recibirá", "necesitarás": "necesitará", "podrás": "podrá", "serás": "será", "irás": "irá",
    "puedas": "pueda", "tengas": "tenga", "estés": "esté", "necesites": "necesite", "sepas": "sepa", "quieras": "quiera", "vayas": "vaya",
    "pregúntale": "pregúntele", "pregúntales": "pregúnteles", "acabas": "acaba", "tómala": "tómela", "llévala": "llévela", "llévalo": "llévelo", "presentarte": "presentarse", "contártelo": "contárselo", "decírtelo": "decírselo", "dártelo": "dárselo", "tómatelo": "tómeselo", "dile": "dígale", "diles": "dígales", "avísale": "avísele", "explícale": "explíquele", "voltéate": "voltéese", "preséntate": "preséntese", "encuentras": "encuentra", "logras": "logra", "entres": "entre", "llevas": "lleva", "opinas": "opina", "llegas": "llega", "quédate": "quédese", "cuídate": "cuídese", "cuidate": "cuídese", "mírame": "míreme", "vete": "váyase", "deletréalo": "deletréelo", "deletrealo": "deletréelo", "consíguelos": "consígalos", "olvídate": "olvídese", "olvidate": "olvídese", "esperes": "espere", "sueltes": "suelte", "acuéstate": "acuéstese", "mantente": "manténgase", "mantén": "mantenga", "cálmate": "cálmese", "tranquilízate": "tranquilícese", "acércate": "acérquese", "abre": "abra", "ponlo": "póngalo", "ponla": "póngala", "hazlo": "hágalo", "dilo": "dígalo", "tómalo": "tómelo", "llámalo": "llámelo", "mándalo": "mándelo",
    "dirías": "diría", "harías": "haría", "dirás": "dirá", "dijeras": "dijera", "hicieras": "hiciera", "pudieras": "pudiera", "tuvieras": "tuviera", "fueras": "fuera", "obtienes": "obtiene",
    "permítanme": "permítame",
    "seas": "sea", "sientas": "sienta", "llames": "llame", "tomes": "tome", "olvides": "olvide", "preocupes": "preocupe", "hagas": "haga",
    "das": "da", "vienes": "viene", "oyes": "oye", "traes": "trae", "pones": "pone", "sabrás": "sabrá",
    "des": "dé", "dejes": "deje", "empujes": "empuje", "muevas": "mueva", "condujiste": "condujo", "pongas": "ponga", "comas": "coma", "bebas": "beba", "manejes": "maneje", "traigas": "traiga", "vengas": "venga",
    // imperativos con pronombre (no se confunden con otra forma)
    "dime": "dígame", "dame": "deme", "llámame": "llámeme", "llámanos": "llámenos", "avísame": "avíseme", "avísanos": "avísenos",
    "déjame": "déjeme", "permíteme": "permítame", "cuéntame": "cuénteme", "explícame": "explíqueme", "dímelo": "dígamelo",
    "asegúrate": "asegúrese", "siéntate": "siéntese", "acuéstate": "acuéstese", "cálmate": "cálmese", "relájate": "relájese",
    "espérame": "espéreme", "escúchame": "escúcheme", "repítelo": "repítalo", "repíteme": "repítame", "deletréalo": "deletréelo",
  };
  // imperativos sin pronombre: al inicio de una oración ("Espera un momento", "Toma una tableta") y, si la oración empieza
  // con una orden, también después de "y" ("Mire hacia adelante y sigue la pluma" → "… y siga la pluma")
  const START = { "finge": "finja", "imagina": "imagine", "espera": "espere", "toma": "tome", "llama": "llame", "trae": "traiga", "ven": "venga", "mira": "mire", "escucha": "escuche",
    "recuerda": "recuerde", "repite": "repita", "deletrea": "deletree", "firma": "firme", "envía": "envíe", "paga": "pague", "presiona": "presione",
    // órdenes del examen físico ("Look straight ahead and follow the pen", "Push against my hand")
    "sigue": "siga", "empuja": "empuje", "pon": "ponga", "levanta": "levante", "abre": "abra", "cierra": "cierre", "respira": "respire",
    "aprieta": "apriete", "dobla": "doble", "estira": "estire", "camina": "camine", "sube": "suba", "baja": "baje", "gira": "gire",
    "voltea": "voltee", "relaja": "relaje", "tose": "tosa", "mueve": "mueva", "toca": "toque", "sostén": "sostenga", "haz": "haga",
    "di": "diga", "quítate": "quítese", "ponte": "póngase", "inclínate": "inclínese", "párate": "párese", "agáchate": "agáchese",
    "jala": "jale", "aguanta": "aguante", "señala": "señale", "cuenta": "cuente", "llena": "llene", "completa": "complete" };
  // verbos regulares frecuentes: sus formas de "tú" se generan ("lloras" → "llora", "manejaste" → "manejó"). Como algunas coinciden
  // con sustantivos ("notas", "firmas"), no se cambian después de un artículo, posesivo o número ("sus notas").
  const REG = ("llorar manejar conducir caminar olvidar confundir usar pagar firmar notar recibir vivir comer beber escribir leer aprender " +
    "comprender responder deber correr subir abrir sufrir decidir permitir cambiar terminar regresar entrar llegar comprar gastar ganar mandar " +
    "esperar ayudar limpiar cocinar estudiar visitar viajar practicar fumar buscar explicar preguntar contestar escuchar mirar revisar cobrar " +
    "depositar retirar reportar presentar llenar completar entregar cancelar tocar toser sudar orinar vomitar sangrar marear respirar tragar " +
    "masticar levantar cargar empujar jalar desmayar lastimar golpear quemar cortar necesitar tomar trabajar hablar llamar vender " +
    "rentar alquilar mudar casar divorciar separar asistir insistir imprimir partir cubrir describir reclamar aceptar rechazar " +
    "inyectar operar recetar controlar pesar checar chequear inscribir registrar enfermar mejorar empeorar notificar avisar " +
    "mencionar enseñar dejar solicitar programar notar crear nacer crecer vapear desintoxicar").split(" ");
  // de estos solo se cambia el pasado: su forma de presente es también un sustantivo o adjetivo ("preguntas", "casas", "partes", "llenas")
  const PRET_ONLY = new Set(("preguntar comprar visitar entregar ganar llenar completar rentar partir enfermar mejorar ayudar limpiar cocinar " +
    "cargar cortar casar mudar firmar notar esperar toser pesar quemar cubrir separar operar golpear").split(" "));
  const GEN = {};
  for (const inf of REG) {
    const stem = inf.slice(0, -2), ar = inf.endsWith("ar");
    if (!PRET_ONLY.has(inf)) GEN[stem + (ar ? "as" : "es")] = stem + (ar ? "a" : "e");
    GEN[stem + (ar ? "aste" : "iste")] = stem + (ar ? "ó" : "ió");
  }
  // cambios de raíz (e→ie, o→ue, e→i) que no son sustantivos
  Object.assign(GEN, { "tiemblas": "tiembla", "pierdes": "pierde", "vuelves": "vuelve", "empiezas": "empieza", "mueves": "mueve", "juegas": "juega",
    "sigues": "sigue", "pides": "pide", "repites": "repite", "consigues": "consigue", "eliges": "elige", "despiertas": "despierta",
    "acuestas": "acuesta", "sueñas": "sueña", "cierras": "cierra", "sirves": "sirve", "caes": "cae", "mientes": "miente" });
  const DET = new Set(["las", "los", "unas", "unos", "sus", "mis", "tus", "estas", "estos", "esas", "esos", "otras", "otros", "muchas", "muchos",
    "algunas", "algunos", "varias", "varios", "dos", "tres", "cuatro", "cinco", "pocas", "pocos", "nuestras", "nuestros", "de", "sin", "con", "ambas", "ambos"]);
  // con estas formas de "tú", "te" es reflexivo aunque no se puedan deducir por la terminación
  const REFLEX = new Set(["sientes", "sentiste", "llamas", "acuerdas", "preocupes", "preocupas", "caíste", "lastimaste", "cuidas", "mudaste",
    "casaste", "quedas", "olvidaste", "olvidas", "olvides", "sientas", "acuestas", "levantas", "mejores", "inscribiste", "registraste"]);
  // pronombre pegado al infinitivo: solo con estos verbos (una regla general rompería "parte", "suerte", "fuerte")
  const INF = ["ayudar", "examinar", "llamar", "preguntar", "decir", "ver", "hacer", "dar", "explicar", "enviar", "mandar", "transferir", "atender",
    "conectar", "comunicar", "informar", "avisar", "recordar", "revisar", "pedir", "ofrecer", "poner", "dejar", "mostrar", "escuchar", "esperar",
    "contactar", "visitar", "inyectar", "vacunar", "operar", "recetar", "cobrar", "devolver", "reembolsar", "pagar", "notificar", "molestar",
    "interrumpir", "entender", "proteger", "conseguir", "sacar", "tomar", "pesar", "medir", "programar", "agendar", "citar", "verificar", "confirmar",
    "comprobar", "orientar", "apoyar", "acompañar", "llevar", "traer", "buscar", "encontrar", "escribir", "leer", "pasar", "trasladar", "transferir", "comunicar", "conectar", "poner"];
  const INF_SE = ["desintoxicar", "sentar", "acostar", "cuidar", "preocupar", "quedar", "preparar", "vestir", "relajar", "levantar", "acordar", "sentir", "mudar",
    "inscribir", "registrar", "ir", "lavar", "tranquilizar", "calmar", "asegurar"];
  const L = "a-záéíóúñü";
  const INF_RE = new RegExp(`(?<![${L}])(${INF.concat(INF_SE).join("|")})te(?![${L}])`, "giu");
  const keep = (orig, rep) => (orig[0] !== orig[0].toLowerCase() ? rep.charAt(0).toUpperCase() + rep.slice(1) : rep);
  /** Forma de "tú" → "usted". `loose`: también por terminación (solo donde sabemos que es un verbo, p. ej. después de "te"). */
  function toUsted(w, loose) {
    const lw = w.toLowerCase();
    let r = W[lw] || GEN[lw] || null;
    if (!r && loose) r = /aste$/.test(lw) ? lw.slice(0, -4) + "ó" : /iste$/.test(lw) ? lw.slice(0, -4) + "ió" : /[aeáé]s$/.test(lw) ? lw.slice(0, -1) : null;
    return r ? keep(w, r) : null;
  }
  const isSecond = (lw) => REFLEX.has(lw) || GEN[lw] !== undefined || /(aste|iste)$/.test(lw) || (W[lw] !== undefined && /(s|ste)$/.test(lw) && !/^(tus|has)$/.test(lw)) || (/[aeáé]s$/.test(lw) && lw.length > 4);
  const ORDERS = new Set(Object.values(START).concat(Object.values(W).filter((x) => /(me|nos|se|lo|le)$/.test(x))));

  function usted(t) {
    if (!t) return t;
    // "te lo agradezco" → "se lo agradezco" (no "le lo")
    t = t.replace(new RegExp(`(^|[^${L}])(te)(\\s+(?:lo|la|los|las)(?![${L}]))`, "giu"), (m, pre, te, rest) => pre + keep(te, "se") + rest);
    // "te" + verbo en forma de "tú" = reflexivo ("te confundes" → "se confunde"); si no, "le" ("te duele" → "le duele")
    t = t.replace(new RegExp(`(^|[^${L}])(te)\\s+([${L}]+)`, "giu"), (m, pre, te, v) => {
      const second = isSecond(v.toLowerCase());
      return pre + keep(te, second ? "se" : "le") + " " + (second ? (toUsted(v, true) || v) : v);
    });
    // pronombre pegado al infinitivo o gerundio: "examinarte" → "examinarle", "sentarte" → "sentarse", "ayudándote" → "ayudándole"
    t = t.replace(INF_RE, (m, inf) => inf + (INF_SE.includes(inf.toLowerCase()) ? "se" : "le"));
    t = t.replace(new RegExp(`([${L}]+ndo)te(?![${L}])`, "giu"), "$1le");
    // verbo junto a "tú/usted": "¿Conduces tú?" / "¿Conduces usted?" → "¿Conduce usted?"
    t = t.replace(new RegExp(`(?<![${L}])([${L}]+[aeáé]s)(\\s+(?:tú|usted))(?![${L}])`, "giu"), (m, v, u) => (toUsted(v, true) || v) + u);
    t = t.replace(new RegExp(`(?<![${L}])((?:tú|usted)\\s+)([${L}]+[aeáé]s)(?![${L}])`, "giu"), (m, u, v) => u + (toUsted(v, true) || v));
    // palabras sueltas (las generadas no cambian después de un artículo, posesivo o número: "sus notas")
    let prev = "";
    t = t.replace(new RegExp(`[${L}]+`, "giu"), (w) => {
      const lw = w.toLowerCase(), p = prev; prev = lw;
      if (W[lw]) return keep(w, W[lw]);
      if (GEN[lw] && !DET.has(p)) return keep(w, GEN[lw]);
      // después de "me" o "nos" va un verbo: "¿Me ayudas?" → "¿Me ayuda?", "nos llamas" → "nos llama"
      if ((p === "me" || p === "nos") && /[aeáé]s$/.test(lw) && lw.length > 4) return toUsted(w, true) || w;
      return w;
    });
    // imperativos al inicio de una oración (al principio, después de . ! ? ¿ ¡ o de una coma)
    t = t.replace(new RegExp(`(^|[.!?¡]\\s*|,\\s+)([${L}]+)(?![${L}])`, "giu"), (m, pre, w) => { const r = START[w.toLowerCase()]; return r ? pre + keep(w, r) : m; });
    // si la oración empieza con una orden, las órdenes después de "y" también
    t = t.split(/(?<=[.!?])\s+/).map((sent) => {
      const first = (sent.replace(/^[¿¡\s]+/, "").match(new RegExp(`^[${L}]+`, "iu")) || [""])[0].toLowerCase();
      if (!ORDERS.has(first)) return sent;
      return sent.replace(new RegExp(`(\\sy\\s+(?:no\\s+(?:me\\s+|le\\s+)?)?)([${L}]+)(?![${L}])`, "giu"), (m, pre, w) => { const r = START[w.toLowerCase()]; return r ? pre + keep(w, r) : m; });
    }).join(" ");
    return t;
  }
  root.Usted = { usted };
})(typeof window !== "undefined" ? window : globalThis);
