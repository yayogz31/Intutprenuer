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
  { dom: "medico", en: "refill / refills", es: "resurtido, resurtidos", malEs: "recarga, recargas, recambio, recambios, relleno, rellenos, repuesto, repuestos", malEn: "resurrected, resurrection, resurfaced, restocked" },
  { dom: "*", en: "birthday", es: "fecha de nacimiento", dir: "en", enCtx: "\\b(your|his|her|their|the patient'?s|the member'?s)\\s+birthday\\b(?!\\s+(party|present|gift|cake))", malEs: "cumpleaños" },
  { dom: "medico", en: "discharge", es: "alta" , enCtx: "\\b(discharge(d)?\\s+(from|home|papers|instructions|summary)|hospital)\\b", esCtx: "\\b(el alta|(dar|darle|darme|dieron|dio|dado|dada|den) de alta)\\b" },
  { dom: "medico", en: "discharged", es: "dado de alta" },
  { dom: "seguros", en: "adjuster", es: "perito", dir: "es", malEn: "expert" },
  { dom: "medico", en: "labs", es: "análisis de laboratorio", dir: "en", malEs: "laboratorios" },
  { dom: "bancario", en: "place a hold on / put a hold on", es: "bloquear, bloquear", dir: "en", enCtx: "\\b(place|put)\\s+a\\s+hold\\s+on\\s+(the|your|this)\\s+(card|account)",
    malEs: "poner un alto en, poner una retención en, poner una suspensión en, colocar una retención en, poner en espera, retener" },
  { dom: "medico", en: "run down / runs down / radiate / radiates", es: "se extiende por, se extiende por, se extiende hacia, se extiende hacia", dir: "en",
    enCtx: "\\b(pain|it)\\b.{0,40}\\b(run|runs|go|goes|radiate|radiates)\\s+(down|to|into)\\b", malEs: "corre hacia abajo por, corre por, baja por, irradia a, irradia, corre hacia abajo" },
  { dom: "medico", en: "regular", es: "común", dir: "en", enCtx: "\\bregular\\s+(muscle|strain|pain|headache|cold|flu|soreness|cramps?)\\b", malEs: "regular" },
  { dom: "medico", en: "miss a dose / miss any doses / miss a pill", es: "se salte ninguna dosis, se salte ninguna dosis, se salte ninguna pastilla", dir: "en", malEs: "se olvide de una dosis, se olvide una dosis, se pierda una dosis, se olvide de tomar una dosis, olvide tomar una dosis, olvide una dosis, pierda una dosis, olvide ninguna dosis, olvide una pastilla" },
  { dom: "medico", en: "provider", es: "proveedor de atención médica" },
  { dom: "medico", en: "pills", es: "pastillas" },
  { dom: "medico", en: "shot / shots", es: "inyección, inyecciones", dir: "en", malEs: "disparo, disparos, tiro, tiros" },
  { dom: "medico", en: "copay / copays", es: "copago, copagos" },
  { dom: "medico", en: "spots", es: "puntos", dir: "en", enCtx: "\\b(those|these|the|red|white|some|few)\\s+spots\\b", malEs: "lugares, sitios" },
  { dom: "medico", en: "tablespoon / tablespoons", es: "cucharada, cucharadas", dir: "en", malEs: "cuchara de mesa, cucharas de mesa, cuchara sopera, cuchara, cucharas" },
  { dom: "medico", en: "teaspoon / teaspoons", es: "cucharadita, cucharaditas", dir: "en", malEs: "cucharilla, cucharillas, cucharita, cucharitas" },
  { dom: "medico", en: "topical", es: "tópico", dir: "en", malEs: "tema, temático" },
  { dom: "medico", en: "burning", es: "ardor", dir: "en", enCtx: "\\bburning\\b(?!\\s+(down|up|wood|fuel|calories|fat|the|a|my|his|her))", malEs: "quemarse, quemando, quemándose, quemadura, quemar" },
  { dom: "medico", en: "culture / cultures", es: "cultivo, cultivos", dir: "en", malEs: "cultura, culturas" },
  { dom: "medico", en: "specimen / specimens", es: "muestra, muestras", dir: "en", malEs: "espécimen, especímenes, ejemplar, ejemplares" },
  { dom: "medico", en: "swab / swabs", es: "hisopo, hisopos", dir: "en", enCtx: "\\b(a|the|cotton|nasal|throat)\\s+swabs?\\b", malEs: "torunda, torundas" },
  // ── Seguros ──
  { dom: "seguros", en: "claim / claims", es: "reclamo, reclamos", malEs: "juego, juegos, afirmación, afirmaciones", malEn: "complaint, complaints" },
  { dom: "seguros", en: "policy / policies", es: "póliza, pólizas", malEs: "política, políticas", malEn: "poultice" },
  { dom: "seguros", en: "premium / premiums", es: "prima, primas", malEs: "premio, premios", malEn: "cousin, cousins" },
  { dom: "seguros", en: "deductible", es: "deducible" },
  { dom: "seguros", en: "coverage", es: "cobertura" },
  { dom: "seguros", en: "insurance", es: "seguro", esCtx: "\\b(el|mi|su|tu|del|al|un|nuestro|este|ese|de)\\s+seguro\\b" },
  { dom: "seguros", en: "total loss", es: "pérdida total" },
  { dom: "seguros", en: "plate", es: "placa", dir: "en", enCtx: "\\b(license|jersey|york|texas|california|florida|state|that'?s a|the|a)\\s+plate\\b", malEs: "plato" },
  { dom: "seguros", en: "insurance company / insurance companies", es: "compañía de seguros, compañías de seguros", malEs: "compañía de seguro, empresa seguro, empresa de seguro" },
  // ── Escuela (0.3.6) ──
  { dom: "escolar", en: "grades", es: "calificaciones", dir: "en", enCtx: "\\b(his|her|your|their|my|good|bad|failing|low|better|the)\\s+grades\\b", malEs: "grados, notas" },
  { dom: "escolar", en: "grade", es: "calificación", dir: "en", enCtx: "\\b(good|bad|failing|passing|low|final|letter|better)\\s+grade\\b", malEs: "grado, nota" },
  { dom: "escolar", en: "principal", es: "director", dir: "en", enCtx: "\\b(the|school|assistant|vice|our|your)\\s+principal\\b(?!\\s+(and|balance|amount|payment|of))|\\bprincipal'?s\\s+office\\b", malEs: "principal, director principal" },
  { dom: "escolar", en: "conference / conferences", es: "junta, juntas", dir: "en", enCtx: "\\b(parent|teacher|a|the)\\s+conferences?\\b", malEs: "conferencia, conferencias" },
  // "has detention" no es "está detenido" (arresto): es un castigo de la escuela
  { dom: "escolar", en: "has detention / have detention / got detention", es: "tiene castigo, tiene castigo, le pusieron castigo", dir: "en",
    malEs: "está detenido, está detenida, estás detenido, tiene detención, tiene una detención, tienen detención, están detenidos, fue detenido, fue detenida, lo detuvieron, la detuvieron" },
  { dom: "escolar", en: "detention", es: "castigo después de clases", dir: "en", malEs: "detención" },
  { dom: "escolar", en: "recess", es: "recreo", dir: "en", malEs: "receso" },
  { dom: "escolar", en: "counselor", es: "consejero", dir: "en", malEs: "asesor, asesora, abogado" },
  { dom: "escolar", en: "report card", es: "boleta", dir: "es", malEn: "ballot, ticket, slip" },
  { dom: "escolar", en: "absences", es: "faltas", dir: "es", malEn: "fouls, faults, lacks, missing" },
  { dom: "escolar", en: "classroom", es: "salón", dir: "es", esCtx: "\\b(el|su|mi|del|al)\\s+salon\\b", malEn: "living room, hall, lounge" },
  { dom: "escolar", en: "subject / subjects", es: "materia, materias", dir: "es", malEn: "matter, matters, material" },
  { dom: "escolar", en: "high school", es: "prepa", dir: "es", malEn: "prep, prepa" },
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
/* Los mismos temas en español: se le dan al reconocimiento de voz solo en las frases en español. */
window.TERMINOS_TEMA_ES = {
  general: ["seguro", "cita", "receta", "cuenta", "reclamo", "abogado", "número de póliza"],
  medico: ["medicamento", "medicamentos", "receta", "resurtido", "farmacia", "pastillas", "fiebre", "dolor", "garganta",
    "náuseas", "vómito", "vacuna", "cita", "seguro médico", "presión", "azúcar", "diabetes", "doctor", "doctora"],
  seguros: ["reclamo", "póliza", "deducible", "perito", "choque", "placa", "aseguranza", "carro", "grúa", "taller"],
  bancario: ["cuenta", "tarjeta", "cargo", "saldo", "depósito", "préstamo", "hipoteca", "transferencia", "cheque"],
  legal: ["abogado", "audiencia", "corte", "fianza", "juez", "cargos", "caso", "migración", "permiso de trabajo"],
  escolar: ["maestra", "maestro", "escuela", "calificaciones", "boleta", "faltas", "junta", "director", "tarea"],
};

window.TERMINOS_TEMA = {
  medico: ["prior authorization", "copay", "deductible", "refill", "pharmacy", "prescription", "milligrams", "twice a day",
    "electroencephalogram", "EEG", "MRI", "seizure", "labs", "neurologist",
    "metformin", "lisinopril", "atorvastatin", "amlodipine", "losartan", "levothyroxine", "omeprazole", "gabapentin",
    "albuterol", "insulin", "acetaminophen", "ibuprofen", "amoxicillin", "prednisone", "primary care physician",
    "immunizations", "DTaP", "Tdap", "IPV", "MMR", "chickenpox", "varicella", "flu vaccine", "strep throat", "rapid strep test",
    "throat culture", "swab", "lymph nodes", "tonsils", "low-grade fever"],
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
  // consulta médica (prueba del usuario, 0.3.5)
  { en: "swab his throat / swab her throat / swab your throat / swab the throat", es: "tomarle una muestra de la garganta, tomarle una muestra de la garganta, tomarle una muestra de la garganta, tomar una muestra de la garganta", dir: "en",
    mal: "limpiarle la garganta, limpiar su garganta, frotarle la garganta / limpiarle la garganta, limpiar su garganta / limpiarle la garganta, limpiar su garganta, limpiarte la garganta / limpiar la garganta" },
  { en: "feel your neck / feel his neck / feel her neck", es: "palparle el cuello, palparle el cuello, palparle el cuello", dir: "en",
    mal: "sentir su cuello, sentirte el cuello, sentir tu cuello, tocarte el cuello / sentir su cuello / sentir su cuello" },
  { en: "feel your belly / feel your tummy / feel your stomach", es: "palparle el abdomen, palparle la pancita, palparle el abdomen", dir: "en",
    mal: "sentir su vientre, sentir tu vientre, sentir su barriga / sentir tu barriguita, sentir su barriguita / sentir su estómago, sentir tu estómago" },
  { en: "say ah / say aah", es: "diga «ah», diga «ah»", dir: "en" },
  { en: "I sure can / sure can", es: "claro que sí, claro que sí", dir: "en", mal: "yo seguro que puedo, yo seguro que sí, yo claro que puedo, estoy seguro de que sí, estoy seguro de que puedo, seguro que puedo, claro que puedo / seguro que puedo, seguro que sí puedo" },
  // prueba del usuario (0.3.6, consulta médica)
  { en: "hanging in there / hang in there", es: "aguantando, aguante", dir: "en", mal: "colgando ahí, colgando allí, colgado ahí / cuelga ahí, aguanta ahí, cuelgue ahí" },
  { en: "so-so", es: "más o menos", dir: "en", mal: "so-so, así así, regular así, así" },
  { en: "we have a full house / full house", es: "hay mucha gente, mucha gente", dir: "en", mal: "tenemos una casa llena, tenemos la casa llena / una casa llena, casa llena" },
  { en: "I'll be seeing you today / I will be seeing you today", es: "le voy a atender hoy, le voy a atender hoy", dir: "en", mal: "le veré hoy, te veré hoy, lo veré hoy / le veré hoy, te veré hoy, lo veré hoy" },
  { en: "open your mouth for me", es: "abrir la boca", dir: "en", mal: "abrirme la boca, abrir su boca para mí, abrir la boca para mí" },
  // prueba del usuario (0.3.7): lumbalgia, infección urinaria
  { en: "the culprit behind", es: "la causa de", dir: "en", mal: "el culpable detrás de, al culpable detrás de, el culpable de" },
  { en: "hammer drill / hammer drills", es: "taladro percutor, taladros percutores", dir: "en", mal: "taladro de martillo / taladros de martillo" },
  { en: "working through the pain / work through the pain", es: "trabajando a pesar del dolor, trabajar a pesar del dolor", dir: "en", mal: "trabajando a través del dolor / trabajar a través del dolor" },
  { en: "pins and needles", es: "hormigueo", dir: "en", mal: "alfileres y agujas, agujas y alfileres" },
  { en: "shock-like pain / shooting pain / stabbing pain", es: "dolor como una descarga eléctrica, dolor punzante, dolor punzante", dir: "en", mal: "dolor de choque, dolor tipo choque / dolor de disparo, dolor fulminante / dolor apuñalante" },
  { en: "burn when you pee / burn when you urinate", es: "le arde al orinar, le arde al orinar", dir: "en", mal: "se quema cuando orina, quema cuando orina, se quema cuando orinas / se quema cuando orina, quema cuando orina, arde cuando orina" },
  { en: "UTI / UTIs", es: "infección urinaria, infecciones urinarias", dir: "en" },
  { en: "STI / STIs", es: "ITS, ITS", dir: "en", mal: "ETS / ETS" },
  { en: "go down a whole rabbit hole / go down a rabbit hole", es: "irse por las ramas, irse por las ramas", dir: "en", mal: "ir por un agujero de conejo, ir por todo un agujero de conejo / ir por un agujero de conejo, bajar por un agujero de conejo" },
  // llamada de emergencia (911) del usuario
  { en: "put away any pets / put away your pets / throw away any pets / secure any pets / put away the pets", es: "encierre a sus mascotas, encierre a sus mascotas, encierre a sus mascotas, encierre a sus mascotas, encierre a las mascotas", dir: "en",
    mal: "guarde cualquier mascota, aparte cualquier mascota / guarde sus mascotas, aparte sus mascotas / deseche cualquier mascota, tire cualquier mascota / asegure cualquier mascota / guarde las mascotas" },
  { en: "do you need Fire Rescue to respond out / do you need fire rescue to respond", es: "necesita que vayan los bomberos, necesita que vayan los bomberos", dir: "en" },
  { en: "I have them responding out to you / I have them driving out to you / I have them on the way", es: "ya van en camino hacia usted, ya van en camino hacia usted, ya van en camino", dir: "en", mal: "tengo el en camino hacia usted, tengo que responderle / los tengo en camino hacia usted / los tengo en camino" },
  { en: "I want you to put away any pets / I want you to put away your pets", es: "quiero que encierre a sus mascotas, quiero que encierre a sus mascotas", dir: "en", mal: "quiero que vaya a encierre a sus mascotas / quiero que vaya a encierre a sus mascotas" },
  // "deputy" en una llamada de policía o 911 es el oficial del sheriff, no un "diputado"
  { en: "deputy director / deputy sheriff / deputies / the deputy / deputy", es: "subdirector, oficial del sheriff, oficiales, el oficial, oficial", dir: "en",
    mal: "director adjunto, director diputado / diputado del sheriff, alguacil adjunto / diputados, ayudantes / el diputado, el ayudante, al diputado, al ayudante / diputado, ayudante" },
  { en: "get them to turn it down / turn the music down / turn it down", es: "que le bajen el volumen, bajar el volumen de la música, bajarle el volumen", dir: "en",
    mal: "hacer que lo rechacen, que lo rechacen / rechazar la música / rechazarlo" },
  { en: "heading out that way / heading your way", es: "en camino hacia allá, en camino hacia usted", dir: "en", mal: "dirigiéndose hacia allá, dirigiéndose de esa manera / dirigiéndose hacia usted, dirigiéndose a su manera" },
  { en: "disengaging", es: "me desconecto", dir: "en", mal: "desengancharse, desconectando, desenganchando" },
  { en: "police to remove a person / remove a person", es: "la policía sacara a una persona, sacar a una persona", dir: "en", mal: "la policía detuviera a una persona, la policía quitara a una persona / detener a una persona, quitar a una persona" },
  { en: "does he want police there anymore / do you want police there anymore / does she want police there anymore", es: "todavía quiere que vaya la policía, todavía quiere que vaya la policía, todavía quiere que vaya la policía", dir: "en", mal: "quiere más policías / quiere más policías / quiere más policías" },
  { en: "reach out to her / reach out to him / reach out to you / reach out to them", es: "comunicarme con ella, comunicarme con él, comunicarme con usted, comunicarme con ellos", dir: "en",
    mal: "llegar a ella, llegar hasta ella / llegar a él, llegar hasta él / llegar a usted, llegar a ti / llegar a ellos" },
  { en: "get here on his own / get here on her own", es: "llegar aquí por su cuenta, llegar aquí por su cuenta", dir: "en", mal: "seguir aquí por su cuenta / seguir aquí por su cuenta" },
  // visita de la escuela / trabajadora social (0.3.16)
  { en: "keep you on the line / take you on the line", es: "mantenerle en la línea, mantenerle en la línea", dir: "en", mal: "mantenerte en la línea / llevarle a la línea, llevarte a la línea" },
  { en: "how far is the walk", es: "qué tan lejos queda caminando", dir: "en", mal: "hasta dónde llega el paseo, qué tan lejos es el paseo" },
  { en: "what is the latest that", es: "a qué hora es lo más tarde que", dir: "en", mal: "qué es lo último que" },
  // llamada de policía por violencia doméstica (0.3.16)
  { en: "to the police cruiser / to the cruiser / the police cruiser / police cruiser / the cruiser / a cruiser", es: "a la patrulla, a la patrulla, la patrulla, patrulla, la patrulla, una patrulla", dir: "en",
    mal: "al crucero de policía / al crucero, hasta el crucero / el crucero de policía / crucero de policía / el crucero / un crucero" },
  { en: "the battery against / for the battery / domestic battery", es: "la agresión contra, por la agresión, agresión doméstica", dir: "en", mal: "la batería contra / por la batería / batería doméstica" },
  { en: "language line", es: "línea de intérpretes", dir: "en", mal: "línea del idioma, línea de idiomas, línea de lenguaje" },
  { en: "get her booked / get him booked / at booking / at book", es: "la fichemos, lo fichemos, en el fichaje, en el fichaje", dir: "en", mal: "la hagamos pasar / lo hagamos pasar / en la reserva / en el libro" },
  { en: "advise her that / advise him that", es: "informarle que, informarle que", dir: "en", mal: "aconsejarle eso, aconsejarle que / aconsejarle eso, aconsejarle que" },
  { en: "her partner / his partner / your partner / my partner / their partner", es: "su pareja, su pareja, su pareja, mi pareja, su pareja", dir: "en",
    mal: "su compañero, su compañera, su socio / su compañero, su compañera, su socio / su compañero, su compañera, su socio / mi compañero, mi compañera, mi socio / su compañero, su compañera, su socio" },
  { en: "she's under arrest / he's under arrest / you're under arrest", es: "está bajo arresto, está bajo arresto, está bajo arresto", dir: "en", mal: "la arrestarán / lo arrestarán / le arrestarán" },
  { en: "the other involved party / involved party", es: "la otra parte involucrada, parte involucrada", dir: "en", mal: "el otro partido involucrado / partido involucrado" },
  { en: "I think she means / I think he means / what she means / what he means", es: "creo que se refiere a, creo que se refiere a, a qué se refiere, a qué se refiere", dir: "en", mal: "creo que ella significa / creo que él significa / lo que ella significa, lo que quiere decir ella / lo que él significa" },
  { en: "living situation", es: "situación de vivienda", dir: "en", mal: "situación de vida" },
  { en: "a couple arguments / a couple of arguments / having an argument", es: "un par de discusiones, un par de discusiones, teniendo una discusión", dir: "en", mal: "un par de argumentos / un par de argumentos / teniendo un argumento" },
  { en: "having her stay the night / having him stay the night", es: "que ella se quede a pasar la noche, que él se quede a pasar la noche", dir: "en", mal: "tener su estancia la noche / tener su estancia la noche" },
  { en: "if you just want to tell her / if you just want to tell him / if you just want to let her know / if you just want to let him know / if you just want to ask her / if you just want to ask him / if you just want to advise her / if you just want to advise him",
    es: "por favor dígale, por favor dígale, por favor hágale saber, por favor hágale saber, por favor pregúntele, por favor pregúntele, por favor infórmele, por favor infórmele", dir: "en" },
  { en: "any flames or smoke / flames or smoke", es: "llamas o humo, llamas o humo", dir: "en", mal: "llama o humo / llama o humo" },
  { en: "down to the station", es: "a la comisaría", dir: "en", mal: "a la estación" },
  // llamadas de policía y 911 (advertencia de derechos, Miranda)
  { en: "you have the right to remain silent", es: "tiene derecho a guardar silencio", dir: "en" },
  { en: "can be used against you in a court of law / can and will be used against you in a court of law", es: "puede ser usada en su contra en un tribunal de justicia, puede y será usada en su contra en un tribunal de justicia", dir: "en", mal: "puede ser usada en su contra en un tribunal / puede y será usada en su contra en un tribunal" },
  { en: "you have the right at this time to talk to a lawyer / you have the right to talk to a lawyer", es: "tiene derecho en este momento a hablar con un abogado, tiene derecho a hablar con un abogado", dir: "en", mal: "tiene razón esta vez / tiene razón" },
  { en: "while you are being questioned", es: "mientras lo interrogan", dir: "en", mal: "mientras lo están interrogando, mientras está siendo interrogado" },
  { en: "if you cannot afford to hire a lawyer / if you cannot afford a lawyer", es: "si no puede pagar un abogado, si no puede pagar un abogado", dir: "en", mal: "si no puede permitirse contratar a un abogado / si no puede permitirse un abogado" },
  { en: "one will be appointed to represent you", es: "se le nombrará uno para que lo represente", dir: "en", mal: "uno será nombrado para representarlo" },
  { en: "lie on your side", es: "acuéstese de lado", dir: "en", mal: "acuéstese de su lado, acuéstate de tu lado" },
  { en: "unlock the door for us", es: "abrirnos la puerta", dir: "en", mal: "abrir la puerta para nosotros" },
  { en: "I didn't understand that", es: "no entendí eso", dir: "en", mal: "no lo entendía, no entendía eso" },
  { en: "we are not fighting / we're not fighting / family fights / family fight", es: "no estamos peleando, no estamos peleando, peleas familiares, pelea familiar", dir: "en", mal: "no estamos luchando / no estamos luchando / luchas familiares / lucha familiar" },
  { en: "you went too fast", es: "habló demasiado rápido", dir: "en", mal: "hayas ido demasiado rápido, haya ido demasiado rápido, fuiste demasiado rápido" },
  { en: "can you please have him / can you please have her / can you have him / can you have her", es: "puede pedirle por favor, puede pedirle por favor, puede pedirle, puede pedirle", dir: "en", mal: "puede tenerlo por favor / puede tenerla por favor / puede tenerlo / puede tenerla" },
  { en: "you're just in pain / you're in pain", es: "solo tiene dolor, tiene dolor", dir: "en", mal: "sólo está en el dolor, solo está en el dolor / está en el dolor" },
  { en: "how come you called 911 / how come you call 911", es: "por qué llamó al 911, por qué llamó al 911", dir: "en", mal: "cómo es que llamó al 911 / cómo es que llama al 911" },
  { en: "just wait there", es: "solo espere ahí", dir: "en", mal: "solo espera allí, espera allí" },
  { en: "opening statement", es: "declaración inicial", dir: "en", mal: "estado de cuenta de apertura, estado de apertura, declaración de apertura" },
  { en: "Fire Rescue", es: "los bomberos", dir: "en", mal: "Rescate de Bomberos, Rescate de Incendios, rescate de incendios, ayuda de bomberos" },
  { en: "driving out to you / responding out to you / on the way to you", es: "en camino hacia usted, en camino hacia usted, en camino hacia usted", dir: "en",
    mal: "echándole de aquí, conduciendo hacia usted, conduciendo hacia ti / respondiéndole, respondiendo a usted, que responderle / en camino a usted" },
  { en: "to respond out / respond out", es: "que vayan, que vayan", dir: "en", mal: "para responder, responder / responde, responder" },
  { en: "don't have anything to eat or drink / do not have anything to eat or drink", es: "no coma ni beba nada, no coma ni beba nada", dir: "en",
    mal: "no tendrá nada que comer ni beber, no tenga nada que comer ni beber, no tome nada de comer ni de beber / no tendrá nada que comer ni beber, no tenga nada que comer ni beber" },
  // prueba del usuario con 0.3.13
  { en: "streaks of pus", es: "rayas de pus", dir: "en" },
  { en: "white patches / white patch", es: "manchas blancas, mancha blanca", dir: "en", mal: "parches blancos / parche blanco" },
  // llamada de farmacia del usuario (0.3.13)
  { en: "for pickup / ready to pick up", es: "para recoger, lista para recoger", dir: "en", mal: "para su recogida, para recogida, para la recogida / listo para recoger" },
  { en: "on backorder / backordered / back order", es: "agotado temporalmente, agotado temporalmente, pedido pendiente", dir: "en",
    mal: "en espera, en pedido atrasado, en orden atrasada, en orden pendiente / pedido atrasado, ordenado de nuevo / orden atrasada, orden de espera" },
  { en: "it will ship / will ship / it ships", es: "se enviará, se enviará, se envía", dir: "en", mal: "se lanzará, se embarcará / se lanzará, se embarcará / se lanza" },
  { en: "I have no refills left / no refills left", es: "ya no me quedan resurtidos, no me quedan resurtidos", dir: "es" },
  { en: "the prescription expired / the prescription already expired / it already expired", es: "la receta se venció, la receta ya se venció, ya se venció", dir: "es" },
  { en: "may I please have your birthday / may I have your birthday / may I please have your date of birth / may I have your date of birth",
    es: "me puede dar su fecha de nacimiento, me puede dar su fecha de nacimiento, me puede dar su fecha de nacimiento, me puede dar su fecha de nacimiento", dir: "en",
    mal: "puedo tener su cumpleaños, por favor, puedo tener su cumpleaños / puedo tener su cumpleaños / puedo tener su fecha de nacimiento, por favor, puedo tener su fecha de nacimiento / puedo tener su fecha de nacimiento" },
  { en: "on a brief hold / on a quick hold / a brief hold", es: "en espera un momento, en espera un momento, un momento en espera", dir: "en",
    mal: "en un breve asimiento, en un breve sostenimiento, en una breve espera / en un rápido asimiento, en una espera rápida / un breve asimiento, una breve espera" },
  { en: "are you completely out / are you all out", es: "ya no le queda nada, ya no le queda nada", dir: "en", mal: "está completamente fuera, está totalmente fuera / está todo fuera" },
  { en: "miss a dosage / do miss a dose / do miss a dosage", es: "se salta una dosis, se salta una dosis, se salta una dosis", dir: "en", mal: "se olvida de una dosis, olvida una dosis, pierde una dosis / se olvida de una dosis / se olvida de una dosis" },
  { en: "your prescribing doctor / prescribing doctor / prescribing physician", es: "su médico que le receta, médico que le receta, médico que le receta", dir: "en",
    mal: "su médico que le prescribe, su médico prescriptor / médico que prescribe, médico que le prescribe, médico prescriptor / médico que prescribe, médico prescriptor" },
  { en: "I will get you over to / let's get you over to / I'm going to get you over to", es: "le voy a transferir a, vamos a transferirle a, le voy a transferir a", dir: "en",
    mal: "le llevaré a, lo llevaré a / vamos a llevarle a, vamos a llevarlo a / voy a llevarle a, le voy a llevar a" },
  // llamada de seguros del usuario (0.3.12)
  { en: "license plate / license plates / license plate number", es: "placa, placas, número de placa", dir: "en", mal: "matrícula, matrícula del vehículo / matrículas / número de matrícula" },
  { en: "nothing is pulling up / not pulling anything up / nothing pulled up", es: "no aparece nada, no me aparece nada, no apareció nada", dir: "en",
    mal: "nada se está acercando, nada está apareciendo, nada se está levantando / no está sacando nada, no está levantando nada, no está apareciendo nada / nada se acercó, nada apareció" },
  { en: "gotcha", es: "entendido", dir: "en", mal: "te tengo, lo tengo, te pillé" },
  { en: "year, make, and model / year, make and model / year make and model", es: "año, marca y modelo, año, marca y modelo, año, marca y modelo", dir: "en", mal: "marca y modelo / marca y modelo / marca y modelo" },
  // prueba del usuario (0.3.11): tutorial de Unity
  { en: "character game object / game object / game objects", es: "objeto de juego del personaje, objeto de juego, objetos de juego", dir: "en",
    mal: "objeto del juego de caracteres, objeto de juego de caracteres / objeto del juego / objetos del juego" },
  { en: "character controller", es: "controlador de personaje", dir: "en", mal: "controlador de personajes, controlador de caracteres" },
  { en: "the visuals / the visual", es: "la parte visual, la parte visual", dir: "en", mal: "las imágenes, los visuales, las visuales / el visual, lo visual" },
  // prueba del usuario (0.3.8): instrucciones de medicamentos
  { en: "the medication", es: "el medicamento", dir: "es" },
  { en: "acetaminophen", es: "acetaminofén", dir: "en", mal: "paracetamol" },
  { en: "routes of administration / route of administration", es: "vías de administración, vía de administración", dir: "en", mal: "rutas de administración / ruta de administración" },
  { en: "quiz you", es: "hacerle preguntas", dir: "en", mal: "interrogarlo, interrogarle, interrogarla, interrogar" },
  { en: "kind of means", es: "significa algo así como", dir: "en", mal: "tipo de medio, tipo de medios, una especie de medio, una especie de medios" },
  { en: "notice I didn't say / notice that I didn't say", es: "fíjese que no dije, fíjese que no dije", dir: "en", mal: "noté que no dije, note que no dije / noté que no dije, note que no dije" },
  { en: "he winces in pain when he eats / he winces in pain / winces in pain", es: "hace una mueca de dolor cuando come, hace una mueca de dolor, hace muecas de dolor", dir: "es" },
  { en: "sound good / sounds good / does that sound good", es: "le parece bien, le parece bien, le parece bien", dir: "en", mal: "suena bien / suena bien, suena bueno / eso suena bien, suena bien" },
  { en: "do those sound familiar / does that sound familiar / does this sound familiar", es: "le suenan, le suena, le suena", dir: "en",
    mal: "eso suena familiar, esos suenan familiares, te suenan familiares, le suenan familiares, suenan familiares / eso suena familiar, te suena familiar, suena familiar / esto suena familiar, suena familiar" },
  { en: "if that's okay / if that's ok / if that is okay", es: "si le parece bien, si le parece bien, si le parece bien", dir: "en", mal: "si está bien, si eso está bien / si está bien, si eso está bien / si está bien, si eso está bien" },
  { en: "those exact ones / those same ones / that same one", es: "esas mismas, esos mismos, ese mismo", dir: "es" },
  // la clave "MMR" (no "MMR vaccine") para no tapar la entrada del glosario de vacunas en inglés → español
  { en: "MMR / MMR vaccine", es: "triple viral, vacuna triple viral", dir: "es" },
  // intake médico (llamada del usuario, 0.3.18)
  { en: "your vitals / the vitals / his vitals / her vitals", es: "sus signos vitales, los signos vitales, sus signos vitales, sus signos vitales", dir: "en", mal: "sus vitales, sus señales vitales / los vitales / sus vitales / sus vitales" },
  { en: "your drug screen are all negative / your drug screen is all negative / your drug screen is negative / your drug screen came back negative / your drug test came back negative", es: "su prueba de drogas salió negativa, su prueba de drogas salió negativa, su prueba de drogas salió negativa, su prueba de drogas salió negativa, su prueba de drogas salió negativa", dir: "en" },
  { en: "this is a drug screen / it's a drug screen", es: "esta es una prueba de drogas, es una prueba de drogas", dir: "en" },
  { en: "I just need you to sign here / I need you to sign here / you need to sign here", es: "solo necesito que firme aquí, necesito que firme aquí, necesita firmar aquí", dir: "en", mal: "señal / señal / señal" },
  { en: "permission to treat you", es: "permiso para atenderle", dir: "en", mal: "permiso para tratarlo, permiso para tratarla, permiso para tratarle" },
  { en: "if you need medical attention", es: "si necesita atención médica", dir: "en" },
  { en: "I need a sample of urine / I need a urine sample / a sample of urine", es: "necesito una muestra de orina, necesito una muestra de orina, una muestra de orina", dir: "en", mal: "tampón / tampón / tampón" },
  { en: "detox from", es: "desintoxicarse de", dir: "en", mal: "desintoxicarte de" },
  { en: "Have you had a TB skin test done / have you had a TB skin test", es: "le han hecho una prueba cutánea de tuberculosis, le han hecho una prueba cutánea de tuberculosis", dir: "en" },
  { en: "Did you get a BCG vaccine / did you get the BCG vaccine", es: "le pusieron la vacuna BCG, le pusieron la vacuna BCG", dir: "en", mal: "le vacunaron contra la BCG / le vacunaron contra la BCG" },
  { en: "when you were a kid / when you were young / when you were a child", es: "de niño, de niño, de niño", dir: "en", mal: "cuando era joven / cuando era joven" },
  { en: "where do you get your medicine / where do you get your medications", es: "dónde consigue sus medicamentos, dónde consigue sus medicamentos", dir: "en" },
  { en: "Are you allergic to any medication / are you allergic to any medications", es: "es alérgico a alguna medicación, es alérgico a algún medicamento", dir: "en", mal: "es alérgico a cualquier medicación / es alérgico a cualquier medicamento" },
  { en: "going to the bathroom", es: "va al baño", dir: "en" },
  // estacionamiento / tránsito (llamada del usuario, 0.3.19)
  { en: "Can I have you pull your vehicle this way / can I have you pull your car this way / can you pull your vehicle this way / can you pull your car this way", es: "puede mover su vehículo hacia acá, puede mover su carro hacia acá, puede mover su vehículo hacia acá, puede mover su carro hacia acá", dir: "en", mal: "puedo hacer que tire de su vehículo de esta manera / puedo hacer que tire de su coche de esta manera" },
  { en: "pull your vehicle forward / pull your car forward / pull forward", es: "mueva su vehículo hacia adelante, mueva su carro hacia adelante, avance", dir: "en" },
  { en: "this car here can get out", es: "este carro pueda salir", dir: "en", mal: "este coche aquí pueda salir" },
  { en: "police, fire, or medical / police, fire or medical / police, fire, medical", es: "policía, bomberos o ambulancia, policía, bomberos o ambulancia, policía, bomberos o ambulancia", dir: "en" },
  { en: "rest of your day / the rest of your day", es: "resto del día, el resto del día", dir: "en", mal: "descanso de su día, descanso del día / el descanso de su día" },
  { en: "take care of yourself / take care of yourselves", es: "cuídese, cuídense", dir: "en", mal: "cuiden de sí mismos, cuide de sí mismo, cuídate a ti mismo / cuídense a sí mismos" },
  { en: "I'll let you go / I will let you go", es: "ya lo dejo, ya lo dejo", dir: "en", mal: "le dejaré ir, te dejaré ir / le dejaré ir" },
  { en: "had their blinker on / had their blinkers on / blinker on / blinkers on", es: "tenía puesta la direccional, tenía puestas las direccionales, direccional puesta, direccionales puestas", dir: "en", mal: "había sostenido los intermitentes / tenía sus intermitentes encendidos" },
  { en: "interpreter, what's your ID / interpreter ID / what's your interpreter ID", es: "intérprete, ¿cuál es su número de intérprete, número de intérprete, cuál es su número de intérprete", dir: "en", mal: "intérprete, ¿cuál es su identificación / identificación del intérprete, identificación de intérprete / cuál es su identificación de intérprete" },
  { en: "slim, medium, or heavy / slim, medium or heavy", es: "delgada, mediana o robusta, delgada, mediana o robusta", dir: "en", mal: "delgada, mediana o pesada / delgada, mediana o pesada" },
  { en: "are there any weapons / is there a weapon", es: "hay alguna arma, hay un arma", dir: "en", mal: "existe la alguna arma, existe alguna arma / existe un arma" },
  { en: "place you on a quick hold / place you on a brief hold / put you on a quick hold", es: "ponerlo en espera un momento, ponerlo en espera un momento, ponerlo en espera un momento", dir: "en", mal: "colocarlo en una espera rápida / colocarlo en una breve espera / ponerlo en una espera rápida" },
  { en: "get them conferenced in / get you conferenced in / conference them in", es: "agregarlos a la llamada, agregarlo a la llamada, agregarlos a la llamada", dir: "en", mal: "hacerles una conferencia, hacerles conferencia / hacerle una conferencia / conferenciarlos" },
  { en: "I do have that here / I do have it here", es: "sí lo tengo aquí, sí lo tengo aquí", dir: "en", mal: "tengo que soportarlo aquí, tengo eso aquí / lo tengo que" },
  { en: "get everything pulled up / pull everything up / get that pulled up", es: "abrir toda la información, abrir toda la información, abrir esa información", dir: "en", mal: "que todo se detenga, todo se detenga / detener todo / que eso se detenga" },
  { en: "a good phone number / a good callback number / a good contact number", es: "un número de teléfono donde se le pueda localizar, un número donde se le pueda localizar, un número donde se le pueda localizar", dir: "en", mal: "un buen número de teléfono / un buen número de devolución de llamada / un buen número de contacto" },
  { en: "if it was not towed / if it wasn't towed", es: "si no fue remolcado, si no fue remolcado", dir: "en", mal: "si no lo remolcaran, si no se remolcó / si no lo remolcaron" },
  { en: "an apartment, private home or business / an apartment, private home, or business / an apartment, a house or a business / apartment, house or business", es: "un apartamento, una casa particular o un negocio, un apartamento, una casa particular o un negocio, un apartamento, una casa o un negocio, apartamento, casa o negocio", dir: "en", mal: "un apartamento, casa privada o negocio / un apartamento, casa privada, o negocio / un apartamento, una casa o un negocio / apartamento, casa o negocio" },
  { en: "give us a call back / give us a callback / call us back", es: "vuelva a llamarnos, vuelva a llamarnos, vuelva a llamarnos", dir: "en", mal: "devuélvenos una llamada / devuélvanos una llamada / llámenos de vuelta" },
  { en: "sent out for dispatch / sent to dispatch", es: "enviada a despacho, enviada a despacho", dir: "en", mal: "enviado para su envío, enviado para su despacho / enviado al envío" },
  { en: "State your disclosure", es: "Diga su aviso de intérprete", dir: "en", mal: "Estado de cuenta de divulgación" },
  { en: "proof of ownership", es: "comprobante de propiedad", dir: "en", mal: "prueba de propiedad" },
  { en: "noise disturbance / noise complaint", es: "disturbio por ruido, queja por ruido", dir: "en", mal: "perturbación de ruido, perturbación por ruido / queja de ruido" },
  { en: "add your information on it / add your information to it / added your information", es: "agregar su información al reporte, agregar su información al reporte, agregué su información", dir: "en", mal: "añadir su información en él / añadir su información a él / añadido su información" },
  { en: "my operator number / operator number", es: "mi número de operador, número de operador", dir: "en", mal: "el número de operador, número de operación / número de operación" },
  { en: "callback number / call back number / a callback number / good callback number", es: "número para devolverle la llamada, número para devolverle la llamada, un número para devolverle la llamada, buen número para devolverle la llamada", dir: "en" },
  { en: "Can I get the address to the location / can I get the address of the location / can I get the address / can I have the address / can I get your address", es: "me puede dar la dirección del lugar, me puede dar la dirección del lugar, me puede dar la dirección, me puede dar la dirección, me puede dar su dirección", dir: "en" },
  { en: "the address to the location / the address of the location / address of the emergency", es: "la dirección del lugar, la dirección del lugar, dirección de la emergencia", dir: "en", mal: "la dirección a la ubicación / la dirección de la ubicación" },
  { en: "check your blood sugar / check your sugar", es: "revisar su azúcar, revisar su azúcar", dir: "en" },
];
