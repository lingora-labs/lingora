# AE — Fracción de audio del alumno (VAD + pre-roll 300 ms)
Fecha 2026-12-13. Análisis offline de artefactos originales. Cero llamadas, cero baterías nuevas, cero GPU. No se modifica app/** ni la rama del laboratorio.

## Fuentes y alcance
ZIPs verificados SHA256:
- run 49115775555, artefacto 16678926317: f97af6bebea9dbf94f6d82c6ae014659263b65cc12b55e09f86fa0849a6e8f86
- run 49121699619, artefacto 16680583951: cded5c56cf314a9f5fe3ae4afc53bdb18727527e0fe33f0829ab44ce9a069206
- run 49128752930, artefacto 16683044957: ab3919c14a8de92362287cb6038fcd11d35df5ccd5ab8cd3d49134fc83d99add
- run 49138043709, artefacto 16687920749: ba5bc270541496e4dac1f565dae16bc9a6157c34dfc98f9cf138141a7e0aa5ca

277 logs de escenarios; 274 tienen intervalo de sesión observable y 472 turnos originales con timestamps. Tres intentos pausa_media_frase sin setup_complete ni ended (49121699619 p3, 49128752930 p2, 49138043709 p2): excluidos, no imputados como cero. Pasadas truncadas y escenarios ausentes no se reconstruyen. Voz sintética, Sol simulado. No son sesiones humanas representativas.

## Método
D = último ui_phase ended - primer setup_complete (ms). Incluye espera, recuperación, habla de Sarah y colas artificiales dentro de la sesión, excluye preparación y emisión inicial de token.
A = unión de ventanas [activityStartMs - 300, physicalEndMs], recortadas a D. Aproxima voz y pausas internas con preroll, pero el final acústico solo se conoce retrospectivamente.
B = unión de ventanas [activityStartMs - 300, activityEndMs], recortadas a D. Estima un gate causal conservador que mantiene el envío abierto hasta el cierre VAD (incluye silencio de confirmación de ~0.9/1.1 s). **B es la referencia económica**, no A. No es medición de bytes STT enviados ni facturados.
Excluir replayOf (74 turnos de reenvío), syntheticTool y physicalOnly; mantener original replayAttempted y turnos fallidos. No contar audio recuperado artificialmente como nueva voz humana. No duplicar ventanas solapadas. Si el nuevo STT reenvía audio por recuperación, ese coste será adicional.
Fracción ponderada = sum(A o B)/sum(D), no promedio simple de porcentajes de escenarios. Normal: delegacion, pausa_media_frase, interrupcion_habla y fidelity_*. Cohorte limpia: normal PASS, todos los turnos played sin replay/recovery. Comparación compacta: desde el primer inicio VAD menos 300 ms hasta el último finishedMs de los turnos limpios, sin recortar pausas entre turnos; solo sensibilidad, no simulación de usuario real.

## Resultados agregados
Todos los tiempos en ms. A y B son ventanas estimadas, no tiempo de fonación puro.

| Run/cohorte | n | D | A | B | A/D | B/D |
|---|---:|---:|---:|---:|---:|---:|
| 49115775555 todo | 80 | 2224619 | 518659 | 670627 | 23.31% | 30.15% |
| 49115775555 normal | 42 | 600977 | 147475 | 200712 | 24.54% | 33.40% |
| 49121699619 todo | 83 | 2120107 | 526501 | 679589 | 24.83% | 32.05% |
| 49121699619 normal | 44 | 561234 | 152349 | 207822 | 27.15% | 37.03% |
| 49128752930 todo | 56 | 1549689 | 375651 | 471041 | 24.24% | 30.40% |
| 49128752930 normal | 30 | 416763 | 103607 | 134788 | 24.86% | 32.34% |
| 49138043709 todo | 55 | 1393640 | 349564 | 434882 | 25.08% | 31.20% |
| 49138043709 normal | 29 | 366786 | 100486 | 130760 | 27.40% | 35.65% |
| TOTAL | 274 | 7288055 | 1770375 | 2256139 | 24.29% | 30.96% |
| NORMAL | 145 | 1945760 | 503917 | 674082 | 25.90% | 34.64% |
| Normal limpio | 86 | 1066668 | 272669 | 370752 | 25.56% | 34.76% |
| Normal últimas dos baterías (900 ms) | 59 | 783549 | 204093 | 265548 | 26.05% | 33.89% |

Cohorte limpia compacta: B=370752 ms / D=891897 ms = 41.57%. Mediana por sesión B/D: todos 33.09%, normal 36.08%, normal limpio 33.78%; no confundir con ponderación por duración. Rango total 7.99–52.19%. Cohorte normal ponderada: 34.64%; la hipótesis de 30–40% es compatible con estos fixtures, no demostrada para producción.

## Economía condicional
Tarifa publicada previamente en TARIFAS.md: $0.017/min de audio STT (consulta 2026-12-13). Suponiendo facturación proporcional exacta a audio B realmente enviado y sin otros cargos:
- todas las pruebas: $0.005262/min de sesión (sesgo de estrés);
- normal: $0.005889/min, $5.89/1000 min, deja $14.11/1000 min del techo de $20;
- normal limpio compacto: $0.007067/min, $7.07/1000 min; deja $12.93.
- últimas dos baterías, normal: $0.005761/min. 
No se ha verificado facturación de silencios, mínimo por sesión, cargo por conexión ni reenvío, ni consumo de Willy, Gemini o GPU. No afirmar viabilidad comercial por estas cifras.

## Criterio AE
Mantener el STT conectado si procede, pero gate de audio con buffer circular de 300ms, apertura por VAD, continuidad PCM mientras el turno está abierto (incluye silencios internos), cierre solo por fin de actividad, sin eliminar trozos de silencio dentro de palabra/frase. El buffer debe emitirse exactamente una vez; correlacionar por turn_id y medir bytes reales. Validar barge-in durante la voz de Sarah, eco, pausas de 700 ms y reanudación/negación. La alternativa de recortar retrospectivamente en physicalEnd requiere buffering adicional y no equivale a gate en tiempo real. No esperar a que el proveedor confirme texto si eso impide medir latencia, pero tampoco tratar un delta acumulado como final sin validación. Medir en voz humana y con factura: audio enviado, audio cobrado, tiempo real de sesión, caché y salida Sol, cancelaciones y reenvíos. No tocar inteligencia ni pronunciación de Willy.

## Anexo: cada sesión (274)
| Run | Pasada | Escenario | D ms | A ms | B ms | A/D | B/D |
|---|---:|---|---:|---:|---:|---:|---:|
| 49115775555 | 1 | cancelacion_antes_de_despacho | 25421 | 9220 | 11438 | 36.27% | 44.99% |
| 49115775555 | 1 | cancelacion_sol_en_curso | 39739 | 9411 | 11629 | 23.68% | 29.26% |
| 49115775555 | 1 | delegacion | 31198 | 10095 | 12312 | 32.36% | 39.46% |
| 49115775555 | 1 | fidelity_14 | 18570 | 1166 | 2275 | 6.28% | 12.25% |
| 49115775555 | 1 | fidelity_15 | 10260 | 3371 | 4482 | 32.86% | 43.68% |
| 49115775555 | 1 | fidelity_16 | 9958 | 2881 | 3991 | 28.93% | 40.08% |
| 49115775555 | 1 | fidelity_17 | 9521 | 2305 | 3414 | 24.21% | 35.86% |
| 49115775555 | 1 | fidelity_18 | 9654 | 2519 | 3628 | 26.09% | 37.58% |
| 49115775555 | 1 | fidelity_19 | 19782 | 2198 | 3308 | 11.11% | 16.72% |
| 49115775555 | 1 | fidelity_20 | 8854 | 1837 | 2945 | 20.75% | 33.26% |
| 49115775555 | 1 | fidelity_21 | 9600 | 2542 | 3650 | 26.48% | 38.02% |
| 49115775555 | 1 | fidelity_22 | 8269 | 1380 | 2490 | 16.69% | 30.11% |
| 49115775555 | 1 | fidelity_23 | 10853 | 3265 | 4373 | 30.08% | 40.29% |
| 49115775555 | 1 | fidelity_24 | 9100 | 1976 | 3085 | 21.71% | 33.90% |
| 49115775555 | 1 | fidelity_25 | 9949 | 2647 | 3757 | 26.61% | 37.76% |
| 49115775555 | 1 | interrupcion_habla | 26365 | 10561 | 12781 | 40.06% | 48.48% |
| 49115775555 | 1 | limpieza_bloqueada | 52233 | 13913 | 17240 | 26.64% | 33.01% |
| 49115775555 | 1 | native_topic_switch | 24357 | 7426 | 9645 | 30.49% | 39.60% |
| 49115775555 | 1 | orphan_replay_injected | 28254 | 5654 | 6764 | 20.01% | 23.94% |
| 49115775555 | 1 | pausa_media_frase | 15138 | 3047 | 4156 | 20.13% | 27.45% |
| 49115775555 | 1 | pronunciation_focus | 45679 | 15515 | 18841 | 33.97% | 41.25% |
| 49115775555 | 1 | pronunciation_reference | 34943 | 9476 | 11694 | 27.12% | 33.47% |
| 49115775555 | 1 | provider_activity_loss_injected | 27709 | 5718 | 6828 | 20.64% | 24.64% |
| 49115775555 | 1 | recuperacion_1011 | 40073 | 10094 | 12311 | 25.19% | 30.72% |
| 49115775555 | 1 | recuperacion_cierre_en_turno | 39365 | 9412 | 11631 | 23.91% | 29.55% |
| 49115775555 | 1 | sol_colgado_15s | 38510 | 8768 | 10989 | 22.77% | 28.54% |
| 49115775555 | 1 | sol_lento_7s | 48054 | 8770 | 10989 | 18.25% | 22.87% |
| 49115775555 | 1 | turno_huerfano | 21286 | 685 | 1794 | 3.22% | 8.43% |
| 49115775555 | 2 | cancelacion_antes_de_despacho | 36491 | 9220 | 11440 | 25.27% | 31.35% |
| 49115775555 | 2 | cancelacion_sol_en_curso | 39369 | 9410 | 11630 | 23.90% | 29.54% |
| 49115775555 | 2 | delegacion | 33079 | 10094 | 12312 | 30.51% | 37.22% |
| 49115775555 | 2 | fidelity_14 | 8235 | 1165 | 2274 | 14.15% | 27.61% |
| 49115775555 | 2 | fidelity_15 | 10221 | 3372 | 4481 | 32.99% | 43.84% |
| 49115775555 | 2 | fidelity_16 | 10023 | 2876 | 3985 | 28.69% | 39.76% |
| 49115775555 | 2 | fidelity_17 | 20441 | 2305 | 3414 | 11.28% | 16.70% |
| 49115775555 | 2 | fidelity_18 | 9859 | 2519 | 3629 | 25.55% | 36.81% |
| 49115775555 | 2 | fidelity_19 | 9202 | 2199 | 3308 | 23.90% | 35.95% |
| 49115775555 | 2 | fidelity_20 | 8532 | 1836 | 2947 | 21.52% | 34.54% |
| 49115775555 | 2 | fidelity_21 | 9678 | 2557 | 3666 | 26.42% | 37.88% |
| 49115775555 | 2 | fidelity_22 | 18893 | 1375 | 2483 | 7.28% | 13.14% |
| 49115775555 | 2 | fidelity_23 | 10159 | 3265 | 4374 | 32.14% | 43.06% |
| 49115775555 | 2 | fidelity_24 | 9098 | 1971 | 3081 | 21.66% | 33.86% |
| 49115775555 | 2 | fidelity_25 | 9804 | 2648 | 3757 | 27.01% | 38.32% |
| 49115775555 | 2 | interrupcion_habla | 26460 | 10563 | 12780 | 39.92% | 48.30% |
| 49115775555 | 2 | limpieza_bloqueada | 49848 | 13913 | 17240 | 27.91% | 34.59% |
| 49115775555 | 2 | native_topic_switch | 35914 | 7427 | 9645 | 20.68% | 26.86% |
| 49115775555 | 2 | orphan_replay_injected | 29234 | 5654 | 6764 | 19.34% | 23.14% |
| 49115775555 | 2 | pausa_media_frase | 14919 | 3044 | 4154 | 20.40% | 27.84% |
| 49115775555 | 2 | pronunciation_focus | 44948 | 15512 | 18840 | 34.51% | 41.92% |
| 49115775555 | 2 | pronunciation_reference | 51338 | 13338 | 16664 | 25.98% | 32.46% |
| 49115775555 | 2 | provider_activity_loss_injected | 25792 | 5719 | 6828 | 22.17% | 26.47% |
| 49115775555 | 2 | recuperacion_1011 | 40450 | 10093 | 12313 | 24.95% | 30.44% |
| 49115775555 | 2 | recuperacion_cierre_en_turno | 39899 | 9411 | 11629 | 23.59% | 29.15% |
| 49115775555 | 2 | sol_colgado_15s | 54861 | 8771 | 10991 | 15.99% | 20.03% |
| 49115775555 | 2 | sol_lento_7s | 36166 | 8769 | 10987 | 24.25% | 30.38% |
| 49115775555 | 2 | turno_huerfano | 73727 | 11270 | 17931 | 15.29% | 24.32% |
| 49115775555 | 3 | cancelacion_antes_de_despacho | 36960 | 9240 | 11457 | 25.00% | 31.00% |
| 49115775555 | 3 | cancelacion_sol_en_curso | 47936 | 9410 | 11627 | 19.63% | 24.26% |
| 49115775555 | 3 | delegacion | 30840 | 10092 | 12310 | 32.72% | 39.92% |
| 49115775555 | 3 | fidelity_14 | 7937 | 1163 | 2272 | 14.65% | 28.63% |
| 49115775555 | 3 | fidelity_15 | 10149 | 3372 | 4481 | 33.22% | 44.15% |
| 49115775555 | 3 | fidelity_16 | 9861 | 2870 | 3980 | 29.10% | 40.36% |
| 49115775555 | 3 | fidelity_17 | 19619 | 2306 | 3414 | 11.75% | 17.40% |
| 49115775555 | 3 | fidelity_18 | 9861 | 2518 | 3628 | 25.53% | 36.79% |
| 49115775555 | 3 | fidelity_19 | 19230 | 2198 | 3307 | 11.43% | 17.20% |
| 49115775555 | 3 | fidelity_20 | 12025 | 1836 | 2944 | 15.27% | 24.48% |
| 49115775555 | 3 | fidelity_22 | 4865 | 1384 | 2493 | 28.45% | 51.24% |
| 49115775555 | 3 | fidelity_21 | 19786 | 2551 | 3659 | 12.89% | 18.49% |
| 49115775555 | 3 | interrupcion_habla | 26083 | 10564 | 12780 | 40.50% | 49.00% |
| 49115775555 | 3 | limpieza_bloqueada | 49799 | 13912 | 17240 | 27.94% | 34.62% |
| 49115775555 | 3 | orphan_replay_injected | 28043 | 5656 | 6764 | 20.17% | 24.12% |
| 49115775555 | 3 | pausa_media_frase | 15047 | 3042 | 4152 | 20.22% | 27.59% |
| 49115775555 | 3 | pronunciation_focus | 42731 | 15512 | 18840 | 36.30% | 44.09% |
| 49115775555 | 3 | pronunciation_reference | 51745 | 13337 | 16665 | 25.77% | 32.21% |
| 49115775555 | 3 | provider_activity_loss_injected | 28063 | 5719 | 6828 | 20.38% | 24.33% |
| 49115775555 | 3 | recuperacion_1011 | 39923 | 10093 | 12311 | 25.28% | 30.84% |
| 49115775555 | 3 | recuperacion_cierre_en_turno | 39282 | 9410 | 11629 | 23.95% | 29.60% |
| 49115775555 | 3 | sol_colgado_15s | 80568 | 8770 | 10987 | 10.89% | 13.64% |
| 49115775555 | 3 | sol_lento_7s | 36066 | 8770 | 10989 | 24.32% | 30.47% |
| 49115775555 | 3 | turno_huerfano | 118866 | 18786 | 29883 | 15.80% | 25.14% |
| 49121699619 | 1 | cancelacion_antes_de_despacho | 25619 | 9217 | 11437 | 35.98% | 44.64% |
| 49121699619 | 1 | cancelacion_sol_en_curso | 28808 | 9409 | 11628 | 32.66% | 40.36% |
| 49121699619 | 1 | delegacion | 30738 | 10093 | 12312 | 32.84% | 40.05% |
| 49121699619 | 1 | fidelity_14 | 8205 | 1170 | 2280 | 14.26% | 27.79% |
| 49121699619 | 1 | fidelity_15 | 10741 | 3372 | 4482 | 31.39% | 41.73% |
| 49121699619 | 1 | fidelity_16 | 9833 | 2866 | 3975 | 29.15% | 40.43% |
| 49121699619 | 1 | fidelity_17 | 9646 | 2306 | 3416 | 23.91% | 35.41% |
| 49121699619 | 1 | fidelity_18 | 10200 | 2518 | 3628 | 24.69% | 35.57% |
| 49121699619 | 1 | fidelity_19 | 8939 | 2199 | 3307 | 24.60% | 37.00% |
| 49121699619 | 1 | fidelity_20 | 8955 | 1836 | 2945 | 20.50% | 32.89% |
| 49121699619 | 1 | fidelity_21 | 9157 | 2556 | 3665 | 27.91% | 40.02% |
| 49121699619 | 1 | fidelity_22 | 8605 | 1385 | 2494 | 16.10% | 28.98% |
| 49121699619 | 1 | fidelity_23 | 9945 | 3264 | 4374 | 32.82% | 43.98% |
| 49121699619 | 1 | fidelity_24 | 9162 | 1973 | 3083 | 21.53% | 33.65% |
| 49121699619 | 1 | fidelity_25 | 9571 | 2646 | 3756 | 27.65% | 39.24% |
| 49121699619 | 1 | interrupcion_habla | 26147 | 10562 | 12783 | 40.39% | 48.89% |
| 49121699619 | 1 | limpieza_bloqueada | 49484 | 13914 | 17239 | 28.12% | 34.84% |
| 49121699619 | 1 | native_topic_switch | 23167 | 7427 | 9648 | 32.06% | 41.65% |
| 49121699619 | 1 | orphan_replay_injected | 28257 | 5655 | 6764 | 20.01% | 23.94% |
| 49121699619 | 1 | pausa_media_frase | 15156 | 3038 | 4147 | 20.04% | 27.36% |
| 49121699619 | 1 | pronunciation_focus | 48496 | 15515 | 18843 | 31.99% | 38.85% |
| 49121699619 | 1 | pronunciation_reference | 50379 | 13337 | 16663 | 26.47% | 33.08% |
| 49121699619 | 1 | provider_activity_loss_injected | 28076 | 5719 | 6828 | 20.37% | 24.32% |
| 49121699619 | 1 | recuperacion_1011 | 39954 | 10094 | 12311 | 25.26% | 30.81% |
| 49121699619 | 1 | recuperacion_cierre_en_turno | 39478 | 9412 | 11629 | 23.84% | 29.46% |
| 49121699619 | 1 | sol_colgado_15s | 38015 | 8769 | 10987 | 23.07% | 28.90% |
| 49121699619 | 1 | sol_lento_7s | 47818 | 8770 | 10989 | 18.34% | 22.98% |
| 49121699619 | 1 | turno_huerfano | 34776 | 3758 | 5976 | 10.81% | 17.18% |
| 49121699619 | 2 | cancelacion_antes_de_despacho | 24617 | 9218 | 11438 | 37.45% | 46.46% |
| 49121699619 | 2 | cancelacion_sol_en_curso | 40016 | 9410 | 11628 | 23.52% | 29.06% |
| 49121699619 | 2 | delegacion | 31209 | 10093 | 12312 | 32.34% | 39.45% |
| 49121699619 | 2 | fidelity_14 | 18753 | 1165 | 2275 | 6.21% | 12.13% |
| 49121699619 | 2 | fidelity_15 | 10849 | 3371 | 4481 | 31.07% | 41.30% |
| 49121699619 | 2 | fidelity_16 | 10167 | 2874 | 3984 | 28.27% | 39.19% |
| 49121699619 | 2 | fidelity_17 | 9348 | 2305 | 3415 | 24.66% | 36.53% |
| 49121699619 | 2 | fidelity_18 | 10384 | 2518 | 3627 | 24.25% | 34.93% |
| 49121699619 | 2 | fidelity_19 | 10361 | 2199 | 3309 | 21.22% | 31.94% |
| 49121699619 | 2 | fidelity_20 | 9334 | 1837 | 2945 | 19.68% | 31.55% |
| 49121699619 | 2 | fidelity_21 | 13221 | 2553 | 3661 | 19.31% | 27.69% |
| 49121699619 | 2 | fidelity_22 | 8295 | 1388 | 2495 | 16.73% | 30.08% |
| 49121699619 | 2 | fidelity_23 | 10416 | 3265 | 4377 | 31.35% | 42.02% |
| 49121699619 | 2 | fidelity_24 | 10916 | 1986 | 3096 | 18.19% | 28.36% |
| 49121699619 | 2 | fidelity_25 | 9618 | 2647 | 3756 | 27.52% | 39.05% |
| 49121699619 | 2 | interrupcion_habla | 24491 | 10564 | 12782 | 43.13% | 52.19% |
| 49121699619 | 2 | limpieza_bloqueada | 50582 | 13914 | 17242 | 27.51% | 34.09% |
| 49121699619 | 2 | native_topic_switch | 25785 | 7426 | 9645 | 28.80% | 37.41% |
| 49121699619 | 2 | orphan_replay_injected | 28272 | 5655 | 6765 | 20.00% | 23.93% |
| 49121699619 | 2 | pausa_media_frase | 15272 | 3045 | 4155 | 19.94% | 27.21% |
| 49121699619 | 2 | pronunciation_focus | 44737 | 15512 | 18842 | 34.67% | 42.12% |
| 49121699619 | 2 | pronunciation_reference | 46215 | 13336 | 16663 | 28.86% | 36.06% |
| 49121699619 | 2 | provider_activity_loss_injected | 29501 | 5719 | 6829 | 19.39% | 23.15% |
| 49121699619 | 2 | recuperacion_1011 | 62640 | 10094 | 12313 | 16.11% | 19.66% |
| 49121699619 | 2 | recuperacion_cierre_en_turno | 39717 | 9411 | 11630 | 23.70% | 29.28% |
| 49121699619 | 2 | sol_colgado_15s | 38133 | 8771 | 10990 | 23.00% | 28.82% |
| 49121699619 | 2 | sol_lento_7s | 35540 | 8770 | 10989 | 24.68% | 30.92% |
| 49121699619 | 2 | turno_huerfano | 34685 | 3758 | 5975 | 10.83% | 17.23% |
| 49121699619 | 3 | cancelacion_antes_de_despacho | 29214 | 9219 | 11437 | 31.56% | 39.15% |
| 49121699619 | 3 | cancelacion_sol_en_curso | 41610 | 9410 | 11628 | 22.61% | 27.95% |
| 49121699619 | 3 | delegacion | 30918 | 10094 | 12312 | 32.65% | 39.82% |
| 49121699619 | 3 | fidelity_14 | 8105 | 1164 | 2273 | 14.36% | 28.04% |
| 49121699619 | 3 | fidelity_15 | 11720 | 3372 | 4482 | 28.77% | 38.24% |
| 49121699619 | 3 | fidelity_16 | 11557 | 2881 | 3991 | 24.93% | 34.53% |
| 49121699619 | 3 | fidelity_17 | 9305 | 2306 | 3416 | 24.78% | 36.71% |
| 49121699619 | 3 | fidelity_18 | 9711 | 2518 | 3628 | 25.93% | 37.36% |
| 49121699619 | 3 | fidelity_19 | 9278 | 2199 | 3309 | 23.70% | 35.67% |
| 49121699619 | 3 | fidelity_20 | 9142 | 1836 | 2946 | 20.08% | 32.22% |
| 49121699619 | 3 | fidelity_21 | 10016 | 2557 | 3666 | 25.53% | 36.60% |
| 49121699619 | 3 | fidelity_22 | 8449 | 1381 | 2489 | 16.35% | 29.46% |
| 49121699619 | 3 | fidelity_23 | 10251 | 3264 | 4374 | 31.84% | 42.67% |
| 49121699619 | 3 | fidelity_24 | 9229 | 1974 | 3083 | 21.39% | 33.41% |
| 49121699619 | 3 | fidelity_25 | 9752 | 2648 | 3756 | 27.15% | 38.52% |
| 49121699619 | 3 | interrupcion_habla | 26167 | 10561 | 12780 | 40.36% | 48.84% |
| 49121699619 | 3 | limpieza_bloqueada | 49709 | 13913 | 17240 | 27.99% | 34.68% |
| 49121699619 | 3 | native_topic_switch | 23942 | 7427 | 9645 | 31.02% | 40.28% |
| 49121699619 | 3 | orphan_replay_injected | 32134 | 5654 | 6765 | 17.60% | 21.05% |
| 49121699619 | 3 | pronunciation_focus | 55755 | 15513 | 18841 | 27.82% | 33.79% |
| 49121699619 | 3 | pronunciation_reference | 37143 | 9475 | 11694 | 25.51% | 31.48% |
| 49121699619 | 3 | provider_activity_loss_injected | 28186 | 5718 | 6828 | 20.29% | 24.22% |
| 49121699619 | 3 | recuperacion_1011 | 41494 | 10094 | 12313 | 24.33% | 29.67% |
| 49121699619 | 3 | recuperacion_cierre_en_turno | 39607 | 9412 | 11631 | 23.76% | 29.37% |
| 49121699619 | 3 | sol_colgado_15s | 37775 | 8771 | 10990 | 23.22% | 29.09% |
| 49121699619 | 3 | sol_lento_7s | 36544 | 8771 | 10989 | 24.00% | 30.07% |
| 49121699619 | 3 | turno_huerfano | 122993 | 18785 | 29875 | 15.27% | 24.29% |
| 49128752930 | 1 | cancelacion_antes_de_despacho | 24462 | 9219 | 11053 | 37.69% | 45.18% |
| 49128752930 | 1 | cancelacion_sol_en_curso | 32122 | 9410 | 11245 | 29.29% | 35.01% |
| 49128752930 | 1 | delegacion | 32437 | 10093 | 11927 | 31.12% | 36.77% |
| 49128752930 | 1 | fidelity_14 | 9519 | 1162 | 2080 | 12.21% | 21.85% |
| 49128752930 | 1 | fidelity_15 | 10284 | 3393 | 4310 | 32.99% | 41.91% |
| 49128752930 | 1 | fidelity_16 | 9913 | 2860 | 3778 | 28.85% | 38.11% |
| 49128752930 | 1 | fidelity_17 | 9025 | 2305 | 3223 | 25.54% | 35.71% |
| 49128752930 | 1 | fidelity_18 | 9360 | 2518 | 3435 | 26.90% | 36.70% |
| 49128752930 | 1 | fidelity_19 | 9259 | 2199 | 3116 | 23.75% | 33.65% |
| 49128752930 | 1 | fidelity_20 | 8750 | 1836 | 2754 | 20.98% | 31.47% |
| 49128752930 | 1 | fidelity_21 | 9465 | 2551 | 3469 | 26.95% | 36.65% |
| 49128752930 | 1 | fidelity_22 | 7988 | 1371 | 2289 | 17.16% | 28.66% |
| 49128752930 | 1 | fidelity_23 | 10102 | 3268 | 4183 | 32.35% | 41.41% |
| 49128752930 | 1 | fidelity_24 | 13136 | 1974 | 2890 | 15.03% | 22.00% |
| 49128752930 | 1 | fidelity_25 | 9498 | 2646 | 3564 | 27.86% | 37.52% |
| 49128752930 | 1 | interrupcion_habla | 24803 | 10562 | 12395 | 42.58% | 49.97% |
| 49128752930 | 1 | limpieza_bloqueada | 54491 | 13914 | 16664 | 25.53% | 30.58% |
| 49128752930 | 1 | native_topic_switch | 25804 | 7426 | 9262 | 28.78% | 35.89% |
| 49128752930 | 1 | orphan_replay_injected | 26869 | 5655 | 6572 | 21.05% | 24.46% |
| 49128752930 | 1 | pausa_media_frase | 15200 | 3046 | 3962 | 20.04% | 26.07% |
| 49128752930 | 1 | pronunciation_focus | 50613 | 15514 | 18266 | 30.65% | 36.09% |
| 49128752930 | 1 | pronunciation_reference | 45893 | 13338 | 16088 | 29.06% | 35.06% |
| 49128752930 | 1 | provider_activity_loss_injected | 27729 | 5719 | 6636 | 20.62% | 23.93% |
| 49128752930 | 1 | recuperacion_1011 | 39540 | 10094 | 11929 | 25.53% | 30.17% |
| 49128752930 | 1 | recuperacion_cierre_en_turno | 39533 | 9411 | 11246 | 23.81% | 28.45% |
| 49128752930 | 1 | sol_colgado_15s | 38048 | 8769 | 10603 | 23.05% | 27.87% |
| 49128752930 | 1 | sol_lento_7s | 35378 | 8770 | 10606 | 24.79% | 29.98% |
| 49128752930 | 1 | turno_huerfano | 116951 | 18789 | 27960 | 16.07% | 23.91% |
| 49128752930 | 2 | cancelacion_antes_de_despacho | 24543 | 9217 | 11051 | 37.55% | 45.03% |
| 49128752930 | 2 | cancelacion_sol_en_curso | 39017 | 9409 | 11245 | 24.12% | 28.82% |
| 49128752930 | 2 | delegacion | 30555 | 10093 | 11927 | 33.03% | 39.03% |
| 49128752930 | 2 | fidelity_14 | 8271 | 1162 | 2079 | 14.05% | 25.14% |
| 49128752930 | 2 | fidelity_15 | 10566 | 3393 | 4311 | 32.11% | 40.80% |
| 49128752930 | 2 | fidelity_16 | 9451 | 2878 | 3795 | 30.45% | 40.15% |
| 49128752930 | 2 | fidelity_17 | 8935 | 2306 | 3224 | 25.81% | 36.08% |
| 49128752930 | 2 | fidelity_18 | 9366 | 2518 | 3436 | 26.88% | 36.69% |
| 49128752930 | 2 | fidelity_19 | 9246 | 2199 | 3115 | 23.78% | 33.69% |
| 49128752930 | 2 | fidelity_20 | 8960 | 1837 | 2753 | 20.50% | 30.73% |
| 49128752930 | 2 | fidelity_21 | 9468 | 2553 | 3469 | 26.96% | 36.64% |
| 49128752930 | 2 | fidelity_22 | 8027 | 1387 | 2304 | 17.28% | 28.70% |
| 49128752930 | 2 | fidelity_23 | 10313 | 3265 | 4183 | 31.66% | 40.56% |
| 49128752930 | 2 | fidelity_24 | 9384 | 1981 | 2898 | 21.11% | 30.88% |
| 49128752930 | 2 | fidelity_25 | 19914 | 2648 | 3564 | 13.30% | 17.90% |
| 49128752930 | 2 | interrupcion_habla | 26021 | 10562 | 12397 | 40.59% | 47.64% |
| 49128752930 | 2 | limpieza_bloqueada | 49994 | 13912 | 16665 | 27.83% | 33.33% |
| 49128752930 | 2 | native_topic_switch | 26079 | 7427 | 9262 | 28.48% | 35.52% |
| 49128752930 | 2 | orphan_replay_injected | 27304 | 5654 | 6571 | 20.71% | 24.07% |
| 49128752930 | 2 | pronunciation_focus | 52889 | 15512 | 18265 | 29.33% | 34.53% |
| 49128752930 | 2 | pronunciation_reference | 43159 | 13336 | 16088 | 30.90% | 37.28% |
| 49128752930 | 2 | provider_activity_loss_injected | 27827 | 5719 | 6637 | 20.55% | 23.85% |
| 49128752930 | 2 | recuperacion_1011 | 42177 | 10093 | 11927 | 23.93% | 28.28% |
| 49128752930 | 2 | recuperacion_cierre_en_turno | 52787 | 9411 | 11245 | 17.83% | 21.30% |
| 49128752930 | 2 | sol_colgado_15s | 37239 | 8771 | 10607 | 23.55% | 28.48% |
| 49128752930 | 2 | sol_lento_7s | 35604 | 8771 | 10605 | 24.63% | 29.79% |
| 49128752930 | 2 | turno_huerfano | 116874 | 18784 | 27955 | 16.07% | 23.92% |
| 49128752930 | 3 | pausa_media_frase | 49547 | 3041 | 3958 | 6.14% | 7.99% |
| 49138043709 | 1 | cancelacion_antes_de_despacho | 24747 | 9217 | 11054 | 37.24% | 44.67% |
| 49138043709 | 1 | cancelacion_sol_en_curso | 39692 | 9409 | 11243 | 23.71% | 28.33% |
| 49138043709 | 1 | delegacion | 42672 | 10093 | 11928 | 23.65% | 27.95% |
| 49138043709 | 1 | fidelity_14 | 7953 | 1167 | 2083 | 14.67% | 26.19% |
| 49138043709 | 1 | fidelity_15 | 12299 | 3372 | 4290 | 27.42% | 34.88% |
| 49138043709 | 1 | fidelity_16 | 10130 | 2861 | 3779 | 28.24% | 37.31% |
| 49138043709 | 1 | fidelity_17 | 9128 | 2306 | 3224 | 25.26% | 35.32% |
| 49138043709 | 1 | fidelity_18 | 9273 | 2518 | 3438 | 27.15% | 37.08% |
| 49138043709 | 1 | fidelity_19 | 8818 | 2199 | 3118 | 24.94% | 35.36% |
| 49138043709 | 1 | fidelity_20 | 8711 | 1836 | 2752 | 21.08% | 31.59% |
| 49138043709 | 1 | fidelity_21 | 9627 | 2548 | 3466 | 26.47% | 36.00% |
| 49138043709 | 1 | fidelity_22 | 8200 | 1374 | 2292 | 16.76% | 27.95% |
| 49138043709 | 1 | fidelity_23 | 10236 | 3265 | 4183 | 31.90% | 40.87% |
| 49138043709 | 1 | fidelity_24 | 8711 | 1980 | 2899 | 22.73% | 33.28% |
| 49138043709 | 1 | fidelity_25 | 9391 | 2647 | 3565 | 28.19% | 37.96% |
| 49138043709 | 1 | interrupcion_habla | 26551 | 10562 | 12398 | 39.78% | 46.70% |
| 49138043709 | 1 | limpieza_bloqueada | 48826 | 13914 | 16667 | 28.50% | 34.14% |
| 49138043709 | 1 | native_topic_switch | 25667 | 7427 | 9262 | 28.94% | 36.09% |
| 49138043709 | 1 | orphan_replay_injected | 25458 | 5654 | 6572 | 22.21% | 25.82% |
| 49138043709 | 1 | pausa_media_frase | 14994 | 3039 | 3956 | 20.27% | 26.38% |
| 49138043709 | 1 | pronunciation_focus | 58140 | 15513 | 18265 | 26.68% | 31.42% |
| 49138043709 | 1 | pronunciation_reference | 46988 | 13340 | 16090 | 28.39% | 34.24% |
| 49138043709 | 1 | provider_activity_loss_injected | 28382 | 5719 | 6635 | 20.15% | 23.38% |
| 49138043709 | 1 | recuperacion_1011 | 39927 | 10091 | 11927 | 25.27% | 29.87% |
| 49138043709 | 1 | recuperacion_cierre_en_turno | 39887 | 9410 | 11244 | 23.59% | 28.19% |
| 49138043709 | 1 | sol_colgado_15s | 41137 | 8771 | 10604 | 21.32% | 25.78% |
| 49138043709 | 1 | sol_lento_7s | 45115 | 8769 | 10605 | 19.44% | 23.51% |
| 49138043709 | 1 | turno_huerfano | 117180 | 18788 | 27961 | 16.03% | 23.86% |
| 49138043709 | 2 | cancelacion_antes_de_despacho | 25057 | 9239 | 11073 | 36.87% | 44.19% |
| 49138043709 | 2 | cancelacion_sol_en_curso | 39065 | 9411 | 11245 | 24.09% | 28.79% |
| 49138043709 | 2 | delegacion | 30230 | 10093 | 11926 | 33.39% | 39.45% |
| 49138043709 | 2 | fidelity_14 | 9551 | 1168 | 2086 | 12.23% | 21.84% |
| 49138043709 | 2 | fidelity_15 | 10204 | 3371 | 4289 | 33.04% | 42.03% |
| 49138043709 | 2 | fidelity_16 | 9525 | 2870 | 3786 | 30.13% | 39.75% |
| 49138043709 | 2 | fidelity_17 | 9248 | 2305 | 3223 | 24.92% | 34.85% |
| 49138043709 | 2 | fidelity_18 | 9818 | 2518 | 3436 | 25.65% | 35.00% |
| 49138043709 | 2 | fidelity_19 | 10620 | 2199 | 3115 | 20.71% | 29.33% |
| 49138043709 | 2 | fidelity_20 | 9153 | 1835 | 2752 | 20.05% | 30.07% |
| 49138043709 | 2 | fidelity_21 | 9397 | 2545 | 3460 | 27.08% | 36.82% |
| 49138043709 | 2 | fidelity_22 | 7930 | 1369 | 2287 | 17.26% | 28.84% |
| 49138043709 | 2 | fidelity_23 | 10351 | 3266 | 4182 | 31.55% | 40.40% |
| 49138043709 | 2 | fidelity_24 | 8950 | 1972 | 2889 | 22.03% | 32.28% |
| 49138043709 | 2 | fidelity_25 | 9727 | 2646 | 3563 | 27.20% | 36.63% |
| 49138043709 | 2 | interrupcion_habla | 25388 | 10562 | 12395 | 41.60% | 48.82% |
| 49138043709 | 2 | limpieza_bloqueada | 49882 | 13913 | 16665 | 27.89% | 33.41% |
| 49138043709 | 2 | native_topic_switch | 12006 | 3329 | 4247 | 27.73% | 35.37% |
| 49138043709 | 2 | orphan_replay_injected | 27934 | 5655 | 6573 | 20.24% | 23.53% |
| 49138043709 | 2 | pronunciation_focus | 42658 | 15514 | 18266 | 36.37% | 42.82% |
| 49138043709 | 2 | pronunciation_reference | 34159 | 9475 | 11309 | 27.74% | 33.11% |
| 49138043709 | 2 | provider_activity_loss_injected | 28402 | 5718 | 6636 | 20.13% | 23.36% |
| 49138043709 | 2 | recuperacion_1011 | 40027 | 10092 | 11929 | 25.21% | 29.80% |
| 49138043709 | 2 | recuperacion_cierre_en_turno | 39167 | 9411 | 11245 | 24.03% | 28.71% |
| 49138043709 | 2 | sol_colgado_15s | 37891 | 8771 | 10605 | 23.15% | 27.99% |
| 49138043709 | 2 | sol_lento_7s | 35621 | 8770 | 10607 | 24.62% | 29.78% |
| 49138043709 | 2 | turno_huerfano | 33839 | 3758 | 5593 | 11.11% | 16.53% |
