//! Motor de la llamada.
//!
//! Flujo: audio (20 ms) → detector de voz → frase en curso.
//!  * Mientras se habla, el modelo rápido (CPU) transcribe la frase cada ~0.5 s → `partial`.
//!  * Al cerrar la frase, el modelo rápido da el texto final al instante → `final`.
//!  * Después el modelo preciso (GPU, o CPU si no hay) la vuelve a transcribir con contexto → `refined`.
//!  * Frases separadas por pausas cortas comparten `group`: la interfaz las une en la misma fila.
//!
//! Privacidad: el texto y el audio viven solo en memoria. `end()` los borra y descarga los modelos.
//! El diagnóstico nunca incluye texto de la llamada.

use crate::asr::{self, Model, Options, Word, SR};
use crate::audio::{self, Capture, Source, BLOCK};
use crate::models::{self, ModelId};
use crate::guard;
use crate::text;
use crate::vad::{Vad, VadEvent};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LangMode {
    Auto,
    En,
    Es,
}

#[derive(Debug, Clone, serde::Deserialize)]
pub struct StartOptions {
    pub source: Source,
    pub lang: LangMode,
    #[serde(default)]
    pub light: bool,
    /// Dispositivos elegidos en Settings.
    #[serde(default)]
    pub devices: audio::DeviceChoice,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Event {
    State { state: &'static str },
    Partial { seg: u64, lang: &'static str, text: String },
    Final { seg: u64, group: u64, lang: &'static str, text: String, conf: f32, words: Vec<Word>, margin: f32, lat_ms: u64 },
    Refined { seg: u64, lang: &'static str, text: String, margin: f32, ms: u64, lat_ms: u64, model: String, forced: bool, skipped: bool, group_segs: Vec<u64>, #[serde(skip_serializing_if = "std::ops::Not::not")] orphan: bool },
    Engine { fast: String, accurate: String, gpu: Option<String>, vram_mb: Option<u64> },
    Progress { label: String, pct: u32, done_mb: u64, total_mb: u64 },
    /// Nivel del audio que entra (0–1), ~6 veces por segundo, para el medidor. No incluye el audio.
    Level { level: f32 },
    Notice { level: &'static str, code: String, message: String },
    /// Preparación inicial (descarga única de modelos): "running" | "done" | "error".
    Setup { state: &'static str, message: String },
    Ended,
}

pub type Emit = Arc<dyn Fn(Event) + Send + Sync>;

fn lang_str(en: bool) -> &'static str {
    if en {
        "en"
    } else {
        "es"
    }
}

// ───────────── Parámetros ─────────────
const PRE_ROLL: usize = SR * 3 / 10; // 300 ms antes del inicio de la voz
const PARTIAL_EVERY: usize = SR * 35 / 100; // texto inmediato cada 0.35 s de audio nuevo
// habla continua (sin pausas): la frase se cierra a los 7 s en el punto más bajo; la fila sigue unida
const MAX_PHRASE: usize = SR * 7;
/// El texto inmediato sirve como final si le faltan como máximo 0.45 s del final de la frase. La frase se
/// cierra tras 0.6 s de silencio, así que ese texto ya se calculó con la voz completa.
const REUSE_TAIL: usize = SR * 45 / 100;
const JOIN_GAP: u64 = (SR as u64 * 16) / 10; // pausas < 1.6 s: misma fila
const HISTORY: usize = 30; // audio de las últimas 30 frases (para corregir idioma)
const PAUSE_UNLOAD: Duration = Duration::from_secs(180); // en Pausa, libera la GPU tras 3 min

// ───────────── Estado compartido ─────────────
struct Pipeline {
    vad: Vad,
    pre: VecDeque<f32>,
    cur: Vec<f32>,
    cur_start: u64,
    clock: u64,
    since_partial: usize,
    seg: u64,
    group: u64,
    group_parts: u32,
    group_len: usize,
    group_segs: Vec<u64>,
    last_end: u64,
    last_question: bool,
    last_text: String,
    /// Cuándo se dictó el último número en español.
    es_num_at: Option<Instant>,
    last_lang_en: Option<bool>,
    mode: LangMode,
    /// Último idioma decidido (pegajoso en modo Auto).
    sticky_en: bool,
    /// Idioma estimado de la frase en curso (para el texto inmediato).
    guess_en: Option<bool>,
    /// Duración del audio con que se estimó `guess_en`.
    guess_secs: f32,
    /// Seguridad de esa estimación (diferencia de log-probabilidad inglés − español).
    guess_margin: f32,
    history: VecDeque<(u64, Arc<Vec<f32>>)>,
    /// Última frase de cortesía ("Thank you.") que se mostró: texto, cuándo se oyó la última igual y su frase.
    /// Una ráfaga de "Thank you." iguales sobre ruido se muestra una sola vez.
    stock: Option<(String, Instant, u64)>,
    /// Frases cerradas por el corte de frase larga (no por una pausa): su final puede estar a mitad de palabra.
    cut_segs: VecDeque<u64>,
    recent: VecDeque<(String, String)>,
    hints: Vec<String>,
    /// Último texto inmediato de cada frase (respaldo si el final sale vacío).
    last_partial: Option<(u64, String, bool)>,
    /// Último texto inmediato completo (frase, muestras de audio, inglés, resultado): si ya cubría toda la
    /// frase, el final lo reutiliza en vez de volver a transcribir (el texto final sale al instante).
    last_partial_tr: Option<(u64, usize, bool, crate::asr::Transcript)>,
    phrase_end_at: Vec<(u64, Instant)>,
    level_acc: f32,
    level_n: u32,
}

impl Pipeline {
    fn new(mode: LangMode) -> Self {
        Pipeline {
            vad: Vad::default(),
            pre: VecDeque::with_capacity(PRE_ROLL + BLOCK),
            cur: Vec::new(),
            cur_start: 0,
            clock: 0,
            since_partial: 0,
            seg: 0,
            group: 0,
            group_parts: 0,
            group_len: 0,
            group_segs: Vec::new(),
            last_end: 0,
            last_question: false,
            last_text: String::new(),
            es_num_at: None,
            last_lang_en: None,
            mode,
            sticky_en: mode == LangMode::En,
            guess_en: None,
            guess_secs: 0.0,
            stock: None,
            guess_margin: 0.0,
            history: VecDeque::new(),
            cut_segs: VecDeque::new(),
            recent: VecDeque::new(),
            hints: Vec::new(),
            last_partial: None,
            last_partial_tr: None,
            phrase_end_at: Vec::new(),
            level_acc: 0.0,
            level_n: 0,
        }
    }
}

struct FastJob {
    seg: u64,
    group: u64,
    audio: Arc<Vec<f32>>,
    is_final: bool,
}

struct FastQ {
    finals: VecDeque<FastJob>,
    partial: Option<FastJob>,
}

struct AccJob {
    seg: u64,
    audio: Arc<Vec<f32>>,
    en: bool,
    margin: f32,
    forced: bool,
    prompt: String,
    ended_at: Option<Instant>,
    /// Si no está vacío: el audio es la fila completa (estas frases unidas) y el texto reemplaza la fila.
    group_segs: Vec<u64>,
    /// El modelo rápido no dio texto: si el preciso lo entiende, la interfaz crea la fila.
    orphan: bool,
}

#[derive(Default)]
struct AccQ {
    jobs: VecDeque<AccJob>,
    want_loaded: bool,
}

struct Shared {
    emit: Emit,
    pipe: Mutex<Pipeline>,
    fastq: Mutex<FastQ>,
    fast_cv: Condvar,
    accq: Mutex<AccQ>,
    acc_cv: Condvar,
    /// Generación de la llamada: todo trabajo de una llamada anterior se descarta.
    gen: AtomicU64,
    abort: Arc<AtomicBool>,
    running: AtomicBool,
    light: AtomicBool,
    gpu_released: AtomicBool,
    fast_loaded: AtomicBool,
    /// La llamada terminó (End): los modelos se descargan.
    ended: AtomicBool,
    /// Terminó (End) una llamada que sí se había iniciado (Start): lo que quede en camino de esa llamada se descarta.
    call_over: AtomicBool,
    acc_name: Mutex<String>,
    fast_name: Mutex<String>,
    diag: Mutex<VecDeque<String>>,
    shutdown: AtomicBool,
    cancel_dl: Arc<AtomicBool>,
    preparing: AtomicBool,
    t0: Instant,
}

impl Shared {
    fn log(&self, s: impl Into<String>) {
        let line = format!("[{:>7.1}s] {}", self.t0.elapsed().as_secs_f32(), s.into());
        let mut d = self.diag.lock().unwrap();
        d.push_back(line);
        while d.len() > 400 {
            d.pop_front();
        }
    }
    fn notice(&self, level: &'static str, code: &str, msg: &str) {
        self.log(format!("notice {level} {code}"));
        (self.emit)(Event::Notice { level, code: code.into(), message: msg.into() });
    }
}

pub struct Engine {
    sh: Arc<Shared>,
    /// Traductor local (se carga al empezar la llamada y se libera con End).
    mt: Arc<crate::mt::Mt>,
    /// Traducciones hechas fuera de una llamada (para liberar el traductor cuando deja de usarse).
    mt_uses: Arc<AtomicU64>,
    /// Cuántas veces se presionó End (para descartar traducciones que quedaron en cola de una llamada anterior).
    end_epoch: Arc<AtomicU64>,
    capture: Mutex<Option<Capture>>,
    devices: Mutex<audio::DeviceChoice>,
    paused_at: Mutex<Option<Instant>>,
    test_wav: Option<PathBuf>,
    realtime: bool,
}

impl Engine {
    /// Agrega una línea al diagnóstico en memoria (nunca contiene texto de la llamada).
    pub fn note(&self, s: impl Into<String>) {
        self.sh.log(s);
    }
    /// `test_wav`: solo para pruebas — reemplaza la captura por un archivo WAV.
    pub fn new(emit: Emit, test_wav: Option<PathBuf>, realtime: bool) -> Arc<Engine> {
        let sh = Arc::new(Shared {
            emit,
            pipe: Mutex::new(Pipeline::new(LangMode::Auto)),
            fastq: Mutex::new(FastQ { finals: VecDeque::new(), partial: None }),
            fast_cv: Condvar::new(),
            accq: Mutex::new(AccQ::default()),
            acc_cv: Condvar::new(),
            gen: AtomicU64::new(0),
            abort: Arc::new(AtomicBool::new(false)),
            running: AtomicBool::new(false),
            light: AtomicBool::new(false),
            gpu_released: AtomicBool::new(false),
            fast_loaded: AtomicBool::new(false),
            ended: AtomicBool::new(true),
            call_over: AtomicBool::new(false),
            acc_name: Mutex::new(String::new()),
            fast_name: Mutex::new(String::new()),
            diag: Mutex::new(VecDeque::new()),
            shutdown: AtomicBool::new(false),
            cancel_dl: Arc::new(AtomicBool::new(false)),
            preparing: AtomicBool::new(false),
            t0: Instant::now(),
        });
        let removed = models::cleanup();
        if removed > 0 {
            sh.log(format!("cleanup: freed {} MB of leftovers", removed / 1_048_576));
        }
        let s1 = sh.clone();
        std::thread::Builder::new().name("asr-fast".into()).spawn(move || fast_worker(s1)).expect("hilo");
        let s2 = sh.clone();
        std::thread::Builder::new().name("asr-accurate".into()).spawn(move || acc_worker(s2)).expect("hilo");
        let eng = Arc::new(Engine { sh, mt: Arc::new(crate::mt::Mt::default()), mt_uses: Arc::new(AtomicU64::new(0)), end_epoch: Arc::new(AtomicU64::new(0)), capture: Mutex::new(None), devices: Mutex::new(audio::DeviceChoice::default()), paused_at: Mutex::new(None), test_wav, realtime });
        // libera la GPU tras unos minutos en Pausa
        let weak = Arc::downgrade(&eng);
        std::thread::Builder::new()
            .name("pause-timer".into())
            .spawn(move || loop {
                std::thread::sleep(Duration::from_secs(5));
                let Some(e) = weak.upgrade() else { return };
                let at = *e.paused_at.lock().unwrap();
                if let Some(t) = at {
                    if t.elapsed() > PAUSE_UNLOAD {
                        let mut q = e.sh.accq.lock().unwrap();
                        if q.want_loaded {
                            q.want_loaded = false;
                            e.sh.log("pause: GPU released after 3 minutes");
                            e.sh.acc_cv.notify_all();
                        }
                    }
                }
            })
            .expect("hilo");
        eng
    }

    pub fn diagnostics(&self) -> String {
        let d = self.sh.diag.lock().unwrap();
        let mut s = String::new();
        s.push_str(&format!("Inturpreneur {} · {} {}\n", env!("CARGO_PKG_VERSION"), std::env::consts::OS, std::env::consts::ARCH));
        s.push_str(&format!("Folder: {}\n", crate::paths::home().display()));
        let g = asr::gpus();
        if g.is_empty() {
            s.push_str("GPU: none detected (Vulkan)\n");
        }
        for x in g {
            s.push_str(&format!("GPU: {} · VRAM {} MB total, {} MB free\n", x.name, x.vram_total_mb, x.vram_free_mb));
        }
        s.push_str(&format!("System: {}\n", whisper_rs::print_system_info()));
        if let Some(m) = crate::mem::rss_mb() {
            s.push_str(&format!("Memory (this process): {m} MB\n"));
        }
        s.push_str(&format!("Fast engine: {}\nAccuracy engine: {}\n", self.sh.fast_name.lock().unwrap(), self.sh.acc_name.lock().unwrap()));
        s.push_str(&self.mt.summary());
        s.push('\n');
        for p in PANICS.lock().map(|p| p.clone()).unwrap_or_default() {
            s.push_str(&p);
            s.push('\n');
        }
        for l in d.iter() {
            s.push_str(l);
            s.push('\n');
        }
        s
    }

    pub fn is_running(&self) -> bool {
        self.sh.running.load(Ordering::Relaxed)
    }

    /// Términos de la llamada (glosario, medicamentos, vocabulario del usuario) para el `initial_prompt`.
    pub fn set_hints(&self, terms: Vec<String>) {
        let mut p = self.sh.pipe.lock().unwrap();
        p.hints = terms.into_iter().filter(|t| !t.trim().is_empty()).take(40).collect();
    }

    pub fn set_lang(&self, lang: LangMode) {
        let mut p = self.sh.pipe.lock().unwrap();
        p.mode = lang;
        match lang {
            LangMode::En => p.sticky_en = true,
            LangMode::Es => p.sticky_en = false,
            LangMode::Auto => {}
        }
    }

    pub fn start(self: &Arc<Self>, o: StartOptions) -> Result<(), String> {
        if self.sh.running.load(Ordering::Relaxed) {
            return Ok(());
        }
        self.sh.gen.fetch_add(1, Ordering::SeqCst);
        self.sh.abort.store(false, Ordering::Relaxed);
        self.sh.light.store(o.light, Ordering::Relaxed);
        *self.devices.lock().unwrap() = o.devices.clone();
        self.sh.gpu_released.store(false, Ordering::Relaxed);
        self.sh.ended.store(false, Ordering::Relaxed);
        self.sh.call_over.store(false, Ordering::SeqCst);
        {
            let mut p = self.sh.pipe.lock().unwrap();
            let hints = std::mem::take(&mut p.hints);
            *p = Pipeline::new(o.lang);
            p.hints = hints;
        }
        (self.sh.emit)(Event::State { state: "loading" });
        self.sh.log(format!("start: source={:?} lang={:?} light={}", o.source, o.lang, o.light));
        let _ = lat_summary(); // empieza la medición de esta llamada
        // el modelo rápido es imprescindible: se descarga (una sola vez) antes de empezar
        if !models::is_present(ModelId::Base) {
            self.download(ModelId::Base)?;
        }
        {
            let mut q = self.sh.accq.lock().unwrap();
            q.want_loaded = true;
        }
        self.sh.acc_cv.notify_all();
        self.sh.running.store(true, Ordering::Relaxed);
        self.sh.fast_cv.notify_all();
        self.preload_translator();
        self.open_capture(o.source)?;
        *self.paused_at.lock().unwrap() = None;
        (self.sh.emit)(Event::State { state: "running" });
        Ok(())
    }

    fn open_capture(self: &Arc<Self>, source: Source) -> Result<(), String> {
        let sh = self.sh.clone();
        let gen = sh.gen.load(Ordering::SeqCst);
        let sink: Box<dyn FnMut(&[f32]) + Send> = Box::new(move |b: &[f32]| on_audio(&sh, gen, b));
        let cap = if let Some(w) = &self.test_wav {
            let sh2 = self.sh.clone();
            audio::start_file(w, self.realtime, sink, Box::new(move || sh2.log("test file finished")))?
        } else {
            let sh2 = self.sh.clone();
            let choice = self.devices.lock().unwrap().clone();
            guard::mark(match source { Source::Mic => "opening the microphone", Source::System => "opening system audio", Source::Mix => "opening system audio and the microphone" });
            let r = audio::start(source, &choice, sink, Box::new(move |ev: audio::DeviceEvent| match ev {
                // un dispositivo que falla se vuelve a abrir solo; mientras, los demás siguen
                audio::DeviceEvent::Retrying { detail, attempt } => sh2.log(format!("audio device error: {detail} — reopening (try {attempt}), the others keep working")),
                audio::DeviceEvent::Restarted(name) => sh2.log(format!("audio device reopened: {name}")),
                audio::DeviceEvent::Glitch(detail) => sh2.log(format!("audio device notice (ignored, audio keeps working): {detail}")),
                // ya no se pudo recuperar (p. ej. una salida HDMI sin monitor); solo se avisa si fallan todos
                audio::DeviceEvent::Stopped { detail, all } => {
                    sh2.log(format!("audio device stopped: {detail}{}", if all { " (no devices left)" } else { " — the others keep working" }));
                    if all {
                        sh2.notice("error", "AUDIO_DEVICE_LOST", "The audio device stopped responding. Press Pause and Resume, or End and Start again.");
                    }
                }
            }))
                .map_err(|e| {
                    self.sh.running.store(false, Ordering::Relaxed);
                    (self.sh.emit)(Event::State { state: "idle" });
                    e
                });
            guard::mark("call in progress");
            r?
        };
        self.sh.log(format!("capture: {}", cap.description));
        *self.capture.lock().unwrap() = Some(cap);
        Ok(())
    }

    pub fn pause(self: &Arc<Self>) {
        if !self.sh.running.swap(false, Ordering::Relaxed) {
            return;
        }
        *self.capture.lock().unwrap() = None;
        flush_phrase(&self.sh);
        *self.paused_at.lock().unwrap() = Some(Instant::now());
        self.sh.log("pause");
        (self.sh.emit)(Event::State { state: "paused" });
    }

    pub fn resume(self: &Arc<Self>, source: Source) -> Result<(), String> {
        if self.sh.running.load(Ordering::Relaxed) {
            return Ok(());
        }
        *self.paused_at.lock().unwrap() = None;
        {
            let mut q = self.sh.accq.lock().unwrap();
            if !self.sh.gpu_released.load(Ordering::Relaxed) {
                q.want_loaded = true;
            }
        }
        self.sh.acc_cv.notify_all();
        self.sh.running.store(true, Ordering::Relaxed);
        self.sh.fast_cv.notify_all();
        self.open_capture(source)?;
        self.sh.log("resume");
        (self.sh.emit)(Event::State { state: "running" });
        Ok(())
    }

    /// Carga el traductor en segundo plano (~0.5 s) para que la primera frase no espere.
    fn preload_translator(&self) {
        if self.mt.loaded() || !crate::mt::Mt::ready() {
            return;
        }
        let mt = self.mt.clone();
        let sh = self.sh.clone();
        let _ = std::thread::Builder::new().name("mt-load".into()).spawn(move || {
            let t = Instant::now();
            match mt.preload() {
                Ok(()) => sh.log(format!("translator loaded in {} ms", t.elapsed().as_millis())),
                Err(e) => sh.log(format!("translator: {e}")),
            }
            // se presionó End mientras cargaba: no se queda ocupando memoria
            mt.unload_if(&|| sh.ended.load(Ordering::SeqCst));
        });
    }

    /// Traduce una frase con el traductor local. Nunca guarda el texto ni lo escribe en el diagnóstico.
    /// `in_call`: traducción de una frase de la llamada. Si se presiona End mientras espera su turno, se descarta sin
    /// cargar el traductor (las que quedaban en cola no deben seguir trabajando ni volver a ocupar memoria).
    /// Las que se piden después de End (buscador del glosario, "Test without audio") se traducen normal.
    pub fn translate(&self, text: &str, from: &str, quick: bool, in_call: bool) -> Result<String, String> {
        self.translate_many(&[text.to_string()], from, quick, in_call).map(|v| v.into_iter().next().unwrap_or_default())
    }

    /// Varias frases del mismo sentido en una sola pasada del traductor (ver `Mt::translate_many_if`).
    pub fn translate_many(&self, texts: &[String], from: &str, quick: bool, in_call: bool) -> Result<Vec<String>, String> {
        // pedazo de una traducción de la llamada que ya terminó (llegó un instante después de End): se descarta
        if in_call && self.sh.call_over.load(Ordering::SeqCst) {
            return Ok(vec![String::new(); texts.len()]);
        }
        let epoch = self.end_epoch.load(Ordering::SeqCst);
        let ee = self.end_epoch.clone();
        let wanted = move || !in_call || ee.load(Ordering::SeqCst) == epoch;
        let r = self.mt.translate_many_if(texts, from, quick, &wanted);
        // fuera de una llamada (p. ej. el buscador del glosario) el traductor se libera tras 60 s sin uso
        if self.sh.ended.load(Ordering::Relaxed) {
            let n = self.mt_uses.fetch_add(1, Ordering::SeqCst) + 1;
            let (mt, sh, uses) = (self.mt.clone(), self.sh.clone(), self.mt_uses.clone());
            let _ = std::thread::Builder::new().name("mt-idle".into()).spawn(move || {
                std::thread::sleep(Duration::from_secs(60));
                if sh.ended.load(Ordering::Relaxed) && uses.load(Ordering::SeqCst) == n {
                    mt.unload();
                }
            });
        }
        r
    }

    /// Termina la llamada: detiene el audio, BORRA texto y audio de la memoria y descarga los modelos
    /// (la VRAM y la RAM quedan libres).
    pub fn end(&self) {
        guard::mark("idle");
        // solo si de verdad hubo una llamada (Start): una petición de esa llamada que llegue tarde no recarga el traductor
        if !self.sh.ended.load(Ordering::SeqCst) {
            self.sh.call_over.store(true, Ordering::SeqCst);
        }
        self.sh.log(lat_summary());
        self.sh.running.store(false, Ordering::Relaxed);
        self.sh.ended.store(true, Ordering::Relaxed);
        self.sh.gen.fetch_add(1, Ordering::SeqCst);
        self.sh.abort.store(true, Ordering::Relaxed);
        *self.capture.lock().unwrap() = None;
        *self.paused_at.lock().unwrap() = None;
        {
            let mut p = self.sh.pipe.lock().unwrap();
            *p = Pipeline::new(LangMode::Auto); // borra frases, audio e historial
        }
        {
            let mut q = self.sh.fastq.lock().unwrap();
            q.finals.clear();
            q.partial = None;
        }
        {
            let mut q = self.sh.accq.lock().unwrap();
            q.jobs.clear();
            q.want_loaded = false;
        }
        self.sh.fast_cv.notify_all();
        self.sh.acc_cv.notify_all();
        self.end_epoch.fetch_add(1, Ordering::SeqCst);
        // el traductor se libera en segundo plano: si una frase se está traduciendo, End no la espera
        let (mt, sh) = (self.mt.clone(), self.sh.clone());
        let _ = std::thread::Builder::new().name("mt-unload".into()).spawn(move || {
            // si mientras tanto empezó otra llamada, el traductor se queda cargado para ella
            mt.unload_if(&|| sh.ended.load(Ordering::SeqCst));
        });
        self.sh.log(format!("end: call content erased, models unloaded · {}", self.mt.summary()));
        guard::clear();
        (self.sh.emit)(Event::Ended);
        (self.sh.emit)(Event::State { state: "idle" });
    }

    /// "Free GPU now": descarga el modelo preciso; la llamada sigue con el modelo rápido.
    pub fn free_gpu(&self) {
        self.sh.gpu_released.store(true, Ordering::Relaxed);
        let mut q = self.sh.accq.lock().unwrap();
        q.want_loaded = false;
        for j in q.jobs.drain(..) {
            (self.sh.emit)(Event::Refined { seg: j.seg, lang: lang_str(j.en), text: String::new(), margin: 0.0, ms: 0, lat_ms: 0, model: String::new(), forced: j.forced, skipped: true, group_segs: Vec::new(), orphan: false });
        }
        drop(q);
        self.sh.abort.store(true, Ordering::Relaxed);
        self.sh.acc_cv.notify_all();
        self.sh.log("free gpu");
    }

    /// Vuelve a transcribir una frase en el idioma indicado (cuando el usuario corrige el idioma).
    pub fn retranscribe(&self, seg: u64, lang: LangMode) -> bool {
        let audio = {
            let p = self.sh.pipe.lock().unwrap();
            p.history.iter().find(|(s, _)| *s == seg).map(|(_, a)| a.clone())
        };
        let Some(audio) = audio else { return false };
        let en = lang == LangMode::En;
        let prompt = {
            let p = self.sh.pipe.lock().unwrap();
            let r: Vec<(String, String)> = p.recent.iter().cloned().collect();
            text::build_prompt(lang_str(en), &p.hints, &r)
        };
        let mut q = self.sh.accq.lock().unwrap();
        q.jobs.push_front(AccJob { seg, audio, en, margin: 0.0, forced: true, prompt, ended_at: None, group_segs: Vec::new(), orphan: false });
        drop(q);
        self.sh.acc_cv.notify_all();
        true
    }

    /// Descarga un modelo con progreso (bloquea hasta terminar).
    pub fn download(&self, id: ModelId) -> Result<(), String> {
        download_with_progress(&self.sh, id)
    }

    /// Modelos que necesita este equipo: rápido, traducción y el preciso que corresponda (GPU o CPU).
    pub fn needed_models(light: bool) -> Vec<ModelId> {
        let gpu = asr::gpus().first().map(|g| g.vram_total_mb >= 3000).unwrap_or(false);
        vec![ModelId::Base, ModelId::Translation, if gpu && !light { ModelId::Turbo } else { ModelId::Small }]
    }

    /// Preparación inicial en segundo plano: descarga lo que falte y avisa con eventos `setup`.
    /// No deja ninguna llamada de la ventana esperando (las descargas pueden tardar minutos).
    pub fn prepare_background(self: &Arc<Self>, light: bool) {
        if self.sh.preparing.swap(true, Ordering::SeqCst) {
            return; // ya está en curso
        }
        let me = self.clone();
        std::thread::Builder::new()
            .name("prepare".into())
            .spawn(move || {
                (me.sh.emit)(Event::Setup { state: "running", message: String::new() });
                let mut err = None;
                for id in Engine::needed_models(light) {
                    if me.sh.cancel_dl.load(Ordering::Relaxed) {
                        err = Some("cancelled".to_string());
                        break;
                    }
                    if !models::is_present(id) {
                        if let Err(e) = me.download(id) {
                            err = Some(e);
                            break;
                        }
                    }
                }
                me.sh.preparing.store(false, Ordering::SeqCst);
                match err {
                    None => {
                        me.sh.log("setup: all models ready");
                        (me.sh.emit)(Event::Setup { state: "done", message: String::new() });
                    }
                    Some(e) => {
                        me.sh.log(format!("setup failed: {e}"));
                        (me.sh.emit)(Event::Setup { state: "error", message: e });
                    }
                }
            })
            .expect("hilo");
    }

    /// Detiene las descargas para siempre en esta ejecución (solo se usa al cerrar la app).
    pub fn cancel_downloads(&self) {
        self.sh.cancel_dl.store(true, Ordering::Relaxed);
    }

    /// Espera (hasta `timeout`) a que la descarga en curso se detenga y suelte su archivo a medias,
    /// para poder borrarlo al cerrar (Windows no deja borrar un archivo abierto).
    pub fn wait_downloads(&self, timeout: Duration) {
        let t = Instant::now();
        while self.sh.preparing.load(Ordering::SeqCst) && t.elapsed() < timeout {
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    pub fn shutdown(&self) {
        self.end();
        self.sh.shutdown.store(true, Ordering::Relaxed);
        self.sh.fast_cv.notify_all();
        self.sh.acc_cv.notify_all();
    }

    /// Espera a que no quede trabajo pendiente (pruebas).
    pub fn wait_idle(&self, timeout: Duration) -> bool {
        let t = Instant::now();
        while t.elapsed() < timeout {
            let f = { let q = self.sh.fastq.lock().unwrap(); q.finals.is_empty() && q.partial.is_none() };
            let a = { let q = self.sh.accq.lock().unwrap(); q.jobs.is_empty() };
            let busy = BUSY.load(Ordering::SeqCst);
            if f && a && busy == 0 {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }
}

/// Solo pruebas en el contenedor: muestra en la consola el texto descartado (nunca en la app).
fn debug_text() -> bool {
    static D: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *D.get_or_init(|| std::env::var("INTURP_DEBUG_TEXT").is_ok())
}

/// Solo pruebas de precisión: no saltar frases aunque se acumule trabajo.
fn no_skip() -> bool {
    std::env::var("INTURP_TEST_NO_SKIP").is_ok()
}

/// Errores internos (panics) para el diagnóstico en memoria.
static PANICS: Mutex<Vec<String>> = Mutex::new(Vec::new());
pub fn record_panic(msg: &str) {
    if let Ok(mut p) = PANICS.lock() {
        p.push(msg.chars().take(500).collect());
    }
}

static BUSY: AtomicU64 = AtomicU64::new(0);
/// Reconocimiento que usa el PROCESADOR ahora mismo (motor rápido, o el preciso cuando corre sin GPU).
static BUSY_CPU: AtomicU64 = AtomicU64::new(0);

/// ¿El reconocimiento de voz está usando el procesador ahora? (el traductor le cede el procesador).
/// El motor preciso en la tarjeta gráfica no cuenta: no compite con el traductor, y esperarlo hacía que cada
/// traducción tardara ~1.9 s de más (diagnóstico del usuario, 0.3.4).
pub(crate) fn asr_busy() -> bool {
    BUSY_CPU.load(Ordering::SeqCst) > 0
}
/// Tiempos de la llamada para el diagnóstico: [texto inmediato, final rápido] → (cantidad, suma ms, máximo ms).
static LAT: Mutex<[(u64, u64, u64); 2]> = Mutex::new([(0, 0, 0); 2]);
fn lat_add(i: usize, ms: u64) {
    if let Ok(mut l) = LAT.lock() {
        let e = &mut l[i];
        e.0 += 1;
        e.1 += ms;
        e.2 = e.2.max(ms);
    }
}
fn lat_summary() -> String {
    let l = LAT.lock().map(|mut l| std::mem::replace(&mut *l, [(0, 0, 0); 2])).unwrap_or([(0, 0, 0); 2]);
    let f = |e: (u64, u64, u64)| if e.0 == 0 { "none".to_string() } else { format!("avg {} ms, max {} ms ({}x)", e.1 / e.0, e.2, e.0) };
    let bl = crate::audio::MAX_BACKLOG.swap(0, Ordering::Relaxed) * 1000 / SR;
    format!("speed: immediate text {}; phrase end {}; audio delay max {} ms", f(l[0]), f(l[1]), bl)
}

fn download_with_progress(sh: &Arc<Shared>, id: ModelId) -> Result<(), String> {
    // la orden de detenerse (al cerrar la app) nunca se reinicia aquí: si la ventana se cierra justo entre dos
    // descargas, la siguiente no debe empezar (su archivo a medias quedaría abierto y no se podría borrar)
    if sh.cancel_dl.load(Ordering::Relaxed) {
        return Err("cancelled".into());
    }
    let label = models::spec(id).label.to_string();
    sh.log(format!("download: {label}"));
    let emit = sh.emit.clone();
    let shl = sh.clone();
    let r = models::ensure(id, &sh.cancel_dl, &|p| {
        emit(Event::Progress { label: label.clone(), pct: p.pct, done_mb: p.done / 1_048_576, total_mb: p.total / 1_048_576 });
    }, &|m| shl.log(m));
    if let Err(e) = &r {
        sh.log(format!("download failed: {e}"));
    }
    r
}

// ───────────── Audio → frases ─────────────
fn on_audio(sh: &Arc<Shared>, gen: u64, block: &[f32]) {
    if gen != sh.gen.load(Ordering::Relaxed) || !sh.running.load(Ordering::Relaxed) {
        return;
    }
    let mut b = block.to_vec();
    let mut p = sh.pipe.lock().unwrap();
    let lvl = crate::vad::rms(&b);
    p.level_acc = p.level_acc.max(lvl);
    p.level_n += 1;
    if p.level_n >= 8 {
        let level = (p.level_acc * 6.0).min(1.0);
        p.level_acc = 0.0;
        p.level_n = 0;
        (sh.emit)(Event::Level { level });
    }
    let ev = p.vad.push(&mut b);
    p.clock += b.len() as u64;
    match ev {
        VadEvent::Start => {
            let pre: Vec<f32> = p.pre.drain(..).collect();
            p.cur_start = p.clock - (b.len() + pre.len()) as u64;
            p.cur = pre;
            p.cur.extend_from_slice(&b);
            p.since_partial = 0;
            p.guess_en = None;
            p.guess_secs = 0.0;
        }
        VadEvent::End => {
            p.cur.extend_from_slice(&b);
            drop(p);
            close_phrase(sh, None);
            return;
        }
        VadEvent::None => {
            if p.vad.speaking {
                p.cur.extend_from_slice(&b);
                p.since_partial += b.len();
            } else {
                p.pre.extend(b.iter().copied());
                while p.pre.len() > PRE_ROLL {
                    p.pre.pop_front();
                }
            }
        }
    }
    if p.vad.speaking {
        if p.cur.len() >= MAX_PHRASE {
            // frase muy larga: se corta en el punto más bajo de los últimos 3 s
            let cut = quietest_cut(&p.cur);
            drop(p);
            close_phrase(sh, Some(cut));
            return;
        }
        if p.since_partial >= PARTIAL_EVERY && p.cur.len() >= SR / 2 {
            p.since_partial = 0;
            let job = FastJob { seg: p.seg + 1, group: 0, audio: Arc::new(p.cur.clone()), is_final: false };
            drop(p);
            let mut q = sh.fastq.lock().unwrap();
            q.partial = Some(job); // reemplaza la anterior: siempre el texto más reciente
            drop(q);
            sh.fast_cv.notify_all();
        }
    }
}

/// ¿La frase anterior quedó incompleta? (sin punto final, o termina en número, coma o palabra de enlace)
fn continues(prev: &str) -> bool {
    let t = prev.trim_end();
    if t.is_empty() || t.ends_with('?') || t.ends_with('!') {
        return false;
    }
    if !t.ends_with('.') || t.ends_with("...") || t.ends_with('…') {
        return true; // sin punto final, o con puntos suspensivos: la frase quedó incompleta
    }
    let body = t.trim_end_matches(['.', '…']);
    let last = body.rsplit(|c: char| c.is_whitespace()).next().unwrap_or("").to_lowercase();
    let last = last.trim_matches(|c: char| !c.is_alphanumeric());
    const LINK: &[&str] = &["and", "or", "but", "the", "a", "an", "my", "your", "is", "are", "was", "of", "to", "for", "with", "number", "at", "in", "on", "that",
        "y", "o", "pero", "el", "la", "los", "las", "un", "una", "mi", "su", "es", "son", "de", "del", "a", "en", "con", "para", "que", "número", "numero", "por"];
    last.chars().last().map(|c| c.is_ascii_digit()).unwrap_or(false) || LINK.contains(&last)
}

/// ¿La frase empieza otro turno de la conversación? (respuesta o pregunta: nunca se une con la anterior)
/// Misma regla que la interfaz (app.js → newTurn).
fn new_turn(t: &str) -> bool {
    let t = t.trim();
    if t.ends_with('?') || t.starts_with('¿') {
        return true;
    }
    let first = t.split(|c: char| !c.is_alphanumeric() && c != 'í').next().unwrap_or("").to_lowercase();
    const W: &[&str] = &["yes", "yeah", "yep", "no", "nope", "okay", "ok", "sure", "right", "correct", "exactly", "hello", "hi", "thank", "thanks",
        "si", "sí", "claro", "correcto", "exacto", "bueno", "hola", "gracias", "perfecto"];
    W.contains(&first.as_str())
}

fn quietest_cut(x: &[f32]) -> usize {
    // ventana de 200 ms (antes 100 ms): con una ventana corta el corte podía caer en una consonante suave a mitad de
    // palabra ("fif|teen"); una más larga busca el hueco entre palabras
    let win = SR / 5;
    let from = x.len().saturating_sub(SR * 3);
    let mut best = (f32::MAX, x.len());
    let mut i = from;
    while i + win <= x.len() {
        let r = crate::vad::rms(&x[i..i + win]);
        if r < best.0 {
            best = (r, i + win / 2);
        }
        i += win / 2;
    }
    best.1
}

/// Cierra la frase en curso (por silencio, por largo o por Pausa).
fn close_phrase(sh: &Arc<Shared>, cut: Option<usize>) {
    // después de End no se transcribe nada más (el contenido de la llamada ya se borró)
    if sh.ended.load(Ordering::SeqCst) {
        return;
    }
    let mut p = sh.pipe.lock().unwrap();
    let mut audio = std::mem::take(&mut p.cur);
    if let Some(c) = cut {
        let rest = audio.split_off(c.min(audio.len()));
        p.cur = rest;
    }
    p.since_partial = 0;
    if audio.len() < SR * 3 / 10 {
        return; // ruido corto
    }
    let start = p.cur_start;
    let end = start + audio.len() as u64;
    if cut.is_some() {
        p.cur_start = end;
    }
    let gap = start.saturating_sub(p.last_end);
    // candidata a unirse con la frase anterior (pausa corta); el modelo rápido decide con el texto
    let near = p.seg > 0 && (gap < JOIN_GAP || cut.is_some());
    p.seg += 1;
    p.last_end = end;
    let seg = p.seg;
    let group = if near { 1 } else { 0 };
    let audio = Arc::new(audio);
    p.history.push_back((seg, audio.clone()));
    while p.history.len() > HISTORY {
        p.history.pop_front();
    }
    if cut.is_some() {
        p.cut_segs.push_back(seg);
        while p.cut_segs.len() > HISTORY {
            p.cut_segs.pop_front();
        }
    }
    p.phrase_end_at.push((seg, Instant::now()));
    if p.phrase_end_at.len() > 8 {
        p.phrase_end_at.remove(0);
    }
    drop(p);
    let mut q = sh.fastq.lock().unwrap();
    q.partial = None;
    q.finals.push_back(FastJob { seg, group, audio, is_final: true });
    drop(q);
    sh.fast_cv.notify_all();
}

fn flush_phrase(sh: &Arc<Shared>) {
    let speaking = { sh.pipe.lock().unwrap().vad.speaking };
    if speaking {
        close_phrase(sh, None);
        sh.pipe.lock().unwrap().vad.reset();
    }
}

// ───────────── Modelo rápido (CPU) ─────────────
fn threads_fast() -> usize {
    let n = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    (n / 2).clamp(2, 4)
}

fn fast_worker(sh: Arc<Shared>) {
    let mut model: Option<Model> = None;
    loop {
        let job = {
            let mut q = sh.fastq.lock().unwrap();
            loop {
                if sh.shutdown.load(Ordering::Relaxed) {
                    return;
                }
                if sh.ended.load(Ordering::SeqCst) {
                    // una frase que llegó justo al presionar End no se transcribe ni vuelve a cargar el modelo
                    q.finals.clear();
                    q.partial = None;
                }
                if sh.ended.load(Ordering::Relaxed) && q.finals.is_empty() && model.is_some() {
                    // llamada terminada: libera la RAM del modelo rápido
                    drop(q);
                    model = None;
                    sh.fast_loaded.store(false, Ordering::Relaxed);
                    sh.log("fast engine unloaded");
                    crate::mem::release_free_memory();
                    q = sh.fastq.lock().unwrap();
                    continue;
                }
                if let Some(j) = q.finals.pop_front() {
                    break j;
                }
                if let Some(j) = q.partial.take() {
                    break j;
                }
                if sh.running.load(Ordering::Relaxed) && model.is_none() {
                    break FastJob { seg: 0, group: 0, audio: Arc::new(Vec::new()), is_final: false }; // precarga
                }
                q = sh.fast_cv.wait_timeout(q, Duration::from_millis(500)).unwrap().0;
            }
        };
        let gen = sh.gen.load(Ordering::SeqCst);
        if model.is_none() {
            let t = Instant::now();
            match Model::load_with(&models::main_file(ModelId::Base), false, false, threads_fast(), "Whisper base · CPU") {
                Ok(m) => {
                    sh.log(format!("fast engine loaded in {} ms ({} threads)", t.elapsed().as_millis(), m.threads));
                    *sh.fast_name.lock().unwrap() = m.name.clone();
                    model = Some(m);
                    sh.fast_loaded.store(true, Ordering::Relaxed);
                    emit_engine(&sh);
                }
                Err(e) => {
                    sh.notice("error", "FAST_MODEL_FAILED", "The speech engine could not start. Open Settings → Storage and press Repair.");
                    sh.log(format!("fast load error: {e}"));
                    std::thread::sleep(Duration::from_secs(2));
                    continue;
                }
            }
        }
        if job.audio.is_empty() {
            continue;
        }
        BUSY.fetch_add(1, Ordering::SeqCst);
        BUSY_CPU.fetch_add(1, Ordering::SeqCst);
        let m = model.as_mut().unwrap();
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            if job.is_final {
                run_fast_final(&sh, m, job, gen);
            } else {
                run_partial(&sh, m, job, gen);
            }
        }));
        if r.is_err() {
            sh.log("fast engine: internal error, model reloaded");
            model = None;
        }
        BUSY_CPU.fetch_sub(1, Ordering::SeqCst);
        BUSY.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Decide EN/ES con reglas asimétricas: pasar a español es fácil, pasar a inglés exige más seguridad
/// (Whisper tiende a "traducir" el español al inglés). Frases cortas conservan el idioma anterior.
fn decide_lang(prev_en: bool, margin: f32, secs: f32) -> bool {
    let (to_es, to_en) = if secs < 1.2 { (3.0, 5.0) } else { (1.0, 2.5) };
    if prev_en {
        !(margin < -to_es)
    } else {
        margin > to_en
    }
}

fn run_partial(sh: &Arc<Shared>, m: &mut Model, job: FastJob, gen: u64) {
    let (mode, sticky, guess, gsecs) = {
        let p = sh.pipe.lock().unwrap();
        (p.mode, p.sticky_en, p.guess_en, p.guess_secs)
    };
    let secs = job.audio.len() as f32 / SR as f32;
    let en = match mode {
        LangMode::En => true,
        LangMode::Es => false,
        // se estima al primer texto inmediato y una vez más cuando hay 2.5 s de audio
        LangMode::Auto => match guess {
            Some(g) if !(gsecs < 2.5 && secs >= 2.5) => g,
            _ => {
                let mg = m.detect_en_es(&job.audio).unwrap_or(0.0);
                let g = decide_lang(sticky, mg, secs);
                let mut p = sh.pipe.lock().unwrap();
                p.guess_en = Some(g);
                p.guess_secs = secs;
                p.guess_margin = mg;
                g
            }
        },
    };
    let t0 = Instant::now();
    let r = m.transcribe(&job.audio, &Options { lang: lang_str(en), prompt: "", short_ctx: true, beam: false, abort: None });
    lat_add(0, t0.elapsed().as_millis() as u64);
    if gen != sh.gen.load(Ordering::SeqCst) {
        return;
    }
    // si la frase ya se cerró mientras se calculaba, no se muestra, pero el final todavía puede usarlo
    // (el modelo rápido procesa el final justo después)
    let (still, closed_now) = { let p = sh.pipe.lock().unwrap(); (p.seg + 1 == job.seg && p.vad.speaking, p.seg == job.seg) };
    if let Ok(t) = r {
        let text = text::clean(&t.text);
        if !text.is_empty() && !text::garbage(&text, secs) && (still || closed_now) {
            {
                let mut p = sh.pipe.lock().unwrap();
                p.last_partial = Some((job.seg, text.clone(), en));
                p.last_partial_tr = Some((job.seg, job.audio.len(), en, t.clone()));
            }
            if still {
                (sh.emit)(Event::Partial { seg: job.seg, lang: lang_str(en), text });
            }
        }
    }
}

fn run_fast_final(sh: &Arc<Shared>, m: &mut Model, job: FastJob, gen: u64) {
    let (mode, sticky, guess, gmargin, gsecs) = {
        let p = sh.pipe.lock().unwrap();
        (p.mode, p.sticky_en, p.guess_en, p.guess_margin, p.guess_secs)
    };
    let secs = job.audio.len() as f32 / SR as f32;
    let mut margin = 0.0;
    // si el texto inmediato ya detectó el idioma con seguridad (y sobre buena parte de la frase), no se repite
    let reuse = guess.is_some() && gmargin.abs() >= 3.0 && gsecs >= (secs * 0.5).min(2.5);
    let mut en = match mode {
        LangMode::En => true,
        LangMode::Es => false,
        // solo pruebas: simula que el español se oyó como inglés
        LangMode::Auto if std::env::var("INTURP_TEST_HEAR_EN").is_ok() => true,
        LangMode::Auto if reuse => {
            margin = gmargin;
            guess.unwrap_or(sticky)
        }
        LangMode::Auto => match m.detect_en_es(&job.audio) {
            Ok(mg) => {
                margin = mg;
                decide_lang(guess.unwrap_or(sticky), mg, secs)
            }
            Err(_) => sticky,
        },
    };
    let t = Instant::now();
    // ¿el último texto inmediato ya incluía toda la frase? (se calculó durante el silencio final, sobre casi el
    // mismo audio y con el mismo modelo): se usa tal cual y el final sale al instante. Nunca si el audio del
    // texto inmediato es más largo que la frase (frase cortada a la mitad: tendría palabras de la siguiente).
    let reuse_tr = {
        let mut p = sh.pipe.lock().unwrap();
        match p.last_partial_tr.take() {
            Some((s, len, pen, tr)) if s == job.seg && pen == en && len <= job.audio.len() && len + REUSE_TAIL >= job.audio.len() => Some(tr),
            _ => None,
        }
    };
    let reused = reuse_tr.is_some();
    // sin contexto: con el modelo rápido, un initial_prompt corta las frases (probado); los términos van al preciso
    let r = match reuse_tr {
        Some(tr) => Ok(tr),
        None => m.transcribe(&job.audio, &Options { lang: lang_str(en), prompt: "", short_ctx: true, beam: false, abort: None }),
    };
    if gen != sh.gen.load(Ordering::SeqCst) {
        return;
    }
    let mut tr = match r {
        Ok(t) => t,
        Err(e) => {
            sh.log(format!("fast error: {e}"));
            return;
        }
    };
    let mut text = text::clean(&tr.text);
    // número dictado en español que se oyó como inglés ("Three, four, ocho…"): se vuelve a oír en español y solo se
    // acepta si de verdad trae un número
    if mode == LangMode::Auto && en {
        let after = sh.pipe.lock().unwrap().es_num_at.map(|t| t.elapsed() < Duration::from_secs(20)).unwrap_or(false);
        if text::maybe_spanish_number(&text, after) {
            if let Ok(t2) = m.transcribe(&job.audio, &Options { lang: lang_str(false), prompt: "", short_ctx: true, beam: false, abort: None }) {
                if gen != sh.gen.load(Ordering::SeqCst) {
                    return;
                }
                let x2 = text::clean(&t2.text);
                if text::has_number(&x2) && !text::garbage(&x2, secs) {
                    sh.log(format!("seg {} heard again as Spanish (dictated number)", job.seg));
                    en = false;
                    margin = -3.0;
                    text = x2;
                    tr = t2;
                }
            }
        }
    }
    if !en && text::has_number(&text) {
        sh.pipe.lock().unwrap().es_num_at = Some(Instant::now());
    }
    if text::garbage(&text, secs) {
        // alucinación del modelo rápido: se usa el texto inmediato (abajo) y el modelo preciso la revisa
        sh.log(format!("seg {} fast text discarded (not speech-like)", job.seg));
        text.clear();
    }
    // "¿no hay voz?" de Whisper no es confiable con audio telefónico, y el detector de voz ya oyó voz:
    // solo se descartan 1–2 palabras sueltas muy dudosas (el típico "Thank you." inventado sobre ruido).
    // Lo demás se conserva marcado como dudoso (la interfaz lo muestra atenuado y el modelo preciso lo revisa).
    let doubtful = tr.no_speech > 0.6 && tr.conf < 0.5;
    if doubtful && text.split_whitespace().count() <= 2 && tr.conf < 0.4 {
        text.clear();
    }
    if debug_text() && text.is_empty() {
        eprintln!("[debug] seg {} fast dropped: {:?} (no_speech {:.2}, conf {:.2})", job.seg, tr.text, tr.no_speech, tr.conf);
    }
    // texto dudoso: confianza baja para que la interfaz lo muestre como "Unclear audio · checking"
    let mut conf = if doubtful { tr.conf.min(0.45) } else { tr.conf };
    let mut words = tr.words;
    // si la limpieza cortó una repetición, la lista de palabras se corta igual
    let n_words = text.split_whitespace().count();
    if words.len() > n_words {
        words.truncate(n_words);
    }
    if text.is_empty() {
        // el final salió vacío pero mientras se hablaba sí hubo texto: se conserva ese texto
        let lp = sh.pipe.lock().unwrap().last_partial.take();
        if let Some((s, t, pen)) = lp {
            if s == job.seg && pen == en {
                text = t;
                conf = 0.5;
                words = Vec::new();
            }
        }
    }
    // "Thank you." repetido una y otra vez sobre ruido (Whisper lo inventa): se muestra solo el primero de la ráfaga.
    // Cualquier otra frase en medio corta la ráfaga; frases de más de 3 s no se tocan.
    {
        let mut p = sh.pipe.lock().unwrap();
        match text::stock_key(&text) {
            Some(k) => {
                let now = Instant::now();
                let kept = match &p.stock {
                    Some((s, at, kept)) if *s == k && now.duration_since(*at) < Duration::from_secs(20) && secs < 3.0 => Some(*kept),
                    _ => None,
                };
                if let Some(kept) = kept {
                    p.stock = Some((k, now, kept));
                    drop(p);
                    sh.log(format!("seg {} final: {:.1}s audio, repeated courtesy phrase skipped", job.seg, secs));
                    return;
                }
                p.stock = Some((k, now, job.seg));
            }
            None if !text.is_empty() => p.stock = None,
            None => {}
        }
    }
    let group;
    let ended_at = {
        let mut p = sh.pipe.lock().unwrap();
        if !text.is_empty() {
            p.sticky_en = en;
            p.last_question = text.trim_end().ends_with('?') || text.trim_start().starts_with('¿');
            p.recent.push_back((lang_str(en).to_string(), text.clone()));
            while p.recent.len() > 4 {
                p.recent.pop_front();
            }
        }
        if !text.is_empty() {
            // ¿continúa la frase anterior? (pausa corta + la anterior quedó incompleta)
            let join = job.group == 1 && p.group > 0 && p.group_parts < 6 && p.group_len + job.audio.len() < SR * 25
                && p.last_lang_en == Some(en) && continues(&p.last_text) && !new_turn(&text);
            if join {
                p.group_parts += 1;
                p.group_len += job.audio.len();
                p.group_segs.push(job.seg);
            } else {
                p.group = job.seg;
                p.group_parts = 1;
                p.group_len = job.audio.len();
                p.group_segs = vec![job.seg];
            }
            p.last_text = text.clone();
            p.last_lang_en = Some(en);
        }
        group = p.group;
        p.phrase_end_at.iter().find(|(s, _)| *s == job.seg).map(|(_, t)| *t)
    };
    let lat = ended_at.map(|t| t.elapsed().as_millis() as u64).unwrap_or(0);
    lat_add(1, t.elapsed().as_millis() as u64);
    sh.log(format!("seg {} final: {:.1}s audio, {} ms (fast{}), lang {} margin {:.1}", job.seg, secs, t.elapsed().as_millis(), if reused { ", from immediate text" } else { "" }, lang_str(en), margin));
    // sin texto en el rápido: el preciso igual lo revisa (puede ser voz poco clara)
    if !text.is_empty() {
        (sh.emit)(Event::Final { seg: job.seg, group, lang: lang_str(en), text: text.clone(), conf, words, margin, lat_ms: lat });
    }
    // El modelo rápido no entendió nada, pero hay voz: igual se manda al modelo preciso (si entiende, la fila
    // aparece con su texto). Así no se pierde una frase completa (información cortada).
    let orphan = text.is_empty();
    if orphan && secs < 0.6 {
        return;
    }
    // Frase que continúa la anterior (pausa a la mitad): el modelo preciso transcribe la fila completa,
    // con todo su audio junto, para no perder el contexto (p. ej. un número dictado en partes).
    let (prompt, audio, group_segs) = {
        let p = sh.pipe.lock().unwrap();
        // la fila completa se vuelve a escuchar con el modelo grande en GPU; con el pequeño (procesador) solo si la
        // frase trae números (un número dictado en partes se corta; la interfaz rechaza la fila si pierde palabras)
        let acc_gpu = sh.acc_name.lock().unwrap().contains("GPU") || std::env::var("INTURP_TEST_ACCURATE").is_ok();
        let has_num = text.chars().any(|c| c.is_ascii_digit());
        // la fila viene de un corte de frase larga: el corte pudo caer a mitad de palabra ("three fif|teen" salía
        // "3.50" + "in the afternoon"), así que siempre se vuelve a escuchar junta, también en el procesador
        let was_cut = p.group_segs.iter().rev().skip(1).any(|s| p.cut_segs.contains(s));
        let segs = if (acc_gpu || has_num || was_cut) && p.group_segs.len() > 1 && p.group_segs.last() == Some(&job.seg) { p.group_segs.clone() } else { Vec::new() };
        let mut audio = job.audio.clone();
        if !segs.is_empty() {
            let mut all: Vec<f32> = Vec::new();
            let mut ok = true;
            let mut prev: Option<u64> = None;
            for s in &segs {
                match p.history.iter().find(|(x, _)| x == s) {
                    Some((_, a)) => {
                        // pausa corta entre partes, salvo después de un corte de frase larga: ahí el audio sigue
                        // tal cual (meter silencio partiría la palabra cortada en dos)
                        if !all.is_empty() && !prev.map(|x| p.cut_segs.contains(&x)).unwrap_or(false) {
                            all.extend(std::iter::repeat(0.0).take(SR * 3 / 10));
                        }
                        all.extend_from_slice(a);
                        prev = Some(*s);
                    }
                    None => ok = false,
                }
            }
            // en la tarjeta gráfica, trabajos cortos (máx. 15 s de audio): uno muy largo la acapara y congela la pantalla
            if ok && all.len() <= SR * 15 {
                audio = Arc::new(all);
            }
        }
        let segs = if Arc::ptr_eq(&audio, &job.audio) { Vec::new() } else { segs };
        // el contexto son las frases anteriores a esta fila
        let skip = segs.len().max(1);
        let r: Vec<(String, String)> = p.recent.iter().take(p.recent.len().saturating_sub(skip)).cloned().collect();
        (text::build_prompt(lang_str(en), &p.hints, &r), audio, segs)
    };
    let mut q = sh.accq.lock().unwrap();
    if !group_segs.is_empty() {
        // además de la fila completa, esta frase se corrige sola (por si la interfaz no la unió)
        q.jobs.push_back(AccJob { seg: job.seg, audio: job.audio.clone(), en, margin, forced: false, prompt: prompt.clone(), ended_at, group_segs: Vec::new(), orphan: false });
    }
    // si se acumula trabajo, las frases más viejas se saltan (queda el texto del modelo rápido)
    while q.jobs.len() > 3 && !no_skip() {
        if let Some(old) = q.jobs.pop_front() {
            (sh.emit)(Event::Refined { seg: old.seg, lang: lang_str(old.en), text: String::new(), margin: 0.0, ms: 0, lat_ms: 0, model: String::new(), forced: false, skipped: true, group_segs: Vec::new(), orphan: false });
        }
    }
    q.jobs.push_back(AccJob { seg: job.seg, audio, en, margin, forced: false, prompt, ended_at, group_segs: if orphan { Vec::new() } else { group_segs }, orphan });
    drop(q);
    sh.acc_cv.notify_all();
}

fn emit_engine(sh: &Arc<Shared>) {
    let g = asr::gpus();
    (sh.emit)(Event::Engine {
        fast: sh.fast_name.lock().unwrap().clone(),
        accurate: sh.acc_name.lock().unwrap().clone(),
        gpu: g.first().map(|x| x.name.clone()),
        vram_mb: None,
    });
}

// ───────────── Modelo preciso (GPU / CPU) ─────────────
fn acc_worker(sh: Arc<Shared>) {
    let mut model: Option<Model> = None;
    let mut gpu_failed = false;
    loop {
        let job = {
            let mut q = sh.accq.lock().unwrap();
            loop {
                if sh.shutdown.load(Ordering::Relaxed) {
                    return;
                }
                if !q.want_loaded && model.is_some() {
                    drop(q);
                    let before = asr::gpu_free_mb();
                    model = None; // libera VRAM / RAM
                    crate::mem::release_free_memory();
                    let after = asr::gpu_free_mb();
                    sh.log(format!("accuracy engine unloaded (VRAM free {:?} → {:?} MB)", before, after));
                    *sh.acc_name.lock().unwrap() = String::new();
                    emit_engine(&sh);
                    q = sh.accq.lock().unwrap();
                    continue;
                }
                if q.want_loaded && model.is_none() {
                    break None; // cargar
                }
                if q.want_loaded {
                    if let Some(j) = q.jobs.pop_front() {
                        break Some(j);
                    }
                } else if let Some(j) = q.jobs.pop_front() {
                    // sin modelo preciso: se responde "sin corrección"
                    (sh.emit)(Event::Refined { seg: j.seg, lang: lang_str(j.en), text: String::new(), margin: 0.0, ms: 0, lat_ms: 0, model: String::new(), forced: j.forced, skipped: true, group_segs: Vec::new(), orphan: false });
                    continue;
                }
                q = sh.acc_cv.wait_timeout(q, Duration::from_millis(500)).unwrap().0;
            }
        };
        match job {
            None => {
                // deja arrancar primero la captura y el modelo rápido (el texto inmediato tiene prioridad)
                std::thread::sleep(Duration::from_millis(1500));
                model = load_accurate(&sh, &mut gpu_failed);
                if model.is_none() {
                    // no se pudo: la llamada sigue con el modelo rápido
                    let mut q = sh.accq.lock().unwrap();
                    q.want_loaded = false;
                    for j in q.jobs.drain(..) {
                        (sh.emit)(Event::Refined { seg: j.seg, lang: lang_str(j.en), text: String::new(), margin: 0.0, ms: 0, lat_ms: 0, model: String::new(), forced: j.forced, skipped: true, group_segs: Vec::new(), orphan: false });
                    }
                }
            }
            Some(j) => {
                BUSY.fetch_add(1, Ordering::SeqCst);
                let on_cpu = !model.as_ref().map(|m| m.gpu).unwrap_or(false);
                if on_cpu {
                    BUSY_CPU.fetch_add(1, Ordering::SeqCst);
                }
                let gen = sh.gen.load(Ordering::SeqCst);
                sh.abort.store(false, Ordering::Relaxed);
                let m = model.as_mut().unwrap();
                let on_gpu = m.gpu;
                // marca de etapa: si Windows se congela mientras la tarjeta gráfica trabaja, al abrir la app se sabe
                // y se pasa sola al procesador (modo seguro). Solo dice QUÉ se hacía, nunca texto ni audio.
                if on_gpu {
                    guard::mark("transcribing on the graphics card");
                }
                let tj = Instant::now();
                let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run_accurate(&sh, m, &j)))
                    .unwrap_or_else(|_| Err("internal error".into()));
                if on_gpu {
                    guard::mark(if sh.running.load(Ordering::Relaxed) { "call in progress" } else { "idle" });
                }
                if gen == sh.gen.load(Ordering::SeqCst) {
                    match r {
                        Ok(ev) => (sh.emit)(ev),
                        Err(e) => {
                            sh.log(format!("accuracy error: {e}"));
                            if m.gpu && !sh.abort.load(Ordering::Relaxed) {
                                // falla en GPU: se pasa al procesador sin cortar la llamada
                                gpu_failed = true;
                                model = None;
                                sh.notice("warn", "GPU_FAILED", "The graphics card stopped responding. Switched to the processor (a bit slower).");
                            }
                            (sh.emit)(Event::Refined { seg: j.seg, lang: lang_str(j.en), text: String::new(), margin: 0.0, ms: 0, lat_ms: 0, model: String::new(), forced: j.forced, skipped: true, group_segs: Vec::new(), orphan: false });
                        }
                    }
                }
                if on_cpu {
                    BUSY_CPU.fetch_sub(1, Ordering::SeqCst);
                }
                BUSY.fetch_sub(1, Ordering::SeqCst);
                if on_gpu && model.is_some() {
                    let took = tj.elapsed();
                    if took > Duration::from_secs(8) {
                        // la tarjeta gráfica tardó demasiado (otra app la está usando a fondo): se deja libre y la
                        // llamada sigue con el procesador
                        sh.log(format!("graphics card too slow ({} ms for one phrase): switched to the processor", took.as_millis()));
                        sh.notice("warn", "GPU_BUSY", "The graphics card is very busy (other apps are using it). Switched to the processor so your computer stays responsive.");
                        gpu_failed = true;
                        model = None;
                    } else {
                        // pausa breve entre frases: Windows, el navegador y otras apps también usan la tarjeta gráfica
                        std::thread::sleep(Duration::from_millis(120));
                    }
                }
                // memoria del proceso muy alta (lo normal en llamada es ~1 GB): se apaga el motor preciso en esta
                // llamada para no poner en riesgo el equipo
                if let Some(mb) = crate::mem::rss_mb() {
                    if mb > 2500 && model.is_some() {
                        sh.log(format!("memory high ({mb} MB): accuracy engine turned off for this call"));
                        sh.notice("warn", "MEMORY_HIGH", "Memory use got too high, so the accuracy engine was turned off for this call. The live text keeps working.");
                        model = None;
                        sh.accq.lock().unwrap().want_loaded = false;
                    }
                }
            }
        }
    }
}

fn load_accurate(sh: &Arc<Shared>, gpu_failed: &mut bool) -> Option<Model> {
    let light = sh.light.load(Ordering::Relaxed);
    let gpus = asr::gpus();
    // GPU con al menos 3 GB: large-v3-turbo; si no, small en el procesador
    let use_gpu = !light && !*gpu_failed && gpus.first().map(|g| g.vram_total_mb >= 3000).unwrap_or(false);
    // solo pruebas: INTURP_TEST_ACCURATE=turbo usa large-v3-turbo aunque no haya GPU
    let force_turbo = std::env::var("INTURP_TEST_ACCURATE").map(|v| v == "turbo").unwrap_or(false);
    let id = if use_gpu || force_turbo { ModelId::Turbo } else { ModelId::Small };
    if !models::is_present(id) {
        if let Err(e) = download_with_progress(sh, id) {
            sh.notice("warn", "MODEL_DOWNLOAD_FAILED", "Could not download the accuracy engine. The fast engine keeps working; check your internet and press Start again.");
            sh.log(format!("accuracy download error: {e}"));
            return None;
        }
    }
    if !sh.accq.lock().unwrap().want_loaded {
        return None;
    }
    // Antes de cargar en la GPU dentro de la app, se prueba en un proceso aparte: si el driver o la
    // tarjeta fallan, se cae ese proceso y no la app. El resultado se recuerda (no se repite cada llamada).
    let mut flash = true;
    if use_gpu && GPU_PROBE.load(Ordering::Relaxed) {
        match gpu_check(sh, &gpus[0].name, id) {
            Some(f) => flash = f,
            None => {
                *gpu_failed = true;
                sh.notice("warn", "GPU_UNAVAILABLE", "The graphics card could not run the speech engine safely. Using the processor instead (a bit slower).");
                return load_accurate(sh, gpu_failed);
            }
        }
    }
    let before = asr::gpu_free_mb();
    let t = Instant::now();
    let threads = if use_gpu { 2 } else { threads_fast() };
    if use_gpu {
        guard::mark("loading the accuracy engine on the graphics card");
    }
    let name = if use_gpu { format!("Whisper large-v3-turbo · GPU ({})", gpus[0].name) } else if force_turbo { "Whisper large-v3-turbo · CPU (test)".to_string() } else if light { "Whisper small · CPU (Light mode)".to_string() } else { "Whisper small · CPU".to_string() };
    // flash attention solo en la GPU (menos VRAM). En la CPU es más lento y hace que el modelo repita frases (medido).
    let r = Model::load_with(&models::main_file(id), use_gpu, flash && use_gpu, threads, &name);
    let m = match r {
        Ok(m) if !m.gpu => Some(m),
        Ok(mut m) => {
            // prueba en GPU: 1 s de silencio (compila los shaders y comprueba que la tarjeta responde)
            let probe = vec![0f32; SR];
            match m.transcribe(&probe, &Options { lang: "en", prompt: "", short_ctx: false, beam: false, abort: None }) {
                Ok(_) => Some(m),
                Err(e) => {
                    sh.log(format!("accuracy probe failed: {e}"));
                    None
                }
            }
        }
        Err(e) => {
            sh.log(format!("accuracy load error: {e}"));
            None
        }
    };
    guard::mark("call in progress");
    match m {
        Some(m) => {
            let after = asr::gpu_free_mb();
            let vram = match (before, after) {
                (Some(b), Some(a)) if m.gpu && b > a => Some(b - a),
                _ => None,
            };
            sh.log(format!("accuracy engine: {} loaded in {} ms; VRAM used {:?} MB; RAM {:?} MB", m.name, t.elapsed().as_millis(), vram, crate::mem::rss_mb()));
            *sh.acc_name.lock().unwrap() = m.name.clone();
            let g = asr::gpus();
            (sh.emit)(Event::Engine { fast: sh.fast_name.lock().unwrap().clone(), accurate: m.name.clone(), gpu: g.first().map(|x| x.name.clone()), vram_mb: vram });
            Some(m)
        }
        None if use_gpu => {
            *gpu_failed = true;
            sh.notice("warn", "GPU_UNAVAILABLE", "The graphics card could not be used. Using the processor instead (a bit slower).");
            load_accurate(sh, gpu_failed)
        }
        None => {
            sh.notice("warn", "ACCURACY_UNAVAILABLE", "The accuracy engine could not start. The fast engine keeps working.");
            None
        }
    }
}

/// La app activa la prueba de GPU en proceso aparte (`Inturpreneur.exe --gpu-probe`).
static GPU_PROBE: AtomicBool = AtomicBool::new(false);
pub fn enable_gpu_probe() {
    GPU_PROBE.store(true, Ordering::Relaxed);
}

/// Prueba la GPU en un proceso aparte. Devuelve `Some(flash_attention)` si funciona, `None` si no.
fn gpu_check(sh: &Arc<Shared>, gpu_name: &str, id: ModelId) -> Option<bool> {
    if guard::config_get("_gpu_unsafe").and_then(|v| v.as_bool()) == Some(true) {
        sh.log("gpu check: skipped (the app closed while using the graphics card last time; Settings → Try graphics card again)");
        return None;
    }
    let key = format!("{gpu_name}|{id:?}|{}", env!("CARGO_PKG_VERSION"));
    if let Some(v) = guard::config_get("_gpu") {
        if v["key"].as_str() == Some(key.as_str()) {
            sh.log(format!("gpu check (remembered): ok={} flash={}", v["ok"], v["flash"]));
            return if v["ok"].as_bool() == Some(true) { Some(v["flash"].as_bool().unwrap_or(false)) } else { None };
        }
    }
    let exe = std::env::current_exe().ok()?;
    let model = models::main_file(id);
    guard::mark("testing the graphics card");
    let mut verdict = None;
    let mut detail = String::new();
    for flash in [true, false] {
        let t = Instant::now();
        let mut cmd = std::process::Command::new(&exe);
        cmd.arg("--gpu-probe").arg(&model).arg(if flash { "1" } else { "0" }).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // sin ventana
        }
        let out = match cmd.spawn() {
            Ok(mut child) => {
                // la primera vez se compilan los programas de la GPU: puede tardar
                let limit = Duration::from_secs(300);
                loop {
                    match child.try_wait() {
                        Ok(Some(_)) => break child.wait_with_output().ok(),
                        Ok(None) if t.elapsed() > limit => {
                            let _ = child.kill();
                            break None;
                        }
                        Ok(None) => std::thread::sleep(Duration::from_millis(200)),
                        Err(_) => break None,
                    }
                }
            }
            Err(e) => {
                detail = format!("cannot start probe: {e}");
                None
            }
        };
        let text = out.as_ref().map(|o| String::from_utf8_lossy(&o.stdout).to_string()).unwrap_or_default();
        let code = out.as_ref().and_then(|o| o.status.code());
        sh.log(format!("gpu check (flash attention {}): exit {:?} in {} ms — {}", if flash { "on" } else { "off" }, code, t.elapsed().as_millis(), text.trim()));
        if code == Some(0) && text.contains("PROBE_OK") {
            verdict = Some(flash);
            break;
        }
        detail = format!("exit {code:?}");
    }
    guard::mark("call in progress");
    guard::config_set("_gpu", serde_json::json!({ "key": key, "ok": verdict.is_some(), "flash": verdict.unwrap_or(false), "detail": detail }));
    verdict
}

fn run_accurate(sh: &Arc<Shared>, m: &mut Model, j: &AccJob) -> Result<Event, String> {
    let t = Instant::now();
    let secs = j.audio.len() as f32 / SR as f32;
    let mode = sh.pipe.lock().unwrap().mode;
    let mut en = j.en;
    let mut margin = j.margin;
    // segunda opinión del idioma solo si el modelo rápido dudó de verdad: cuesta una pasada extra del modelo (~0.8 s en
    // la GTX 1650 Ti). Con margen < 4 se hacía en muchas frases en inglés con acento; en las llamadas del usuario el
    // idioma solo cambió con margen < 2 (0.3.6).
    if mode == LangMode::Auto && !j.forced && j.margin.abs() < 2.0 && secs >= 1.5 {
        if let Ok(mg) = m.detect_en_es(&j.audio) {
            margin = mg;
            // reglas asimétricas, como en la página: a español con margen > 1.5; a inglés con > 4
            if en && mg < -1.5 {
                en = false;
            } else if !en && mg > 4.0 {
                en = true;
            }
        }
    }
    let prompt = if en == j.en { j.prompt.clone() } else { String::new() };
    let tr = m.transcribe(&j.audio, &Options { lang: lang_str(en), prompt: &prompt, short_ctx: !m.gpu && !no_skip(), beam: m.gpu, abort: Some(sh.abort.clone()) })?;
    let mut text = text::clean(&tr.text);
    if text::echoes_prompt(&text, &prompt) || (tr.no_speech > 0.8 && tr.conf < 0.4 && text.split_whitespace().count() <= 2) {
        text.clear();
    }
    // frase sin texto del modelo rápido que el preciso convierte en otro "Thank you." de la misma ráfaga
    if j.orphan {
        if let Some(k) = text::stock_key(&text) {
            let mut p = sh.pipe.lock().unwrap();
            if let Some((s, at, kept)) = p.stock.clone() {
                if s == k && kept != j.seg && at.elapsed() < Duration::from_secs(20) {
                    p.stock = Some((s, Instant::now(), kept));
                    text.clear();
                }
            }
        }
    }
    let ms = t.elapsed().as_millis() as u64;
    let lat = j.ended_at.map(|x| x.elapsed().as_millis() as u64).unwrap_or(0);
    sh.log(format!("seg {} refined: {:.1}s audio, {} ms ({}), lang {}", j.seg, secs, ms, m.name, lang_str(en)));
    Ok(Event::Refined { seg: j.seg, lang: lang_str(en), text, margin, ms, lat_ms: lat, model: m.name.clone(), forced: j.forced, skipped: false, group_segs: j.group_segs.clone(), orphan: j.orphan })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn frases_incompletas() {
        assert!(continues("The case number is 2024,"));
        assert!(continues("The case number is 2 0 2 4."));
        assert!(continues("Mi número de seguros sociales..."));
        assert!(continues("Mi número de seguro social es."));
        assert!(!continues("Can you ask the patient?"));
        assert!(!continues("I had an accident yesterday."));
        assert!(new_turn("Can you ask the patient if she filed a police report?"));
        assert!(new_turn("Sí, claro."));
        assert!(!new_turn("3371."));
        assert_eq!(text::clean("PHONE RINGS"), "");
        assert_eq!(text::clean("05-0503-0503-0503-0503-0503-0503-0503-0"), "05-0503");
        assert_eq!(text::clean("555-0123-0123 and 4567"), "555-0123-0123 and 4567");
        assert_eq!(text::clean("123 456 789 101"), "123 456 789 101");
        assert_eq!(text::clean("You."), "");
        assert_eq!(text::clean("hujujujujujujujujujujujuju"), "");
        assert_eq!(text::clean("B-b-b-b-b-b-b-b-b-b"), "");
        assert_eq!(text::clean("Okay, bye bye."), "Okay, bye bye.");
        assert_eq!(text::clean("Mississippi and Hawaii"), "Mississippi and Hawaii");
        assert_eq!(text::stock_key("Thank you!").as_deref(), Some("thank you"));
        assert_eq!(text::stock_key("Thank you, doctor."), None);
        assert_eq!(text::clean("You too."), "You too.");
        assert!(text::is_hallucination("CC by Antarctica Films Argentina"));
        assert_eq!(text::clean("Okay, the DMV said yes."), "Okay, the DMV said yes.");
        let hints = vec!["medication".to_string(), "es:medicamento".to_string(), "es:fiebre".to_string()];
        assert!(text::build_prompt("es", &hints, &[]).contains("medicamento") && !text::build_prompt("es", &hints, &[]).contains("medication"));
        assert!(text::build_prompt("en", &hints, &[]).contains("medication") && !text::build_prompt("en", &hints, &[]).contains("fiebre"));
    }
}
