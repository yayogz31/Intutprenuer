//! Actualizaciones desde GitHub Releases.
//! Solo se consulta al abrir la app o con "Check for updates", y solo se descarga si el usuario acepta.
//! No envía ningún dato del usuario: es una consulta pública a la lista de versiones.
//! El instalador descargado se verifica con el SHA-256 que publica GitHub y va a la carpeta temporal de la
//! app (`tmp/update`), que se borra al arrancar la versión nueva.

use crate::paths;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::PathBuf;

const RELEASES: &str = "https://api.github.com/repos/yayogz31/Intutprenuer/releases?per_page=15";

#[derive(Debug, Clone, serde::Serialize)]
pub struct UpdateInfo {
    pub version: String,
    pub url: String,
    pub name: String,
    pub size: u64,
    pub sha256: Option<String>,
    pub notes: String,
}

/// "1.2.10" > "1.2.9"
pub fn version_gt(a: &str, b: &str) -> bool {
    let parse = |v: &str| -> Vec<u64> { v.trim_start_matches('v').split(['.', '-']).take(3).map(|x| x.parse().unwrap_or(0)).collect() };
    parse(a) > parse(b)
}

/// Elige la versión más nueva que tenga instalador, a partir de la respuesta de la API de GitHub.
pub fn pick(json: &serde_json::Value, current: &str) -> Option<UpdateInfo> {
    let mut best: Option<UpdateInfo> = None;
    for r in json.as_array()? {
        if r["draft"].as_bool() == Some(true) {
            continue;
        }
        let tag = r["tag_name"].as_str().unwrap_or("");
        if !tag.starts_with('v') || !tag[1..].chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
            continue; // p. ej. "models-v1"
        }
        let ver = tag.trim_start_matches('v').to_string();
        if !version_gt(&ver, current) {
            continue;
        }
        let Some(asset) = r["assets"].as_array().and_then(|a| a.iter().find(|x| x["name"].as_str().map(|n| n.ends_with("-setup.exe")).unwrap_or(false))) else { continue };
        let info = UpdateInfo {
            version: ver,
            url: asset["browser_download_url"].as_str().unwrap_or("").to_string(),
            name: asset["name"].as_str().unwrap_or("setup.exe").to_string(),
            size: asset["size"].as_u64().unwrap_or(0),
            sha256: asset["digest"].as_str().and_then(|d| d.strip_prefix("sha256:")).map(|s| s.to_lowercase()),
            notes: r["body"].as_str().unwrap_or("").chars().take(600).collect(),
        };
        if info.url.is_empty() {
            continue;
        }
        if best.as_ref().map(|b| version_gt(&info.version, &b.version)).unwrap_or(true) {
            best = Some(info);
        }
    }
    best
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_connect(Some(std::time::Duration::from_secs(15)))
        .timeout_global(Some(std::time::Duration::from_secs(30)))
        .user_agent("Inturpreneur")
        .build()
        .into()
}

/// Consulta si hay una versión más nueva que `current`.
pub fn check(current: &str) -> Result<Option<UpdateInfo>, String> {
    let url = std::env::var("INTURP_TEST_RELEASES").unwrap_or_else(|_| RELEASES.to_string());
    let mut resp = agent()
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| format!("could not check for updates: {e}"))?;
    let text = resp.body_mut().read_to_string().map_err(|e| format!("could not check for updates: {e}"))?;
    let json: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("unexpected answer: {e}"))?;
    Ok(pick(&json, current))
}

/// Descarga el instalador a `tmp/update` y verifica tamaño y SHA-256.
pub fn download(info: &UpdateInfo, on_progress: &dyn Fn(u32)) -> Result<PathBuf, String> {
    let dir = paths::tmp_dir().join("update");
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create folder: {e}"))?;
    let dest = dir.join(&info.name);
    let a: ureq::Agent = ureq::Agent::config_builder().timeout_connect(Some(std::time::Duration::from_secs(20))).user_agent("Inturpreneur").build().into();
    let resp = a.get(&info.url).call().map_err(|e| format!("download failed: {e}"))?;
    let mut body = resp.into_body();
    let mut rd = body.as_reader();
    let mut out = std::fs::File::create(&dest).map_err(|e| format!("cannot write: {e}"))?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    let mut got = 0u64;
    let mut last = u32::MAX;
    loop {
        let n = rd.read(&mut buf).map_err(|e| format!("download interrupted: {e}"))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| format!("cannot write: {e}"))?;
        h.update(&buf[..n]);
        got += n as u64;
        let pct = if info.size > 0 { (got * 100 / info.size) as u32 } else { 0 };
        if pct != last {
            last = pct;
            on_progress(pct);
        }
    }
    drop(out);
    let hex: String = h.finalize().iter().map(|b| format!("{b:02x}")).collect();
    let bad = (info.size > 0 && got != info.size) || info.sha256.as_ref().map(|s| s != &hex).unwrap_or(false);
    if bad {
        let _ = std::fs::remove_file(&dest);
        return Err("the downloaded update is damaged (checksum mismatch)".into());
    }
    Ok(dest)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn elige_version() {
        let j = serde_json::json!([
            {"tag_name": "models-v1", "draft": false, "assets": [{"name": "vocab.esen.spm", "browser_download_url": "x", "size": 1}]},
            {"tag_name": "v0.1.0", "draft": false, "assets": [{"name": "Inturpreneur_0.1.0_x64-setup.exe", "browser_download_url": "u1", "size": 10, "digest": "sha256:AB"}]},
            {"tag_name": "v0.3.0", "draft": true, "assets": [{"name": "Inturpreneur_0.3.0_x64-setup.exe", "browser_download_url": "u3", "size": 10}]},
            {"tag_name": "v0.2.0", "draft": false, "body": "notes", "assets": [{"name": "Inturpreneur_0.2.0_x64-setup.exe", "browser_download_url": "u2", "size": 12, "digest": "sha256:CD"}]}
        ]);
        let u = pick(&j, "0.1.0").unwrap();
        assert_eq!(u.version, "0.2.0");
        assert_eq!(u.url, "u2");
        assert_eq!(u.sha256.as_deref(), Some("cd"));
        assert!(pick(&j, "0.2.0").is_none());
        assert!(version_gt("0.10.0", "0.9.9"));
        assert!(!version_gt("0.2.0", "0.2.0"));
    }
}
