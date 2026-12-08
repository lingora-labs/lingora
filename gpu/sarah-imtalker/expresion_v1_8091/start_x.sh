#!/bin/bash
# expresion-v1 (FlashHead Lite 512, warm reference) on port 8091 + quick tunnel + idle watchdog.
cd /workspace/eco2x
/venv/main/bin/python - <<'PY'
import json,time
now=time.time()
json.dump({"gpu":"NVIDIA GeForce RTX 4090","gpu_count":1,"gpu_hourly_usd":0.457,"max_billable_seconds":7200,"director_authorized_seconds":7200,"capacity_available":True,"balance_usd":1,"persistent_volumes":[],"lease_started_epoch":now,"director_waived_independent_precondition":True,"authorization_note":"Director t85u-t87u 2026-12-08: on-demand; idle watchdog stops (not destroys) the instance after ~10 min without sessions.","watchdog":{"armed":True,"action":"stop","terminate_at_epoch":now+7200}},open("/workspace/eco2x/runtime_x.json","w"))
PY
export HF_HOME=/workspace/.hf_home PYTHONPATH=/workspace/flashhead:/workspace/eco2x
pkill -f stream_server_x.py; pkill -f "cloudflared tunnel --url http://127.0.0.1:8091"; sleep 1
cd /workspace/flashhead
setsid nohup /venv/main/bin/python /workspace/eco2x/stream_server_x.py --lease /workspace/eco2x/runtime_x.json --image /workspace/eco2x/inputs/ref_sarah_expresion_v1.png --checkpoints /workspace/flashhead/models/SoulX-FlashHead-1_3B --wav2vec /workspace/flashhead/models/wav2vec2-base-960h --secret-file /workspace/eco2/private/signing.key --port 8091 --size 512 --jpeg-quality 80 --log /workspace/eco2x/stream_metrics.jsonl > /workspace/eco2x/server_x.log 2>&1 < /dev/null &
setsid nohup cloudflared tunnel --url http://127.0.0.1:8091 --no-autoupdate > /workspace/eco2x/tunnel_x.log 2>&1 < /dev/null &
pgrep -f idle_watchdog.py >/dev/null || setsid nohup /venv/main/bin/python /workspace/eco2x/idle_watchdog.py > /workspace/eco2x/watchdog.log 2>&1 < /dev/null &
sleep 8; grep -o "https://[a-z0-9-]*\.trycloudflare\.com" /workspace/eco2x/tunnel_x.log | head -1 > /workspace/eco2x/tunnel_url.txt; cat /workspace/eco2x/tunnel_url.txt
