//! Inturpreneur — aplicación de escritorio.
//! Ventana nativa (WebView2) con la interfaz empaquetada + núcleo en Rust (audio, whisper.cpp).
//! La interfaz habla con el núcleo solo por el IPC interno: no se abren puertos de red.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use inturp_core::audio::Source;
use inturp_core::models;
use inturp_core::{paths, Engine, Event, LangMode, StartOptions};
use std::sync::Arc;
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

struct AppState {
    engine: Arc<Engine>,
}

type Res<T> = Result<T, String>;

// ───────────── Comandos (IPC) ─────────────

#[tauri::command]
async fn start(state: tauri::State<'_, AppState>, opts: StartOptions) -> Res<()> {
    let e = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || e.start(opts)).await.map_err(|e| e.to_string())?
}

// Pause, End y los demás comandos que pueden esperar al motor corren fuera del hilo de la ventana:
// si el motor está ocupado (equipo lento), la ventana nunca se congela.
#[tauri::command]
async fn pause(state: tauri::State<'_, AppState>) -> Res<()> {
    let e = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || e.pause()).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn resume(state: tauri::State<'_, AppState>, source: Source) -> Res<()> {
    let e = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || e.resume(source)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn end(state: tauri::State<'_, AppState>) -> Res<()> {
    let e = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || e.end()).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn free_gpu(state: tauri::State<'_, AppState>) -> Res<()> {
    let e = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || e.free_gpu()).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn set_lang(state: tauri::State<'_, AppState>, lang: LangMode) {
    state.engine.set_lang(lang);
}

#[tauri::command]
async fn set_hints(state: tauri::State<'_, AppState>, terms: Vec<String>) -> Res<()> {
    let e = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || e.set_hints(terms)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn retranscribe(state: tauri::State<'_, AppState>, seg: u64, lang: LangMode) -> Res<bool> {
    let e = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || e.retranscribe(seg, lang)).await.map_err(|e| e.to_string())
}

/// Traduce una frase con el traductor local (opus-mt). Corre fuera del hilo de la ventana.
#[tauri::command]
async fn translate(state: tauri::State<'_, AppState>, text: String, from: String, quick: Option<bool>, call: Option<bool>) -> Res<String> {
    let e = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || e.translate(&text, &from, quick.unwrap_or(false), call.unwrap_or(false))).await.map_err(|e| e.to_string())?
}

/// Varias frases del mismo sentido en una sola pasada (la frase y sus términos): la traducción aparece antes.
#[tauri::command]
async fn translate_many(state: tauri::State<'_, AppState>, texts: Vec<String>, from: String, call: Option<bool>) -> Res<Vec<String>> {
    let e = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || e.translate_many(&texts, &from, false, call.unwrap_or(false))).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn diagnostics(state: tauri::State<'_, AppState>) -> String {
    let d = state.engine.diagnostics();
    // energía y procesador: en batería o con ahorro de energía una laptop puede ir varias veces más lenta
    let cpu = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0);
    match d.find('\n') {
        Some(i) => format!("{}\n{} · CPU threads: {cpu}{}", &d[..i], power_status(), &d[i..]),
        None => d,
    }
}

/// "Power: plugged in" / "Power: ON BATTERY (64%) · battery saver ON" (solo Windows).
/// Prioridad "por debajo de lo normal": si el equipo se satura (navegadores, Blender, Unity…), Windows atiende
/// primero a la pantalla y a las demás apps; la app nunca debe acaparar la laptop (CLAUDE.md §4, diagnóstico 0.3.10).
fn lower_priority() {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, SetPriorityClass, BELOW_NORMAL_PRIORITY_CLASS};
        let _ = SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS);
    }
}

fn power_status() -> String {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
        let mut st: SYSTEM_POWER_STATUS = std::mem::zeroed();
        if GetSystemPowerStatus(&mut st) != 0 {
            let src = match st.ACLineStatus { 1 => "plugged in".to_string(), 0 => format!("ON BATTERY ({}%)", st.BatteryLifePercent), _ => "unknown".to_string() };
            let saver = if st.SystemStatusFlag == 1 { " · battery saver ON" } else { "" };
            return format!("Power: {src}{saver}");
        }
    }
    "Power: unknown".to_string()
}

/// Descarga los modelos que falten (una sola vez), en segundo plano. Responde al instante;
/// el avance y el final llegan como eventos (`progress` y `setup`).
#[tauri::command]
fn prepare_models(state: tauri::State<'_, AppState>, light: bool) {
    state.engine.prepare_background(light);
}

#[tauri::command]
fn models_ready(light: Option<bool>) -> bool {
    Engine::needed_models(light.unwrap_or(false)).into_iter().all(models::is_present)
}

#[derive(serde::Serialize)]
struct Storage {
    app: u64,
    models: u64,
    config: u64,
    webview: u64,
    folder: String,
}

#[tauri::command]
fn storage() -> Storage {
    let home = paths::home();
    let models = paths::dir_size(&paths::models_dir());
    let webview = paths::dir_size(&paths::webview_dir());
    let config = std::fs::metadata(paths::config_file()).map(|m| m.len()).unwrap_or(0);
    let total = paths::dir_size(&home);
    Storage { app: total.saturating_sub(models + webview + config), models, config, webview, folder: home.display().to_string() }
}

#[derive(serde::Serialize)]
struct Cleaned {
    freed_mb: u64,
}

#[tauri::command]
fn cleanup() -> Cleaned {
    let freed = models::cleanup() + clean_webview_cache();
    Cleaned { freed_mb: freed / 1_048_576 }
}

#[tauri::command]
fn save_config(data: String) -> Res<()> {
    write_config(&data, None)
}

/// Dispositivos de audio para el selector de Settings.
#[tauri::command]
fn list_devices() -> inturp_core::audio::Devices {
    inturp_core::audio::list_devices()
}

/// Vuelve a intentar usar la tarjeta gráfica (después de que una prueba falló o la app se cerró en la GPU).
#[tauri::command]
fn retry_gpu() {
    inturp_core::guard::config_set("_gpu", serde_json::Value::Null);
    inturp_core::guard::config_set("_gpu_unsafe", serde_json::Value::Bool(false));
}

/// ¿Hay una versión nueva en GitHub Releases? (solo consulta la lista pública de versiones)
#[tauri::command]
async fn check_update(state: tauri::State<'_, AppState>) -> Res<Option<inturp_core::update::UpdateInfo>> {
    let r = tauri::async_runtime::spawn_blocking(|| inturp_core::update::check(env!("CARGO_PKG_VERSION"))).await.map_err(|e| e.to_string())?;
    // en el diagnóstico (solo memoria): así se ve si la búsqueda de actualizaciones funcionó
    state.engine.note(match &r {
        Ok(Some(u)) => format!("update check: {} available", u.version),
        Ok(None) => "update check: up to date".to_string(),
        Err(e) => format!("update check failed: {e}"),
    });
    r
}

/// Descarga la actualización (con progreso), la verifica, abre el instalador en modo "actualizar"
/// (conserva modelos, vocabulario y configuración; vuelve a abrir la app) y cierra la app.
#[tauri::command]
fn install_update(app: tauri::AppHandle, state: tauri::State<'_, AppState>, info: serde_json::Value) -> Res<()> {
    if state.engine.is_running() {
        return Err("Finish the call before updating.".into());
    }
    let info = inturp_core::update::UpdateInfo {
        version: info["version"].as_str().unwrap_or("").into(),
        url: info["url"].as_str().unwrap_or("").into(),
        name: info["name"].as_str().unwrap_or("setup.exe").into(),
        size: info["size"].as_u64().unwrap_or(0),
        sha256: info["sha256"].as_str().map(String::from),
        notes: String::new(),
    };
    // solo instaladores de este mismo repositorio
    if !info.url.starts_with("https://github.com/yayogz31/Intutprenuer/releases/download/") || !info.name.ends_with("-setup.exe") || info.name.contains(['/', '\\']) {
        return Err("invalid update".into());
    }
    std::thread::spawn(move || {
        let h = app.clone();
        let r = inturp_core::update::download(&info, &|pct| {
            let _ = h.emit("update", serde_json::json!({ "state": "downloading", "pct": pct }));
        });
        match r {
            Ok(path) => {
                let _ = app.emit("update", serde_json::json!({ "state": "installing" }));
                // marca de etapa: si el equipo se congela durante la actualización, la versión nueva lo dice al abrir
                inturp_core::guard::mark("installing an update");
                UPDATING.store(true, std::sync::atomic::Ordering::SeqCst);
                if launch_installer(&path) {
                    // la app se cierra enseguida; el instalador espera a que termine de cerrarse (installer-hooks.nsh)
                    if let Some(st) = app.try_state::<AppState>() {
                        st.engine.shutdown();
                    }
                    // si la ventana tardara en cerrarse, se termina igual: el instalador no debe encontrarla abierta
                    std::thread::spawn(|| {
                        std::thread::sleep(std::time::Duration::from_secs(3));
                        hard_exit(0);
                    });
                    app.exit(0);
                } else {
                    let _ = app.emit("update", serde_json::json!({ "state": "error", "message": "could not start the installer" }));
                }
            }
            Err(e) => {
                let _ = app.emit("update", serde_json::json!({ "state": "error", "message": e }));
            }
        }
    });
    Ok(())
}

/// Solo pruebas (CI de Windows): la interfaz real escribe aquí el resultado de su autoprueba (traducción
/// dentro de la ventana) y la app se cierra. Sin la variable INTURP_TEST_REPORT no hace nada.
#[tauri::command]
fn test_report(app: tauri::AppHandle, data: String) -> Res<()> {
    let Some(path) = std::env::var_os("INTURP_TEST_REPORT") else { return Err("not available".into()) };
    let _ = std::fs::write(path, data);
    app.exit(0);
    Ok(())
}

/// Termina el proceso de inmediato. En Windows no se usa la salida normal (ExitProcess): con el driver de
/// NVIDIA (Vulkan) puede quedarse atorada al cerrar, el proceso sigue vivo sin ventana y entonces el
/// instalador dice "insufficient permissions to close". Todo lo importante ya se guardó o se borró antes.
fn hard_exit(code: i32) -> ! {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, TerminateProcess};
        TerminateProcess(GetCurrentProcess(), code as u32);
    }
    std::process::exit(code)
}

/// Abre el instalador descargado en modo actualización: barra de progreso sin preguntas (/P), conserva
/// modelos y configuración (/UPDATE) y vuelve a abrir la app al terminar (/R).
fn launch_installer(path: &std::path::Path) -> bool {
    // marca de tiempo para medir la actualización (la lee la versión nueva al abrir y la borra)
    let stamp = format!("{} {}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0), env!("CARGO_PKG_VERSION"));
    let _ = std::fs::write(paths::tmp_dir().join("update").join("started.txt"), stamp);
    // /INTURPOPEN: el instalador abre la app al terminar con un Exec normal (installer-hooks.nsh), en vez de /R
    std::process::Command::new(path).args(["/P", "/UPDATE", "/INTURPOPEN"]).spawn().is_ok()
}

// ───────────── Configuración (un solo archivo) ─────────────

const CONFIG_KEYS: &[&str] = &["inturp.cfg", "inturp.fixes", "inturp.myterms", "inturp.cards", "inturp.cardOverrides", "inturp.gloss", "inturp.lastEs"];

fn read_config() -> serde_json::Map<String, serde_json::Value> {
    std::fs::read_to_string(paths::config_file())
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default()
}

/// Guarda preferencias, vocabulario y tarjetas (y el tamaño de la ventana). Nunca texto de llamadas:
/// solo se aceptan las claves conocidas.
fn write_config(ui_json: &str, window: Option<serde_json::Value>) -> Res<()> {
    if ui_json.len() > 4 * 1024 * 1024 {
        return Err("settings too large".into());
    }
    let mut cur = read_config();
    if !ui_json.is_empty() {
        let v: serde_json::Value = serde_json::from_str(ui_json).map_err(|e| e.to_string())?;
        let obj = v.as_object().ok_or("invalid settings")?;
        for k in CONFIG_KEYS {
            match obj.get(*k) {
                Some(x) => {
                    cur.insert(k.to_string(), x.clone());
                }
                None => {
                    cur.remove(*k);
                }
            }
        }
    }
    if let Some(w) = window {
        cur.insert("_window".into(), w);
    }
    let path = paths::config_file();
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&cur).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

/// Caché de WebView2: se borra al abrir y al cerrar (nunca contiene datos de llamadas).
fn clean_webview_cache() -> u64 {
    let base = paths::webview_dir().join("Default");
    let mut freed = 0;
    for d in ["Cache", "Code Cache", "GPUCache", "DawnCache", "DawnGraphiteCache", "DawnWebGPUCache", "Service Worker", "blob_storage", "Session Storage", "Local Storage", "IndexedDB", "WebStorage", "Crashpad"] {
        let p = base.join(d);
        if p.exists() {
            freed += paths::dir_size(&p);
            let _ = std::fs::remove_dir_all(&p);
        }
    }
    for d in ["GrShaderCache", "ShaderCache", "Crashpad", "component_crx_cache", "extensions_crx_cache"] {
        let p = paths::webview_dir().join(d);
        if p.exists() {
            freed += paths::dir_size(&p);
            let _ = std::fs::remove_dir_all(&p);
        }
    }
    freed
}

/// Solo pruebas (CI): velocidad del traductor en este equipo con 1, 2 y 4 hilos (los modelos deben estar descargados).
/// Con CT2_VERBOSE=1, CTranslate2 escribe qué instrucciones del procesador usa.
fn mt_bench() -> i32 {
    let sents = [
        "The adjuster will call you tomorrow about your claim.",
        "It is very important that you take your medication every day and that you do not miss a dose.",
        "Your electroencephalogram showed abnormal activity on a part of your brain called the temporal lobe.",
    ];
    for th in ["1", "2", "4"] {
        std::env::set_var("INTURP_MT_THREADS", th);
        let mt = inturp_core::mt::Mt::default();
        let t = std::time::Instant::now();
        if let Err(e) = mt.preload() {
            println!("mt-bench: {e}");
            return 1;
        }
        let load = t.elapsed().as_millis();
        let mut times = Vec::new();
        for s in sents {
            let t = std::time::Instant::now();
            let _ = mt.translate(s, "en", false);
            times.push(t.elapsed().as_millis());
        }
        println!("mt-bench: {th} threads · load {load} ms · EN→ES {:?} ms", times);
    }
    0
}

/// Prueba de humo sin ventana (CI de Windows): arranca el núcleo, transcribe un WAV y termina.
/// Uso: Inturpreneur.exe --smoke <archivo.wav> <resultado.json>
fn smoke(wav: &str, out: &str) -> i32 {
    use std::sync::Mutex;
    let events: Arc<Mutex<Vec<serde_json::Value>>> = Arc::new(Mutex::new(Vec::new()));
    let ev2 = events.clone();
    let t0 = std::time::Instant::now();
    let eng = Engine::new(Arc::new(move |e: Event| {
        let mut v = serde_json::to_value(&e).unwrap();
        v["t"] = serde_json::json!(t0.elapsed().as_millis() as u64);
        if v["type"] != "progress" || v["pct"].as_u64().map(|p| p % 25 == 0).unwrap_or(false) {
            println!("{v}"); // se ve en la consola del CI aunque la app se cierre
        }
        ev2.lock().unwrap().push(v);
    }), Some(wav.into()), false);
    println!("engine ready");
    let r = eng.start(StartOptions { source: Source::Mic, lang: LangMode::Auto, light: false, devices: Default::default() });
    let ok_start = r.is_ok();
    if ok_start {
        std::thread::sleep(std::time::Duration::from_secs(2));
        eng.wait_idle(std::time::Duration::from_secs(600));
        std::thread::sleep(std::time::Duration::from_secs(2));
        eng.wait_idle(std::time::Duration::from_secs(600));
    }
    // traducción local (opus-mt con CTranslate2): descarga única, dos frases y su tiempo
    let mut tr = serde_json::json!({});
    match eng.download(models::ModelId::Translation) {
        Err(e) => tr["error"] = serde_json::json!(e),
        Ok(()) => {
            // la carga del modelo (en la app ocurre al presionar Start) se mide aparte de la traducción
            let t = std::time::Instant::now();
            let _ = eng.translate("Hello.", "en", false, true);
            let _ = eng.translate("Hola.", "es", false, true);
            tr["load_ms"] = serde_json::json!(t.elapsed().as_millis() as u64);
            for (k, text, from) in [("en_es", "The adjuster will call you tomorrow about your claim.", "en"), ("es_en", "Mi seguro no pagó la cuenta del hospital.", "es")] {
                let t = std::time::Instant::now();
                match eng.translate(text, from, false, true) {
                    Ok(o) => tr[k] = serde_json::json!({ "text": o, "ms": t.elapsed().as_millis() as u64 }),
                    Err(e) => tr["error"] = serde_json::json!(e),
                }
            }
        }
    }
    println!("translation: {tr}");
    let rss_call = inturp_core::mem::rss_mb();
    eng.end();
    std::thread::sleep(std::time::Duration::from_secs(3));
    let rss_end = inturp_core::mem::rss_mb();
    let evs = events.lock().unwrap().clone();
    let finals = evs.iter().filter(|e| e["type"] == "final").count();
    let report = serde_json::json!({
        "start": r.err(),
        "finals": finals,
        "translation": tr,
        "rss_call_mb": rss_call,
        "rss_after_end_mb": rss_end,
        "seconds": t0.elapsed().as_secs_f64(),
        "diagnostics": eng.diagnostics(),
        "events": evs,
    });
    let _ = std::fs::write(out, serde_json::to_vec_pretty(&report).unwrap());
    eng.shutdown();
    if ok_start && finals > 0 && tr["error"].is_null() {
        0
    } else {
        1
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    // si algo falla por dentro, el mensaje queda en la memoria del diagnóstico y en la consola
    std::panic::set_hook(Box::new(|info| {
        let msg = format!("internal error: {info}");
        eprintln!("{msg}");
        inturp_core::engine::record_panic(&msg);
    }));
    // restos de una descarga cortada porque la app se cerró a la fuerza (Administrador de tareas, apagón): se borran
    // en cualquier arranque. Un archivo que otra copia abierta está descargando no se puede borrar y se deja.
    if args.len() >= 2 && matches!(args[1].as_str(), "--smoke" | "--check-update" | "--audio-test") {
        clean_partial_downloads();
    }
    if args.len() >= 2 && args[1] == "--mt-bench" {
        std::process::exit(mt_bench());
    }
    if args.len() >= 4 && args[1] == "--smoke" {
        std::process::exit(smoke(&args[2], &args[3]));
    }
    if args.len() >= 4 && args[1] == "--gpu-probe" {
        std::process::exit(gpu_probe(&args[2], &args[3] == "1"));
    }
    if args.len() >= 4 && args[1] == "--audio-test" {
        std::process::exit(audio_test(args[2].parse().unwrap_or(3), &args[3]));
    }
    if args.len() >= 4 && args[1] == "--apply-update" {
        // solo pruebas (CI): el mismo camino que "Update now" con la app abierta. Abre el instalador y tarda
        // unos segundos en cerrarse (como la ventana real); el instalador debe esperar, no cerrar la app a la fuerza.
        // Al salir por sí misma escribe la marca `args[3]` (si el instalador la matara, no existiría).
        if !launch_installer(std::path::Path::new(&args[2])) {
            std::process::exit(2);
        }
        std::thread::sleep(std::time::Duration::from_secs(3));
        let _ = std::fs::write(&args[3], "exited by itself");
        return;
    }
    if args.len() >= 2 && args[1] == "--check-update" {
        // solo pruebas (CI): consulta la lista de versiones y la imprime
        println!("{:?}", inturp_core::update::check(env!("CARGO_PKG_VERSION")));
        return;
    }
    // una sola ventana: si ya está abierta, se trae al frente y esta copia se cierra
    if single_instance::already_running() && single_instance::focus_existing() {
        return;
    }
    let _ = std::fs::create_dir_all(paths::home());
    lower_priority();
    // ¿la sesión anterior se cerró de golpe? (marca de etapa; nunca contiene datos de la llamada)
    let mut last_stage = inturp_core::guard::take_previous().filter(|s| s != "idle");
    if let Some(st) = &last_stage {
        if st.contains("graphics card") {
            // modo seguro: no volver a usar la GPU hasta que el usuario lo pida en Settings
            inturp_core::guard::config_set("_gpu_unsafe", serde_json::Value::Bool(true));
        }
    }
    clean_webview_cache();
    clean_update_leftovers();
    // una actualización normal tarda ~2 min; si tardó más de 5, el equipo se reinició o se congeló a la mitad
    if last_stage.as_deref() == Some("installing an update") {
        let secs = UPDATE_SECS.load(std::sync::atomic::Ordering::SeqCst);
        last_stage = if secs < 300 { None } else { Some(format!("installing an update; it took {} min, the computer was restarted or stopped responding", secs / 60)) };
    }

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            start, pause, resume, end, free_gpu, set_lang, set_hints, retranscribe, translate, translate_many, diagnostics, prepare_models, models_ready, storage, cleanup, save_config,
            list_devices, retry_gpu, check_update, install_update, test_report
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let engine = Engine::new(Arc::new(move |e: Event| {
                let _ = handle.emit("core", e);
            }), std::env::var_os("INTURP_TEST_WAV").map(Into::into), true);
            if let Some(n) = UPDATE_NOTE.lock().unwrap().take() {
                engine.note(n);
            }
            if let Some(st) = &last_stage {
                engine.note(format!("previous session closed unexpectedly while: {st}"));
            }
            app.manage(AppState { engine });
            inturp_core::engine::enable_gpu_probe();

            let mut cfg = read_config();
            let win = cfg.remove("_window");
            cfg.retain(|k, _| !k.starts_with('_'));
            let mut boot = serde_json::json!({ "cfg": cfg, "version": env!("CARGO_PKG_VERSION"), "lastStage": last_stage });
            if std::env::var_os("INTURP_TEST_REPORT").is_some() {
                boot["testReport"] = serde_json::Value::Bool(true);
            }
            let init = format!("window.__INTURP_BOOT = {};", boot);

            let mut b = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Inturpreneur")
                .inner_size(1440.0, 900.0)
                .min_inner_size(900.0, 600.0)
                // WebView2 crea su perfil "EBWebView" dentro de la carpeta de la app
                .data_directory(paths::home())
                .initialization_script(&init)
                .visible(false);
            #[cfg(windows)]
            {
                // caché de disco mínima; sin SmartScreen ni funciones en línea del navegador
                b = b.additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,AutofillServerCommunication,OptimizationHints --disk-cache-size=1 --no-pings --disable-background-networking --disable-component-update --disable-domain-reliability");
            }
            if let Some(w) = win {
                if let (Some(wd), Some(ht)) = (w["w"].as_f64(), w["h"].as_f64()) {
                    b = b.inner_size(wd.max(900.0), ht.max(600.0));
                }
                if let (Some(x), Some(y)) = (w["x"].as_f64(), w["y"].as_f64()) {
                    b = b.position(x, y);
                }
                if w["max"].as_bool() == Some(true) {
                    b = b.maximized(true);
                }
            }
            let window = b.build()?;
            // si la posición guardada quedó fuera de la pantalla (p. ej. un monitor que ya no está), se centra
            if let (Ok(pos), Ok(mons)) = (window.outer_position(), window.available_monitors()) {
                let visible = mons.iter().any(|m| {
                    let (mp, ms) = (m.position(), m.size());
                    pos.x + 100 > mp.x && pos.x < mp.x + ms.width as i32 - 100 && pos.y >= mp.y - 10 && pos.y < mp.y + ms.height as i32 - 100
                });
                if !visible {
                    let _ = window.center();
                }
            }
            let _ = window.show();
            let _ = window.set_focus();
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                // una descarga en curso se detiene desde ya (se reanuda la próxima vez que se abra la app)
                if let Some(st) = window.app_handle().try_state::<AppState>() {
                    st.engine.cancel_downloads();
                }
                // recuerda tamaño y posición de la ventana
                let sf = window.scale_factor().unwrap_or(1.0);
                let max = window.is_maximized().unwrap_or(false);
                if let (Ok(p), Ok(s)) = (window.outer_position(), window.inner_size()) {
                    let p = p.to_logical::<f64>(sf);
                    let s = s.to_logical::<f64>(sf);
                    let _ = write_config("", Some(serde_json::json!({ "x": p.x, "y": p.y, "w": s.width, "h": s.height, "max": max })));
                }
                // la ventana se va: otra copia ya puede abrir, y si el cierre se atorara, termina igual en 5 s
                single_instance::release();
                std::thread::spawn(|| {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    hard_exit(0);
                });
                // termina la llamada: borra todo y libera la GPU
                if let Some(st) = window.app_handle().try_state::<AppState>() {
                    st.engine.shutdown();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Inturpreneur could not start")
        .run(|app, ev| {
            if let tauri::RunEvent::Exit = ev {
                if let Some(st) = app.try_state::<AppState>() {
                    st.engine.cancel_downloads();
                    st.engine.shutdown();
                    // si se cierra a mitad de una descarga (p. ej. el traductor tras actualizar), se espera a que
                    // suelte el archivo a medias para que no quede la carpeta tmp
                    st.engine.wait_downloads(std::time::Duration::from_secs(3));
                }
                clean_partial_downloads();
                clean_webview_cache();
                if !UPDATING.load(std::sync::atomic::Ordering::SeqCst) {
                    inturp_core::guard::clear();
                }
                // se termina aquí mismo: la salida normal de Windows puede atorarse en el driver de video
                // (el proceso queda vivo sin ventana y el instalador no puede reemplazar la app)
                hard_exit(0);
            }
        });
}

/// Diagnóstico del audio real: abre la captura del audio del sistema unos segundos y reporta los
/// dispositivos y si llegó sonido (solo niveles, nunca el audio). Escribe un JSON y nunca se cierra con error.
fn audio_test(secs: u64, out: &str) -> i32 {
    use std::sync::atomic::{AtomicU64, Ordering};
    let devices = inturp_core::audio::list_devices();
    let blocks = Arc::new(AtomicU64::new(0));
    let peak = Arc::new(std::sync::Mutex::new(0f32));
    let (b2, p2) = (blocks.clone(), peak.clone());
    let errs = Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
    let e2 = errs.clone();
    let r = inturp_core::audio::start(Source::System, &Default::default(), Box::new(move |b: &[f32]| {
        b2.fetch_add(1, Ordering::Relaxed);
        let l = inturp_core::vad::rms(b);
        let mut p = p2.lock().unwrap();
        if l > *p {
            *p = l;
        }
    }), Box::new(move |ev: inturp_core::audio::DeviceEvent| {
        use inturp_core::audio::DeviceEvent;
        let line = match ev {
            DeviceEvent::Retrying { detail, attempt } => format!("{detail} (reopening, try {attempt})"),
            DeviceEvent::Restarted(n) => format!("{n}: reopened"),
            DeviceEvent::Glitch(d) => format!("{d} (ignored)"),
            DeviceEvent::Stopped { detail, all } => format!("{detail}{}", if all { " (no devices left)" } else { "" }),
        };
        if let Ok(mut v) = e2.lock() {
            v.push(line);
        }
    }));
    let (opened, error) = match &r {
        Ok(c) => (c.description.clone(), None),
        Err(e) => (String::new(), Some(e.clone())),
    };
    std::thread::sleep(std::time::Duration::from_secs(secs));
    drop(r);
    let report = serde_json::json!({ "devices": devices, "opened": opened, "error": error, "blocks": blocks.load(Ordering::Relaxed), "peak_level": *peak.lock().unwrap(), "device_errors": *errs.lock().unwrap() });
    let _ = std::fs::write(out, serde_json::to_vec_pretty(&report).unwrap());
    0
}

/// Prueba de la tarjeta gráfica en un proceso aparte (la llama el núcleo antes de usar la GPU).
/// Si el driver falla, se cierra este proceso y no la app. Imprime "PROBE_OK vram=<MB>".
fn gpu_probe(model: &str, flash: bool) -> i32 {
    let before = inturp_core::asr::gpu_free_mb();
    let mut m = match inturp_core::asr::Model::load_with(std::path::Path::new(model), true, flash, 2, "probe") {
        Ok(m) => m,
        Err(e) => {
            println!("PROBE_FAIL load: {e}");
            return 2;
        }
    };
    // 2 s con un tono suave: obliga a correr el codificador y el decodificador en la GPU
    let audio: Vec<f32> = (0..32_000).map(|i| ((i as f32) * 0.05).sin() * 0.02).collect();
    let opts = inturp_core::asr::Options { lang: "en", prompt: "", short_ctx: false, beam: true, abort: None };
    match m.transcribe(&audio, &opts) {
        Ok(_) => {
            let after = inturp_core::asr::gpu_free_mb();
            let vram = match (before, after) {
                (Some(b), Some(a)) if b > a => b - a,
                _ => 0,
            };
            println!("PROBE_OK vram={vram}");
            0
        }
        Err(e) => {
            println!("PROBE_FAIL run: {e}");
            3
        }
    }
}

/// Restos de actualizaciones: el instalador descargado (carpeta tmp de la app) y la copia temporal que el
/// desinstalador de NSIS deja en %TEMP% (~nsuX.tmp) al actualizar. Solo se borran copias de NUESTRO desinstalador.
/// Borra las descargas a medias (`tmp/*.part`: nunca se reanudan tras cerrar la app) y la carpeta `tmp`
/// si quedó vacía. Se reintenta un momento por si la descarga cancelada todavía tiene el archivo abierto.
fn clean_partial_downloads() {
    let tmp = paths::tmp_dir();
    for _ in 0..10 {
        let mut pending = false;
        if let Ok(rd) = std::fs::read_dir(&tmp) {
            for e in rd.flatten() {
                if e.file_name().to_string_lossy().ends_with(".part") && std::fs::remove_file(e.path()).is_err() {
                    pending = true;
                }
            }
        }
        if !pending {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    // solo si quedó vacía (tmp/update guarda el instalador de "Update now", que se está ejecutando)
    let _ = std::fs::remove_dir(&tmp);
}

/// Lo que tardó la última actualización (para el diagnóstico), leído antes de borrar sus restos.
static UPDATE_NOTE: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);
/// Segundos que tardó la última actualización (desde "Update now" hasta abrir la versión nueva).
static UPDATE_SECS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(u64::MAX);
/// La app se está cerrando para actualizarse: la marca "installing an update" se conserva.
static UPDATING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn clean_update_leftovers() {
    if let Ok(t) = std::fs::read_to_string(paths::tmp_dir().join("update").join("started.txt")) {
        let mut it = t.split_whitespace();
        let (start, from) = (it.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0), it.next().unwrap_or("?").to_string());
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        *UPDATE_NOTE.lock().unwrap() = Some(format!("updated from {from} to {} in {} s (installer + restart)", env!("CARGO_PKG_VERSION"), now.saturating_sub(start)));
        UPDATE_SECS.store(now.saturating_sub(start), std::sync::atomic::Ordering::SeqCst);
    }
    let _ = std::fs::remove_dir_all(paths::tmp_dir().join("update"));
    clean_partial_downloads();
    #[cfg(windows)]
    if let Ok(temp) = std::env::var("TEMP") {
        if let Ok(rd) = std::fs::read_dir(&temp) {
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                if !(name.starts_with("~nsu") && name.ends_with(".tmp")) || !e.path().is_dir() {
                    continue;
                }
                let files: Vec<_> = std::fs::read_dir(e.path()).map(|r| r.flatten().collect()).unwrap_or_default();
                let ours = !files.is_empty()
                    && files.iter().all(|f| {
                        let b = std::fs::read(f.path()).unwrap_or_default();
                        let utf16: Vec<u8> = "Inturpreneur".encode_utf16().flat_map(|c| c.to_le_bytes()).collect();
                        b.len() < 4_000_000 && (b.windows(12).any(|w| w == b"Inturpreneur") || b.windows(utf16.len()).any(|w| w == utf16.as_slice()))
                    });
                if ours {
                    let _ = std::fs::remove_dir_all(e.path());
                }
            }
        }
    }
}

/// Una sola ventana de la app (candado de Windows con nombre).
mod single_instance {
    #[cfg(windows)]
    static LOCK: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

    #[cfg(windows)]
    pub fn already_running() -> bool {
        use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
        use windows_sys::Win32::System::Threading::CreateMutexW;
        let name: Vec<u16> = "Local\\Inturpreneur.SingleInstance\0".encode_utf16().collect();
        unsafe {
            let h = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
            if h.is_null() {
                return false;
            }
            if GetLastError() == ERROR_ALREADY_EXISTS {
                CloseHandle(h);
                return true;
            }
            // el candado se queda abierto mientras la ventana esté abierta
            LOCK.store(h as usize, std::sync::atomic::Ordering::SeqCst);
            false
        }
    }
    /// Suelta el candado en cuanto el usuario cierra la ventana: si el cierre tardara, abrir la app de
    /// nuevo ya no se confunde con "ya está abierta".
    #[cfg(windows)]
    pub fn release() {
        let h = LOCK.swap(0, std::sync::atomic::Ordering::SeqCst);
        if h != 0 {
            unsafe {
                windows_sys::Win32::Foundation::CloseHandle(h as _);
            }
        }
    }
    /// Trae al frente la ventana que ya está abierta (la espera hasta 4 s si apenas está arrancando).
    /// Devuelve false si no hay ninguna ventana (la otra copia se está cerrando): entonces esta copia abre.
    #[cfg(windows)]
    pub fn focus_existing() -> bool {
        use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, SetForegroundWindow, ShowWindow, SW_RESTORE};
        let title: Vec<u16> = "Inturpreneur\0".encode_utf16().collect();
        for _ in 0..20 {
            unsafe {
                let w = FindWindowW(std::ptr::null(), title.as_ptr());
                if !w.is_null() {
                    ShowWindow(w, SW_RESTORE);
                    SetForegroundWindow(w);
                    return true;
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
        false
    }
    #[cfg(not(windows))]
    pub fn already_running() -> bool {
        false
    }
    #[cfg(not(windows))]
    pub fn release() {}
    #[cfg(not(windows))]
    pub fn focus_existing() -> bool {
        true
    }
}
