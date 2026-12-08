#!/bin/bash
# This file is run on instance start. Output in /var/log/onstart.log

bash /workspace/eco2x/start_x.sh >> /var/log/onstart.log 2>&1
