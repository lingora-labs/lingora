import json
from pathlib import Path
import sys
import time
from lease import gate
root=Path(__file__).resolve().parents[1]
config=json.loads((root/'config/preflight.json').read_text())
result={'observed_at_epoch':time.time(),'event':'preflight_executed',**gate(config),
        'gpu_created':False,'billable_seconds':0,'reason_source':'observed_RunPod_console_and_unarmed_watchdog'}
(root/'logs/preflight.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result))
sys.exit(0 if result['allowed'] else 78)
