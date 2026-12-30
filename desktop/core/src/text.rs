//! Limpieza del texto de Whisper (igual que en la página: anotaciones de sonido, frases inventadas,
//! repeticiones) y armado del `initial_prompt`.

use regex::Regex;
use std::sync::OnceLock;

fn re(cell: &'static OnceLock<Regex>, pat: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pat).expect("regex válida"))
}

/// Frases que Whisper inventa con ruido o silencio.
pub fn is_hallucination(t: &str) -> bool {
    static R: OnceLock<Regex> = OnceLock::new();
    let r = re(&R, r"(?i)(gracias por ver|suscr[ií]bete|subt[ií]tulos|amara\.org|thank you for watching|thanks for watching|please subscribe|like and subscribe|we'll see you (next time|in the next)|antarctica films|cc (by|por) |subt[ií]tulos (realizados )?por|see you (next time|in the next (video|one|episode))|www\.|\.com\b)");
    r.is_match(t)
}

/// El mismo grupo de 3 palabras repetido 4+ veces.
pub fn is_repetitive(t: &str) -> bool {
    let w: Vec<String> = t.to_lowercase().split_whitespace().map(|s| s.to_string()).collect();
    if w.len() < 12 {
        return false;
    }
    let mut seen = std::collections::HashMap::new();
    for i in 0..=w.len() - 3 {
        *seen.entry(w[i..i + 3].join(" ")).or_insert(0) += 1;
    }
    seen.values().copied().max().unwrap_or(0) >= 4
}

pub fn clean(raw: &str) -> String {
    static ANN: OnceLock<Regex> = OnceLock::new();
    static ORD: OnceLock<Regex> = OnceLock::new();
    static ORD2: OnceLock<Regex> = OnceLock::new();
    static SP: OnceLock<Regex> = OnceLock::new();
    let mut t = raw.replace(['\n', '\r'], " ");
    // "(Susurro)", "[Music]", "(risas)", "*tos*"
    t = re(&ANN, r"\s*(\[[^\]]{1,25}\]|\([^)]{1,25}\)|\*[^*]{1,25}\*|♪+)\s*").replace_all(&t, " ").into_owned();
    // anotaciones de sonido en mayúsculas ("PHONE RINGS", "MUSIC PLAYING"): no son habla
    static SND: OnceLock<Regex> = OnceLock::new();
    t = re(&SND, r"\b(?:PHONE|TELEPHONE|DIAL TONE|MUSIC|BEEP|BEEPS|BEEPING|RINGS|RINGING|SILENCE|NOISE|STATIC|LAUGHS|LAUGHING|COUGHS|COUGHING|SIGHS|APPLAUSE|CLICKS?)(?:\s+(?:RINGS|RINGING|PLAYING|BEEPS|TONE|CONTINUES))*\b[.!]?").replace_all(&t, " ").into_owned();
    // "6th, 7th, 8th" → "6 7 8" (listas de dígitos escritas como ordinales)
    let ord2 = re(&ORD2, r"(?i)(st|nd|rd|th)");
    t = re(&ORD, r"(?i)\b\d{1,2}(?:st|nd|rd|th)(?:,?\s+\d{1,2}(?:st|nd|rd|th))+\b")
        .replace_all(&t, |c: &regex::Captures| ord2.replace_all(&c[0], "").replace(',', ""))
        .into_owned();
    // "...1... ...2..." (relleno inventado)
    static DOTS: OnceLock<Regex> = OnceLock::new();
    t = re(&DOTS, r"(\s*\.{3}\S{0,3}\.{3})+").replace_all(&t, "…").into_owned();
    t = dedupe_words(&t);
    t = cut_loops(&t);
    t = cut_num_loops(&t);
    t = cut_num_token_loops(&t);
    t = cut_char_loops(&t);
    t = re(&SP, r"\s+").replace_all(&t, " ").trim().to_string();
    // "- " al inicio y "..." sueltos que Whisper agrega a veces
    t = t.trim_start_matches(['-', '–', '—', ' ']).to_string();
    // "you" suelto: Whisper lo inventa sobre silencio o ruido
    if t.trim_matches(|c: char| !c.is_alphanumeric()).eq_ignore_ascii_case("you") {
        return String::new();
    }
    // la frase completa es solo el nombre de un sonido ("Phone ringing."): no es habla
    static SND2: OnceLock<Regex> = OnceLock::new();
    if re(&SND2, r"(?i)^(?:(?:tele)?phone (?:is )?(?:ringing|rings)|(?:upbeat |soft )?music playing|dial tone|keyboard clicking|indistinct chatter)[.!]?$").is_match(&t) {
        return String::new();
    }
    if is_hallucination(&t) || is_repetitive(&t) {
        return String::new();
    }
    t
}

/// Whisper a veces repite la misma frase en bucle: se conserva la primera vez y se corta el resto.
/// Frases de cortesía que Whisper inventa sobre ruido o silencio ("Thank you.", "Gracias."), normalizadas.
pub fn stock_key(t: &str) -> Option<String> {
    let k = t.trim().trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase().replace(['!', '.', ','], "");
    let k = k.split_whitespace().collect::<Vec<_>>().join(" ");
    const STOCK: [&str; 11] = ["thank you", "thank you so much", "thank you very much", "thanks", "gracias", "muchas gracias",
        "bye", "bye-bye", "bye bye", "thank you thank you", "gracias gracias"];
    STOCK.contains(&k.as_str()).then_some(k)
}

fn low_words(t: &str) -> Vec<String> {
    t.to_lowercase().split(|c: char| !c.is_alphanumeric() && c != '\'').filter(|w| !w.is_empty()).map(str::to_string).collect()
}

/// Palabras de número en español (ninguna es palabra del inglés).
const ES_NUM: [&str; 21] = ["cero", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "veinte", "treinta",
    "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa", "uno", "cien", "doscientos"];

/// ¿Trae un número dicho en español o en cifras?
pub fn has_number(t: &str) -> bool {
    t.chars().any(|c| c.is_ascii_digit()) || low_words(t).iter().any(|w| ES_NUM.contains(&w.as_str()))
}

/// Frase corta marcada inglés que en realidad es un número dictado en español ("Three, four, ocho…"). `after_number`:
/// justo antes se dictó un número en español, así que también cuenta una lista corta de palabras sin sentido
/// ("Quarantine, Tayouma, Water" = cuarenta y uno…). Solo decide volver a oír el audio en español: nunca cambia dígitos.
pub fn maybe_spanish_number(t: &str, after_number: bool) -> bool {
    const EN: [&str; 44] = ["the", "is", "my", "you", "your", "i", "i'm", "it", "it's", "that", "that's", "and", "we", "are", "to", "a", "in", "for", "yes",
        "yeah", "no", "okay", "ok", "all", "right", "thank", "thanks", "sure", "please", "ma'am", "sir", "hello", "bye", "sorry", "can", "do",
        "what", "he", "she", "they", "have", "mm", "uh", "perfect"];
    let w = low_words(t);
    if w.is_empty() || w.len() > 10 || w.iter().any(|x| EN.contains(&x.as_str())) {
        return false;
    }
    w.iter().any(|x| ES_NUM.contains(&x.as_str())) || (after_number && w.len() >= 2 && w.len() <= 6 && t.contains(','))
}

/// Palabra que es una sílaba o letra repetida muchas veces ("jujujujuju…", "B-b-b-b-b-b-b"): ruido, no voz.
fn is_char_loop(w: &str) -> bool {
    let s: Vec<char> = w.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect();
    for start in 0..=1usize.min(s.len()) {
        let b = &s[start..];
        for u in 1..=3usize {
            if b.len() >= u * 6 && (0..b.len()).all(|i| b[i] == b[i % u]) {
                return true;
            }
        }
    }
    false
}

pub fn cut_char_loops(t: &str) -> String {
    t.split_whitespace().filter(|w| !is_char_loop(w)).collect::<Vec<_>>().join(" ")
}

/// Grupo de dígitos en bucle ("05-0503-0503-0503-0503-0503-0"): el mismo grupo de 3+ dígitos 4+ veces seguidas
/// se deja una sola vez (y se quita el pedazo final que es solo el inicio del grupo). Nadie dicta el mismo grupo
/// de 3+ dígitos cuatro veces seguidas; con 2 o 3 repeticiones no se toca nada.
pub fn cut_num_loops(t: &str) -> String {
    static R: OnceLock<Regex> = OnceLock::new();
    re(&R, r"\d{3,}(?:[-\s]\d{3,}){3,}(?:[-\s]\d{1,2}\b)?")
        .replace_all(t, |c: &regex::Captures| {
            let s = &c[0];
            let parts: Vec<&str> = s.split(|ch: char| ch == '-' || ch.is_whitespace()).collect();
            let seps: Vec<char> = s.chars().filter(|ch| *ch == '-' || ch.is_whitespace()).collect();
            let mut keep: Vec<usize> = Vec::new();
            let mut i = 0;
            while i < parts.len() {
                let mut j = i;
                while j + 1 < parts.len() && parts[j + 1] == parts[i] {
                    j += 1;
                }
                keep.push(i);
                if j - i + 1 >= 4 {
                    // pedazo final que solo repite el inicio del grupo ("…-0503-0")
                    if j + 2 == parts.len() && parts[i].starts_with(parts[j + 1]) && parts[j + 1].len() < parts[i].len() {
                        j += 1;
                    }
                } else {
                    for k in i + 1..=j {
                        keep.push(k);
                    }
                }
                i = j + 1;
            }
            let mut out = String::new();
            for (n, &k) in keep.iter().enumerate() {
                if n > 0 {
                    out.push(if k > 0 { seps[k - 1] } else { '-' });
                }
                out.push_str(parts[k]);
            }
            out
        })
        .into_owned()
}

/// Lo mismo cuando el grupo sale con punto o coma ("503 753. 753. 753. 753. 753. 75 8-8-6-7."): se deja una vez.
/// Lo que sigue ("75 8-8-6-7") se conserva siempre: nunca se quita un dígito que no sea la repetición.
pub fn cut_num_token_loops(t: &str) -> String {
    let toks: Vec<&str> = t.split_whitespace().collect();
    let num = |w: &str| {
        let w = w.trim_end_matches(['.', ',']);
        (w.len() >= 3 && w.chars().all(|c| c.is_ascii_digit())).then(|| w.to_string())
    };
    let mut out: Vec<&str> = Vec::with_capacity(toks.len());
    let mut i = 0;
    while i < toks.len() {
        let mut j = i + 1;
        if let Some(n) = num(toks[i]) {
            while j < toks.len() && num(toks[j]).as_deref() == Some(n.as_str()) {
                j += 1;
            }
        }
        if j - i >= 4 {
            out.push(toks[j - 1]);
        } else {
            out.extend_from_slice(&toks[i..j]);
        }
        i = j;
    }
    out.join(" ")
}

pub fn cut_loops(t: &str) -> String {
    let toks: Vec<&str> = t.split_whitespace().collect();
    let norm: Vec<String> = toks.iter().map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase()).collect();
    let n = 4;
    if toks.len() < n * 2 {
        return t.to_string();
    }
    let mut seen: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for i in 0..=norm.len() - n {
        let k = norm[i..i + n].join(" ");
        if k.chars().filter(|c| c.is_alphabetic()).count() < 6 {
            continue; // grupos de dígitos o palabras muy cortas sí se repiten de verdad
        }
        if let Some(&first) = seen.get(&k) {
            if i >= first + n {
                return toks[..i].join(" ").trim_end_matches([',', ' ']).to_string();
            }
        } else {
            seen.insert(k, i);
        }
    }
    t.to_string()
}

/// "otro, otro, otro" → "otro" (3 o más repeticiones seguidas de la misma palabra).
fn dedupe_words(t: &str) -> String {
    let toks: Vec<&str> = t.split_whitespace().collect();
    let norm = |s: &str| s.trim_matches(|c: char| !c.is_alphanumeric() && c != '\'').to_lowercase();
    let mut out: Vec<&str> = Vec::with_capacity(toks.len());
    let mut i = 0;
    while i < toks.len() {
        let w = norm(toks[i]);
        let mut j = i + 1;
        while j < toks.len() && !w.is_empty() && norm(toks[j]) == w && !w.chars().all(|c| c.is_ascii_digit()) {
            j += 1;
        }
        if j - i >= 3 {
            out.push(toks[j - 1]);
        } else {
            out.extend_from_slice(&toks[i..j]);
        }
        i = j;
    }
    out.join(" ")
}

/// ¿El texto es solo una copia del prompt de contexto? (alucinación típica con `initial_prompt`)
pub fn echoes_prompt(text: &str, prompt: &str) -> bool {
    if prompt.is_empty() || text.len() < 12 {
        return false;
    }
    let n = |s: &str| s.to_lowercase().chars().filter(|c| c.is_alphanumeric() || c.is_whitespace()).collect::<String>();
    let (t, p) = (n(text), n(prompt));
    p.contains(t.trim())
}

/// `initial_prompt` para el modelo preciso: términos de la llamada y las últimas frases del mismo idioma.
/// Whisper acepta ~224 tokens; se deja en ~600 caracteres para no frenar ni sesgar demasiado.
/// ¿Texto inventado por el modelo? (letras de otro alfabeto, o más palabras de las que caben en el audio).
/// La conversación siempre es español ⇄ inglés: cirílico, chino, etc. solo salen de una alucinación.
pub fn garbage(t: &str, secs: f32) -> bool {
    let foreign = t.chars().any(|c| c.is_alphabetic() && (c as u32) > 0x24F);
    let words = t.split_whitespace().count() as f32;
    foreign || (secs >= 1.0 && words > secs * 5.5 + 2.0)
}

pub fn build_prompt(lang: &str, terms: &[String], recent: &[(String, String)]) -> String {
    let mut p = String::new();
    let mut tl: Vec<&str> = Vec::new();
    let mut len = 0;
    // los términos en español llegan con "es:" delante: a una frase en español se le dan solo esos (una lista en
    // inglés confundía al modelo: "¿Y le va a dar medicamento para la fiebre?" salía "indicamiento para la sierre")
    let terms: Vec<&str> = terms.iter().filter_map(|t| match (lang, t.strip_prefix("es:")) {
        ("es", Some(x)) => Some(x),
        ("es", None) => None,
        (_, Some(_)) => None,
        (_, None) => Some(t.as_str()),
    }).collect();
    for t in terms {
        if len + t.len() > 260 {
            break;
        }
        len += t.len() + 2;
        tl.push(t);
    }
    if !tl.is_empty() {
        p.push_str(&tl.join(", "));
        p.push_str(". ");
    }
    let mut prev: Vec<&str> = recent.iter().rev().filter(|(l, _)| l == lang).map(|(_, t)| t.as_str()).take(2).collect();
    prev.reverse();
    let mut tail = prev.join(" ");
    if tail.len() > 320 {
        let cut = tail.len() - 320;
        let cut = (cut..tail.len()).find(|&i| tail.is_char_boundary(i)).unwrap_or(0);
        tail = tail[cut..].to_string();
    }
    p.push_str(&tail);
    p.trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn detecta_basura() {
        assert!(garbage("Mi número de su Намos Socialesка, No Box", 2.2));
        assert!(garbage("a b c d e f g h i j k l m n o p q", 2.2));
        assert!(!garbage("Mi número de Seguro Social es 512.", 2.2));
        assert!(!garbage("¿Cuál es su número de póliza? Ñandú, acción.", 3.0));
    }
    #[test]
    fn limpia() {
        assert_eq!(clean(" [Music] Hello there. "), "Hello there.");
        assert_eq!(clean("Gracias por ver el video"), "");
        assert_eq!(clean("Phone ringing."), "");
        assert!(maybe_spanish_number("Three, four, ocho. Orch of bandier, chalk.", false));
        assert!(maybe_spanish_number("Quarantine, Tayouma, Water.", true));
        assert!(!maybe_spanish_number("Quarantine, Tayouma, Water.", false));
        assert!(!maybe_spanish_number("Okay, thank you.", true));
        assert!(!maybe_spanish_number("My kids said uno, dos, tres.", false));
        assert!(!maybe_spanish_number("28,", true));
        assert!(has_number("cuarenta y uno") && has_number("28") && !has_number("quarantine"));
        assert_eq!(clean("My phone is ringing, one second."), "My phone is ringing, one second.");
        assert_eq!(clean("the 6th, 7th, 8th"), "the 6 7 8");
        assert_eq!(clean("no no no no"), "no");
        assert_eq!(clean("4 4 4 4"), "4 4 4 4");
        // teléfono con un grupo en bucle (0.3.29): una sola vez, sin perder lo que sigue; 2 o 3 veces no se toca
        assert_eq!(clean("555 214. 214. 214. 214. 214. 214. 214. 214. 214. 214. 21 9-9-3-6."), "555 214. 21 9-9-3-6.");
        assert_eq!(clean("214. 214. 214. 9936"), "214. 214. 214. 9936");
        assert_eq!(clean("Hello, my name is John Smith. My name is John Smith. My name is John"), "Hello, my name is John Smith.");
    }
    #[test]
    fn prompt() {
        let p = build_prompt("en", &["claim".into(), "adjuster".into()], &[("en".into(), "I had an accident.".into()), ("es".into(), "Hola".into())]);
        assert_eq!(p, "claim, adjuster. I had an accident.");
        assert!(echoes_prompt("claim, adjuster.", &p));
    }
}
