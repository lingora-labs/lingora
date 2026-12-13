#!/usr/bin/env bash
set -euo pipefail
ROOT="$(pwd)"
OUT="$ROOT/artifacts/r12"
mkdir -p "$OUT"
exec > >(tee -a "$OUT/run.log") 2>&1
export CUDA_VISIBLE_DEVICES="" IMT_COMPILE=0 IMT_F=12
export OMP_NUM_THREADS=4 MKL_NUM_THREADS=4
git clone https://github.com/cbsjtu01/IMTalker "$RUNNER_TEMP/IMTalker"
git -C "$RUNNER_TEMP/IMTalker" checkout --detach bd91867e93c3880db271579c14ef5ccb2e0d404b
git -C "$RUNNER_TEMP/IMTalker" rev-parse HEAD
python -m pip install torch==2.7.1 torchvision==0.22.1 torchaudio==2.7.1 --index-url https://download.pytorch.org/whl/cpu
python -m pip install 'numpy<2' 'opencv-python<4.10' av==12.0.0 flow-vis albucore==0.0.16 face_alignment==1.4.1 transformers==4.30.2 pytorch-lightning==2.2.1 torchdiffeq==0.2.5 timm==1.0.9 pyyaml tqdm librosa soundfile huggingface_hub==0.36.0 pandas matplotlib aiohttp==3.12.15 pillow
export IMT_ROOT="$RUNNER_TEMP/IMTalker" R12_OUT="$OUT" R12_REPO="$ROOT"
python - <<'PY'
import os
from huggingface_hub import snapshot_download
snapshot_download('cbsjtu01/IMTalker',revision='9e3149b5d8eaa0210406f127a6c77354c7c57d4c',local_dir=os.path.join(os.environ['IMT_ROOT'],'checkpoints'),allow_patterns=['generator.ckpt','renderer.ckpt','wav2vec2-base-960h/*'])
PY
espeak -v es -s 145 -w "$OUT/speech-source.wav" 'Hola. Soy Sarah. Vamos a practicar juntos. Mi música favorita es el rap. Escucha y repite conmigo.'
ffmpeg -y -i "$OUT/speech-source.wav" -ar 16000 -ac 1 -af apad -t 10 "$OUT/speech.wav"
timeout --signal=TERM 300m python -u tools/r12/cpu_probe.py
