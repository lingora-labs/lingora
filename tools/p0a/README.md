# P0-A · batería en vivo contra Gemini Live (laboratorio)

Ejecuta el controlador **real** de Sarah (`app/beta/voice/gemini-sarah-session.js`) y
`lib/voice/call/gemini-protocol.ts` **tal como están en un commit** (por defecto el candidato
P0-A `c11f11d451439decd3dc31191c6441bd9a84408f`) contra **Gemini Live real**, con:

- token efímero `auth_tokens/…` emitido por la Preview del laboratorio
  (`/api/call/gemini-lab-token`, rama `ae/7-7-sol-6-1-evaluation-gemini-native-lab`, vía
  `recoverGemini:true`, que no abre la GPU). La `GEMINI_API_KEY` (sensitive) nunca sale de Vercel;
  el token está restringido al `GEMINI_SETUP` canónico, 1 uso, 60 s para abrir sesión;
- audio del alumno pregrabado (`wav/student1..10.wav`, 48 kHz mono, Inworld TTS) enviado en tiempo
  real en bloques de 1024 muestras, igual que `public/eco-native-capture.js`, con silencio continuo
  entre frases (micrófono abierto);
- **Sol SIMULADO** (sin OpenAI): respuestas fijas en español con retardos/cancelaciones por escenario;
- **sin GPU**: el renderizador se sustituye por un reloj de reproducción que emite las mismas
  fases (`speaking` / `listening`) que `GeminiGpuOutput`.

El candidato no se despliega ni se activa en ningún entorno: el código se lee con `git show <ref>`.

## Operación vigente — niveles Q0–Q3 (13 diciembre 2026)

Esta sección prevalece sobre los ejemplos históricos de abajo. El disparador autorizado es un commit que modifica `tools/p0a/RUN` en la rama de laboratorio `ae/7-7-sol-6-1-evaluation-gemini-native-lab`. El workflow `p0a-live-battery.yml` lee el archivo, no el título del commit, para seleccionar el nivel. Escribir **una sola** etiqueta de nivel por solicitud; se admite texto descriptivo adicional. No modificar la rama mientras una batería depende de su Preview y SHA exactos. El workflow candidate no se dispara automáticamente.

| Nivel | Ejemplo completo de contenido de RUN | Alcance |
|---|---|---|
| Q0 | `[q0]` | Controles deterministas y regresión/build offline; 0 pasadas en vivo. |
| Q1 | `[q1:pausa_media_frase,orphan_replay_injected]` | Solo esos dos escenarios, 3 pasadas secuenciales. |
| Q2 | `[q2]` | Una pasada completa de 28 escenarios. No certifica Q3. |
| Q3 | `[qa-triple]` | Tres pasadas completas de los 28 escenarios, mismo SHA; certificación consolidada. |

Cada fila es una alternativa, no un conjunto de instrucciones que se deban pegar juntas. En Q1, usar nombres exactos del manifiesto `tools/p0a/qa-plan.mjs`, separados por comas sin espacios. Una etiqueta ausente, duplicada, Q1 vacío, nombre desconocido o escenario repetido provoca rechazo antes de abrir el proveedor. La marca histórica `[ci-only]` en el mensaje del commit fuerza Q0 (cero llamadas en vivo); no usarla para Q1–Q3.

La selección se valida mediante `qa-plan.test.mjs`, `qa-gates.test.mjs` y `qa-availability.test.mjs`. Q1 no emite certificación completa. Q2 informa de una única pasada; Q3 requiere tres informes elegibles de la misma revisión, cobertura exacta sin duplicados y build/batería satisfactorios. No rebaja las puertas históricas de estabilidad, acústica, fidelidad ni cambio de tema. Una interrupción de infraestructura puede impedir completar las pasadas; no se inventan resultados ausentes. Los eventos 429 y 1011 reales se registran aparte en `availability`, sin transformar FAIL/INCONCLUSO en PASS; una inyección local de 1011 no es evidencia de indisponibilidad del proveedor.

Evidencia: run de GitHub Actions, intento, job, SHA y artefacto `p0a-results`. Q1/Q3 conservan `pass-1` a `pass-3` cuando se ejecutan y `triple-report.json`; Q2 conserva `summary.json` en la raíz. Q3 publica además el expediente consolidado. No interpretar una pasada ausente ni un workflow exitoso de Q0 como certificación de llamada real. Sol sigue simulado, sin GPU ni OpenAI real en Q1–Q3. La duración depende del escenario y del proveedor; no hay plazo garantizado. No lanzar baterías en paralelo contra el mismo límite de tokens.

## Uso histórico (referencia)

```bash
git fetch origin c11f11d451439decd3dc31191c6441bd9a84408f   # el candidato no está en ninguna rama
npm install --ignore-scripts --no-package-lock               # solo hace falta `typescript`
export LINGORA_P0A_ACCESS_FILE=/ruta/privada/credencial.txt  # PIN QA o enlace privado; NO versionar
node tools/p0a/run.mjs --ref c11f11d451439decd3dc31191c6441bd9a84408f --out eco2_ops/verify/p0a/runN
# un subconjunto:  --scenarios delegacion,sol_tardio
```

Variables: `LINGORA_P0A_ACCESS` o `LINGORA_P0A_ACCESS_FILE` (obligatoria; la credencial que acepta
`pinOk`: `LINGORA_LIVE_TRIAL_PIN` de la Preview o el enlace privado del Director),
`LINGORA_P0A_PREVIEW` (por defecto la URL inmutable del baseline). Node ≥ 22 (WebSocket global).

El endpoint limita a 1 token / 10 s por IP e instancia: el script espera 11 s entre sesiones.
Duración ≈ 12 min para los 9 escenarios. Consumo: cuota gratuita del proyecto Gemini del laboratorio.

## Escenarios

| id | qué comprueba |
|---|---|
| `delegacion` | 2 turnos completos: toolCall → Sol (800 ms) → toolResponse → audio → `played` |
| `interrupcion_habla` | barge-in 1,2 s después de empezar Sarah; corte y turno siguiente hablado |
| `cancelacion_sol_en_curso` | Sol 7 s; interrupción 1,5 s tras despacho; la respuesta tardía no se entrega |
| `cancelacion_antes_de_despacho` | interrupción 100 ms tras toolCall (guarda 350 ms) |
| `sol_tardio` | Sol responde a los 15 s; sin audio no autorizado durante la espera |
| `turno_huerfano` | fragmento vocal y silencio; exige VAD START/END, ausencia de llamada y vencimiento real |
| `limpieza_bloqueada` | Sol cancelado tarda 18 s en cerrar: sin escritor concurrente, tope 5 s |
| `recuperacion_1011` | `onclose(1011)` **inyectado localmente** tras un turno; reconexión con token nuevo |
| `recuperacion_cierre_en_turno` | cierre real (1000, cliente) con Sol en curso; turno `gemini_disconnected` |

El orden de `toolCallCancellation` frente a `ACTIVITY_START` lo decide el proveedor: se registra el
orden observado. Ambos órdenes deterministas están en `tests/gemini-native-flow.test.mjs`.

## Salida (sin secretos ni tokens)

`<out>/summary.json` y por escenario `<out>/<id>/log.json` (línea temporal del socket, cierres con
código y motivo, errores del proveedor, llamadas a la API del laboratorio, turnos y métricas del
controlador, evidencia del controlador) y `audio_all.wav` / `audio_auth.wav` / `audio_unauth.wav` /
`audio_played.wav` (PCM 24 kHz recibido de Gemini).

**Audio no autorizado**: `unauthorizedAudioMs` = audio emitido por Gemini fuera de la ventana abierta
por un `toolResponse` con `result` (hasta `turnComplete`/`interrupted`); `playedUnauthorizedChunks` =
audio que el controlador entregó al renderizador fuera de esa ventana (debe ser 0).

PASS de escenario = criterio propio + sin error del arnés + 0 audio no autorizado reproducido + sin
error de protocolo + llamada viva al final.

## Criterios estrictos AE

PASS exige ruta objetivo ejercitada y criterios cumplidos; INCONCLUSO si no se provoca la ruta sin fallo de seguridad/transporte; FAIL si se ejerce y falla o existe fallo de seguridad/transporte. Código de salida no cero para cualquier resultado no PASS. Identificadores de herramienta correlacionados con delegado simulado. 1011 sigue siendo un cierre inyectado, no un error real del proveedor.


## GitHub Actions

El workflow de laboratorio fija el commit de código bajo prueba y lo lee con git show. Cambiar tools/p0a/RUN en la rama de laboratorio inicia la batería. Nunca se activa el candidato. El entorno usa el secreto existente y la URL inmutable del baseline. La procedencia del proyecto gratuito está documentada en el aprovisionamiento de Vercel; su facturación no se ha verificado independientemente.

## Focalización de los tres escenarios pendientes

La nueva ejecución reduce el sondeo de eventos a 5 ms, inicia la interrupción inmediatamente tras toolCall, y no cambia la guarda del producto. El caso huérfano espera el resultado terminal de cada intervención específica, reproduce una sola vez el mismo WAV únicamente si el watchdog vence sin una inferencia de Sol y Gemini termina su generación. Es una prueba de viabilidad de recuperación por audio nativo, no una recuperación automática implementada en producto. La limpieza simulada dura 24 segundos y utiliza otro clip para aumentar la probabilidad de una segunda delegación. Los resultados siguen siendo estrictos: no se sustituye una prueba no ejercitada por PASS. El escenario de replay prueba la capacidad del proveedor, no una implementación de recuperación del micrófono en producción.

## Cierre del turno huérfano: dos ensayos separados

`turno_huerfano` busca el fallo espontáneo, también después de interrumpir una consulta lenta. `orphan_replay_injected` es un control de pérdida deliberada de entrega de una llamada real al controlador, sin inventar mensajes del proveedor; registra las llamadas originales y exige que no se haya despachado Sol para el turno perdido, que expire el watchdog y que el mismo audio se delegue una sola vez al repetirlo. Un PASS del control inducido **no certifica** el fallo espontáneo ni una recuperación automática del producto. El arnés repite WAVs; el candidato de producto aún no contiene replay de captura del alumno. No se modifica el código desplegado.

## Recuperación en conexión nueva

La repetición en el socket original no recuperó la pérdida inducida (ejecución 48161684731: dos turnos no_delegation). Esta variante cierra el socket original, obliga a una conexión nueva sin handle de resumption, usa la recuperación ya implementada y reenvía el mismo WAV una sola vez tras setupComplete. Exige que nunca haya habido una consulta Sol para la intervención perdida, que la recuperación no se solape con otro escritor y que el audio repetido llegue a Sol exactamente una vez. Se verifica la nueva conexión en el criterio de PASS. Se trata de una prueba de viabilidad, no del producto final: el alumno real todavía no dispone de captura/reenvío automático y la historia acústica de Gemini no se preserva en un socket nuevo. La memoria canónica Sol no se reemplaza.

## Candidato con recuperación integrada

El candidato cd64e61574fec2e245240570a2d79304b928e15f captura PCM nativo en memoria con pre-roll limitado, conserva únicamente una intervención VAD completa de hasta 20 s, reabre la conexión sin historial acústico obsoleto y reenvía una sola vez la captura real. El arnés no repite el WAV en los dos escenarios de huérfano. PASS exige una sola recuperación, una consulta Sol, una respuesta y conexión nueva; el control inducido no equivale a un fallo espontáneo. El workflow ejecuta además la batería integral de regresión y compilación del candidato en un checkout aislado, sin secretos de inferencia, sin GPU y sin desplegar.

## Reproducción natural focalizada

Evidencia original: ejecución 48163024509, artefacto 16220445750, `turno_huerfano/log.json`: clip 5 (700 ms), turno completado; 1500 ms después clip 10 (3480 ms), VAD END a 16143 ms, sin toolCall, watchdog a 21143 ms. El controlador integrado cd64e61 obtuvo 9 PASS, 0 FAIL y 1 INCONCLUSO en 48164662754 (control de pérdida inducida automático PASS), y build/estáticos PASS en 48168347867. Esta ejecución reproduce hasta cinco pares de esa secuencia, deteniéndose al primer huérfano para observar la recuperación automática. Sin nuevos fallos, se conserva INCONCLUSO; no equivale a una certificación del camino espontáneo. No se vuelve a ejecutar el build ni se modifican archivos del producto. Límite de diez intervenciones y una recuperación. Sol simulado, sin GPU.

## Cierre interno antes de PCM: regresión 48171360196

Evidencia: turno 6, Sol entrega a 65408 ms; llamada duplicada y respuesta reutilizada a 65897 ms; generationComplete a 65897, turnComplete a 65898; audio a partir de 66498 y 5100 ms descartados. Candidato 2508493f634e3152285dc8b01aacc9e2c72695d3: mantiene autorización hasta PCM real, ignora cierres internos anteriores a PCM, limita ausencia de primer audio a 10 s con diagnóstico explícito, sin nueva inferencia. El observador independiente conserva su autorización previa a PCM durante cierres internos; speech_missing y call_ended ya son fallos estrictos, incluso en un escenario no ejercitado. No se declara que el audio fuera pedagógicamente fiel sin prueba auditiva. Batería completa y compilación aislada, sin GPU ni OpenAI real.

## Consolidación P0-A / P0-B

Candidato 4d2eead9fb748cba6e1001255ed2af6edcbb0232. La evidencia espontánea equivalente se acepta exclusivamente cuando el mismo SHA y una fila PASS prueban watchdog real, original sin despacho, una sola reconexión nueva, un replay correlacionado y reproducido, una sola consulta y cero audio no autorizado reproducido. La fila dedicada puede seguir INCONCLUSO; no se reetiqueta. El registro original 48180312339 ya demostró esta ruta en cancelacion_sol_en_curso con el candidato anterior 2508493. Nueva batería: P0-B usa eSpeak local para tres WAVs sintéticos (solicitud, favórita con tónica 2, favorita con tónica 3). El delegado simulado declara el mismo objetivo tipado que el Tutor real podrá emitir por complete_tutor_turn; se exige correlación de word, feature, stress, índice y cierre. No certifica exactitud humana, Sol real, GPU, latencia integral ni costes de producción. El token conserva GEMINI_SETUP original. Una compilación y una batería, en paralelo.

## Revisión de la ejecución 48183831273

P0-A PASS: 10/10, incluidas dos recuperaciones espontáneas, cero PCM no autorizado reproducido. P0-B INCONCLUSO: VAD END 2007 ms, watchdog 7007 ms, reconexión iniciada y arnés finalizó a 8510 ms antes de completar la recuperación. La regresión no compiló por una variable duplicada en el test. Nuevo candidato f2906ddba60657782c3f398bd85bbec7e8445aed cambia exclusivamente el nombre de esa variable del test; código de producto idéntico a 4d2eead9fb748cba6e1001255ed2af6edcbb0232. La siguiente ejecución conserva la evidencia P0-A de ese código y ejecuta exclusivamente pronunciación y compilación integral. El examinador espera el resultado correlacionado del replay ya iniciado, sin reenviar audio desde fuera. No se relajan las exigencias de acento ni se certifica pronunciación humana.

## Único expediente de certificación — candidato 632114c1165f0746e01cf35f3a8462e8d577d593

El código de producto no cambia respecto de 4d2eead9fb748cba6e1001255ed2af6edcbb0232, P0-A 10/10. Git diff debe acreditar exactamente las dos correcciones de pruebas, sin cambios de producto. El workflow recupera el artefacto original y produce consolidated-audit/report.json con P0-A, P0-B, build, latencia parcial, límites de uso y protocolo de sesión audiovisual real. La prueba acústica usa la apertura Inworld ya validada y dos frases completas sintéticas eSpeak, normalizadas con compresión/limitación local; no se alteran los criterios de acento. Un segundo huérfano no recuperado se cuenta como FAIL. Se preserva la distinción entre snapshots de uso por conexión y facturas reales; no se declara ahorro ni se activa GPU. Las tres fases reales y SEEK quedan explícitamente pendientes hasta su evidencia observable.

## Revisión 48187341904 — límite de evidencia

El informe consolidado acredita P0-A 10/10 del código previamente probado. Regresiones automáticas P0-B PASS, pero TypeScript rechaza la referencia a wrapped dentro del generador antes de su asignación. Candidato 7525d52fe7da79c49a5939ded1207ca0ad15b0a8: publicación a través de box.w, inicializado con ese mismo wrapped antes de consumir el generador, conforme al mecanismo existente. Único cambio de producto: esa línea. Controlador, captura, protocolo y GPU sin cambios. La prueba acústica sintética no valida reconocimiento: fixture 12, 4755 ms, VAD de 1190 ms, intent de 1 carácter, acústica inconclusa; fixture 13, 4737 ms, sin VAD ni consulta. Causa de audio no determinada. No se repite la misma prueba artificial como sustituto de voz representativa; no se atribuye el problema al sintetizador sin control. Mantener P0-B abierto. Esta ejecución solo compila y verifica regresiones; no intenta certificar el producto completo ni activa GPU.

## 9 diciembre — recuperación física y cierre integral

Candidato 6576493038af5c706c4f4e87c8ebd020ee028434. Compilación anterior 7525d52 PASS (48189913093). Los registros anteriores muestran cierre prematuro de una frase de 4,755 s y pérdida total de VAD de otra de 4,737 s. Nuevo controlador reutiliza Vad existente como vigilancia de señal solo en escucha sin respuesta activa; conserva PCM acotado, recupera una vez en conexión nueva, impide despachar una frase físicamente incompleta y rechaza replay truncado. No ASR ni modelo adicional. Pruebas deterministas de ambas rutas y exclusión de ruido/eco superadas en simulación del controlador real. El nuevo arnés filtra solo eventos originales de actividad y consulta en la primera conexión; exige recuperación correlacionada real. Se reejecuta toda estabilidad porque cambió código de producto (11 escenarios); dos controles de pronunciación, uno con guion Inworld conocido (pretérito/escribí), otro con contraste sintético no normativo. Los controles normativos no prueban discriminación. Expediente único report.json del mismo SHA; no hereda PASS histórico. Sol simulado, sin GPU ni inferencia de pago. Latencia/coste/emocionalidad reales y SEEK siguen pendientes hasta sesión autorizada.

## Recuperación atómica de audio nativo — 490ee7bb79f2041cdccee338911b8ccaf3a378f5

La prueba 48191810763 verificó compilación completa, 10 escenarios PASS, dos controles acústicos FAIL y un espontáneo INCONCLUSO. El proveedor volvió a truncar el PCM durante el replay de la frase de 5,364 s. Se sustituye exclusivamente la recuperación de actividad perdida o cierre prematuro por envío del PCM íntegro en clientContent, en una conexión nueva y sin mezclar realtimeInput. Se mantiene el camino realtime verificado para huérfanos ordinarios. El contexto de ejercicio anterior procede de la conversación canónica real; no se sustituye audio por texto. La observación de estrés conserva palabra, número de sílabas, índice y señal reportados, permitiendo diferencias de tilde aguda solo al comprobar identidad léxica del objetivo de estrés. No se acepta evidencia sin índice válido. Pruebas simuladas locales PASS. La batería conserva las mismas ondas y exige igualdad de PCM recuperado frente al PCM previamente enviado, una sola consulta y audio autorizado. Añade diagnósticos tipados de pronunciación exclusivamente sobre los fixtures; no guarda texto del alumno ni PCM de entrada en el expediente. clientContent es una hipótesis de transporte documentada en la API y reportada por otros usuarios de Gemini 3.8 Live el 23–26 noviembre 2026 (https://discuss.ai.google.dev/t/gemini-3-8-live-no-longer-answers-realtime-audio-input-only-activity-start-then-silence-clientcontent-audio-works/204353). No se presume que funcione con nuestro token restringido hasta prueba real. Sin GPU, sin inferencia de Sol de pago ni despliegue de producto.
