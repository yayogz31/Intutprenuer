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
    "tú": "usted", "tu": "su", "tus": "sus", "ti": "usted", "contigo": "con usted", "tuyo": "suyo", "tuya": "suya", "tuyos": "suyos", "tuyas": "suyas",
    // presente
    "estás": "está", "tienes": "tiene", "puedes": "puede", "quieres": "quiere", "necesitas": "necesita", "sabes": "sabe", "eres": "es",
    "vas": "va", "has": "ha", "debes": "debe", "entiendes": "entiende", "recuerdas": "recuerda", "tomas": "toma", "sientes": "siente",
    "vives": "vive", "trabajas": "trabaja", "hablas": "habla", "prefieres": "prefiere", "conoces": "conoce", "haces": "hace", "dices": "dice",
    "crees": "cree", "piensas": "piensa", "usas": "usa", "llamas": "llama", "sufres": "sufre", "padeces": "padece", "fumas": "fuma",
    "bebes": "bebe", "comes": "come", "duermes": "duerme", "ves": "ve", "pagas": "paga", "recibes": "recibe", "quedas": "queda",
    "acuerdas": "acuerda", "preocupas": "preocupa", "olvidas": "olvida", "cuidas": "cuida", "mides": "mide", "pesas": "pesa",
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
    "seas": "sea", "sientas": "sienta", "llames": "llame", "tomes": "tome", "olvides": "olvide", "preocupes": "preocupe", "hagas": "haga",
    "des": "dé", "pongas": "ponga", "comas": "coma", "bebas": "beba", "manejes": "maneje", "traigas": "traiga", "vengas": "venga",
    // imperativos con pronombre (no se confunden con otra forma)
    "dime": "dígame", "dame": "deme", "llámame": "llámeme", "llámanos": "llámenos", "avísame": "avíseme", "avísanos": "avísenos",
    "déjame": "déjeme", "permíteme": "permítame", "cuéntame": "cuénteme", "explícame": "explíqueme", "dímelo": "dígamelo",
    "asegúrate": "asegúrese", "siéntate": "siéntese", "acuéstate": "acuéstese", "cálmate": "cálmese", "relájate": "relájese",
    "espérame": "espéreme", "escúchame": "escúcheme", "repítelo": "repítalo", "repíteme": "repítame", "deletréalo": "deletréelo",
  };
  // imperativos sin pronombre: solo al inicio de una oración ("Espera un momento", "Toma una tableta")
  const START = { "espera": "espere", "toma": "tome", "llama": "llame", "trae": "traiga", "ven": "venga", "mira": "mire", "escucha": "escuche",
    "recuerda": "recuerde", "repite": "repita", "deletrea": "deletree", "firma": "firme", "envía": "envíe", "paga": "pague", "presiona": "presione" };
  // con estas formas de "tú", "te" es reflexivo → "se" ("¿Cómo te sientes?" → "¿Cómo se siente?"); si no, "te" → "le"
  const REFLEX = new Set(["sientes", "sentiste", "llamas", "acuerdas", "preocupes", "preocupas", "caíste", "lastimaste", "cuidas", "mudaste",
    "casaste", "quedas", "olvidaste", "olvidas", "olvides", "sientas", "acuestas", "levantas", "mejores", "inscribiste", "registraste"]);
  // pronombre pegado al infinitivo: solo con estos verbos (una regla general rompería "parte", "suerte", "fuerte")
  const INF = ["ayudar", "examinar", "llamar", "preguntar", "decir", "ver", "hacer", "dar", "explicar", "enviar", "mandar", "transferir", "atender",
    "conectar", "comunicar", "informar", "avisar", "recordar", "revisar", "pedir", "ofrecer", "poner", "dejar", "mostrar", "escuchar", "esperar",
    "contactar", "visitar", "inyectar", "vacunar", "operar", "recetar", "cobrar", "devolver", "reembolsar", "pagar", "notificar", "molestar",
    "interrumpir", "entender", "proteger", "conseguir", "sacar", "tomar", "pesar", "medir", "programar", "agendar", "citar", "verificar", "confirmar",
    "comprobar", "orientar", "apoyar", "acompañar", "llevar", "traer", "buscar", "encontrar", "escribir", "leer", "pasar"];
  const INF_SE = ["sentar", "acostar", "cuidar", "preocupar", "quedar", "preparar", "vestir", "relajar", "levantar", "acordar", "sentir", "mudar",
    "inscribir", "registrar", "ir", "lavar", "tranquilizar", "calmar", "asegurar"];
  const L = "a-záéíóúñü";
  const INF_RE = new RegExp(`(?<![${L}])(${INF.concat(INF_SE).join("|")})te(?![${L}])`, "giu");
  const keep = (orig, rep) => (orig[0] !== orig[0].toLowerCase() ? rep.charAt(0).toUpperCase() + rep.slice(1) : rep);

  function usted(t) {
    if (!t) return t;
    // "te" + verbo: reflexivo → "se", si no → "le"
    t = t.replace(new RegExp(`(^|[^${L}])(te)\\s+([${L}]+)`, "giu"), (m, pre, te, v) => pre + keep(te, REFLEX.has(v.toLowerCase()) ? "se" : "le") + " " + v);
    // pronombre pegado al infinitivo o gerundio: "examinarte" → "examinarle", "sentarte" → "sentarse", "ayudándote" → "ayudándole"
    t = t.replace(INF_RE, (m, inf) => inf + (INF_SE.includes(inf.toLowerCase()) ? "se" : "le"));
    t = t.replace(new RegExp(`([${L}]+ndo)te(?![${L}])`, "giu"), "$1le");
    // palabras sueltas
    t = t.replace(new RegExp(`(?<![${L}])([${L}]+)(?![${L}])`, "giu"), (w) => { const r = W[w.toLowerCase()]; return r ? keep(w, r) : w; });
    // imperativos al inicio de una oración (al principio, después de . ! ? ¿ ¡ o de una coma)
    t = t.replace(new RegExp(`(^|[.!?¿¡]\\s*|,\\s+)([${L}]+)(?![${L}])`, "giu"), (m, pre, w) => { const r = START[w.toLowerCase()]; return r ? pre + keep(w, r) : m; });
  return t;
  }
  root.Usted = { usted };
})(typeof window !== "undefined" ? window : globalThis);
