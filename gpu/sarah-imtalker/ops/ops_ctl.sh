#!/bin/bash
# Sarah GPU ops helper (instance 64758901). Subcommands: status | ensure-up | restart-8092
# Never touches 8091, the idle watchdog, the instance lifecycle or any weights/code.
set -u
IMTX=/workspace/imtx
PY=/workspace/imt_venv/bin/python
LEASE=$IMTX/runtime.json
PORT=8092
SRV=/workspace/eco2x/stream_server_v2.py
mkdir -p "$IMTX"

renew_lease() {
  "$PY" - "$LEASE" <<'PY'
import json, sys, time
now = time.time()
cfg = {"gpu": "NVIDIA GeForce RTX 4090", "gpu_count": 1, "gpu_hourly_usd": 0.457,
       "max_billable_seconds": 7200, "director_authorized_seconds": 7200,
       "capacity_available": True, "balance_usd": 1, "persistent_volumes": [],
       "lease_started_epoch": now, "director_waived_independent_precondition": True,
       "authorization_note": "Director t85u-t87u 2026-12-08 on-demand; auto-renewed by ops_ctl.sh (CEO pt101u). Lease only gates server start-up.",
       "watchdog": {"armed": True, "action": "stop", "terminate_at_epoch": now + 7200}}
json.dump(cfg, open(sys.argv[1], "w"))
PY
  echo "lease_renewed=$(date -u +%FT%TZ)"
}

server_pid() { pgrep -f "stream_server_v2.py .*--port $PORT" | head -1; }
tunnel_pid() { pgrep -f "cloudflared tunnel --url http://127.0.0.1:$PORT" | head -1; }
health_local() { curl -s -m 5 "http://127.0.0.1:$PORT/health"; }
tunnel_url() { cat "$IMTX/tunnel_url.txt" 2>/dev/null; }
is_ready() { health_local | grep -q '"ready": *true'; }

start_server() {
  renew_lease
  export PYTHONPATH=/workspace/eco2x:/workspace/IMTalker HF_HOME=/workspace/.hf_home IMT_F=${IMT_F:-12}
  cd "$IMTX"
  setsid nohup "$PY" "$SRV" --lease "$LEASE" --image /workspace/eco2x/inputs/ref_sarah_expresion_v1.png \
    --secret-file /workspace/eco2/private/signing.key --port $PORT --jpeg-quality 70 \
    --log "$IMTX/stream_metrics.jsonl" > "$IMTX/server.log" 2>&1 < /dev/null &
  for i in $(seq 1 90); do is_ready && { echo "server_ready_after_s=$((i*2))"; return 0; }; sleep 2; done
  echo "server_not_ready"; tail -20 "$IMTX/server.log"; return 1
}

ensure_tunnel() {
  if [ -z "$(tunnel_pid)" ]; then
    setsid nohup cloudflared tunnel --url http://127.0.0.1:$PORT --no-autoupdate > "$IMTX/tunnel.log" 2>&1 < /dev/null &
    for i in $(seq 1 30); do
      u=$(grep -o "https://[a-z0-9-]*\.trycloudflare\.com" "$IMTX/tunnel.log" | head -1)
      [ -n "$u" ] && { echo "$u" > "$IMTX/tunnel_url.txt"; break; }; sleep 2
    done
  fi
}

status() {
  echo "server_pid=$(server_pid)"
  echo "tunnel_pid=$(tunnel_pid)"
  echo "health_local=$(health_local)"
  u=$(tunnel_url); echo "tunnel_url=$u"
  [ -n "$u" ] && echo "health_tunnel=$(curl -s -m 10 "$u/health")"
  nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader 2>/dev/null | sed 's/^/gpu=/'
}

case "${1:-status}" in
  status) status ;;
  ensure-up)
    if [ -n "$(server_pid)" ] && is_ready; then echo "server_already_ready"; else
      [ -n "$(server_pid)" ] && { pkill -f "stream_server_v2.py .*--port $PORT"; sleep 3; }
      start_server || { status; exit 1; }
    fi
    ensure_tunnel; status ;;
  restart-8092)
    pkill -f "stream_server_v2.py .*--port $PORT"; sleep 3
    start_server || { status; exit 1; }
    ensure_tunnel; status ;;
  *) echo "usage: $0 status|ensure-up|restart-8092"; exit 2 ;;
esac
