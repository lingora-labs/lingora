# Puerta P — Sarah — 12 diciembre 2026
Estado: NO GO GPU. Autorización de gasto: 0. Rama candidata aislada; no fusión, no despliegue solicitado, no inferencia. Producción, ECO A, ECO 2, Anam y referencia Nivel A intocables.

## Evidencia y correcciones
- P0-A: watchdog de la llamada Sol de 5 s en fa05061; plazo local, no reintento automático, conserva la barrera de persistencia. 3 pruebas aisladas, falta batería de integración y decidir tratamiento de respuestas legítimas largas. No confundir con R4 completo.
- P0-B: 143b8fd, recuperación de intento corto con foco canónico, PCM completo y voz; no convierte ortografía en observación acústica. 9 pruebas aisladas. Umbral de 2500 ms es hipótesis revisable. Detector propio permanece aislado. Resultado humano no certificado.
- P0-C: despacho OD aún no integrado. El contrato R4 exige persistencia reversible y un único commit canónico antes de usar el delegado real. No usar respuesta pedagógica Gemini ni fragmentar herramienta síncrona. Objetivos históricos L2 P50 <= 2000 ms y P95 <= 3000 ms; 6,10 s medidos en sesión, 4,5–5 s es estimación, no certificación.
- P1-A: ambas instancias Vast eliminadas, último saldo USD 3,35754; ninguna nueva GPU ni llamada de pago iniciada en esta corrección. Coste funcional/minuto sin certificar.
- P1-B: 4493294 + 4df373d: candidato local de parpadeo a partir de fotogramas 327/330 de 75232.webm, alineados y mezclados con retrato neutro de Sarah, sin audio ni imagen del usuario. Movimiento leve de cámara, no inferencia de respiración ni emoción. Guardia de pose sobre vecindad 5x5; comprobada en el fotograma real de referencia (error medio 0,481/255; máximo 0,853/255). Si no coincide, muestra neutral y registra inmovilidad. Los frames locales no cuentan como GPU ni habla. No certifica naturalidad, expresiones completas ni habla sincronizada.
- REC: código existente de grabación voluntaria local con pistas separadas, falta prueba integral; no almacenar audio del alumno en GitHub.
- Pruebas del candidato: tests/sarah-p-gate-offline.test.mjs, 21/21 comprobaciones aisladas ejecutadas sobre código recuperado de GitHub; 0 llamadas a proveedor. No equivalen al checklist P, a prueba real de navegador, a validación humana ni a SEEK.
- Telemetría histórica aportada: 2531 frames de habla programados/presentados, 0 lateFrames, 2425445 muestras programadas. Si PCM a 24 kHz constante, 25,04 FPS estimados; no duración física independiente. 53,9 % espera neutra. No usar FPS globales de grabación para certificar habla.

## Condición para una sesión de GPU
1. Mismo commit candidato, diffs revisados por DAE, estabilidad P0-A y regresiones completas; P0-B conserva su laboratorio independiente según última decisión y se distingue de cobertura acústica nativa.
2. P0-C y P1-A medidos con evidencia disponible y riesgos pendientes declarados; no afirmar cierre de métricas reales desde simulaciones. Validación offline de P1-B con activo real y transiciones.
3. Pesos IMTalker y licencia verificados, recuperación e instalación desde cero documentadas. No alquilar para comprobar algo que pueda hacerse offline.
4. Autorización explícita y nueva del CEO para única sesión acotada. Objetivo DAE: habla efectiva >=20 FPS, descartes reportados, escucha sin intervalos >200 ms en condiciones normales.
5. No promover sin validación audiovisual real, QA Zakia, Willy libre, memoria/documentos y criterio SEEK vigente.

Decisión de AE: NO GO. Faltan OD/persistencia, regresiones del controlador, validación de audio/vídeo real, cobertura acústica humana y economía integral. No afirmar 90/90.
