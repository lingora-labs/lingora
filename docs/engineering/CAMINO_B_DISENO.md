# CAMINO B — diseño y decisión (DAE, 13 dic 2026 18:55)

Base innegociable del CEO: superar a Praktika con economía viable de práctica ilimitada. Dos ejes: experiencia (P50 ≤3 s, P95 ≤5 s desde fin real de voz, cara viva) y coste/minuto.

## 1. Qué es B
Gemini solo escucha y transcribe. Willy (Sol) es el único autor y emite su respuesta en flujo; cada frase va a un altavoz literal (`gpt-realtime-2.1-mini`, medido: lectura literal 0 diferencias, primer audio 683 ms, n=1, R1 de 31 oct) y la cara sigue ese audio. Sin herramienta síncrona `consultar_sol` (L3 queda retirado).

## 2. Presupuesto de tiempo medido (desde fin real de voz, Sol real)
| Tramo | A hoy | A con palancas | B con palancas |
|---|---:|---:|---:|
| Cierre de turno | 0,92 | 0,35 (lanzamiento anticipado, cancelable) | 0,35 |
| Cierre → Sol empieza (transcripción incluida) | 0,81 | ≈0 (transcripción parcial ya lista) | ≈0 |
| Sol hasta lo que desbloquea el audio | 1,93 (respuesta completa; 2,66 en frío) | 1,93 | 1,55 (primera frase, caché) |
| Sol→primer audio de voz | 0,43 (Gemini, mediana medida) | 0,43 | 0,68 (altavoz mini) |
| Primer audio → vídeo | 0,80 | 0,80 | 0,80 |
| **Total** | **≈4,9** | **≈3,5** | **≈3,4** |

Fuentes: batería 49121699619 (cierre→Sol 0,79–0,89; resultado→audio 0,43), run 48981201487 (Sol 1,55–2,04 primera frase, 1,93–2,66 completa), R1 31 oct (altavoz), CEO sesión GPU (cara 0,80). Las palancas son estimaciones, no mediciones.

## 3. Conclusión (corrige mi estimación anterior de B ≈3–3,7 s)
- **B no gana por sí solo.** Las dos palancas grandes (lanzar a Willy antes de que cierre el turno y usar la transcripción parcial para que Sol arranque sin esperar) valen igual en A. Con ellas, A ≈3,5 s y B ≈3,4 s: diferencia dentro del error.
- **Economía: B empeora.** Gemini como voz es gratis (proyecto gratuito); B añade un altavoz de pago por cada frase (tarifa de audio de salida de `gpt-realtime-2.1-mini` NO verificada) sobre los ≈$0,10/min de Willy ya estimados. Contra el objetivo ≤$0,02/min, B aleja la ecuación.
- **Ninguna de las dos llega a P50 ≤3 s sin más palancas.** Falta ≈0,5 s. Candidatos medibles a $0 antes de gastar: transcripción parcial para despacho anticipado; reducir el bloque de 12 fotogramas (480 ms) a 6 en la cara (GPU, una sesión); caché de prompt (3.930/5.057 ya).

## 4. Decisión
1. **No se construye B ahora.** Se registra en el ledger como "no ganancia demostrada, coste peor".
2. **Se construye en A la palanca de lanzamiento anticipado + transcripción parcial** (dueño DAE, `app/**`), validada en Q1 con latencia oficial (T1).
3. **B1 (<$1, autorizado) se reserva** solo para medir el altavoz y el coste real si, tras (2), la latencia en A no llega a ≤3,5 s.
4. GPU: una sola sesión cuando A con palancas pase Q2 y la cara escuchando esté verificada.

## 5. Riesgos
- Despacho anticipado: cada generación cancelada factura entrada (≈$0,0256 reserva). Tope: una generación especulativa por turno, no por parcial.
- Voz sintética en pruebas: la transcripción parcial real de Gemini con voz humana no está medida.
- Todas las cifras de la columna "con palancas" son proyecciones.

## 6. CORRECCIÓN 13 dic 19:05 (auditoría AE `8ae5945`, 128 turnos, 4 baterías)
- **Gemini no entrega ninguna transcripción antes del cierre del turno** (0/128; primera a 1.060 ms del fin acústico, mediana 1.105 ms, un solo evento por turno). La hipótesis "texto disponible a 350 ms" de la sección 2 queda **REFUTADA con la configuración actual**; la columna "con palancas" (≈3,5 s) NO es alcanzable así.
- Cadena medida (desde fin acústico, voz sintética): cierre 0,92 → transcripción 1,10 → Willy empieza ≈1,7 (605 ms después de la transcripción) → primer audio ≈3,25 con Sol simulado de 0,8 s.
- Suelo realista de A hoy con Sol real y cara: ≈4,9 s; quitando la espera de 250 ms de `verifiedWords` (si Gemini no marca `finished`), ≈4,6 s.
- Palanca real pendiente: **transcripción temprana** (otro oído) o eliminar espera residual. El despacho anticipado no se construye hasta demostrar transcripciones parciales tempranas.
