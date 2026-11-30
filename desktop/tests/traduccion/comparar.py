"""Compara traductores con el set frases_mt.json.

Uso: python comparar.py nombre=salida.json[:clave] ...
Cada salida es un JSON {id: traducción} (o un objeto con esa forma dentro de la clave indicada).
Mide: chrF contra la referencia, palabras que deben / no deben aparecer, datos (números) conservados.
"""
import json
import sys
import unicodedata
from pathlib import Path

import sacrebleu

AQUI = Path(__file__).parent
CASOS = json.loads((AQUI / "frases_mt.json").read_text(encoding="utf-8"))["casos"]


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower()


def tiene(texto, alts):
    return any(norm(a) in norm(texto) for a in alts.split("|"))


def evaluar(salida):
    filas = []
    for c in CASOS:
        t = salida.get(c["id"], "") or ""
        fallas = []
        for d in c.get("debe", []):
            if not tiene(t, d):
                fallas.append(f'falta "{d}"')
        for d in c.get("no_debe", []):
            if tiene(t, d):
                fallas.append(f'no debe "{d}"')
        datos_mal = [d for d in c.get("datos", []) if not tiene(" ".join(t.split()), d)]
        chrf = sacrebleu.sentence_chrf(t, [c["ref"]]).score
        filas.append({"id": c["id"], "lang": c["lang"], "t": t, "fallas": fallas, "datos": datos_mal, "chrf": chrf})
    return filas


def resumen(nombre, filas):
    def parte(lang):
        f = [x for x in filas if lang is None or x["lang"] == lang]
        hyp = [x["t"] for x in f]
        refs = [[c["ref"] for c in CASOS if lang is None or c["lang"] == lang]]
        return {
            "chrF": round(sacrebleu.corpus_chrf(hyp, refs).score, 1),
            "terminos_ok": sum(1 for x in f if not x["fallas"]),
            "datos_ok": sum(1 for x in f if not x["datos"]),
            "n": len(f),
        }
    return {"nombre": nombre, "todo": parte(None), "en>es": parte("en"), "es>en": parte("es")}


def main():
    tabla = []
    detalle = {}
    for arg in sys.argv[1:]:
        nombre, ruta = arg.split("=", 1)
        clave = None
        if ":" in ruta:
            ruta, clave = ruta.split(":", 1)
        datos = json.loads(Path(ruta).read_text(encoding="utf-8"))
        if clave:
            datos = datos[clave]
        filas = evaluar(datos)
        detalle[nombre] = filas
        tabla.append(resumen(nombre, filas))
    print(f'{"traductor":24} {"chrF":>6} {"EN>ES":>6} {"ES>EN":>6} {"términos":>9} {"datos":>7}')
    for r in tabla:
        t = r["todo"]
        print(f'{r["nombre"]:24} {t["chrF"]:6} {r["en>es"]["chrF"]:6} {r["es>en"]["chrF"]:6} {t["terminos_ok"]:>4}/{t["n"]:<4} {t["datos_ok"]:>3}/{t["n"]}')
    if "--detalle" in sys.argv or len(tabla) <= 3:
        pass
    (AQUI / "ultimo_comparacion.json").write_text(json.dumps({"tabla": tabla, "detalle": detalle}, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
