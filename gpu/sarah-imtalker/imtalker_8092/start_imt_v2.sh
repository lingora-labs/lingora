#!/bin/bash
# IMTalker bench server (port 8092) + own quick tunnel. Does not touch 8091 (expresion-v1) nor ECO 2.
mkdir -p /workspace/imtx && cd /workspace/imtx
cp /workspace/eco2x/runtime_x.json /workspace/imtx/runtime.json
export PYTHONPATH=/workspace/eco2x:/workspace/IMTalker HF_HOME=/workspace/.hf_home
IMT_F=${IMT_F:-12} setsid nohup /workspace/imt_venv/bin/python /workspace/eco2x/stream_server_v2.py --lease /workspace/imtx/runtime.json --image /workspace/eco2x/inputs/ref_sarah_expresion_v1.png --secret-file /workspace/eco2/private/signing.key --port 8092 --jpeg-quality 70 --log /workspace/imtx/stream_metrics.jsonl > /workspace/imtx/server.log 2>&1 < /dev/null &
pgrep -f "tunnel --url http://127.0.0.1:8092" >/dev/null || setsid nohup cloudflared tunnel --url http://127.0.0.1:8092 --no-autoupdate > /workspace/imtx/tunnel.log 2>&1 < /dev/null &
sleep 8; grep -o "https://[a-z0-9-]*\.trycloudflare\.com" /workspace/imtx/tunnel.log | head -1 > /workspace/imtx/tunnel_url.txt; cat /workspace/imtx/tunnel_url.txt
