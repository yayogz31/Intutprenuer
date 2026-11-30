//! Prueba de memoria: varias llamadas seguidas; mide la memoria tras cada End.
use inturp_core::{Engine, Event, LangMode, StartOptions};
use std::sync::Arc;
use std::time::Duration;
fn main() {
    let wav = std::path::PathBuf::from(std::env::args().nth(1).unwrap());
    let n: usize = std::env::args().nth(2).and_then(|x| x.parse().ok()).unwrap_or(5);
    let eng = Engine::new(Arc::new(|_e: Event| {}), Some(wav), false);
    for i in 0..n {
        eng.start(StartOptions { source: inturp_core::audio::Source::Mic, lang: LangMode::Auto, light: false, devices: Default::default() }).unwrap();
        std::thread::sleep(Duration::from_secs(2));
        while !eng.wait_idle(Duration::from_secs(1)) {}
        let during = inturp_core::mem::rss_mb().unwrap_or(0);
        eng.end();
        std::thread::sleep(Duration::from_secs(3));
        println!("llamada {}: {} MB durante → {} MB tras End", i + 1, during, inturp_core::mem::rss_mb().unwrap_or(0));
    }
}
