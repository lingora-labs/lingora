#!/usr/bin/env bash
set -euo pipefail
LAB_DIR=/workspace/eco2/lab
mkdir -p "$LAB_DIR/runtime"
exec > >(tee -a "$LAB_DIR/runtime/bootstrap.log") 2>&1
printf 'BOOTSTRAP_STARTED %s\n' "$(date -u +%FT%TZ)"
cd /workspace
git clone https://github.com/Soul-AILab/SoulX-FlashHead.git flashhead
cd flashhead
git checkout 95eb6daa3fef29601cd72ac57b5dbc25dbc59f8b
python -c 'import torch; print(torch.__version__,torch.version.cuda,torch.cuda.get_device_name(0),torch.cuda.get_device_properties(0).total_memory)'
# Prefer binary dependencies; never compile flash-attention for this short trial.
# Compatibility fixes for official requirements on the pinned CUDA/Python image.
# Preserve upstream source; only adapt install requirements.
sed -i 's/mediapipe==0.10.9/mediapipe==0.10.21/;s/diffusers>=0.34.0/diffusers==0.34.0/;s/xfuser>=0.4.3/xfuser==0.4.3/;s/nvidia-nccl-cu12==2.27.3/nvidia-nccl-cu12==2.26.2/;s/opencv-python>=4.12.0.88/opencv-python==4.11.0.86/;s/opencv-python-headless>=4.12.0.88/opencv-python-headless==4.11.0.86/' requirements.txt
python -m pip install -r requirements.txt huggingface_hub==0.36.0
python - <<'PY'
import json,urllib.request,subprocess,sys,torch
release=json.load(urllib.request.urlopen('https://api.github.com/repos/Dao-AILab/flash-attention/releases/tags/v2.8.0.post2'))
abi='TRUE' if torch._C._GLIBCXX_USE_CXX11_ABI else 'FALSE'
wheels=[a for a in release['assets'] if 'cu12torch2.7cxx11abi'+abi+'-cp310-cp310-linux_x86_64.whl' in a['name']]
if len(wheels)!=1: raise RuntimeError('No unique official FlashAttention binary')
subprocess.run([sys.executable,'-m','pip','install',wheels[0]['browser_download_url']],check=True)
from huggingface_hub import snapshot_download
snapshot_download('Soul-AILab/SoulX-FlashHead-1_3B',revision='74d81686a7bd750b276ec1ade295bc4077c5868a',local_dir='models/SoulX-FlashHead-1_3B',allow_patterns=['Model_Lite/*','VAE_LTX/*','*.json','LICENSE*'])
snapshot_download('facebook/wav2vec2-base-960h',revision='22aad52d435eb6dbaf354bdad9b0da84ce7d6156',local_dir='models/wav2vec2-base-960h',allow_patterns=['*.json','pytorch_model.bin','*.txt'])
PY
command -v ffmpeg || (apt-get update && apt-get install -y ffmpeg)
python -m pip install aiohttp==3.12.15
curl -fL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /workspace/eco2/cloudflared
chmod +x /workspace/eco2/cloudflared
nohup /workspace/eco2/cloudflared tunnel --url http://127.0.0.1:8090 --no-autoupdate > /workspace/eco2/tunnel.log 2>&1 &
export PYTHONPATH="/workspace/flashhead:/workspace/eco2/lab"
python /workspace/eco2/lab/stream_server.py --lease /workspace/eco2/lab/runtime.json --image /workspace/eco2/lab/inputs/Sarah_original.png --checkpoints /workspace/flashhead/models/SoulX-FlashHead-1_3B --wav2vec /workspace/flashhead/models/wav2vec2-base-960h --secret-file /workspace/eco2/private/signing.key --log /workspace/eco2/stream_metrics.jsonl
