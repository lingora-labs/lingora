# RUNBOOK · Sarah GPU (IMTalker 8092 activo · expresion-v1 8091 de reserva)

Este runbook permite operar la GPU de Sarah sin Chief. Lo pueden usar Ingeniería, DAE o AE.
No contiene secretos: solo rutas de claves.

## 0. Estado actual (2026-12-08, 15:15 hora de Oslo)
- **Instancia activa:** Vast **64758901** (LINGORA-SARAH-BENCH).
  - RTX 4090, Francia, **$0.457/h**.
  - Imagen `vastai/pytorch:2.7.1-cuda-12.8.1-py310-24.04`, 60 GB.
  - SSH: `ssh -p 41477 root@82.67.110.96`.
  - Estado: **running**.
- **8092:** IMTalker v1-flow. Es el que usa la preview de la rama `ae/7-7-sol-6-1-evaluation-gemini-native-lab`.
  - Túnel: `https://selling-reliability-orchestra-saying.trycloudflare.com`
- **8091:** expresion-v1 (FlashHead Lite), de reserva.
  - Túnel: `https://syndrome-went-collectible-relations.trycloudflare.com`
- **idle_watchdog:** detenido por orden del Director. **NO lo actives** sin su permiso.
- **Disco original 64609434:** parado. **NUNCA se destruye.**
- **Lease:**
  - `/workspace/imtx/runtime.json` y `/workspace/eco2x/runtime_x.json` caducaron a los 7200 s de 12:11:54Z (≈14:12 hora de Oslo).
  - Los servidores en marcha no se ven afectados, porque la comprobación solo se hace al arrancar.
  - **Un reinicio de cualquiera de los dos servidores fallará con `LEASE_BLOCKED`** hasta renovar el lease.
  - `start_x.sh` lo renueva: reescribe `runtime_x.json` con now+7200 s.
  - `start_imt_v2.sh` solo copia `runtime_x.json`, así que hay que ejecutar antes `start_x.sh`, o editar el lease.

## 1. Accesos (box compartido; solo rutas)
- API key de Vast: `~/.config/vastai/vast_api_key`. Uso: `source /workspace/language_lab/eco2_venv/bin/activate && export VAST_API_KEY=$(cat ~/.config/vastai/vast_api_key)`
- Clave de firma HMAC del token GPU (la misma en Vercel, `SARAH_GPU_SESSION_SECRET`):
  - En el box: `~/.config/eco2/signing.key`
  - En el pod: `/workspace/eco2/private/signing.key` (modo 600)
- Clave SSH del box: `~/.ssh/id_ed25519`. Si el pod la rechaza: `vastai attach ssh 64758901 "$(cat ~/.ssh/id_ed25519.pub)"`
- Vercel: proyecto `lingora`, equipo `adolfobalaguer7-1860s-projects`. Se opera por el conector MCP de Vercel o con la CLI.

## 2. Arrancar la instancia existente (parada)
Desde el box:
```bash
source /workspace/language_lab/eco2_venv/bin/activate; export VAST_API_KEY=$(cat ~/.config/vastai/vast_api_key)
vastai start instance 64758901
vastai show instance 64758901 --raw | python3 -c 'import json,sys;print(json.load(sys.stdin)["actual_status"])'
```
Al arrancar, Vast ejecuta `/root/onstart.sh`, que llama a `start_x.sh`. Eso levanta **8091 (expresion-v1)**, su túnel y el watchdog.
**IMTalker (8092) NO arranca solo.** Hay que lanzarlo a mano (sección 4) y renovar el lease.

Si el host no tiene GPU libre, el arranque queda en cola y vuelve a `stopped`. En ese caso hay que migrar a otra instancia (sección 3).

## 3. Crear una instancia nueva desde cero (Vast)
1. Busca una oferta RTX 4090 (prioriza el coste, según el Director):
   `vastai search offers 'gpu_name=RTX_4090 num_gpus=1 disk_space>=60 inet_up>=300' -o dph`
2. Créala con la imagen `vastai/pytorch:2.7.1-cuda-12.8.1-py310-24.04`, disco de 60 GB y runtype ssh. Después añade la clave SSH del box.
3. Instala:
   - **expresion-v1:** `bootstrap_x.sh`, que instala FlashHead 95eb6da con sus pesos fijados.
   - **IMTalker:** `install_imtalker.sh`. Clona `cbsjtu01/IMTalker` en /workspace/IMTalker y crea el venv /workspace/imt_venv con torch 2.7.1 cu128.
     - Usa Python 3.10: con 3.12 falla la compilación de tokenizers.
     - Descarga los pesos de HF `cbsjtu01/IMTalker`.
4. Copia al pod los ficheros de `imtalker_8092/`, `expresion_v1_8091/` y `shared/` en /workspace/eco2x, y `shared/ref_sarah_expresion_v1.png` en /workspace/eco2x/inputs/.
5. Copia la clave de firma a `/workspace/eco2/private/signing.key` (chmod 600). **No la pongas en Git.**
6. Pon `shared/onstart.sh` en /root/onstart.sh.

## 4. Arrancar el servidor IMTalker (8092) y su túnel
```bash
ssh -p 41477 root@82.67.110.96
bash /workspace/eco2x/start_x.sh        # renueva el lease (now+7200) y (re)arranca 8091
bash /workspace/eco2x/start_imt_v2.sh   # 8092 + túnel quick propio; imprime la URL
curl -s http://127.0.0.1:8092/health    # {"ready":true,"engine":"IMTalker",...,"blockSamples":7680}
cat /workspace/imtx/tunnel_url.txt
```
Atención:
- `start_imt_v2.sh` no mata un 8092 anterior. Si hay que reiniciarlo, mata antes su PID: `pgrep -f "[s]tream_server_v2"`.
- El túnel quick conserva su URL mientras viva el proceso de cloudflared. **Si la instancia se reinicia, la URL cambia.**

## 5. Conectar la preview (Vercel)
1. Variable **SARAH_GPU_URL**:
   - Ámbito: Preview, **solo** la rama `ae/7-7-sol-6-1-evaluation-gemini-native-lab`.
   - Valor: la URL https del túnel de 8092 (IMTalker) o de 8091 (expresion-v1).
   - Por MCP: `edit_project_env` con el id `0PRTkTBizJv0CYsx`.
2. **SARAH_GPU_SESSION_SECRET** no cambia: es la misma clave de firma del pod.
3. Redesplegar la preview de la rama: `create_deployment` con `deploymentId` del último despliegue de la rama, o un push a la rama.
4. Comprobar: el alias `https://lingora-git-ae-7-7-sol-6-f0adca-adolfobalaguer7-1860s-projects.vercel.app/beta` responde 200.
   - La app pide el enlace privado `#access=…` del Director, o el PIN de QA `LINGORA_LIVE_TRIAL_PIN` (Preview de esa rama; en el box, `~/.config/eco2/trial_pin_raw`).

## 6. Cambiar a expresion-v1 (reserva)
- Pon SARAH_GPU_URL (Preview de la rama) = URL de `/workspace/eco2x/tunnel_url.txt` (8091) y redespliega.
- /health de 8091 devuelve `engine: "FlashHead Lite"`, que la app acepta igual que `IMTalker`.

## 7. Apagar sin destruir
```bash
bash gpu/sarah-imtalker/box/stop_gpu.sh    # vastai stop instance 64758901
```
**Nunca** uses `vastai destroy`. **Nunca** toques 64609434.

## 8. Logs y métricas (en el pod)
| Qué | Dónde |
|---|---|
| Servidor IMTalker 8092 | `/workspace/imtx/server.log` |
| Métricas por bloque/ACK (rtt_ms, bytes, px, q) | `/workspace/imtx/stream_metrics.jsonl` |
| Túnel 8092 | `/workspace/imtx/tunnel.log` |
| Servidor expresion-v1 8091 | `/workspace/eco2x/server_x.log`, `/workspace/eco2x/stream_metrics.jsonl` |
| Watchdog | `/workspace/eco2x/watchdog.log` |
| onstart | `/var/log/onstart.log` |

Métricas del cliente, en los logs de runtime de Vercel (Preview) con la etiqueta `[sarah-av-session]`:
frames, videoFrozenMs, pairedAudioBlocks, audioOnlyBlocks, gpuReconnects, maxGpuDelayMs, maxEndToPlaybackMs.

Prueba de contrato desde el box: `eco2_ops/benchmark_src/contract_test_ack.py <url> <outdir> <mp3>` con `ENGINE=IMTalker`.
Es una copia local de Chief, no está en esta rama.

## 9. Contenido de este directorio
- `imtalker_8092/`: `stream_server_v2.py`, `imt_engine.py`, `start_imt_v2.sh`, `install_imtalker.sh`. Copiados del pod.
- `expresion_v1_8091/`: `stream_server_x.py`, `persistent.py`, `start_x.sh`, `bootstrap_x.sh`. Copiados del pod.
- `shared/`: `idle_watchdog.py`, `lease.py`, `run_watchdog.sh`, `onstart.sh` y `ref_sarah_expresion_v1.png`, la imagen de referencia de Sarah (no secreta). Copiados del pod.
- `box/`: `start_gpu.sh` y `stop_gpu.sh`, del box de Chief.
- `env/`: `pip freeze` de los dos venv y `ENVIRONMENT.md`.
- `IMTALKER_UPSTREAM.md`: upstream sin parches y pesos.
- `MANIFEST.sha256`: sha256 de cada fichero.

## 10. Calibración Ingeniería — escucha neutra y contexto futuro

El MANIFEST.sha256 conserva la huella de la entrega original de Chief; los ficheros modificados después se identifican por commit Git. La nueva variante `imt-v2-acoustic-context` negocia `neutral-hold-v1` y `lookahead-v1` con el navegador. No tocar 8091, ECO A, ECO 2, Anam o producción. No activar watchdog sin permiso.

- Escucha: el renderer reconstruye una única pose neutra de la referencia; no ejecuta inferencia de habla sobre silencio ni cuenta copias como FPS. No es todavía escucha expresiva validada.
- Habla: hasta 0,48 s de PCM futuro real de la misma intervención condiciona el bloque sin reproducirse dos veces. Fin real e interrupción limpian contexto. El efecto fonético debe probarse, no asumirse.
- Instalar únicamente los dos Python modificados de `imtalker_8092/` en la ruta efectiva del proceso 8092, conservando copia del original. Renovar solo el lease de IMTalker dentro de la autorización vigente, reiniciar únicamente 8092. Confirmar /health variant `imt-v2-acoustic-context`, handshake y vídeo/voz. Si cambia el túnel, actualizar exclusivamente SARAH_GPU_URL de la rama experimental y redesplegar. No reiniciar la instancia ni 8091.
- Prueba: silencio, habla en español (p/b/m y vocales), interrupción y continuación. Comparar fonemas contra el audio real y medir latencia del lookahead. Un ACK no acredita sincronización fonética; no aprobar sin grabación real. Si no mejora, revertir el cambio de contexto y conservar la separación escucha/habla.
