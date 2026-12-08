#!/usr/bin/env bash
# IMTalker (code Apache-2.0, weights MIT on HF cbsjtu01/IMTalker) in its own venv, separate from FlashHead.
set -euo pipefail
exec > >(tee -a /workspace/imt_install.log) 2>&1
cd /workspace
[ -d IMTalker ] || git clone https://github.com/cbsjtu01/IMTalker.git
cd IMTalker && git rev-parse HEAD
/venv/main/bin/python -m venv /workspace/imt_venv
P=/workspace/imt_venv/bin/python
$P -m pip install -q --upgrade pip
$P -m pip install -q torch==2.7.1 torchvision==0.22.1 torchaudio==2.7.1 --index-url https://download.pytorch.org/whl/cu128
$P -m pip install -q "numpy<2.0.0" "opencv-python<4.10.0.0" av==12.0.0 flow-vis albucore==0.0.16 face_alignment==1.4.1 transformers==4.30.2 pytorch-lightning==2.2.1 torchdiffeq==0.2.5 timm==1.0.9 pyyaml tqdm librosa soundfile huggingface_hub==0.36.0 pandas matplotlib aiohttp==3.12.15 pillow
$P - <<'PY'
from huggingface_hub import snapshot_download
snapshot_download('cbsjtu01/IMTalker',local_dir='/workspace/IMTalker/checkpoints')
PY
echo IMT_INSTALL_DONE
