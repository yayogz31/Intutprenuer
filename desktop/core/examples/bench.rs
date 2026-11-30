//! Medición de velocidad del reconocimiento en la CPU (solo pruebas; no forma parte de la app).
//! Uso: bench <modelo.bin> <archivo.wav>
//! Transcribe los primeros 5 s del audio varias veces con 2 y 4 hilos, con y sin flash attention.
use inturp_core::asr::{Model, Options};
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let audio = inturp_core::audio::read_wav_16k(std::path::Path::new(&a[2])).expect("wav");
    let clip = &audio[16_000 / 2..16_000 * 11 / 2];
    println!("{}", whisper_rs::print_system_info());
    for &(threads, flash) in &[(2usize, true), (4, true), (2, false), (4, false)] {
        let mut m = Model::load_with(std::path::Path::new(&a[1]), false, flash, threads, "bench").expect("model");
        let mut times = Vec::new();
        let mut text = String::new();
        for _ in 0..3 {
            let t = Instant::now();
            let r = m.transcribe(clip, &Options { lang: "en", prompt: "", short_ctx: true, beam: false, abort: None }).expect("transcribe");
            times.push(t.elapsed().as_millis());
            text = r.text;
        }
        let t = Instant::now();
        let _ = m.detect_en_es(clip);
        println!("threads={threads} flash={flash}: transcribe 5 s = {times:?} ms · lang detect = {} ms · \"{text}\"", t.elapsed().as_millis());
    }
}
