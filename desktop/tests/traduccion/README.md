# Comparación de traductores locales

Set: `frases_mt.json` (103 frases de llamadas: seguros, médico, banco, legal, inmigración, gobierno y números,
en inglés y en español, con traducción de referencia, palabras que deben/no deben aparecer y datos que no se
pueden perder). Sin datos personales reales.

| Script | Qué hace |
|---|---|
| `app_mt.cjs <salida.json>` | Traduce el set con la **interfaz real** de la app (tema de la llamada, vocabulario, protección de números) y con el traductor solo (`raw`). Necesita `target/release/inturp-bridge` y los modelos en `INTURP_HOME`. |
| `ct2_mt.py <en-es> <es-en> <salida.json>` | Modelos opus-mt en CTranslate2 (Python), para probar modelos nuevos. |
| `llm_mt.py <modelo.gguf> <salida.json>` | Modelos de lenguaje pequeños (llama.cpp). |
| `comparar.py nombre=salida.json[:clave] …` | Tabla: chrF contra la referencia, términos correctos y datos intactos. |

`resultados/` guarda la salida de cada traductor probado en la sesión 2 (Bergamot, opus-mt, Qwen 2.5 1.5B,
Gemma 3 1B, SalamandraTA 2B) para comparar versiones futuras:

```bash
python comparar.py bergamot=resultados/bergamot.json:app opus=resultados/opus_tcbig_int8+opus_base_int8.json:out
```
