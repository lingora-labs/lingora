#!/usr/bin/env bash
# Enciende Sarah expresion-v1 bajo demanda (Vast 64758901, RTX 4090). Uso: bash start_gpu.sh
set -euo pipefail
ID=64758901; SSHP="ssh -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -p 41477 root@82.67.110.96"
source /workspace/language_lab/eco2_venv/bin/activate; export VAST_API_KEY=$(cat ~/.config/vastai/vast_api_key)
vastai start instance $ID >/dev/null
for i in $(seq 1 60); do s=$(vastai show instance $ID --raw | python3 -c 'import json,sys;print(json.load(sys.stdin).get("actual_status"))'); [ "$s" = running ] && break; sleep 10; done
echo "estado: $s"; [ "$s" = running ] || { echo "no arrancó (posible host sin GPU libre)"; exit 1; }
for i in $(seq 1 30); do $SSHP true 2>/dev/null && break; sleep 5; done
$SSHP 'bash /workspace/eco2x/start_x.sh' >/dev/null 2>&1 || true
for i in $(seq 1 60); do U=$($SSHP 'cat /workspace/eco2x/tunnel_url.txt' 2>/dev/null | tr -d '\r\n'); H=$(curl -s -m 5 "$U/health" || true); echo "$H" | grep -q '"ready": true' && break; sleep 10; done
echo "URL: $U"; echo "health: $H"
echo "SIGUIENTE: si la URL cambió, actualizar SARAH_GPU_URL (Preview, rama ae/7-7-sol-6-1-evaluation-gemini-native-lab) y redesplegar esa rama."
