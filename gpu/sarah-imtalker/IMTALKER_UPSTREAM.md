# Upstream de IMTalker: sin parches

- Repositorio: https://github.com/cbsjtu01/IMTalker
- Commit en el pod: `bd91867e93c3880db271579c14ef5ccb2e0d404b`
- `git status` en /workspace/IMTalker solo muestra ficheros `__pycache__` modificados y el directorio `checkpoints/`.
  No hay cambios en el código fuente.
- sha256 de los `.py` del pod == sha256 del mismo commit clonado limpio: app.py, generator/*.py y renderer/*.py coinciden.

Toda la adaptación para streaming está fuera del upstream, en estos ficheros:
- `imtalker_8092/imt_engine.py`:
  - Carga `app.py` con `exec` y le quita la parte de Gradio.
  - Trocea en bloques de 12 fotogramas (`IMT_F=12`), con 0,48 s por bloque.
  - Es autorregresivo: usa los 10 latentes de movimiento anteriores (`PREV=10`) y 1 s de contexto de audio (`CTX_S=1.0`).
  - nfe=10, a_cfg_scale=2.0.
  - `torch.compile` sobre `R.decode` con el modo `max-autotune-no-cudagraphs`. TF32 activado. Se desactiva con `IMT_COMPILE=0`.
- `imtalker_8092/stream_server_v2.py`: protocolo de bloques de ECO 2 con control de flujo por ACK y escalera adaptativa de calidad.

Pesos (no se suben):
- HF `cbsjtu01/IMTalker`, revisión `9e3149b5d8eaa0210406f127a6c77354c7c57d4c`.
  - `generator.ckpt`, `renderer.ckpt` y `wav2vec2-base-960h/`.
  - URL: https://huggingface.co/cbsjtu01/IMTalker/tree/9e3149b5d8eaa0210406f127a6c77354c7c57d4c
- Licencias: código Apache-2.0, pesos MIT.
