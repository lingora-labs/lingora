#!/bin/bash
# This file is run on instance start. Output in /var/log/onstart.log
# 2026-12-12 (CEO pt101u): only IMTalker 8092 + its quick tunnel. No 8091 (CUDA OOM), no idle watchdog.
# Lease is renewed automatically by ops_ctl.sh ensure-up.
bash /workspace/imtx/ops_ctl.sh ensure-up >> /var/log/onstart.log 2>&1
