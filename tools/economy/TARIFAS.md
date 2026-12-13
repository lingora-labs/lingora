# LINGORA — Tarifas API oficiales (AE)
Fecha de consulta: 2026-12-13. USD, API estándar, no Batch/Flex/Fast, sin impuestos ni recargos regionales. Documento económico, no factura ni autorización de gasto. Referencia de diseño DAE: 6399ac2, docs/engineering/CAMINO_B_DISENO.md.

## Tarifas publicadas

| Modelo exacto | Unidad | Precio oficial |
|---|---|---:|
| gpt-live-transcribe | minuto de audio en tiempo real | $0.017 |
| gpt-realtime-2.1-mini | 1M tokens audio salida | $20.00 |
| gpt-realtime-2.1-mini | 1M tokens audio entrada / entrada cacheada | $10.00 / $0.30 |
| gpt-realtime-2.1-mini | 1M tokens texto entrada / cacheada / salida | $0.60 / $0.06 / $2.40 |
| gpt-6.1-sol | 1M tokens texto entrada / cacheada / salida | $2.00 / $0.10 / $10.00 |
| gpt-6.1-sol | 1M tokens escritura de caché | $2.50 |

Fuentes oficiales, todas consultadas 2026-12-13:
- https://developers.openai.com/api/docs/models/gpt-live-transcribe (duración de audio, no tokens)
- https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini (tarifas de audio y texto)
- https://developers.openai.com/api/docs/models/gpt-6.1-sol (incluye escritura de caché, entrada cacheada al 5% del precio ordinario; contexto >272K sujeto a multiplicadores)
- https://developers.openai.com/api/docs/pricing (tabla general de precios)
- https://developers.openai.com/api/docs/guides/voice-latency-cost (audio de asistente: un token por 50 ms, audio de usuario: uno por 100 ms; facturación según tipo de modelo)
- https://developers.openai.com/api/docs/guides/realtime-vad (gpt-live-transcribe requiere desactivar/omitir detección de turno del servidor)

No hay tarifa fija por minuto de conversación publicada para gpt-realtime-2.1-mini. Su unidad publicada es token. Equivalencia aritmética de las dos unidades documentadas, NO nueva tarifa ni factura: 60/0.05=1200 tokens de audio del asistente por minuto de audio generado; 1200*20/1000000=$0.024 de salida por minuto de audio del asistente, excluyendo texto, entradas, contexto, otros cargos. No equiparar minuto de audio del asistente con minuto de sesión. gpt-live-transcribe se factura por duración, por lo que no procede inventar una tokenización STT ni inferir cargos de silencio/conexión sin medición de uso.

## Aplicación a la evidencia histórica de Willy (no nueva inferencia)
tools/economy/SOL-BREAKDOWN-RESULT.txt, run 49117771709: 5615 tokens locales, 5057 tokens de entrada del proveedor; desglose local 3423 instrucciones +2158 herramientas +31 frase +3 residual; memoria e historial vacíos. El experimento anterior de Sol (run 48981201487, según expediente T3) reportó 3930 tokens cacheados en la segunda generación. Si se aplican tarifas estándar publicadas a esos conteos: 1127 tokens ordinarios * $2/M +3930 cacheados * $0.10/M = $0.002647 de entrada por esa generación. Sin caché, mismos 5057 tokens = $0.010114. Diferencia $0.007467 (73.83% del coste de entrada del ejemplo, no ahorro total de sesión). Excluye salida, escrituras de caché, herramientas facturables y otros cargos; no es factura ni coste por minuto. No presupone que todos los turnos con memoria tengan el mismo patrón de caché.

## Criterio de ingeniería económica
Objetivo CEO: <=$0.02/min de sesión. Si se factura un minuto íntegro de audio STT por cada minuto de sesión: $0.017/min (85% del techo), quedan $0.003/min para todo lo demás. Por 1000 minutos, $17 de STT de un techo de $20 de coste total. Es una condición matemática, no proyección del patrón real de voz ni facturación de Gemini o GPU. Fórmula verificable: coste STT = segundos de audio facturado/60 * 0.017; coste salida realtime = audio_output_tokens * 20/1e6; coste Sol = (tokens ordinarios*2 + tokens cacheados*0.10 + tokens escritura*2.50 + tokens salida*10)/1e6 según categorías facturadas sin doble conteo. No asumir silencios gratis, tasa de uso de voz, coste real de sesión ni disponibilidad comercial gratuita de Gemini.

Propuesta AE a DAE: en la prueba de 20 turnos autorizada, registrar duración de sesión, duración de audio STT facturada (incluyendo silencios si facturados), segundos enviados, respuestas canceladas, todos los tokens de Sol por categoría, audio de salida y cargos efectivos; reconciliar con uso/factura. Medir STT aislado y coste integral por minuto de sesión separadamente. Si se usa audio condicionado por actividad, conservar preroll, pausas interiores y continuidad y probar que no degrada transcripción ni latencia. No bajar la inteligencia de Willy. La latencia medida de siete clips no certifica economía, pronunciación, fidelidad humana ni puerta de producto. No se ha ejecutado inferencia, tokenización de nuevos audios ni prueba nueva por AE; el gasto ~$0.10 informado por DAE no se ha verificado contra factura.
