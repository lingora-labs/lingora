# Entorno de la GPU 64758901 (Vast), capturado el 2026-12-08 a las 15:15 hora de Oslo

- Instancia Vast: 64758901, etiqueta LINGORA-SARAH-BENCH, Francia.
  - RTX 4090 (24 GB), 60 GB de disco, $0.457/h.
  - Estado: running.
- Imagen Docker: `vastai/pytorch:2.7.1-cuda-12.8.1-py310-24.04`
- Driver NVIDIA: 610.57.04
- CUDA (imagen): 12.8.1; torch 2.7.1+cu128 en ambos venv.
- cloudflared: 2025.11.1 (/opt/instance-tools/bin/cloudflared)
- SSH: `-p 41477 root@82.67.110.96`. Solo está mapeado el puerto 22; no hay puertos HTTP directos.

## Procesos en ejecución
- 8092 IMTalker (activo en la preview):
  `/workspace/imt_venv/bin/python /workspace/eco2x/stream_server_v2.py --lease /workspace/imtx/runtime.json --image /workspace/eco2x/inputs/ref_sarah_expresion_v1.png --secret-file /workspace/eco2/private/signing.key --port 8092 --jpeg-quality 70 --log /workspace/imtx/stream_metrics.jsonl`
  - Variables: `IMT_F=12`, `PYTHONPATH=/workspace/eco2x:/workspace/IMTalker`.
- 8091 expresion-v1 (reserva):
  `/venv/main/bin/python /workspace/eco2x/stream_server_x.py --lease /workspace/eco2x/runtime_x.json --image /workspace/eco2x/inputs/ref_sarah_expresion_v1.png --checkpoints /workspace/flashhead/models/SoulX-FlashHead-1_3B --wav2vec /workspace/flashhead/models/wav2vec2-base-960h --secret-file /workspace/eco2/private/signing.key --port 8091 --size 512 --jpeg-quality 80`
- idle_watchdog: DETENIDO por orden del Director (13:45).

## Configuración de inferencia de IMTalker
- Bloques: 12 fotogramas a 25 fps = 7 680 muestras a 16 kHz = 0,48 s (`IMT_F=12`). /health devuelve `blockSamples 7680`.
- Salida: 512×512.
- Escalera adaptativa JPEG (px, calidad): (512,70) → (448,60) → (384,55) → (320,50). Empieza en 512/q70.
- torch.compile sobre el decode del renderer (TF32).
- Control de flujo:
  - El cliente confirma cada paquete con `{type:'ack',seq}`.
  - El servidor no emite vídeo en reposo si hay ≥2 paquetes sin confirmar.
  - Un bloque de habla espera mientras haya ≥3 sin confirmar.
  - Si un ACK tarda más de 6 s, se vacía la lista.
- Audio: PCM16 a 16 kHz recibido del cliente. El motor usa 1 s de audio previo como contexto y rellena con ceros el lookahead hasta la ventana de 2 s del generador (50 fotogramas).

## Rutas de secretos (NO se suben)
- Clave de firma HMAC del token GPU, en el pod: `/workspace/eco2/private/signing.key` (modo 600).
- La misma clave, en el box: `~/.config/eco2/signing.key`.
- API key de Vast, en el box: `~/.config/vastai/vast_api_key`.

## Pesos
- IMTalker: HF `cbsjtu01/IMTalker` @ `9e3149b5…` → /workspace/IMTalker/checkpoints.
- FlashHead (reserva): GitHub Soul-AILab/SoulX-FlashHead @ `95eb6da`; HF `Soul-AILab/SoulX-FlashHead-1_3B` @ `74d8168`; HF `facebook/wav2vec2-base-960h` @ `22aad52`.
