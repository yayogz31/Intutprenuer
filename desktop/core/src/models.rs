//! Catálogo de modelos y descarga única con verificación SHA-256.
//! Los modelos nunca van dentro del ejecutable: se bajan la primera vez a `<carpeta>/models`.
//! La descarga solo pide el archivo; no envía ningún dato del usuario.

use crate::paths;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ModelId {
    /// Modelo rápido (texto inmediato), en CPU.
    Base,
    /// Modelo preciso para GPU.
    Turbo,
    /// Modelo preciso sin GPU, o "Light mode".
    Small,
    /// Traducción EN→ES y ES→EN (opus-mt en CTranslate2).
    Translation,
}

pub struct FileSpec {
    pub rel: &'static str,
    pub url: &'static str,
    pub sha256: &'static str,
    pub size: u64,
}

pub struct ModelSpec {
    pub id: ModelId,
    pub label: &'static str,
    pub files: &'static [FileSpec],
}

macro_rules! hf {
    ($f:literal) => {
        concat!("https://huggingface.co/ggerganov/whisper.cpp/resolve/main/", $f)
    };
}
// Modelos de traducción opus-mt (Universidad de Helsinki) ya convertidos a CTranslate2 int8, en una versión
// fija (commit) de Hugging Face: el archivo nunca cambia y además se verifica con SHA-256.
macro_rules! mt_enes {
    ($f:literal) => {
        concat!("https://huggingface.co/VoragoStudios/gct-opus-mt-tc-big-en-es-ct2/resolve/8fcdbe09ee55b50e3075b2b54208437299a27c08/", $f)
    };
}
macro_rules! mt_esen {
    ($f:literal) => {
        concat!("https://huggingface.co/VoragoStudios/gct-opus-mt-es-en-ct2/resolve/346816c251a666ace80da37b332e653f42ee62f6/", $f)
    };
}

pub const CATALOG: &[ModelSpec] = &[
    ModelSpec {
        id: ModelId::Base,
        label: "Fast engine (Whisper base)",
        files: &[FileSpec {
            rel: "ggml-base-q5_1.bin",
            url: hf!("ggml-base-q5_1.bin"),
            sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
            size: 59_707_625,
        }],
    },
    ModelSpec {
        id: ModelId::Turbo,
        label: "Accuracy engine (Whisper large-v3-turbo)",
        files: &[FileSpec {
            rel: "ggml-large-v3-turbo-q5_0.bin",
            url: hf!("ggml-large-v3-turbo-q5_0.bin"),
            sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
            size: 574_041_195,
        }],
    },
    ModelSpec {
        id: ModelId::Small,
        label: "Light accuracy engine (Whisper small)",
        files: &[FileSpec {
            rel: "ggml-small-q5_1.bin",
            url: hf!("ggml-small-q5_1.bin"),
            sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
            size: 190_085_487,
        }],
    },
    ModelSpec {
        id: ModelId::Translation,
        label: "Translation (English ⇄ Spanish)",
        files: &[
            FileSpec { rel: "mt/en-es/model.bin", url: mt_enes!("model.bin"), sha256: "9332e2dd98f10fba1c3cf762d366c76f5f514122e630b074f2e7b9b1cc2072ea", size: 235_883_903 },
            FileSpec { rel: "mt/en-es/config.json", url: mt_enes!("config.json"), sha256: "72901fbd8abd89fb5cf4a388f26fc681f5c4c58a1e1a88b30b879f107270e7ee", size: 233 },
            FileSpec { rel: "mt/en-es/shared_vocabulary.json", url: mt_enes!("shared_vocabulary.json"), sha256: "c7a6f1e3f43c2bff87035785f00792c3daeb079272263e4f5715b720c3269065", size: 1_058_959 },
            FileSpec { rel: "mt/en-es/source.spm", url: mt_enes!("source.spm"), sha256: "b1763341d3a71262ed5aacc3f8287d3c3c2f2ae82295e11d03aea80879c98009", size: 804_235 },
            FileSpec { rel: "mt/en-es/target.spm", url: mt_enes!("target.spm"), sha256: "c70086dcac73d9c759cca0b5f195a073033906dcd29433d6c5fe74e66b2cc8da", size: 824_118 },
            FileSpec { rel: "mt/es-en/model.bin", url: mt_esen!("model.bin"), sha256: "44c5adc2c680f27c14c991e5ab7f74f38b41597153f7123bc8f6455f09a3b38b", size: 79_567_635 },
            FileSpec { rel: "mt/es-en/config.json", url: mt_esen!("config.json"), sha256: "72901fbd8abd89fb5cf4a388f26fc681f5c4c58a1e1a88b30b879f107270e7ee", size: 233 },
            FileSpec { rel: "mt/es-en/shared_vocabulary.json", url: mt_esen!("shared_vocabulary.json"), sha256: "5d57da3a8899ca0a45f085eff04c41553d784a981544702996001911b9dd0af1", size: 1_341_137 },
            FileSpec { rel: "mt/es-en/source.spm", url: mt_esen!("source.spm"), sha256: "e236ee6d866b635c0142114f8647f39831f9d92534aa2aad75c942f6a78ad0e3", size: 825_924 },
            FileSpec { rel: "mt/es-en/target.spm", url: mt_esen!("target.spm"), sha256: "4dd547c24816a335e7b0b2e63376a8f1b3cbfc671eda5ab808dd44fdadaa8791", size: 801_636 },
        ],
    },
];

pub fn spec(id: ModelId) -> &'static ModelSpec {
    CATALOG.iter().find(|m| m.id == id).expect("modelo en el catálogo")
}

pub fn path_of(f: &FileSpec) -> PathBuf {
    paths::models_dir().join(f.rel)
}

/// Carpeta del traductor de un sentido: `from` = "en" (inglés → español) o "es" (español → inglés).
pub fn mt_dir(from: &str) -> PathBuf {
    paths::models_dir().join(if from == "es" { "mt/es-en" } else { "mt/en-es" })
}

/// Ruta del archivo principal de un modelo de Whisper.
pub fn main_file(id: ModelId) -> PathBuf {
    path_of(&spec(id).files[0])
}

/// ¿Está completo? (existe y con el tamaño exacto; el hash se comprobó al descargar)
pub fn is_present(id: ModelId) -> bool {
    spec(id).files.iter().all(|f| std::fs::metadata(path_of(f)).map(|m| m.len() == f.size).unwrap_or(false))
}

pub fn total_size(id: ModelId) -> u64 {
    spec(id).files.iter().map(|f| f.size).sum()
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct Progress {
    pub model: ModelId,
    pub label: &'static str,
    pub done: u64,
    pub total: u64,
    pub pct: u32,
}

/// Descarga lo que falte de un modelo. Escribe en `tmp/` y solo mueve el archivo a su lugar
/// cuando el SHA-256 coincide. Si se cancela o falla, borra lo descargado a medias.
pub fn ensure(id: ModelId, cancel: &Arc<AtomicBool>, on_progress: &dyn Fn(Progress), on_log: &dyn Fn(&str)) -> Result<(), String> {
    // una descarga a la vez (el arranque y la preparación inicial pueden pedir el mismo modelo)
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let s = spec(id);
    let total = total_size(id);
    let mut done: u64 = s.files.iter().filter(|f| std::fs::metadata(path_of(f)).map(|m| m.len() == f.size).unwrap_or(false)).map(|f| f.size).sum();
    if done == total {
        return Ok(());
    }
    let tmp = paths::tmp_dir();
    std::fs::create_dir_all(&tmp).map_err(|e| format!("cannot create folder: {e}"))?;
    let mut last_pct = u32::MAX;
    let mut report = |done: u64| {
        let pct = ((done as f64 / total.max(1) as f64) * 100.0) as u32;
        if pct != last_pct {
            last_pct = pct;
            on_progress(Progress { model: id, label: s.label, done, total, pct });
        }
    };
    report(done);
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_connect(Some(std::time::Duration::from_secs(20)))
        .user_agent("Inturpreneur")
        .build()
        .into();
    for f in s.files {
        let dest = path_of(f);
        if std::fs::metadata(&dest).map(|m| m.len() == f.size).unwrap_or(false) {
            continue;
        }
        let part = tmp.join(format!("{}.part", f.rel.replace(['/', '\\'], "_")));
        let _ = std::fs::remove_file(&part);
        // Reintentos: si la conexión se corta (red inestable, antivirus que inspecciona la descarga…),
        // se sigue desde donde iba con una petición "Range" en lugar de empezar de cero.
        let mut got: u64 = 0;
        let mut h = Sha256::new();
        let mut last_err = String::new();
        let mut ok = false;
        for attempt in 0..6u32 {
            if cancel.load(Ordering::Relaxed) {
                last_err = "cancelled".into();
                break;
            }
            if attempt > 0 {
                std::thread::sleep(std::time::Duration::from_secs((2 * attempt as u64).min(10)));
            }
            let r = (|| -> Result<bool, String> {
                // solo pruebas: INTURP_TEST_MIRROR=http://127.0.0.1:PUERTO/ sirve los archivos desde un servidor local
                let url = match std::env::var("INTURP_TEST_MIRROR") {
                    Ok(m) if !m.is_empty() => format!("{m}{}", f.rel.replace('/', "_")),
                    _ => f.url.to_string(),
                };
                let mut req = agent.get(&url);
                if got > 0 {
                    req = req.header("Range", &format!("bytes={got}-"));
                }
                let resp = req.call().map_err(|e| format!("download failed: {e}"))?;
                if got > 0 && resp.status().as_u16() != 206 {
                    // el servidor no permite continuar: se empieza de nuevo
                    got = 0;
                    h = Sha256::new();
                }
                let mut out = std::fs::OpenOptions::new().create(true).write(true).append(got > 0).truncate(got == 0).open(&part).map_err(|e| format!("cannot write: {e}"))?;
                let mut body = resp.into_body();
                let mut rd = body.as_reader();
                let mut buf = vec![0u8; 1 << 16];
                loop {
                    if cancel.load(Ordering::Relaxed) {
                        return Err("cancelled".into());
                    }
                    let n = rd.read(&mut buf).map_err(|e| format!("download interrupted: {e}"))?;
                    if n == 0 {
                        break;
                    }
                    out.write_all(&buf[..n]).map_err(|e| format!("cannot write: {e}"))?;
                    h.update(&buf[..n]);
                    got += n as u64;
                    report(done + got);
                }
                out.sync_all().ok();
                Ok(got >= f.size)
            })();
            match r {
                Ok(true) => {
                    ok = true;
                    break;
                }
                Ok(false) => last_err = format!("download ended early ({got} of {} bytes)", f.size),
                Err(e) => last_err = e,
            }
            if last_err == "cancelled" {
                break;
            }
            on_log(&format!("download retry {} for {}: {}", attempt + 1, f.rel, last_err));
        }
        let res = (|| -> Result<(), String> {
            if !ok {
                return Err(last_err.clone());
            }
            let hex: String = std::mem::take(&mut h).finalize().iter().map(|b| format!("{b:02x}")).collect();
            if got != f.size || hex != f.sha256 {
                return Err("the downloaded file is damaged (checksum mismatch)".into());
            }
            if let Some(d) = dest.parent() {
                std::fs::create_dir_all(d).map_err(|e| format!("cannot create folder: {e}"))?;
            }
            std::fs::rename(&part, &dest).map_err(|e| format!("cannot save: {e}"))?;
            done += f.size;
            on_log(&format!("downloaded {} ({} MB, SHA-256 ok)", f.rel, f.size / 1_048_576));
            Ok(())
        })();
        if let Err(e) = res {
            let _ = std::fs::remove_file(&part);
            let _ = std::fs::remove_dir(&tmp);
            return Err(e);
        }
    }
    let _ = std::fs::remove_dir_all(&tmp);
    report(total);
    Ok(())
}

/// Limpieza al arrancar: restos de descargas a medias y modelos que ya no están en el catálogo.
pub fn cleanup() -> u64 {
    let mut freed = 0;
    let tmp = paths::tmp_dir();
    if tmp.exists() {
        freed += paths::dir_size(&tmp);
        let _ = std::fs::remove_dir_all(&tmp);
    }
    let dir = paths::models_dir();
    let known: std::collections::HashSet<PathBuf> = CATALOG.iter().flat_map(|m| m.files.iter().map(path_of)).collect();
    fn walk(p: &std::path::Path, known: &std::collections::HashSet<PathBuf>, freed: &mut u64) {
        if let Ok(rd) = std::fs::read_dir(p) {
            for e in rd.flatten() {
                let path = e.path();
                // nunca se siguen enlaces: solo se limpia lo que está dentro de la carpeta de modelos
                let Ok(ft) = e.file_type() else { continue };
                if ft.is_symlink() {
                    continue;
                }
                if ft.is_dir() {
                    walk(&path, known, freed);
                    let _ = std::fs::remove_dir(&path); // solo si quedó vacía
                } else if !known.contains(&path) {
                    *freed += e.metadata().map(|m| m.len()).unwrap_or(0);
                    let _ = std::fs::remove_file(&path);
                }
            }
        }
    }
    walk(&dir, &known, &mut freed);
    freed
}
