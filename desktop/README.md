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
  (~700 MB con GPU; ~300 MB sin GPU). Verás el progreso arriba. Después funciona sin internet.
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
| `core/` | Núcleo en Rust: audio (WASAPI loopback y micrófono), detector de voz, whisper.cpp (Vulkan / CPU), descarga de modelos con SHA-256. |
| `app/` | App Tauri 2: ventana, IPC sin puertos de red, protocolo `models://` de solo lectura, configuración en `config.json`. |
| `ui/` | Copia de la página adaptada al núcleo nativo (la página publicada no cambia). |
| `tests/` | Audios de prueba, `evaluar.mjs` (WER, dígitos, información no cortada), `e2e.cjs`, `flujos.cjs`, `primer_uso.cjs`, `aprendizaje.cjs`, `frases.cjs` (set fijo de frases de cada versión) y `bridge/` (puente **solo de prueba**). |

Pruebas en Linux (CPU):

```bash
cargo build --release -p inturp-core --example run_wav -p inturp-bridge
INTURP_HOME=<carpeta con models/> ./target/release/examples/run_wav tests/audio/en_seguros.wav auto > salida.jsonl
node tests/evaluar.mjs en_seguros salida.jsonl
node tests/e2e.cjs en_seguros
```

El build de Windows lo hace GitHub Actions (`.github/workflows/desktop.yml`): compila, instala con el
instalador real, transcribe un WAV, desinstala y revisa que no quede basura.
