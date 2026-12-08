#!/usr/bin/env bash
# Rebuild FlashHead Lite (pinned 95eb6da + HF rev 74d8168) + expresion-v1 on a fresh Vast pytorch_2.7.1-cuda-12.8 image.
set -euo pipefail
mkdir -p /workspace/eco2x /workspace/eco2/private
exec > >(tee -a /workspace/eco2x/bootstrap.log) 2>&1
echo BOOTSTRAP_STARTED $(date -u +%FT%TZ)
cd /workspace
[ -d flashhead ] || git clone https://github.com/Soul-AILab/SoulX-FlashHead.git flashhead
cd flashhead && git checkout 95eb6daa3fef29601cd72ac57b5dbc25dbc59f8b
PY=/venv/main/bin/python
sed -i 's/mediapipe==0.10.9/mediapipe==0.10.21/;s/diffusers>=0.34.0/diffusers==0.34.0/;s/xfuser>=0.4.3/xfuser==0.4.3/;s/nvidia-nccl-cu12==2.27.3/nvidia-nccl-cu12==2.26.2/;s/opencv-python>=4.12.0.88/opencv-python==4.11.0.86/;s/opencv-python-headless>=4.12.0.88/opencv-python-headless==4.11.0.86/' requirements.txt
$PY -m pip install -q -r requirements.txt huggingface_hub==0.36.0 aiohttp==3.12.15 soundfile
$PY - <<'PY'
import json,urllib.request,subprocess,sys,torch
release=json.load(urllib.request.urlopen('https://api.github.com/repos/Dao-AILab/flash-attention/releases/tags/v2.8.0.post2'))
abi='TRUE' if torch._C._GLIBCXX_USE_CXX11_ABI else 'FALSE'
wheels=[a for a in release['assets'] if 'cu12torch2.7cxx11abi'+abi+'-cp310-cp310-linux_x86_64.whl' in a['name']]
subprocess.run([sys.executable,'-m','pip','install','-q',wheels[0]['browser_download_url']],check=True)
from huggingface_hub import snapshot_download
snapshot_download('Soul-AILab/SoulX-FlashHead-1_3B',revision='74d81686a7bd750b276ec1ade295bc4077c5868a',local_dir='models/SoulX-FlashHead-1_3B',allow_patterns=['Model_Lite/*','VAE_LTX/*','*.json','LICENSE*'])
snapshot_download('facebook/wav2vec2-base-960h',revision='22aad52d435eb6dbaf354bdad9b0da84ce7d6156',local_dir='models/wav2vec2-base-960h',allow_patterns=['*.json','pytorch_model.bin','*.txt'])
PY
echo BOOTSTRAP_DONE $(date -u +%FT%TZ)
