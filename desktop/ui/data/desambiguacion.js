/* Inturpreneur — desambiguación según el tema de la llamada (sesión 2).
 * Palabras con dos significados: según el tema detectado (medico, seguros, bancario, legal) se fuerza la
 * traducción correcta en ambos sentidos (EN→ES y ES→EN). Tu vocabulario (Vocabulary) y
 * TRADUCCIONES_PREFERIDAS siempre tienen prioridad sobre esta lista.
 *
 * Formato: { dom, en, es, esCtx?, enCtx?, malEs?, malEn?, dir? }
 *   dir: (opcional) "en" = solo al traducir del inglés; "es" = solo al traducir del español.
 *   en / es:  variantes separadas por " / " (inglés) y ", " (español), alineadas por posición.
 *   esCtx / enCtx: (opcional) expresión que debe aparecer en la frase original para aplicar la regla
 *                  (p. ej. "seguro" solo es "insurance" si va con artículo: "el seguro", "mi seguro").
 *   malEs / malEn: traducciones equivocadas que el traductor suele dar en ese tema ("policy" → "política");
 *                  se cambian por la correcta. La frase se traduce completa: así se conserva la gramática.
 * Para ampliar: agrega una línea. Nunca pongas aquí datos de llamadas.
 */
window.DESAMBIGUACION = [
  // ── En cualquier tema (dom "*"): frases de las llamadas que el traductor toma al pie de la letra ──
  { dom: "*", en: "bear with me", es: "permítame un momento", dir: "en", malEs: "quédate conmigo, quédese conmigo, ten paciencia conmigo, tenga paciencia conmigo, aguanta conmigo, soporta conmigo" },
  { dom: "*", en: "spell", es: "deletrear", dir: "en", enCtx: "\\bspell\\b(?! check)", malEs: "escribirme, escribir, escribírmelo, hechizar" },
  { dom: "*", en: "you're all set / you are all set", es: "ya está todo listo, ya está todo listo", dir: "en", malEs: "estás listo, está listo, estás preparado, está preparado, ya estás listo, ya está listo" },
  { dom: "medico", en: "fill", es: "surtir", dir: "en", enCtx: "\\bfill(ed|ing)?\\b.{0,25}\\bprescriptions?\\b", malEs: "llenar, completar, rellenar" },
  // ── Médico ──
  { dom: "medico", en: "appointment / appointments", es: "cita, citas", malEs: "nombramiento, nombramientos", malEn: "quote, quotes, date" },
  { dom: "medico", en: "prescription / prescriptions", es: "receta, recetas", malEs: "prescripción, prescripciones", malEn: "recipe, recipes" },
  { dom: "medico", en: "refill / refills", es: "resurtido, resurtidos", malEs: "recarga, recargas" },
  { dom: "medico", en: "discharge", es: "alta" , enCtx: "\\b(discharge(d)?\\s+(from|home|papers|instructions|summary)|hospital)\\b", esCtx: "\\b(el alta|(dar|darle|darme|dieron|dio|dado|dada|den) de alta)\\b" },
  { dom: "medico", en: "discharged", es: "dado de alta" },
  { dom: "seguros", en: "adjuster", es: "perito", dir: "es", malEn: "expert" },
  { dom: "medico", en: "labs", es: "análisis de laboratorio", dir: "en", malEs: "laboratorios" },
  { dom: "bancario", en: "place a hold on / put a hold on", es: "bloquear, bloquear", dir: "en", enCtx: "\\b(place|put)\\s+a\\s+hold\\s+on\\s+(the|your|this)\\s+(card|account)",
    malEs: "poner un alto en, poner una retención en, poner una suspensión en, colocar una retención en, poner en espera, retener" },
  { dom: "medico", en: "run down / runs down / radiate / radiates", es: "se extiende por, se extiende por, se extiende hacia, se extiende hacia", dir: "en",
    enCtx: "\\b(pain|it)\\b.{0,20}\\b(run|runs|go|goes|radiate|radiates)\\s+(down|to|into)\\b", malEs: "corre por, corre hacia abajo por, baja por, irradia a, irradia" },
  { dom: "medico", en: "regular", es: "común", dir: "en", enCtx: "\\bregular\\s+(muscle|strain|pain|headache|cold|flu|soreness|cramps?)\\b", malEs: "regular" },
  { dom: "medico", en: "miss a dose / miss any doses / miss a pill", es: "se salte ninguna dosis, se salte ninguna dosis, se salte ninguna pastilla", dir: "en", malEs: "se olvide de una dosis, se olvide una dosis, se pierda una dosis, se olvide de tomar una dosis, olvide tomar una dosis, olvide una dosis, pierda una dosis, olvide ninguna dosis, olvide una pastilla" },
  { dom: "medico", en: "provider", es: "proveedor de atención médica" },
  { dom: "medico", en: "pills", es: "pastillas" },
  { dom: "medico", en: "shot / shots", es: "inyección, inyecciones", dir: "en", malEs: "disparo, disparos, tiro, tiros" },
  { dom: "medico", en: "copay / copays", es: "copago, copagos" },
  // ── Seguros ──
  { dom: "seguros", en: "claim / claims", es: "reclamo, reclamos", malEs: "juego, juegos, afirmación, afirmaciones", malEn: "complaint, complaints" },
  { dom: "seguros", en: "policy / policies", es: "póliza, pólizas", malEs: "política, políticas", malEn: "poultice" },
  { dom: "seguros", en: "premium / premiums", es: "prima, primas", malEs: "premio, premios", malEn: "cousin, cousins" },
  { dom: "seguros", en: "deductible", es: "deducible" },
  { dom: "seguros", en: "coverage", es: "cobertura" },
  { dom: "seguros", en: "insurance", es: "seguro", esCtx: "\\b(el|mi|su|tu|del|al|un|nuestro|este|ese|de)\\s+seguro\\b" },
  { dom: "seguros", en: "total loss", es: "pérdida total" },
  { dom: "seguros", en: "insurance company / insurance companies", es: "compañía de seguros, compañías de seguros", malEs: "compañía de seguro, empresa seguro, empresa de seguro" },
  // ── Banco ──
  { dom: "bancario", en: "account / accounts", es: "cuenta, cuentas", malEn: "bill, bills" },
  { dom: "bancario", en: "charge / charges", es: "cargo, cargos", malEs: "carga, cargas", malEn: "position, positions, post" },
  { dom: "bancario", en: "balance", es: "saldo", malEs: "equilibrio" },
  { dom: "bancario", en: "statement / statements", es: "estado de cuenta, estados de cuenta", malEs: "declaración, declaraciones" },
  { dom: "bancario", en: "check / checks", es: "cheque, cheques", enCtx: "\\b(a|the|your|my|this|that|bounced|cash|deposit|write|wrote)\\s+checks?\\b" },
  { dom: "bancario", en: "deposit / deposits", es: "depósito, depósitos" },
  { dom: "bancario", en: "overdraft", es: "sobregiro" },
  { dom: "bancario", en: "wire transfer", es: "transferencia bancaria" },
  // ── Legal ──
  { dom: "legal", en: "charge / charges", es: "cargo, cargos", malEs: "carga, cargas", malEn: "position, positions" },
  { dom: "legal", en: "hearing / hearings", es: "audiencia, audiencias", malEs: "oído, oídos, audición, audiciones" },
  { dom: "legal", en: "court date", es: "cita en la corte" },
  { dom: "legal", en: "bail", es: "fianza" },
  { dom: "legal", en: "sentence", es: "sentencia", enCtx: "\\b(his|her|the|a|prison|jail|life)\\s+sentence\\b|\\bsentenced\\b" },
  { dom: "legal", en: "attorney / lawyer", es: "abogado, abogado" },
  { dom: "legal", en: "plea", es: "declaración" },
];

/* Palabras del otro idioma que aparecen dentro de una frase (habla mezclada). Ya están en el idioma de destino:
 * se protegen para que el traductor no las deforme. Solo palabras inequívocas de un idioma. */
window.PALABRAS_MEZCLA = {
  // español dentro de frases en inglés
  es: "abuela abuelo abuelita abuelito mamá mami papá papi mija mijo hija hijo hermana hermano esposa esposo señora señor señorita tía tío " +
      "seguro cita receta cuenta póliza reclamo deducible pastillas dolor cabeza estómago doctora clínica farmacia " +
      "aseguranza troca carro casa trabajo dinero cheque banco tarjeta pago renta corte juez abogado fianza",
  // inglés dentro de frases en español
  en: "adjuster claim claims deductible copay copays premium coverage policy pending approved denied appointment refill provider " +
      "check balance statement account overdraft deposit insurance court hearing lawyer attorney bail email password online",
};

/* Términos clave que se le dan al reconocimiento de voz desde el inicio de la llamada (antes de saber el tema),
 * para que los escriba bien desde el primer texto. Tu vocabulario se agrega antes que estos. */
window.TERMINOS_BASE = [
  "mortgage loan", "escrow", "overdraft", "routing number", "account number", "wire transfer",
  "adjuster", "deductible", "claim", "premium", "comprehensive insurance", "policy number",
  "appointment", "prescription", "copay", "Medicaid", "Medicare", "primary care",
  "attorney", "hearing", "court date", "Social Security", "LEP",
];

/* Términos más útiles por tema para el reconocimiento de voz (initial_prompt), en cuanto se detecta el tema.
 * Antes van tu vocabulario y los términos ya oídos en la llamada; después, el resto del glosario del tema. */
window.TERMINOS_TEMA = {
  medico: ["prior authorization", "copay", "deductible", "refill", "pharmacy", "prescription", "milligrams", "twice a day",
    "electroencephalogram", "EEG", "MRI", "seizure", "labs", "neurologist",
    "metformin", "lisinopril", "atorvastatin", "amlodipine", "losartan", "levothyroxine", "omeprazole", "gabapentin",
    "albuterol", "insulin", "acetaminophen", "ibuprofen", "amoxicillin", "prednisone", "primary care physician"],
  seguros: ["claim number", "adjuster", "deductible", "comprehensive coverage", "collision", "liability", "total loss",
    "rental car", "tow yard", "body shop", "policyholder", "premium", "subrogation", "estimate", "police report"],
  bancario: ["routing number", "account number", "overdraft", "unauthorized charge", "dispute", "wire transfer", "Zelle",
    "direct deposit", "available balance", "mortgage loan", "escrow", "APR", "credit limit", "minimum payment"],
  legal: ["attorney", "hearing", "court date", "public defender", "restraining order", "probation", "arraignment",
    "USCIS", "green card", "asylum", "work permit", "biometrics appointment", "Notice to Appear", "immigration judge", "A-number"],
};

/* Frases hechas de las llamadas que el traductor tomaría al pie de la letra ("Bear with me" → "Quédate conmigo").
 * Se respetan en cualquier tema, como TRADUCCIONES_PREFERIDAS (tu vocabulario siempre va primero).
 * Formato igual: variantes en inglés con " / " y en español con ", ", alineadas por posición; dir opcional. */
window.FRASES_HECHAS = [
  // variantes equivocadas de tus términos preferidos (se cambian sin volver a traducir la frase)
  { en: "comprehensive insurance / comprehensive coverage", es: "seguro contra todo riesgo, cobertura contra todo riesgo", dir: "en",
    mal: "seguro a todo riesgo, seguros a todo riesgo, seguro integral, seguros integrales, seguro amplio / cobertura a todo riesgo, cobertura integral, cobertura amplia" },
  { en: "adjuster / claims adjuster", es: "perito de seguros, perito de seguros", dir: "en", mal: "ajustador, ajustadora, tasador / ajustador de reclamaciones, ajustador de reclamos" },
  { en: "I got fired / I got fired from my job", es: "me corrieron, me corrieron del trabajo", dir: "es" },
  { en: "they rear-ended me", es: "me chocaron por atrás", dir: "es" },
  { en: "fill it / fill them", es: "surtirla, surtirlas", dir: "es" },
];
