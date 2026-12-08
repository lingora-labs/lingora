# P0-A · batería en vivo contra Gemini Live (laboratorio)

## Lanzarla desde GitHub (Ingeniería, sin agentes del box ni claves)

El PIN de acceso de laboratorio ya está como secreto de Actions `LINGORA_P0A_PIN`
(`lingora-labs/lingora`, Settings → Secrets and variables → Actions). Nadie maneja claves.
El workflow `.github/workflows/p0a-live-battery.yml` vive **solo en la rama de laboratorio**
`ae/7-7-sol-6-1-evaluation-gemini-native-lab` (nunca en `main`, sin merge). Ejecuta el candidato
`37c05ef` leído con `git fetch` (no se despliega ni se activa), Sol simulado, sin GPU, sin OpenAI.

1. Lanzar: haz un commit en la rama de laboratorio que cambie `tools/p0a/RUN` (cualquier texto), o desde
   la terminal: `echo "run $(date -u +%FT%TZ)" > tools/p0a/RUN && git commit -am "P0-A run" && git push`.
   (`workflow_dispatch` no está disponible porque exige el archivo en la rama por defecto.)
2. Resultados: pestaña **Actions → "P0-A live Gemini battery (lab)"** → la ejecución (~15 min). La tabla
   PASS/FAIL/INCONCLUSO sale en el **Summary**; los JSON y el audio (24 kHz) en el artefacto **p0a-results**
   (30 días). Un paso de guarda borra el resultado y falla si apareciera el PIN o un token efímero.

Para otra versión del candidato, cambia `P0A_REF` en el workflow (rama de laboratorio).
El reparto de minutos es gratuito en repos públicos; no hay facturación implicada.

## Ejecución local (alternativa)

Ejecuta el controlador **real** de Sarah (`app/beta/voice/gemini-sarah-session.js`) y
`lib/voice/call/gemini-protocol.ts` **tal como están en un commit** (por defecto el candidato
P0-A `37c05ef2ded22d6df887e3c403371879e181e9cc`) contra **Gemini Live real**, con:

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

## Uso

```bash
git fetch origin 37c05ef2ded22d6df887e3c403371879e181e9cc   # el candidato no está en ninguna rama
npm install --ignore-scripts --no-package-lock               # solo hace falta `typescript`
export LINGORA_P0A_ACCESS_FILE=/ruta/privada/credencial.txt  # PIN QA o enlace privado; NO versionar
node tools/p0a/run.mjs --ref 37c05ef2ded22d6df887e3c403371879e181e9cc --out eco2_ops/verify/p0a/runN
# un subconjunto:  --scenarios delegacion,sol_tardio
```

Variables: `LINGORA_P0A_ACCESS` o `LINGORA_P0A_ACCESS_FILE` (obligatoria; la credencial que acepta
`pinOk`: `LINGORA_LIVE_TRIAL_PIN` de la Preview o el enlace privado del Director),
`LINGORA_P0A_PREVIEW` (por defecto el alias de rama del laboratorio). Node ≥ 22 (WebSocket global).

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
| `turno_huerfano` | ruido 600 ms sin intervención; turno cerrado y llamada viva |
| `limpieza_bloqueada` | Sol cancelado tarda 9 s en cerrar: sin escritor concurrente, tope 5 s |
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
