//! Protección contra cierres inesperados.
//! * Marca de etapa: antes de cada paso delicado (abrir el audio, cargar el modelo en la GPU…) se anota
//!   QUÉ se está haciendo (solo eso: nunca texto ni audio de la llamada). Si la app se cierra de golpe,
//!   al abrirla de nuevo se sabe en qué paso fue, se avisa al usuario y se usa un modo seguro.
//! * Resultado de la prueba de GPU, guardado en `config.json` (clave `_gpu`) para no repetirla.

use crate::paths;

fn stage_file() -> std::path::PathBuf {
    paths::home().join("last-stage.txt")
}

pub fn mark(stage: &str) {
    let _ = std::fs::write(stage_file(), stage);
}

pub fn clear() {
    let _ = std::fs::remove_file(stage_file());
}

/// Etapa en la que se cerró la sesión anterior (y borra la marca).
pub fn take_previous() -> Option<String> {
    let s = std::fs::read_to_string(stage_file()).ok();
    clear();
    s.filter(|x| !x.trim().is_empty())
}

pub fn config_get(key: &str) -> Option<serde_json::Value> {
    let s = std::fs::read_to_string(paths::config_file()).ok()?;
    let v: serde_json::Value = serde_json::from_str(&s).ok()?;
    v.get(key).cloned()
}

pub fn config_set(key: &str, val: serde_json::Value) {
    let path = paths::config_file();
    let mut obj = std::fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    obj.insert(key.to_string(), val);
    let tmp = path.with_extension("json.tmp");
    if std::fs::write(&tmp, serde_json::to_vec_pretty(&obj).unwrap_or_default()).is_ok() {
        let _ = std::fs::rename(&tmp, &path);
    }
}
