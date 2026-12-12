# Sarah GPU · Traspaso de administración a Ingeniería (sin Chief)

Orden CEO `t101u` (2026-12-12). A partir de este commit, Ingeniería (GPT / Work) opera la GPU de Sarah **solo desde GitHub**, sin SSH desde su sandbox y sin pasar por Chief.

## 1. Qué bloqueaba a Work y cómo queda resuelto
| Bloqueo | Solución |
|---|---|
| El sandbox de Work no tiene salida SSH hacia Vast | El SSH lo hace el **runner de GitHub Actions** (`.github/workflows/sarah-gpu-ops.yml`). |
| `/root/onstart.sh` arrancaba expresion-v1 en 8091 (CUDA OOM) y el idle watchdog, y no arrancaba 8092 | `/root/onstart.sh` en `64758901` ahora solo llama a `/workspace/imtx/ops_ctl.sh ensure-up`: renueva el permiso de arranque (`/workspace/imtx/runtime.json`), arranca IMTalker 8092 (`stream_server_v2.py`, IMT_F=12, JPEG 70) y su túnel Cloudflare, y guarda la URL en `/workspace/imtx/tunnel_url.txt`. Sin 8091, sin watchdog. Copia anterior: `/root/onstart.sh.bak_20261212T202805Z`. |
| El permiso de arranque caducaba a las 2 h y bloqueaba reinicios (`LEASE_BLOCKED`) | `ops_ctl.sh` lo renueva antes de cada arranque. El permiso solo se comprueba al arrancar el servidor; no corta sesiones en curso. |

## 2. Secretos ya configurados (GitHub Actions, repo `lingora-labs/lingora`)
- `VAST_API_KEY` — API de Vast (estado, saldo, start/stop).
- `SARAH_GPU_SSH_KEY` — clave SSH **dedicada** (`gh-actions-sarah-gpu-64758901`), autorizada solo en la instancia `64758901`.

Nadie necesita ver sus valores. No se imprimen en logs (GitHub los enmascara).

## 3. Cómo operar (1 commit)
En la rama `ae/7-7-sol-6-1-evaluation-gemini-native-lab`, edita la **primera línea** de `gpu/sarah-imtalker/OPS_CMD` y haz commit + push. Valores permitidos (cualquier otro falla):

| OPS_CMD | Qué hace |
|---|---|
| `status` | Solo lectura: estado Vast, saldo, `/health` de 8092, URL del túnel y `/health` por túnel. |
| `start` | Arranca `64758901` si está parada, espera SSH, sincroniza `ops/ops_ctl.sh`, ejecuta `ensure-up` y verifica `/health` local y por túnel. |
| `restart-8092` | Reinicia solo el servidor IMTalker 8092 (mantiene el túnel si sigue vivo) y verifica `/health`. **Corta la sesión en curso.** |
| `stop` | Para `64758901` vía API de Vast y verifica `stopped`. Nunca destroy. Corta el cobro de GPU. |

Para relanzar el mismo comando, cambia algo en el archivo (p. ej. `status` y en la línea 2 un comentario con la fecha). Resultado: pestaña **Actions → "Sarah GPU ops (lab)" → Summary**.

## 4. URL del túnel y Vercel
- La URL activa aparece en el Summary bajo **"Túnel activo (SARAH_GPU_URL)"**.
- Las quick tunnels de Cloudflare **cambian la URL en cada arranque** de la instancia o del túnel. Tras `start` (si la instancia estaba parada), actualiza en Vercel la variable `SARAH_GPU_URL` **solo en Preview, rama `ae/7-7-sol-6-1-evaluation-gemini-native-lab`**, y redeploya esa Preview. `restart-8092` normalmente conserva la URL.
- `SARAH_GPU_SESSION_SECRET` no cambia.

## 5. Archivos
- `.github/workflows/sarah-gpu-ops.yml` — plano de control.
- `gpu/sarah-imtalker/ops/vast_ctl.py` — Vast API (instancia fijada a `64758901`; `64609434` prohibida; sin destroy).
- `gpu/sarah-imtalker/ops/ops_ctl.sh` — helper en el pod (`status | ensure-up | restart-8092`); `start` y `restart-8092` lo copian al pod.
- `gpu/sarah-imtalker/ops/onstart.sh` — copia del `/root/onstart.sh` instalado.

## 6. Reglas de protección
- Solo instancia `64758901`. **`64609434` es intocable** (disco original preservado).
- **Nunca `destroy`**, nunca alquilar otra GPU sin aprobación del CEO.
- Nunca `main`, producción, Anam, ECO A ni ECO 2. Esta rama es de laboratorio y no se fusiona.
- Saldo Vast: sin recargas automáticas; el CEO monitoriza. Con saldo 0 la instancia se para sola.
- `restart-8092` y `stop` cortan una sesión de Sarah en curso: coordinar con el CEO.
