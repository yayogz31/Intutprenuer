//! Traducción local inglés ⇄ español con modelos opus-mt (Universidad de Helsinki) en CTranslate2.
//!
//! - inglés → español: opus-mt-tc-big-en-es (int8, CC-BY-4.0)
//! - español → inglés: opus-mt-es-en (int8, Apache-2.0)
//!
//! Comparados con el traductor anterior (Bergamot) en `tests/traduccion/`: traducen mejor, no deforman palabras
//! y respetan el formato de los números. Todo corre en el procesador de esta computadora; no se envía nada.
//! Los modelos se cargan al empezar la llamada y se liberan al presionar End (la memoria vuelve a quedar libre).

use crate::models::{self, ModelId};
use ct2rs::{ComputeType, Config, TranslationOptions, Translator};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

type Tr = Translator<ct2rs::tokenizers::sentencepiece::Tokenizer>;

#[derive(Default)]
pub struct Mt {
    en_es: Mutex<Option<Tr>>,
    es_en: Mutex<Option<Tr>>,
    /// Solo para el diagnóstico (nunca texto): frases finales (cantidad, ms) y traducciones en vivo (cantidad, ms, interrumpidas).
    stats: Mutex<(u64, u128, u128)>,
    quick_stats: Mutex<(u64, u128, u64)>,
    /// Traducciones finales esperando o en curso: la traducción en vivo se detiene para no hacerlas esperar.
    finals: AtomicUsize,
}

/// Hilos para traducir (la traducción nunca debe frenar el texto inmediato).
fn threads() -> usize {
    // solo pruebas: INTURP_MT_THREADS=n
    if let Some(n) = std::env::var("INTURP_MT_THREADS").ok().and_then(|v| v.parse().ok()) {
        return n;
    }
    // 2 hilos: con el reconocimiento rápido (4) y el motor de la GPU (2) se usan los 8 hilos de un i5 sin pasarse.
    // Con más, los motores se pelean el procesador y todos se vuelven varias veces más lentos.
    2
}

fn load(dir: &std::path::Path) -> Result<Tr, String> {
    let cfg = Config { compute_type: ComputeType::INT8, num_threads_per_replica: threads(), ..Config::default() };
    let tok = ct2rs::tokenizers::sentencepiece::Tokenizer::new(dir).map_err(|e| format!("translator tokenizer: {e}"))?;
    Translator::with_tokenizer(dir, tok, &cfg).map_err(|e| format!("could not load the translator: {e}"))
}

impl Mt {
    pub fn ready() -> bool {
        models::is_present(ModelId::Translation)
    }

    /// Carga los dos sentidos (si los modelos ya están en disco). Tarda ~0.5 s.
    pub fn preload(&self) -> Result<(), String> {
        if !Mt::ready() {
            return Err("translation models not downloaded".into());
        }
        for (slot, dir) in [(&self.en_es, models::mt_dir("en")), (&self.es_en, models::mt_dir("es"))] {
            let mut g = slot.lock().unwrap();
            if g.is_none() {
                *g = Some(load(&dir)?);
            }
        }
        Ok(())
    }

    /// Libera la memoria de los modelos (End).
    pub fn unload(&self) {
        self.unload_if(&|| true);
    }

    /// Libera los modelos solo si `cond()` sigue siendo cierto cuando ya no hay ninguna traducción en curso.
    pub fn unload_if(&self, cond: &dyn Fn() -> bool) {
        let mut a = self.en_es.lock().unwrap();
        let mut b = self.es_en.lock().unwrap();
        if cond() && (a.is_some() || b.is_some()) {
            *a = None;
            *b = None;
            // el traductor se libera en otro hilo, casi siempre después que los motores de voz: sin esto la memoria
            // quedaba libre pero sin devolver al sistema (solo Linux)
            crate::mem::release_free_memory();
        }
    }

    pub fn loaded(&self) -> bool {
        self.en_es.lock().unwrap().is_some() || self.es_en.lock().unwrap().is_some()
    }

    /// Traduce una frase. `from` = "en" | "es". Cada sentido traduce una frase a la vez.
    /// `quick`: traducción en vivo de una frase a medias (se interrumpe si llega una frase final).
    pub fn translate(&self, text: &str, from: &str, quick: bool) -> Result<String, String> {
        self.translate_if(text, from, quick, &|| true)
    }

    /// Igual que `translate`, pero al llegar su turno (después de esperar a las frases anteriores) solo traduce si
    /// `still_wanted()`; si no (p. ej. se presionó End mientras esperaba), no hace nada y no carga el modelo.
    pub fn translate_if(&self, text: &str, from: &str, quick: bool, still_wanted: &dyn Fn() -> bool) -> Result<String, String> {
        self.translate_many_if(&[text.to_string()], from, quick, still_wanted).map(|v| v.into_iter().next().unwrap_or_default())
    }

    /// Varias frases del mismo sentido en UNA sola pasada del traductor (la frase y sus términos preferidos):
    /// una sola espera y un solo turno, en vez de 2–4 traducciones seguidas (0.3.20: la traducción tardaba en aparecer).
    pub fn translate_many_if(&self, texts: &[String], from: &str, quick: bool, still_wanted: &dyn Fn() -> bool) -> Result<Vec<String>, String> {
        let n = texts.len();
        let empty = || -> Result<Vec<String>, String> { Ok(vec![String::new(); n]) };
        if texts.iter().all(|t| t.trim().is_empty()) {
            return empty();
        }
        let slot = if from == "es" { &self.es_en } else { &self.en_es };
        // la frase final tiene prioridad: avisa (la traducción en vivo en curso se detiene) y espera su turno
        struct Waiting<'a>(&'a AtomicUsize);
        impl Drop for Waiting<'_> {
            fn drop(&mut self) {
                self.0.fetch_sub(1, Ordering::SeqCst);
            }
        }
        let _w = if quick { None } else { self.finals.fetch_add(1, Ordering::SeqCst); Some(Waiting(&self.finals)) };
        // en vivo con una frase final esperando: no se traduce (sin resultado, no es un error)
        if quick && self.finals.load(Ordering::SeqCst) > 0 {
            return empty();
        }
        let mut g = slot.lock().unwrap();
        if !still_wanted() {
            return empty();
        }
        if g.is_none() {
            if !Mt::ready() {
                return Err("translation models not downloaded".into());
            }
            *g = Some(load(&models::mt_dir(from))?);
        }
        let tr = g.as_ref().unwrap();
        // El reconocimiento de voz tiene prioridad: el traductor espera a que termine y, mientras traduce, se pausa
        // entre palabra y palabra cada vez que el reconocimiento necesita el procesador. Si los dos corren a la vez,
        // en Windows se estorban y TODO se vuelve varias veces más lento (medido en la laptop del usuario).
        let asr = crate::engine::asr_busy;
        if quick && asr() {
            return empty(); // en vivo no compite con el reconocimiento
        }
        let tw = Instant::now();
        // espera máxima al motor rápido por frase, en total (antes y durante la traducción): 0.5 s (antes 3 s). Con habla continua el motor rápido casi nunca
        // está libre y el traductor esperaba ~0.7 s por frase (diagnóstico del usuario, 0.3.7); desde 0.3.4 el
        // traductor ya va optimizado y los dos pueden trabajar a la vez (4 + 2 de 8 hilos)
        let max_wait = Duration::from_millis(500);
        while asr() && tw.elapsed() < max_wait {
            std::thread::sleep(Duration::from_millis(10));
        }
        let t0 = Instant::now();
        // inglés → español (modelo grande): búsqueda simple, misma calidad medida (chrF 79.8 frente a 79.5) y más rápida;
        // español → inglés (modelo chico, rápido): 2 candidatos, que sí mejoran la calidad
        let beam = std::env::var("INTURP_MT_BEAM").ok().and_then(|v| v.parse().ok()).unwrap_or(if quick || from != "es" { 1 } else { 2 });
        let opts = TranslationOptions { beam_size: beam, max_decoding_length: 256, max_input_length: 512, ..Default::default() };
        // frases largas: se traducen por oraciones (mejor calidad y nada se corta)
        let mut parts: Vec<String> = Vec::new();
        let mut counts: Vec<usize> = Vec::with_capacity(n);
        for t in texts {
            let p = if t.trim().is_empty() { Vec::new() } else { split_sentences(t.trim()) };
            counts.push(p.len());
            parts.extend(p);
        }
        let r = if quick {
            // en vivo: se interrumpe en cuanto llega una frase final o el reconocimiento necesita el procesador
            let finals = &self.finals;
            let mut stop = |_s: ct2rs::GenerationStepResult| -> anyhow::Result<()> {
                if finals.load(Ordering::SeqCst) > 0 || asr() { anyhow::bail!("preempted") } else { Ok(()) }
            };
            let r = tr.translate_batch(&parts, &opts, Some(&mut stop));
            let mut q = self.quick_stats.lock().unwrap();
            q.0 += 1;
            q.1 += t0.elapsed().as_millis();
            if r.is_err() || self.finals.load(Ordering::SeqCst) > 0 {
                q.2 += 1;
                return empty(); // interrumpida para dar paso a una frase final
            }
            r
        } else {
            let mut paused = Duration::ZERO;
            let r = if beam == 1 {
                // se pausa entre palabras mientras el reconocimiento trabaja (hasta 3 s por frase en total)
                let mut yield_asr = |_s: ct2rs::GenerationStepResult| -> anyhow::Result<()> {
                    let t = Instant::now();
                    while asr() && (t0 - tw) + paused + t.elapsed() < max_wait {
                        std::thread::sleep(Duration::from_millis(10));
                    }
                    paused += t.elapsed();
                    Ok(())
                };
                tr.translate_batch(&parts, &opts, Some(&mut yield_asr))
            } else {
                tr.translate_batch(&parts, &opts, None)
            };
            let mut st = self.stats.lock().unwrap();
            st.0 += 1;
            st.1 += tw.elapsed().as_millis(); // total, incluida la espera al reconocimiento
            st.2 += (t0 - tw + paused).as_millis();
            r
        };
        let r = r.map_err(|e| format!("translation failed: {e}"))?;
        let mut it = r.into_iter().map(|(s, _)| s.trim().to_string());
        Ok(counts.iter().map(|&c| tidy(&it.by_ref().take(c).collect::<Vec<_>>().join(" "))).collect())
    }

    /// Para el diagnóstico: "translation: N sentences, avg X ms" (sin texto).
    pub fn summary(&self) -> String {
        let st = *self.stats.lock().unwrap();
        let q = *self.quick_stats.lock().unwrap();
        let avg = |n: u64, ms: u128| if n == 0 { "none".to_string() } else { format!("{n}, avg {} ms", ms / n as u128) };
        let wait = if st.0 == 0 { 0 } else { st.2 / st.0 as u128 };
        format!("translation: opus-mt (CTranslate2, {} threads) · final {} (of which {} ms yielding to speech recognition) · live {} ({} interrupted)", threads(), avg(st.0, st.1), wait, avg(q.0, q.1), q.2)
    }
}

/// Divide en oraciones (". ", "? ", "! ") sin romper números como "6.5", "a.m." ni "Dr.".
pub fn split_sentences(t: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let chars: Vec<char> = t.chars().collect();
    for i in 0..chars.len() {
        let c = chars[i];
        cur.push(c);
        if matches!(c, '.' | '?' | '!') && chars.get(i + 1).map(|n| *n == ' ').unwrap_or(false) {
            let next = chars.get(i + 2).copied().unwrap_or(' ');
            let word = cur.split_whitespace().last().unwrap_or("").to_lowercase();
            let abbrev = matches!(word.as_str(), "dr." | "mr." | "mrs." | "ms." | "sr." | "sra." | "st." | "no." | "a.m." | "p.m." | "u.s." | "etc." | "vs." | "apt.");
            if !abbrev && (next.is_uppercase() || matches!(next, '¿' | '¡')) && cur.trim().split_whitespace().count() >= 3 {
                out.push(cur.trim().to_string());
                cur.clear();
            }
        }
    }
    if !cur.trim().is_empty() {
        out.push(cur.trim().to_string());
    }
    out
}

/// "$ 249.99" → "$249.99"; espacios antes de signos.
/// El modelo inglés → español no tiene la letra "ü" y escribe "⁇" (desconocido): "ung ⁇ ento", "biling ⁇ e".
/// Entre dos letras es la "ü" (ungüento, bilingüe, pingüino, vergüenza); suelto (sin letra al lado), se quita.
fn fix_unknown(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < c.len() {
        if c[i] == '⁇' {
            let prev_letter = out.trim_end_matches(' ').chars().last().map(|x| x.is_alphabetic()).unwrap_or(false);
            let mut j = i + 1;
            while j < c.len() && c[j] == ' ' {
                j += 1;
            }
            let next_letter = c.get(j).map(|x| x.is_alphabetic()).unwrap_or(false);
            if prev_letter && next_letter {
                while out.ends_with(' ') {
                    out.pop();
                }
                out.push('ü');
                i = j;
                continue;
            }
            while out.ends_with(' ') {
                out.pop();
            }
            if j < c.len() && !out.is_empty() {
                out.push(' ');
            }
            i = j;
            continue;
        }
        out.push(c[i]);
        i += 1;
    }
    out
}

fn tidy(s: &str) -> String {
    let s = &fix_unknown(s);
    let mut out = String::with_capacity(s.len());
    let chars: Vec<char> = s.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '$' && chars.get(i + 1) == Some(&' ') && chars.get(i + 2).map(|d| d.is_ascii_digit()).unwrap_or(false) {
            out.push('$');
            i += 2;
            continue;
        }
        if c == ' ' && matches!(chars.get(i + 1), Some(',') | Some('.') | Some('?') | Some('!') | Some('%')) {
            i += 1;
            continue;
        }
        out.push(c);
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn oraciones() {
        assert_eq!(split_sentences("The rate is 6.5 percent. Is that ok?"), vec!["The rate is 6.5 percent.", "Is that ok?"]);
        assert_eq!(split_sentences("Come at 9 a.m. Monday please."), vec!["Come at 9 a.m. Monday please."]);
        assert_eq!(split_sentences("Hola. ¿Cómo está usted hoy?"), vec!["Hola. ¿Cómo está usted hoy?"]);
    }
    #[test]
    fn limpia() {
        assert_eq!(tidy("Su copago es de $ 25 ."), "Su copago es de $25.");
        assert_eq!(tidy("¿Cómo dirías el ung ⁇ ento?"), "¿Cómo dirías el ungüento?");
        assert_eq!(tidy("Es biling ⁇ e."), "Es bilingüe.");
    }
}
