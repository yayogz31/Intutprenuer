"""Traduce frases_mt.json con modelos opus-mt convertidos a CTranslate2 (solo para comparar).

Uso: python ct2_mt.py <carpeta en-es> <carpeta es-en> <salida.json> [int8|float32]
Mide también el tiempo por frase (1 hilo, como en la app).
"""
import json
import sys
import time
from pathlib import Path

import ctranslate2
import sentencepiece as spm

AQUI = Path(__file__).parent
casos = json.loads((AQUI / "frases_mt.json").read_text(encoding="utf-8"))["casos"]
d_enes, d_esen, salida = sys.argv[1], sys.argv[2], sys.argv[3]
tipo = sys.argv[4] if len(sys.argv) > 4 else "int8"


def cargar(d):
    tr = ctranslate2.Translator(d, device="cpu", compute_type=tipo, intra_threads=1, inter_threads=1)
    return tr, spm.SentencePieceProcessor(str(Path(d) / "source.spm")), spm.SentencePieceProcessor(str(Path(d) / "target.spm"))


m = {"en": cargar(d_enes), "es": cargar(d_esen) if d_esen != "-" else None}
res, ms = {}, {}
for c in casos:
    par = m[c["lang"]]
    if not par:
        continue
    tr, s, t = par
    t0 = time.time()
    toks = s.encode(c["src"], out_type=str) + ["</s>"]
    r = tr.translate_batch([toks], beam_size=4, max_decoding_length=200)
    out = t.decode([x for x in r[0].hypotheses[0] if x not in ("</s>", "<pad>")])
    ms[c["id"]] = round((time.time() - t0) * 1000)
    res[c["id"]] = out
Path(salida).write_text(json.dumps({"out": res, "ms": ms}, ensure_ascii=False, indent=1), encoding="utf-8")
print("ms promedio:", round(sum(ms.values()) / max(1, len(ms))))
