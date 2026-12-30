# Inturpreneur — aplicación de escritorio (Windows)

La app reemplaza a la página: misma interfaz, pero el audio y el reconocimiento de voz corren dentro de la app,
con la tarjeta gráfica. **Nada de la llamada sale de tu computadora** y al presionar **End** se borra todo.

## Instalar

1. Entra a la sección **Releases** del repositorio y descarga `Inturpreneur_x.y.z_x64-setup.exe`.
2. Ábrelo. Windows puede mostrar **"Windows protegió su PC"** (SmartScreen) porque el instalador todavía no
   está firmado: haz clic en **Más información → Ejecutar de todas formas**.
3. El instalador propone la carpeta `C:\Users\<tú>\AppData\Local\Inturpreneur`. Puedes elegir otra
   (por ejemplo `D:\Inturpreneur`). **Todo** queda en esa carpeta: la app, los modelos, tu configuración
   y la caché de la ventana.

## Primer uso

- Al abrir por primera vez, la app descarga **una sola vez** los motores de voz y traducción
  (~950 MB con GPU; ~570 MB sin GPU). Verás el progreso arriba. Después funciona sin internet.
- Si ya tenías una versión anterior, al actualizar solo se descarga el **traductor nuevo** (~320 MB, una vez);
  el traductor viejo se borra solo.
- Elige la fuente de audio:
  - **System audio (what you hear)** — escucha lo que suena en tus audífonos o bocinas
    (la llamada). No necesitas "Stereo Mix" ni cables virtuales.
  - **Microphone** — solo tu micrófono.
  - **System audio + microphone** — ambos.
- **Start** (Alt+S) · **Pause / Resume** (Alt+P) · **End** (Alt+E, borra todo) · cambiar idioma (Alt+L).

## Actualizaciones (sin descargar nada a mano)

- Al abrir la app, revisa una sola vez si hay una versión nueva en GitHub. Si la hay, verás arriba:
  **"Update available — Update now / Later"**.
- **Update now**: descarga solo el instalador nuevo (~10 MB), lo verifica (SHA-256), se instala en la misma
  carpeta y la app se vuelve a abrir sola. Tus **modelos, vocabulario, tarjetas y configuración se conservan**;
  nunca se vuelven a descargar los modelos. El instalador descargado se borra solo.
- **Later**: no hace nada; te lo vuelve a ofrecer la próxima vez que abras la app.
- Nunca se actualiza sola ni durante una llamada. También puedes revisar a mano en **Settings → Check for updates**.

## Traducción (nueva en 0.3.0)

- La traducción ahora usa **opus-mt** (Universidad de Helsinki), que corre en tu procesador, sin internet:
  - inglés → español: modelo grande *tc-big* (el que mejor traduce);
  - español → inglés: *opus-mt-es-en*.
- La comparamos con el traductor anterior (Bergamot) y con modelos de lenguaje pequeños (Qwen 2.5 1.5B,
  Gemma 3 1B, SalamandraTA 2B) en 103 frases reales de seguros, médicas, banco, legal, inmigración y números
  (`tests/traduccion/`):

  | Traductor | Calidad (chrF) | Términos correctos | Números intactos | Tiempo por frase |
  |---|---|---|---|---|
  | Bergamot (anterior, con tu vocabulario) | 72.3 | 84 / 103 | 100 / 103 | ~0.06 s |
  | **opus-mt (nuevo)** | **77.9** | **94 / 103** | **101 / 103** | ~0.4–0.7 s |
  | SalamandraTA 2B | 73.7 | 89 / 103 | 101 / 103 | ~0.9 s · 2.6 GB de RAM |
  | Qwen 2.5 1.5B | 64.7 | 75 / 103 | 101 / 103 | ~0.9 s · 2.1 GB de RAM |
  | Gemma 3 1B | 61.5 | 69 / 103 | 97 / 103 | ~0.8 s · 1.6 GB de RAM |

  Bergamot deformaba palabras ("sobredibusada", "espese", "delecriarte") y cambiaba el formato de los números
  ("$3,482.17" → "3.482,17 dólares", "2:45 p.m." → "14.45 horas"). Los modelos de lenguaje pequeños traducen peor
  y gastan mucha más memoria, así que no se usan.
- **Números protegidos:** si una traducción cambia, pierde o inventa una cifra, se vuelve a traducir con cada
  número protegido y se copia exactamente como se dijo. "fifteen hundred dollars" se traduce como 1,500.
- El traductor se carga al presionar **Start** y se libera al presionar **End**.
- **Trato de "usted":** el traductor a veces tuteaba ("¿Estás tomando…?", "Voy a examinarte"). Ahora la traducción
  al español usa "usted", como un intérprete profesional ("¿Está tomando…?", "Voy a examinarle"). Se puede quitar en
  **Settings → Use “usted” in Spanish translations**.
- "A mi hermana también le dan" (sin decir qué) salía "My sister gets hit, too" o "is given too". Ahora:
  *"My sister gets that, too."* Las preguntas siempre llevan "¿".
- Frases típicas de llamada que antes salían al pie de la letra: "Bear with me" → *Permítame un momento*,
  "spell your last name" → *deletrear su apellido*, "fill a prescription" → *surtir la receta*,
  "me corrieron" → *I got fired*, "el perito" → *the adjuster* (llamadas de seguros).

## Números en la transcripción (arreglado en 0.3.0)

- Si el motor rápido oía mal un dígito, la corrección del motor preciso se **rechazaba** y el número equivocado
  se quedaba en pantalla. Ahora el motor preciso puede **corregir** dígitos (nunca quitarlos).
- Un número dictado en partes ("two zero, two four … three three, seven one") ahora se une bien: "2024-3371".
- La corrección de una fila completa ya no puede **inventar** dígitos (antes un Seguro Social podía quedar con
  uno de más).
- Probado con los 6 audios de prueba y el modelo grande (el de tu laptop con GPU): todos los dígitos correctos.

## Novedades de 0.3.31 (llamada del banco: verificación por mensaje de texto)

- **Números dictados en español que se oían como inglés** ("Three, four, ocho…", "Quarantine, … Water"): la app vuelve a
  oír ese pedazo en español y solo lo cambia si de verdad trae un número. Nunca adivina dígitos: confírmalos de oído.
- Un pedazo de solo cifras ("28,") ya no salta a la columna de inglés a la mitad de un teléfono en español.
- **Frases que desaparecían al traducir:** "Buenos días." → *Good morning.*; "Hasta luego." → *Goodbye.*;
  "Fantastic." → *Fantástico.*; "Normal cell phone charges may apply" ya se traduce.
- "this is Nina from…" → *le habla Nina de…* (antes "esta es Nina"); "I appreciate" (cortado) → *Se lo agradezco*.
- "maybe my third or recorded" (mal oído) → *may be monitored or recorded*; "You're fully mean" → *your full name*;
  "Can I read it back to me the code" → *¿Me puede leer el código?*; "Let me provide to me the phone number" → *Por favor,
  deme el número*.
- *one-time code* → *código de un solo uso*; *talking on mute* → *con el micrófono silenciado*.

## Novedades de 0.3.30 (mesa de ayuda y control de tránsito)

- **Dígitos de contraseñas y números dictados:** "4 8 9,1 9" ya no se convierte en decimal ("9**.**1 9"): sale
  *4 8 9, 1 9*. "siate siate" (mal oído) → *siete siete*. Los decimales de verdad ("9,1 por ciento") no cambian.
- **Inglés dentro de la columna de español:** si el motor preciso traduce una frase en vez de escribirla, en una fila con
  varias partes se conserva lo que se oyó en español. "Bem, correcto" → *Bien, correcto*, en la columna de español.
- **"Thank you" inventados:** si un ruido se corrige a otro "Thank you." justo después de uno igual, no se agrega otra
  fila; "the Thank you." → *Gracias* (antes "Gracias por su comentario"). "Phone ringing." ya no aparece como frase.
- **Menú telefónico:** "tecla numeral" → *pound key* (antes "numeral key"); "lo que escúteré fue" → *What I heard was*;
  "Gracias por llamar Marta Ruiz" → *Thanks for calling, Marta Ruiz*.
- **Soporte técnico:** *service desk* → *mesa de servicio* y *help desk* → *mesa de ayuda* (antes "escritorio del
  servidor" o "mostrador"); "está entrando" → *It's logging in* (antes "He's coming in"); "no me deja entrar" → *It
  won't let me log in*; *ticket* → *ticket* (antes "billete"); *case sensitive* → *distingue entre mayúsculas y
  minúsculas*; la contraseña que "venció" → *expired*. Solo cuando la llamada es de soporte.
- "only date and the month" → *solo el día y el mes*; "when we rehired, month and year" (mal oído) → *when were you
  hired*; "Interpreter do not say the opening statement disclosure" → *Intérprete, no diga el aviso inicial*.

Control de tránsito:

- "it's our **policy** that we tow" → *nuestra política* (antes "póliza"); *insurance policy* sigue siendo *póliza*.
- "wait in his death" (mal oído) → *wait in his **vehicle***; "held the weight and it's vehicle" → *tell him to wait in
  his vehicle*.
- "Let him know to the DMV because…" → *Hágale saber que… el Departamento de Vehículos Motorizados exige…* (antes parecía
  que había que avisarle al DMV). "hazle saber" → *hágale saber*; "díselo" → *dígaselo*.
- *license plate* / *tags* → *placa(s)* (antes "matrícula" o "etiquetas"); *traffic citation* → *multa de tránsito*;
  *feet* → *pies* (antes a veces "metros"); "If he don't" → *Si no lo tiene*.
- "me tiene emplacado" → *the guy who's dealing with the plates* (antes "has me on board"); "Ese le sirve" → *That one
  works for you* (antes "good for him").
- Una frase cortada en "as long as he's…" ya no inventa el final, y se une con lo que sigue.

## Novedades de 0.3.29 (llamada de policía: acoso en el trabajo)

- **Teléfono repetido en bucle:** "503 753. 753. 753. 753…" (el motor repetía el mismo grupo 10 veces) ahora se
  muestra **una sola vez**, sin quitar lo que sigue. Si alguien lo dice 2 o 3 veces, no se toca. Si el motor oyó mal
  un dígito, eso no se adivina: hay que confirmarlo.
- **"compañero/a" en una llamada del trabajo → *co-worker*** (antes "partner", que con la policía se entiende como la
  pareja). "mi pareja" sigue siendo *partner* y "compañero de la escuela", *schoolmate*.
- **Quién hizo qué:** "Pasó por mi lado rozándome" → *He walked past me brushing against me* (antes "**I** pass by
  rubbing"); "yo le dije… no puedes estar tocándome" → *I told him* (antes "I told **you**"); "él dice que yo no, que no
  lo hizo" → *he says he didn't* (antes "he says **I** didn't").
- "me anda faltando" → *he's disrespecting me* (antes "he's missing me"); "él te rozó" → *he brushed against you*
  (antes "grazed"); "se me juntó todo" → *it all piled up* (antes "I got it all together"); "temblar bien" → *shaking
  so much*; "me puse mal" (llorando) → *I got very upset*; "llámenle la atención" → *reprimand him*; "invitando a
  tomar" → *inviting me for drinks*; "yo y ella" → *she and I*.
- **"rozar" → *brushed against*** (nunca "grazed" ni "rubbed"); "me pasó la mano" → *touched me with his hand* (antes
  "he passed through my hand").
- **Frases que salían al revés:** "me tuvieron que dar unas pastillas" → *they had to give me* (antes "I had to give
  myself"); "me estaba dando respeto a Miguel" (mal oído) → *Miguel was disrespecting me*; "me anda… él agarra y se
  ríe" → *he laughs* (antes "he grabs").
- "Juan" se queda como *Juan* (antes "John"), igual que Miguel, José, María y otros nombres.
- "terminó su turno" → *their shift ended*; "dry through" → *drive-thru*; "la mana, ¿Yerme?" → *la manager*;
  "ando batallando" → *I'm always having trouble* (no "fighting").
- "that's a harassment path" → *ese es un caso de acoso* (antes "camino"); "smack" → *manotazo*; "faltarte el respeto"
  → *faltarle el respeto*.
- Dos oraciones pegadas sin punto ("…la mano O sea, me rozó") se separan y ya no se pierde una.
- "Tacovell" → *Taco Bell*; "tocando mes" → *tocándome*; "no sé, la primera mujer, hay dos más" → *no soy la primera*.
- "potential harassment" → *posible acoso*; "he still works at the same job" → ***él** todavía trabaja en el mismo
  lugar*; "male, female?" → *¿Es hombre o mujer?*; "how you make money" → *cómo se gana la vida*; "Start with there" →
  *Empiece por ahí*; "I got a call over the phone to Rosa" → *Tengo una llamada telefónica para Rosa* (antes "recibí").
- "Disclosure on this call" → *Su aviso de intérprete para esta llamada* (antes "divulgación").
- Las muletillas y tartamudeos ("um, she's, she's… a, uh, a") ya no pasan a la traducción; el original no cambia.
- Una fila con solo un punto (".") ya no aparece; "Bee!" → *Beep!* (antes "¡Abejorro!").

## Novedades de 0.3.28 (llamada de banco: cargo pendiente)

- **"dispute" → *reclamación*** (más fácil de entender que "disputa"): "raise / create the dispute" → *abrir la
  reclamación*. "domestic dispute" (policía) sigue siendo *disputa doméstica*. La ficha del glosario
  "Chargeback / dispute" ahora dice *contracargo, reclamación*.
- Cargo "posted" → *registrado* (antes "publicado"): "it's not posted yet" → *aún no se ha registrado*;
  "this is showing as pending" → *aparece como pendiente*.
- "on their end" → *por su parte*; "from our end" → *de nuestra parte* (antes "en su extremo", "al final").
- "reach out to us" → *comunicarse con nosotros* (antes "llegar a nosotros").
- "May I know your name?" → *¿Me puede decir su nombre?* (antes "¿Puedo saber…?").
- "card members" → *el titular de la tarjeta*.
- "Thank you so much Thank you" ya no se inventa → *Muchas gracias. Gracias.* (antes "…por su comentario").
- "recorded. Monitoring and lies for compliance" → *recorded, monitored and analyzed* (antes "mentiras").
- "en la ad de américa express" → *en la app de American Express*; "me salió como que no se hizo la reserva" →
  *it showed as if the reservation didn't go through*.

## Novedades de 0.3.27 (llamada de policía: arresto)

- **Términos legales:** "false imprisonment" → *privación ilegal de la libertad* (antes "encarcelamiento falso");
  "aggravated assault" → *agresión agravada*; "process the booking" → *el registro de ingreso* (antes "la reserva");
  "bonded out" → *salir bajo fianza* (antes "expulsado"); "find guilt" → *determinar la culpabilidad*.
- "this is Officer Burke" → *soy el oficial Burke* (antes "soy Officer Burke").
- "the story she provided us, and the story he provided us" → *la historia que **ella** nos dio, y la que **él**
  nos dio* (antes las dos decían "que nos proporcionó" y no se sabía quién).
- "he'll get to explain his side of the story" → *podrá explicar su versión de los hechos* (antes "tendrá que
  explicar su lado de la historia").
- "at her own will" → *por su propia voluntad*; "has to be able to" → *tiene que poder*.
- "I'm going to get out of here" (el oficial se despide) → *yo me retiro*.
- "¿Lo vamos a poder sacar?" → *get him out* (antes "get him").

## Novedades de 0.3.26 (llamada de la cartera en el carro remolcado)

- **Ya no se pierde un teléfono al traducir:** "425-475-7475. And that guy's name is Marcos." salía solo
  *"Y el nombre de ese tipo es Marcos"* (¡el número desaparecía!). Ahora una oración que solo son números se deja
  tal cual: *425-475-7475. Y el nombre de ese tipo es Marcos.*
- "Mary's towing" → *Mary's Towing* (nombre de la grúa; antes "el remolque de María").
- "mountain lake parrots" → *Mountlake Terrace* (antes "los loros del lago de montaña").
- "dónde había quedado el carro para bajar mi cartera" → *the car… to get my wallet* (antes "the cart… to lower").
- "quedó en el carro" (la cartera) → *it was left in the car* (antes "I'm in the car").
- "yo me puedo marcar" → *I can call* (antes "dial myself up"); "gonna" → *going to*.
- "just have them…" → *pídales que…* (antes "haz que / pídeles", tuteo).
- "Awesome." ya no se pierde → *Excelente.*

## Novedades de 0.3.25 (llamada del balcón)

- **"el seguro" de una puerta, ventana o balcón → *lock*** (antes "insurance"). "Pienso que el seguro sí, porque
  por ahí fue donde entró" → *I think it was the lock, because that's where he came in.*
  "su seguro" / "llamar a su seguro" sigue siendo *insurance*.
- "Debería estar, porque…" (sin sujeto) → *It should be…* (antes "I should be").
- **Fecha dictada en números:** "12 del 10, 96" → *12 de octubre de 1996* → *October 12, 1996*, y sale en Key info
  como fecha de nacimiento (antes "12 of 10, 96" y en Key info se perdía un dígito).
- Las fechas traducidas al inglés van al estilo de EE. UU.: *May 3, 1985* (antes "3 May 1985").
- "what's a good phone number for him?" → *¿Y cuál es un número de teléfono donde se lo pueda localizar?*
  (antes "qué es… para él").
- "put you on a brief hold post" → *brief hold, please* → *¿Puedo ponerle en espera un momento, por favor?*
- "'cause" → *because* (más formal).

## Novedades de 0.3.24 (frases cortadas con "...")

- Una frase que se corta a la mitad ("I'm contacting you regarding a...") hacía que el traductor **inventara**
  una frase que nadie dijo ("Me gusta mucho la idea de que la gente..."). Ahora se traduce solo lo que se dijo:
  *Me estoy comunicando con usted con respecto a...*

## Novedades de 0.3.23 (llamada de la cárcel / corte)

- **Una frase en inglés marcada como español** ("No, not any.") ahora pasa a la columna EN y se traduce bien
  (*No, ninguno*). Antes salía "No, no ningún".
- "any thoughts about suicide" → *pensamientos suicidas* (antes "alguna idea sobre el suicidio").
- "okay to save the night" → *stay the night* → *pasar la noche* (antes "salvar la noche" o "Quédese hasta…").
- "until he's transported" → *hasta que lo trasladen*.
- "first district court" → *la corte del Primer Distrito* (antes "la primera corte de distrito").
- "transported to It's the first district" → *to the first district* (sin el "It es").
- "Could I get your personal code?" → *¿Me podría dar su código personal?* (antes "¿Podría obtener…?").

## Novedades de 0.3.22 (llamada del 911 del estacionamiento)

- **Placas completas en Key info:** "su placa, es J.E. 4972 DC" ahora se guarda como **JE4972DC** (antes solo
  quedaba "4972" y se perdían las letras). También "A B C 1234" o "7XYZ123".
- **"placa" en una llamada de un carro → *license plate*** (antes "badge"). Si se habla de un policía, sigue
  siendo *badge*.
- **Toyota "Rackford" / "Rav for" → *Toyota RAV4*.**
- "color rojo" → *red* (antes "red colour"); "pago mi parqueo" → *pay for my parking*;
  "teniendo relaciones íntimas" → *being intimate*.
- "Statement disclosure on this call" → *State your disclosure…* → *Diga su aviso de intérprete*.
- "Is this an apartment, private home or business?" → *¿Es un apartamento, una casa particular o un negocio?*
- "this car has been sent out for dispatch" → *this call…* → *Esta llamada ha sido enviada a despacho*.
- "give us a call back" → *vuelva a llamarnos* (antes "devuélvenos una llamada").
- "I know that'll be all" (respuesta) → *No, that'll be all*; "Do 26." → *226*.
- De la llamada del asalto (Crofton):
  - "Was that apartment one?" → *apartment 1* → *¿Era ese apartamento 1?* (antes se perdía el "uno").
  - "Intervary," → *Interpreter,* → *Intérprete*.
  - Letras deletreadas sueltas ("T. E. I.") se quedan igual (antes "T. E. Yo.").
  - "They are outside of…" → *Están afuera de…* (antes "Se encuentra fuera de").
  - "policía" → *officer / police* (antes "cop", informal).
  - "Okay, did anybody…?" ya no pierde el "Okay" → *De acuerdo. ¿Alguien…?*
- **¿Dónde está el alfabeto fonético?** Panel **Cards** → categoría **Clarification** → tarjeta
  **"Phonetic alphabet (spelling)"**. También aparece sola como sugerencia cuando alguien dice "as in",
  "spell" o "deletree".

## Novedades de 0.3.21 (copiar la conversación y tu práctica de terminología)

- **Botón "Copy transcript"** (arriba de la conversación, junto a A− A+): copia toda la llamada —hora, idioma,
  original, traducción y tus notas— al portapapeles para pegarla donde quieras. La app no la guarda en ningún lado.
- **Aviso al presionar End:** si hay conversación o notas, pregunta *"End the call?"* con tres botones:
  **Cancel**, **Copy transcript** y **End call**. Así no se borra por accidente.
- **El buscador traduce siempre lo que escribes** (cuadro "Search or translate a word…"): antes, si la palabra
  se parecía a alguna ficha del glosario, no la traducía, y una palabra sin acento ("perro") se tomaba como inglés.
  Ahora la traducción sale arriba, en el sentido correcto (EN → ES o ES → EN), y debajo las fichas que coinciden.
  "cita" sin más contexto sale *appointment* (no "date").
- **Términos de tu práctica:**
  - "cosigner / co-signer" → *aval* (antes "cosignatario"); "Aval og Feador" → *aval o fiador*.
  - "the car started to fishtail" → *el carro comenzó a colearse* (antes "a cola de pescado").
  - "disciplinary segregation" → *segregación disciplinaria*; "a 4 wheel drive" → *de tracción en las 4 ruedas*.
  - "had held blinkers on" → *tenía puesta la direccional*; "breathing tube" → *tubo respiratorio*.
  - "the most dangerous peril" → *el riesgo más peligroso*; "ILEP" → *LEP*; "Co-siigner" → *Co-signer*.
  - "rest of your day" → *resto del día*; "Take care of yourself" → *Cuídese*; "I'll let you go" → *Ya lo dejo*;
    "Pretend…" → *Finja…*

## Novedades de 0.3.20 (tras tu llamada del 911)

- **Frases en español en la columna EN** ("Yo soy driver", "No duerme nada"): si la frase es claramente español, va a
  la columna ES desde el principio y se traduce al inglés (antes se "traducía" al español).
- **Salud mental y emergencias:**
  - "psicofenia", "enciclofenia", "sincrofénico" → *esquizofrenia / esquizofrénico*; "bipolo", "baipolo" → *bipolar*.
  - "bebiendo roma y alicoy" → *ron y alcohol*; "un brevoy" → *un revólver*; "no dueme" → *no duerme*.
  - "ponerle las esposas con grillo" → *handcuffs… restraints* (antes "wife… cricket").
- **Preguntas del operador:**
  - "Are there any weapons?" → *¿Hay alguna arma?* (antes "¿Existe la alguna arma?").
  - "Is he being violent?" → *¿Está violento?*; "How is he being violent?" → *¿Qué está haciendo? ¿Cómo está violento?*
  - "slim, medium, or heavy" → *delgada, mediana o robusta* (no "pesada"); "private house" → *casa particular*.
  - "I'm going to play some on a quick hold" → *Voy a ponerlo en espera un momento* (antes "Voy a tocar un poco…").
- **Letras sueltas** ya no se pierden: "He said E like five times" → *Dijo E como cinco veces* (antes "Dijo que como
  cinco veces").
- "Will you be able to…?" → *¿Podrá…?* (no "¿Será capaz de…?"); "Interpreter, what's your ID?" → *¿cuál es su número
  de intérprete?*
- **Otros:** "Ok, atienda" → *Okay, listen*; "trae a los toditos" → *todos*; "Juan Evautista" → *Juan Bautista* (sin
  "John the Baptist"); teléfono dictado "9.17 5.64" → *917 564*.

## Novedades de 0.3.19 (alfabeto fonético)

- **Deletreos con el alfabeto fonético:** cuando alguien deletrea en **Key info** aparece la palabra ya armada.
  - "Sierra Mike India Tango Hotel" → **Smith**.
  - "S as in Sam, M as in Mary…" → **SMI…**.
  - "Policy number Bravo Charlie 4 7 2 9" → póliza **BC4729**.
  - En español: "B de burro, A de Ana, R de Roberto" → **BAR**.
  - Dos nombres sueltos como "Victor and Oscar" no se toman por deletreo.
- **Traducción de deletreos:**
  - "S as in Sam" → *S de Sam* (antes "S como en Sam", y "I as in Ida" salía "yo como en Ida").
  - "B de burro" → *B as in burro* (se conserva la palabra; antes "as in donkey").
  - Las palabras del alfabeto se dicen igual: *Echo*, no "Eco".
- **Tarjetas nuevas** (Clarification):
  - **Phonetic alphabet**: Alpha, Bravo, Charlie… y en español A de Ana, B de burro, C de casa…
  - **Ask to spell with examples**: para pedir el deletreo con una palabra por letra.
- **Correcciones de tu llamada:**
  - "What's your name one more time?" → *¿Cómo se llama?* (sin "una vez más").
  - "A ver, Antonio" → *Let's see, Antonio* (antes "To see").
  - "Can I have you pull your vehicle this way so this car can get out?" → *¿Puede mover su vehículo hacia acá
    para que este carro pueda salir?* (antes "¿Puedo hacer que tire de su vehículo…?").
- **Números dictados uno por uno** se escriben con cifras: "seven, seven, six, zero" → **7, 7, 6, 0** (también en
  español: "siete, cuatro, cinco, dos" → 7, 4, 5, 2). Así se ven mejor y no se pierden al traducir.
- **Llamada al 911:**
  - "callback nine 9-2-1…" → *callback number 9-2-1…* → *número para devolverle la llamada* (antes se perdía).
  - "Can I get the address to the location?" → *¿Me puede dar la dirección del lugar?* (antes "¿Puedo obtener…?").
  - "house, department, or business" → *casa, apartamento o negocio*.
  - "Hello, caller." → *Hola, ¿sigue en la línea?* (antes "Hola, llame").
  - "hungover, would you…" → *Hang on, would you…* → *Espere, ¿podría…?*
  - "Beep!" → *¡Bip!* (antes "¡Piano!").
  - "police via medical" → *police, fire, or medical* → *policía, bomberos o servicios médicos*.
  - "My operating number is…" → *Mi número de operador es…*.
  - "Hello? Hello?" → *¿Hola? ¿Hola?* (antes "¿Diga?").
- **Español de México:**
  - "Mano, me duele…" → *Brother, it hurts…* (antes "Hand").
  - "no me puedo parar" → *I can't get up* (antes "I can't stop").
  - "el estombo" → *el estómago*; "me doli" → *me dolió*.
  - "mucha huya" → *mucha bulla* → *a lot of noise*; "No aportamento" → *No, apartamento*.
- **La traducción aparece más rápido:** la frase, sus oraciones y tus términos preferidos se traducen juntos en una
  sola pasada (antes iban una tras otra, hasta 4 por frase, y cada una esperaba su turno). Si un término ya se
  cambió antes en la llamada, se protege desde el principio. Mismas traducciones, menos espera.
- **Llamada del carro (tu reporte):**
  - "let me get them conferenced in" → *déjenme agregarlos a la llamada* (antes "hacerles una conferencia").
  - "Can I get his name?" → *¿Me puede dar su nombre?* (antes "¿Puedo conseguir…?").
  - "I do have that here just bear with me to get everything pulled up" → *Sí lo tengo aquí. Permítame un momento
    para abrir toda la información* (antes "tengo que soportarlo… que todo se detenga").
  - "the 21 White Dodge Charger" → *el Dodge Charger blanco 2021*.
  - "a good phone number" → *un número de teléfono donde se le pueda localizar*; "Keep going" → *Continúe*;
    "was stolen" → *fue robado*; "we would not be able to" → *no podríamos*; "proof of ownership" → *el comprobante
    de propiedad*.
  - "los 8 números del BIN" → *VIN*; "tengo la del registro" (de un carro) → *I have the registration*.
  - Muletillas: "ok este pues…", "va a ser este 970", "el cómo se llama" ya no se traducen como "this one".
- **Datos dictados:**
  - Teléfono partido con puntos "970. 379 98.54" → **970-379-9854**, y Key info lo muestra como **Phone** aunque
    nadie diga "phone".
  - Correo dictado "nombre1234 arroba gmail punto com" → **nombre1234@gmail.com** (también en Key info).
  - "Rifle colorado 81-650" → **Rifle, Colorado 81650** (antes "Red rifle").
  - Deletreo con puntos "M. for Mike, Z. for Zulu" → *M de Mike, Z de Zulu*; "Arfer Romeo" → *R de Romeo*.
- **Fila en español marcada como inglés** ("ok va a ser a María" en la columna EN y sin traducir): si el texto
  corregido es claramente español, la fila pasa a ES y se traduce.
- **"Sí" se traduce "Yes", nunca "Yeah"** (sonaba informal). Lo mismo "Yep" → *Yes* y "Nope" → *No*.
- **La dirección ya no se pierde en Key info:**
  - Se detecta aunque nadie diga "address": "dispatched to 2828 Hayes Road" → **Address: 2828 Hayes Road**.
  - Si la misma dirección se oye distinta ("2828 Highest Road" y luego "2828 Hayes Road"), queda **una sola** con la
    versión más reciente y el aviso **"Earlier: 2828 Highest Road — confirm"**, para que confirmes con quien llama.
- **Más frases del 911:** "house apartment or business" ya conserva *casa*; "same page disturbance" → *noise
  disturbance* → *disturbio por ruido*; "The music is still going right." → *La música sigue sonando, ¿verdad?*;
  "I'm going to go ahead and add your information" → *Voy a agregar su información al reporte* (antes "Voy a seguir
  adelante y…"); "I'll go ahead and let them know" → *Les voy a avisar*.

## Novedades de 0.3.18 (tras tu llamada médica de admisión)

- **"Gracias por su interés"** ya no aparece: "Thank you" sin punto ahora sale siempre "Gracias".
- **Examen médico:** "bio signs" y "your Bible" ahora salen como *signos vitales*. "Quite hay" sale como *bastante
  alta*. "A tampon of urine" sale como *una muestra de orina*. "Drug screen" sale como *prueba de drogas* (no
  "pantalla"). "I just needed a sign here" sale como *Solo necesito que firme aquí*. "Check your bloodstream" sale
  como *revisar su azúcar*.
- **BCG:** "Did you get a BCG vaccine…?" sale como *¿Le pusieron la vacuna BCG de niño?*. "Have you had a TB skin
  test…?" sale como *¿Le han hecho una prueba cutánea de tuberculosis…?*.
- **Más usted y mejor gramática:** *¿Recuerda…?* (antes "¿Recuerde…?"), *¿Fuma o vapea?*, *¿Dónde consigue…?*,
  *¿En qué país nació?*, *desintoxicarse* y *alguna medicación* (antes "cualquier medicación"). "Voy a revisar"
  ya no sale como "Voy a ir a revisar".
- **"…to the bathroom interpreter"** sale como *va al baño, intérprete* (antes "el intérprete del baño").
- **"What was that again?"** sale como *¿Me lo repite?*. "Sure, sure" sale como *Claro, claro*.
- **Español hablado:**
  - "Yo nomás estoy tomando…" sale como *I'm just taking…* (antes "I'm **not** taking", que era lo contrario).
  - "Tengo harta gripa" sale como *a lot of flu*.
  - "Ya tenía tres meses que fui" sale como *I went three months ago* (antes "I was three months old").
  - "Me pico la sangre / el dedo" sale como *stick my finger* (antes "drink my blood").
- **Metformina:** "menformina" y "mejor mina" se corrigen a *metformina*.
- **"No me acuerdo"** ya no marca la llamada como de seguros.
- **Vocabulario nuevo** (lo pediste): unos 400 términos en Terminology, que también le sirven de pista al
  reconocimiento de voz.
  - **Vacunas:** BCG, MMRV, Prevnar, Shingrix, Gardasil, FluMist, rabia, fiebre amarilla, refuerzos, cartilla de
    vacunación y exenciones.
  - **Enfermedades:** tuberculosis latente y activa, hepatitis C, VIH, infección urinaria, piedras en el riñón,
    EPOC, fibrilación auricular, hipoglucemia, neuropatía, salud mental, adicciones y más.
  - **Examen y admisión:** signos vitales, oxígeno, A1C, glucómetro, prueba de drogas, muestras, electrocardiograma
    y consentimiento.
  - **Medicamentos:** unos 100 más, entre ellos tuberculosis (isoniazida, rifampicina), VIH, Paxlovid, antibióticos,
    antiparasitarios, insulinas, presión, salud mental, inhaladores, anticonceptivos, ojos y piel.
  - **Otras áreas:**
    - Legal y policía: libertad condicional, orden de arresto judicial, arresto domiciliario, acoso, verificación de
      bienestar, etc.
    - 911: bomberos, servicios médicos de emergencia, control de envenenamientos, línea de crisis.
    - Inmigración: visa U, visa T, VAWA, formularios I-130/I-485/I-765/I-589/N-400, cita con ICE, fianza.
    - Banco: orden de no pago, cuenta congelada, código de verificación, estafa, pago automático.
    - Seguros: página de declaraciones, título de salvamento, pérdida de valor, tubería reventada, incapacidad.
    - Gobierno, vivienda y escuela: simulacros, portal para padres, ausentismo crónico y otros.

## Novedades de 0.3.17 (tras tu visita de la escuela)

- **Menos "Thank you." inventados:** con ruido de fondo, el reconocimiento escribía "Thank you." (o "Gracias.") una y
  otra vez cada pocos segundos. Ahora, si sale la misma frase de cortesía seguida, se muestra una sola vez. Cualquier
  otra frase en medio corta la serie y vuelve a contar.
- **Ruido que parecía texto:** "jujujujuju…" y "B-b-b-b-b…" ya no aparecen.
- **"Thank you Bye."** → "Gracias. Adiós." (antes "Gracias por su evaluación").
- **Despedidas y frases de cortesía:** si la fila tiene solo frases como "Thank you", "Bye-bye", "Have a good day",
  "Take care" u "Okay", se traduce con una tabla fija y no con el traductor. Así ya no salen inventos como "Gracias
  por su calificación" o "Gracias por su evaluación".
- **Signos de exclamación:** "¡Que tenga un buen día!" (antes faltaba el "¡").
- **"Ms. López"** → "la Sra. López".
- **"reach out to her"** → "comunicarme con ella" (antes "llegar a ella").
- **Más usted:** preséntese, encuentra, logra, entre, lleva, opina; "ella es capaz de ayudarle" → "ella puede ayudarle".
- **Frases nuevas:**
  - "keep you on the line" → "mantenerle en la línea".
  - "How far is the walk?" → "¿Qué tan lejos queda caminando?".
  - "What is the latest that…" → "¿A qué hora es lo más tarde que…?".

## Novedades de 0.3.16 (tras tu llamada al sheriff)

- **"deputy"** en una llamada de policía o 911 → "el oficial". Antes salía "diputado" o "ayudante".
  "deputy director" → "subdirector".
- **"get them to turn it down"** → "que le bajen el volumen". Antes salía "que lo rechacen".
- **"heading out that way"** → "en camino hacia allá".
- **"Thank you Okay."** dicho sin pausa → "Gracias. De acuerdo." Antes salía "Gracias por su evaluación".
- **Números dictados en español:** si el reconocimiento junta dos dígitos con un punto en medio de un dictado
  ("5.8, 24, 11"), se separan ("5, 8, 24, 11").
- **Nombres de lugares:** "Sunset Park", "Maple Park" y "Kingsbridge Road" ya no se traducen ("el parque de la puesta
  del sol"). Si el lugar se nombró antes en la llamada, se respeta aunque después venga en minúsculas. Esa lista
  vive solo en memoria y se borra con End. Las calles con número ("6th Avenue") sí se traducen ("6.ª Avenida").
- **"road" dicho en español** y escrito "SOAT" ("SOAT 5864") → "Road 5864".
- **911:**
  - "this is Operator 1234 disengaging" → "le habla el operador 1234, me desconecto".
  - "police to remove a person" → "que la policía sacara a una persona".
  - "Does he want police there anymore?" → "¿Todavía quiere que vaya la policía?".
- **Signos de pregunta:** "Oh, espere, ¿dijo 352?" (antes "¿Oh, espere, dijo…").
- **Usted:** "Cuídate" → "Cuídese".
- **Llamadas de policía (violencia doméstica):**
  - "the cruiser" → "la patrulla" (antes "el crucero").
  - "language line" → "línea de intérpretes".
  - "her partner" → "su pareja" (antes "su compañero").
  - "battery" → "agresión" (antes "batería").
  - "she's under arrest" → "está bajo arresto".
  - "the other involved party" → "la otra parte involucrada" (antes "el otro partido").
  - "I think she means…" → "creo que se refiere a…".
  - "living situation" → "situación de vivienda".
  - "a couple arguments" → "un par de discusiones".
  - "If you just want to tell her / ask her / let her know…" → "Por favor dígale / pregúntele / hágale saber…".
- **"el bra"** que el reconocimiento escribía "BRAB" → "bra".
- **Más usted:** pregúntele, dígale, tómela, llévela, contárselo; "¿vale?" → "¿de acuerdo?".
- **Otros arreglos:**
  - "flames or smoke" → "llamas o humo".
  - "Franklin, Dry" → "Franklin Drive".
  - "fire" sola (bomberos) ya no marca la fila como Insurance.
- **End más limpio:** si una frase llegaba justo al presionar End, el motor rápido se volvía a cargar un par de
  segundos para transcribirla, aunque la llamada ya se había borrado. Ahora esa frase se descarta y nada se vuelve a
  cargar después de End.
- **Tema legal:** palabras como deputy, sheriff, patrol, detained, arrested y handcuffs marcan la llamada como
  legal.

## Novedades de 0.3.15 (tras tu llamada de emergencia)

- **"put away any pets"** (o "throw away", como a veces lo oye el reconocimiento) ahora se traduce
  **"encierre a sus mascotas"**. Antes salía "deseche cualquier mascota".
- **Frases de emergencias:**
  - "Fire Rescue" → "los bomberos".
  - "I have them driving / responding out to you" → "van en camino hacia usted".
  - "Do you need Fire Rescue to respond out?" → "¿necesita que vayan los bomberos?".
  - "Don't have anything to eat or drink" → "no coma ni beba nada".
- **"opening statement"** → "declaración inicial", ya no "estado de cuenta de apertura".
- **Siempre de usted:** "quédate" → "quédese". "Este es X llamándole" → "Le habla X".
- **Llamadas de policía (advertencia de derechos):**
  - Se corrige lo que el reconocimiento escribe mal ("Do you have the right…?", "You're right this time…").
  - Se traduce con las frases estándar: "Tiene derecho a guardar silencio…", "…en un tribunal de justicia",
    "Si no puede pagar un abogado, se le nombrará uno…".
- **Más frases de emergencias:**
  - "lie on your side" → "acuéstese de lado".
  - "Are you able to unlock the door for us?" → "¿Puede abrirnos la puerta?".
  - "What is the emergency?" → "¿Cuál es…?".
  - "We are not fighting" → "No estamos peleando".
  - "I didn't understand that" → "No entendí eso".
- **Más usted:** míreme, váyase, deletréelo, consígalos, olvídese.
- **Meses:** "March." suelto → "Marzo" (antes "Marcha").
- **Tema correcto:** "make any statements" y "opening statement" ya no marcan la fila como Banking. Un
  deletreo (G-E-R…) ya no se marca como Medical.
- **Números en bucle:** si el reconocimiento repite el mismo grupo de dígitos muchas veces ("0503-0503-0503-…"),
  se deja una sola vez.
- **"you" suelto:** ya no aparece una fila con solo "you"; el reconocimiento lo inventa en los silencios.
- **Textos que no son voz:** ya no aparecen textos inventados por el reconocimiento ("CC by Antarctica Films…",
  "Subtítulos realizados por…"). Tampoco las notas de sonido en mayúsculas, como "PHONE RINGS".

## Novedades de 0.3.14 (tras tu prueba con 0.3.13)

- **Español mejor reconocido:** antes de cada frase, el motor preciso recibe palabras clave del tema para reconocer
  mejor la terminología. Hasta ahora eran solo en inglés, también para las frases en español (y lo confundían:
  "¿Y le va a dar medicamento para la fiebre?" salió "indicamiento para la sierre"). Ahora a las frases en español
  se le dan términos en español (*medicamento, fiebre, receta, garganta…*).
- **"streaks of pus"** ya no se pierde (→ *rayas de pus*); spots → *puntos* (no "lugares"); "nymph nodes" →
  *lymph nodes*; "la dipe" → *la gripe*; "those exact ones ones" → sin repetir; "voy a ir a tomarle" → *voy a tomarle*.
- **Él / ella:** las filas cortas del narrador ("Sixteen.") ya no hacen que la app olvide que se habla de un niño.

## Novedades de 0.3.13 (tras tu llamada de farmacia)

- **Los nombres no se traducen:** "mi nombre es elizabeth ríos" salía "my name is elizabeth rivers". Ahora el nombre
  después de "mi nombre es", "me llamo", "my name is", "this is…" se conserva tal cual y se escribe con mayúscula.
- **Teléfono:** "This is Laura calling from…" → *Le habla Laura, de…* (no "Esta es Laura llamando desde").
- **Farmacia y medicamentos:** May I have your birthday? → *¿Me puede dar su fecha de nacimiento?* (no "cumpleaños"),
  brief hold → *en espera un momento* (no "asimiento"), refills → *resurtidos* (no "recambios"), are you completely
  out → *ya no le queda nada*, miss a dosage → *se salta una dosis*, prescribing doctor → *médico que le receta*,
  get you over to → *le voy a transferir a*, Great → *Excelente*.
- **Detalles:** "de el" → *del*; "Está bien, ¿me puede…?" (el "¿" donde empieza la pregunta); *trasladarle* (usted);
  "transfer" ya no marca la fila como Banking.
- **Más pruebas de farmacia (28 frases nuevas y un audio de una llamada de farmacia):** una receta se *surte* /
  *resurte* (no "llenar"), "resurtidos" → *refills* (salía "resurrected"), ready for pickup → *lista para recoger*,
  on backorder → *agotado temporalmente*, will ship → *se enviará*, "la receta se venció" → *the prescription
  expired*, y los montos se escriben como se dijeron (*$10*, no "10 dólares").
- **Memoria tras End:** una traducción que llegaba al núcleo un instante después de End podía volver a cargar el
  traductor; ahora se descarta.

## Novedades de 0.3.12 (tras tu llamada de seguros y el tutorial de Unity)

- **Números dictados en pedazos:** "…the policy number is 1-9-" + "666" + "seven, two" (con pausas largas mientras
  el agente escribe) ahora quedan en **una sola fila**; "Yes." después va aparte.
- **Dígitos en palabras:** "start with the one nine" se traduce "el 19" (antes "el nueve": se perdía un dígito).
- **Direcciones:**
  - Una dirección dicha en pedazos ("…the address is 175, 2nd." + "St apartment number 2", "Newark New Jersey" +
    "07107") queda en una sola fila.
  - **Key info** guarda la dirección completa y **con los números tal como se dijeron**: antes "175, 2nd St" se
    guardaba como "1752 St" (juntaba dos números).
  - Ciudad, estado y código postal se reconocen aunque no se diga "address" ("Newark, New Jersey 07107",
    "San Antonio, Texas"); "I am from Texas" no cuenta como dirección.
  - "2ND. ST" se escribe "2nd St".
- **Números en pedazos en Key info:** un número de póliza dictado en varias partes se guarda completo, no en trozos.
- **Frases inventadas por ruido o música de espera** ("We'll see you next time") ya no aparecen.
- **Seguros:** plate → *placa* (no "plato"), license plate → *placa* (no "matrícula"), nothing is pulling up →
  *no aparece nada*, Gotcha → *Entendido*, year, make and model → *año, marca y modelo*, deletreo "B de Víctor" →
  *B as in Victor*, "el bien del cargo" → *el VIN del carro*, "NYWAR" → *Newark*.
- **Usted:** *Se lo agradezco* (no "Le lo agradezco"), *¿Creó…?* (no "¿Creaste…?"); "Vale" → *Está bien*.
- **Unity:** game object → *objeto de juego*, character controller → *controlador de personaje*, the visuals →
  *la parte visual*; "uniform" suelto ya no marca la fila como School.

## Novedades de 0.3.11 (protección contra congelamientos)

Tu laptop se congeló mientras se instalaba la actualización a 0.3.10 (tardó 28 min en lugar de ~2; tuviste que
apagarla con el botón). Windows no registró la causa. Para que no vuelva a pasar, y para saber qué fue si pasa:

- **La app ya no compite con Windows:** corre con prioridad "por debajo de lo normal"; si el equipo se satura
  (navegadores, Blender, Unity…), Windows atiende primero a la pantalla y a las demás apps.
- **La tarjeta gráfica descansa:** pausa breve entre frase y frase y trabajos más cortos (máx. 15 s de audio), para que
  Windows, Chrome y Opera también puedan usarla. Si una frase tarda demasiado (más de 8 s) porque otra app la está
  usando a fondo, la llamada sigue con el procesador y te avisa.
- **Memoria:** si la app pasara de 2.5 GB (lo normal en llamada es ~1 GB), apaga el motor preciso en esa llamada.
- **Si vuelve a pasar, sabremos dónde:** la app anota (solo en qué paso estaba, nunca texto de la llamada) si estaba
  instalando una actualización o usando la tarjeta gráfica. Al abrirla de nuevo te avisa y lo pone en el diagnóstico
  ("previous session closed unexpectedly while: …"). Si fue con la tarjeta gráfica, pasa sola al procesador.

## Novedades de 0.3.10 (números repetidos)

- **"3 3", "5 5 Oh, I'm sorry…":** verificaste que el narrador dice el número una sola vez. Era el motor preciso:
  al volver a escuchar un número corto dicho solo, Whisper a veces lo repite. Ahora, si la corrección trae un número
  repetido al inicio de una oración que antes no estaba repetido, se deja uno. Los números dictados por dígitos
  ("3 3 1 0 1") nunca se tocan.
- **"…sore throat? six":** después de una pregunta, una palabra suelta en minúscula ya no se pega a esa fila.

## Novedades de 0.3.9 (tras tu prueba con 0.3.8)

- **Traducción más rápida:** la espera del traductor al motor rápido tiene un límite total de 0.5 s por frase
  (en tu prueba esperaba ~0.5 s en promedio y a veces más).
- **"ungüento", "bilingüe", "pingüino":** el traductor inglés → español no tiene la letra "ü" y escribía "ung ⁇ ento";
  ahora se escribe bien.
- **Traducciones de tu prueba:** ¿Le arde al orinar? (no "¿Se le arde…?"), teaspoon → *cucharadita*,
  tablespoon → *cucharada*, acetaminophen → *acetaminofén*, routes of administration → *vías de administración*,
  quiz you → *hacerle preguntas* (no "interrogar"), Notice I didn't say → *Fíjese que no dije*, topical → *tópico*,
  "el medicamento" → *the medication* (no "the medicinal product"), "la receta la receta" → *the prescription* las dos
  veces, "una infección urinaria" en minúscula a mitad de oración, *diría* (usted).
- **Oraciones que se perdían al traducir:** una oración corta ("Medication forms.") o una que empieza con "So…"
  sin punto antes ya se traducen aparte y no se pierden.
- **Temas:** "sentence" (oración) ya no marca la fila como **Legal**.
- **Memoria tras End:** si una traducción seguía en curso al presionar End, el traductor se volvía a cargar durante
  un minuto y la memoria no bajaba. Ahora esos pedazos se descartan y la memoria vuelve a ~100–150 MB al instante.

## Novedades de 0.3.8 (tras tu prueba con 0.3.7)

- **Traducción con habla continua:** el traductor le cede el paso al motor rápido como máximo 0.8 s por frase
  (antes hasta 3 s). En tu prueba con audio continuo esperaba ~0.7 s de más en cada frase.
- **Traducciones de tu prueba:** pins and needles → *hormigueo* (no "alfileres y agujas"), burning → *ardor*,
  shooting pain → *dolor punzante* (antes se perdía), shock-like pain → *dolor como una descarga eléctrica*,
  hammer drills → *taladros percutores*, working through the pain → *trabajando a pesar del dolor*,
  the culprit behind → *la causa de*, Does it burn when you pee? → *¿Le arde al orinar?*, UTI → *infección urinaria*,
  STI → *ITS*, "mis piernas se sienten entumecidas" (concordancia), *Permítame* (no "Permítanme").
- **Reconocimiento:** "backmeme" → *back pain*; "escalo fríos" → *escalofríos*; las preguntas en español sin "¿"
  ("Siente dolor en el abdomen?") se escriben con "¿".

## Novedades de 0.3.7 (tras tu prueba con 0.3.6)

- **Sin falsa alarma de audio:** Windows a veces avisa "A buffer underrun or overrun occurred" (un salto breve).
  La 0.3.6 lo tomaba como falla, reabría la bocina 3 veces y mostraba un error aunque el audio seguía funcionando.
  Ahora solo se anota en el diagnóstico ("audio device notice (ignored, audio keeps working)") y no pasa nada más.
- **Él / ella más estable:** "su frente se siente caliente al tocarla" → *his forehead… touching him* cuando se habla
  de un niño (antes, las filas cortas como "Six." hacían que la app "olvidara" de quién se hablaba).
- **Traducciones de tu prueba:** So-so → *Más o menos*, hanging in there → *aguantando*, full house → *hay mucha gente*,
  I'll be seeing you today → *le voy a atender hoy*, open your mouth for me → *abrir la boca*,
  "Hello, I'm Dr. Jones" → *Hola, soy…* (no "Yo soy"), I sure can → *Claro que sí* (no "Yo claro que sí"),
  "hace una mueca de dolor cuando come" → *he winces in pain when he eats*, "runs down my leg" → *se extiende por*.
- **Signos:** "Sr. ¿Suárez?" ya no pasa (el "¿" no va después de una abreviatura); una pregunta corta como
  "You ready?" ya no se pierde al traducir.

## Novedades de 0.3.6 (tema escolar y corrección más rápida)

- **Nuevo tema: School.** La app detecta llamadas de escuelas (aparece "School" junto a Medical, Legal, Banking e
  Insurance) y traduce según ese tema (`ui/data/escolar.js`, ~70 términos):
  parent-teacher conference → *junta de padres y maestros*, report card → *boleta de calificaciones*,
  grades → *calificaciones* (y "third grade" → *tercer grado*), principal → *director*, counselor → *consejero*,
  detention → *castigo después de clases* (antes "está detenido", que suena a arresto), recess → *recreo*,
  IEP, plan 504, educación especial, faltas justificadas, permission slip → *hoja de permiso*, field trip → *excursión*,
  free and reduced lunch → *almuerzo gratuito o a precio reducido*, inscripción, comprobante de domicilio…
  Y de español a inglés: boleta → *report card*, faltas → *absences*, prepa → *high school*, materia → *subject*.
  Hay tarjetas nuevas (pestaña **School**) y sugerencias para faltas, calificaciones, acoso escolar e IEP.
- **Corrección más rápida:** en tu última llamada, cuando el motor rápido dudaba del idioma, el motor preciso hacía
  una segunda detección que costaba ~0.8 s por frase (≈2 s en vez de ≈1.2 s). Ahora solo la hace cuando la duda es
  real (en tus llamadas, el idioma solo cambió en esos casos).
- **Horas:** "3.15 in the afternoon" / "a las 4.30" se escriben **3:15** / **4:30** (los montos y decimales no se tocan).
- Audio de prueba nuevo de una llamada escolar (maestra en inglés, mamá en español, número de estudiante con pausa).

## Novedades de 0.3.5 (tras tu llamada de prueba médica)

- **Traducción más rápida:** el traductor ya no espera al motor preciso de la tarjeta gráfica (no compiten por el
  procesador). En tu diagnóstico, cada frase esperaba ~1.9 s de más; ahora solo cede el paso al motor rápido.
- **Audífonos:** si una salida de audio falla al empezar (p. ej. "buffer underrun" de unos audífonos Bluetooth),
  la app la vuelve a abrir sola hasta 3 veces en lugar de dejarla apagada. Las demás salidas siguen funcionando.
- **Oraciones que ya no se parten:** si una frase queda abierta (termina en coma, "and", "the"…) o lo siguiente
  empieza en minúscula ("…do a culture," + "which will take…"), se une en la misma fila aunque la pausa sea larga.
  "which will take one to two days" ya no se marca como pregunta.
- **Números repetidos:** "19 19 At his age" ya no pasa (el motor preciso repetía el número anterior). Un número
  que de verdad se dijo dos veces ("555 555-1234") se conserva.
- **Vacunas y enfermedades** en el glosario, con su español y su traducción forzada (`ui/data/vacunas.js`):
  DTaP, Tdap, IPV, MMR (triple viral), varicela, hepatitis A/B, VPH, neumococo, rotavirus, gripe, COVID, culebrilla…
  y faringitis estreptocócica, prueba rápida de estreptococo, cultivo de garganta, ganglios linfáticos, amígdalas,
  fiebre baja, sarampión, paperas, rubéola, tos ferina, etc. "BTAP" se corrige a **DTaP** y "strap test" a **strep test**.
- **Frases de consulta médica mejor traducidas:** culture → *cultivo* (no "cultura"), specimen → *muestra*,
  swab his throat → *tomarle una muestra de la garganta*, feel your neck → *palparle el cuello*, Say ah → *Diga «ah»*
  (antes se perdía), I sure can → *Claro que sí*, Sound good? → *¿Le parece bien?*, Do those sound familiar? →
  *¿Le suenan?*, if that's okay → *si le parece bien*, "mencionaste" → *mencionó* (usted). "Okay." ya no se pierde.
- **Español a inglés:** "esas mismas" → *those exact ones* (no "those themselves"); preguntas sin acento
  ("y que cree que este causando…") se traducen como pregunta ("what do you think…").
- **Él / ella:** en español se omite el sujeto y el traductor adivinaba "she/her". Si en la llamada se habla de un
  niño u hombre ("his tonsils", "mi hijo"), se usa *he/him/his* (y al revés). Solo se cuenta en memoria y se borra con End.

## Novedades de 0.3.4 (el traductor ya va rápido en Windows)

- **Causa de fondo de la lentitud:** en Windows el traductor quedaba compilado **sin optimizar**. Iba ~3–5 veces
  más lento que en Linux y, al ocupar tanto el procesador, frenaba también el reconocimiento de voz.
- Medido en Windows (GitHub): una frase pasó de **2.2 s a 0.49 s**; con 2 hilos, de 2.3–3.7 s a 0.66–0.94 s.
- La prueba de cada versión en Windows ahora falla si el traductor vuelve a ir lento.

## Novedades de 0.3.3 (el traductor ya no frena el reconocimiento de voz)

- Tu diagnóstico mostró que, mientras el traductor trabajaba, **todo** se volvía unas 5 veces más lento
  (texto inmediato 5–8 s, corrección en la GPU 6–8 s, traducción 12.7 s), aunque la laptop estaba conectada.
  En Windows, si los dos motores usan el procesador a la vez, se estorban entre sí.
- Ahora el **reconocimiento de voz tiene prioridad**: el traductor espera a que termine y, mientras traduce, se
  pausa entre palabra y palabra cada vez que el reconocimiento necesita el procesador. La traducción usa los
  huecos (cuando la persona hace una pausa) y nunca espera más de unos segundos.
- La traducción "en vivo" ya no arranca mientras el reconocimiento está trabajando.
- El diagnóstico dice cuánto tiempo esperó el traductor al reconocimiento ("yielding to speech recognition").

## Novedades de 0.3.2 (lentitud y "se traba al pausar")

- **Pause y End ya no congelan la ventana:** corren en segundo plano aunque los motores estén ocupados.
- **La frase más reciente se traduce primero:** si el equipo va lento, las frases ya no se acumulan delante de
  la actual; las anteriores se completan cuando el traductor queda libre. Al presionar **End**, las traducciones
  pendientes se cancelan (antes seguían trabajando e incluso volvían a cargar el traductor).
- **Menos pelea por el procesador:** el traductor usa 2 hilos; junto con el reconocimiento rápido (4) y el motor
  de la GPU (2) suman los 8 hilos de tu i5 sin pasarse. Con más, todos los motores se frenan a la vez.
- **El diagnóstico dice si la laptop está con batería o conectada** (y si el ahorro de batería está activo):
  con batería una laptop puede ir varias veces más lenta, también la tarjeta gráfica.

## Novedades de 0.3.1 (tras tu llamada de prueba)

- **Traducción más rápida:** cada oración se traduce una sola vez. Cuando una fila crece o el motor preciso corrige
  una palabra, solo se traduce la oración nueva o cambiada (antes se volvía a traducir la fila completa, por eso las
  filas largas tardaban 3–5 s). La traducción aparece oración por oración.
- **La frase terminada va primero:** la traducción "en vivo" (mientras se habla) se detiene en cuanto hay una frase
  terminada que traducir, para no hacerla esperar.
- **"Usted" en más casos:** "¿Conduce usted?", "se confunde, llora", y las órdenes del examen físico
  ("Mire hacia adelante y siga la pluma… Empuje… no me deje… Ponga…").
- **Medicina:** "electrons A hologram" → *electroencephalogram*; "laughs" → *labs* (análisis de laboratorio);
  "el dolor se extiende por su pierna"; "no se salte ninguna dosis"; "distensión muscular común". Términos nuevos:
  EEG, trastorno convulsivo, lóbulo temporal, anticonvulsivo, examen neurológico, compresa caliente…
- "¿Y si puedo comer de todo?" ya no sale "What if I can eat everything?" sino *"And I can eat everything?"*.
- El diagnóstico ahora separa el tiempo de las traducciones finales y de las "en vivo" (línea `translation:`).

## Glosario y medicamentos

- **Glosario ampliado** con 356 términos (antes 31) (definición en inglés, español y tema): seguros, médico,
  banco, legal, **inmigración** (USCIS, asilo, permiso de trabajo, Notice to Appear…) y **gobierno**
  (SNAP, EBT, SSI, Medicaid, IRS…). Tu lista original no se tocó.
- **Medicamentos:** 166 de los más comunes en EE. UU. (genérico y marca, p. ej. *acetaminophen / Tylenol*),
  con su nombre en español y para qué sirven, más formas, vías y frecuencias (*tablet, inhaler, twice a day,
  as needed, on an empty stomach*…).
- Si se dice un medicamento con su dosis ("metformin 500 mg twice a day"), aparece en **Key info** como
  *Metformin · 500 mg · twice a day*, listo para confirmarlo.
- Cuando la llamada es médica, el reconocimiento de voz recibe los medicamentos más comunes como pista para
  escribirlos bien.

## Audio del sistema

- Por defecto la app escucha **todas** tus salidas de audio a la vez (bocinas, audífonos y el headset de
  llamadas), así capta la llamada aunque Windows la mande a otro dispositivo.
- Junto al estado ("Listening") hay un **medidor de nivel**: si se mueve, la app está oyendo.
- Si no se mueve: **Settings → System audio** y elige el dispositivo donde escuchas la llamada.

## Corregir palabras (y que la app aprenda)

- **Doble clic** en una palabra mal reconocida de la transcripción → escribe la correcta. Se corrige en esa
  fila y en el resto de la llamada.
- Si la misma corrección se repite en la llamada, al presionar **End** la app pregunta
  **"Save these corrections?"**. Solo se guarda el par de palabras y el tema (por ejemplo,
  *adjustor → adjuster · Insurance*), nunca lo que se dijo. Se aplica sola en llamadas del mismo tema.
- Lo guardado se ve y se borra en **Vocabulary → Fix transcription**.

## La tarjeta gráfica (GPU)

- Solo se usa mientras alguien habla durante una llamada; en silencio queda en ~0 %.
- Se libera al presionar **End**, o tras 3 minutos en **Pause**.
- **Settings → Free GPU now**: la libera al instante (la llamada sigue con el motor rápido).
- **Settings → Light mode**: usa un motor más pequeño en el procesador, para trabajar con Blender o Unity abiertos.

## Si algo falla

- Si la app se cerró de golpe, al abrirla de nuevo te dice en qué paso fue (por ejemplo, "while opening
  system audio") y qué hacer. Si fue con la tarjeta gráfica, usa el procesador por seguridad hasta que
  presiones **Settings → Try graphics card again**.
- Antes de usar la tarjeta gráfica la primera vez, la app la prueba en un proceso aparte: si el driver falla,
  la app no se cierra y usa el procesador.
- Solo puede haber una ventana de la app abierta: si la abres otra vez, se trae al frente la que ya estaba.

- **Settings → Copy diagnostics** copia un reporte técnico (modelos, tiempos, memoria, GPU). Al terminar cada llamada (End) agrega una línea `speed:` con cuánto tardó el texto inmediato y el cierre de cada frase; si la app se siente lenta, mándanos ese reporte. No contiene nada de lo que se dijo.
  **No incluye nada de lo que se dijo en la llamada.** Pégalo en el chat para revisarlo juntos.
- **Settings → Storage** muestra cuánto ocupa cada cosa y tiene **Clean up**.

## Desinstalar

Desde **Configuración de Windows → Aplicaciones → Inturpreneur → Desinstalar**. Se borra todo
(app, modelos, caché). Solo te pregunta si quieres conservar tu vocabulario, tarjetas y preferencias.

---

## Para desarrollo

| Carpeta | Qué es |
|---|---|
| `core/` | Núcleo en Rust: audio (WASAPI loopback y micrófono), detector de voz, whisper.cpp (Vulkan / CPU), traductor opus-mt (CTranslate2), descarga de modelos con SHA-256. |
| `app/` | App Tauri 2: ventana, IPC sin puertos de red, configuración en `config.json`. |
| `ui/` | Copia de la página adaptada al núcleo nativo (la página publicada no cambia). |
| `tests/` | Audios de prueba, `evaluar.mjs` (WER, dígitos, información no cortada), `e2e.cjs`, `flujos.cjs`, `primer_uso.cjs`, `aprendizaje.cjs`, `frases.cjs` (set fijo de frases de cada versión), `traduccion/` (comparación de traductores) y `bridge/` (puente **solo de prueba**). |

Pruebas en Linux (CPU):

```bash
cargo build --release -p inturp-core --example run_wav
cargo build --release -p inturp-bridge
INTURP_HOME=<carpeta con models/> ./target/release/examples/run_wav tests/audio/en_seguros.wav auto > salida.jsonl
node tests/evaluar.mjs en_seguros salida.jsonl
node tests/e2e.cjs en_seguros
```

El build de Windows lo hace GitHub Actions (`.github/workflows/desktop.yml`): compila, instala con el
instalador real, transcribe un WAV, desinstala y revisa que no quede basura.
