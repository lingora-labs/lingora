#!/bin/bash
setsid nohup /venv/main/bin/python /workspace/eco2x/idle_watchdog.py >> /workspace/eco2x/watchdog.log 2>&1 < /dev/null &
