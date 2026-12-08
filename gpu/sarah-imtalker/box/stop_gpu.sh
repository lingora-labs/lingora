#!/usr/bin/env bash
# Apaga (STOP, nunca destroy) la GPU de Sarah. Uso: bash stop_gpu.sh
set -euo pipefail
source /workspace/language_lab/eco2_venv/bin/activate; export VAST_API_KEY=$(cat ~/.config/vastai/vast_api_key)
vastai stop instance 64758901 && vastai show instance 64758901 --raw | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d.get("actual_status"),d.get("intended_status"))'
