"""Traduce frases_mt.json con un modelo de lenguaje pequeño (GGUF, llama.cpp, CPU). Solo para comparar.

Uso: python llm_mt.py <modelo.gguf> <salida.json> [hilos]
"""
import json
import resource
import sys
import time
from pathlib import Path

from llama_cpp import Llama

AQUI = Path(__file__).parent
casos = json.loads((AQUI / "frases_mt.json").read_text(encoding="utf-8"))["casos"]
modelo, salida = sys.argv[1], sys.argv[2]
hilos = int(sys.argv[3]) if len(sys.argv) > 3 else 4
llm = Llama(model_path=modelo, n_ctx=1024, n_threads=hilos, verbose=False)
NOMBRE = {"en": "English", "es": "Spanish"}
salamandra = "salamandra" in modelo.lower()
qwen3 = "qwen3" in modelo.lower()

res, ms = {}, {}
for c in casos:
    a, b = NOMBRE[c["lang"]], NOMBRE["es" if c["lang"] == "en" else "en"]
    if salamandra:
        msgs = [{"role": "user", "content": f"Translate the following text from {a} into {b}.\n{a}: {c['src']} \n{b}:"}]
    else:
        msgs = [
            {"role": "system", "content": f"You are a professional phone interpreter. Translate the caller's {a} into natural, faithful {b} (meaning for meaning). Keep every number, date, amount and name exactly. Output only the translation."},
            {"role": "user", "content": c["src"] + (" /no_think" if qwen3 else "")},
        ]
    t0 = time.time()
    r = llm.create_chat_completion(messages=msgs, temperature=0.0, max_tokens=120)
    out = r["choices"][0]["message"]["content"].strip()
    if "</think>" in out:
        out = out.split("</think>")[-1].strip()
    out = out.split("\n")[0].strip().strip('"')
    ms[c["id"]] = round((time.time() - t0) * 1000)
    res[c["id"]] = out
    print(".", end="", flush=True)
rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024
Path(salida).write_text(json.dumps({"out": res, "ms": ms, "rss_mb": rss}, ensure_ascii=False, indent=1), encoding="utf-8")
print("\nms promedio:", round(sum(ms.values()) / len(ms)), "RAM máx MB:", rss)
