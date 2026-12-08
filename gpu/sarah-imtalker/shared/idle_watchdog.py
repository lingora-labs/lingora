"""Stops (never destroys) this Vast instance after IDLE_S seconds without an open session, session log activity, GPU work or a fresh /workspace/eco2x/keepalive touch.
Uses the instance-scoped CONTAINER_API_KEY that Vast injects into the container."""
import json,os,time,urllib.request,subprocess
IDLE_S=int(os.environ.get('IDLE_S','600')); LOG='/workspace/eco2x/stream_metrics.jsonl'
iid=os.environ.get('CONTAINER_ID') or open('/proc/1/environ','rb').read().split(b'CONTAINER_ID=')[1].split(b'\0')[0].decode()
key=os.environ.get('CONTAINER_API_KEY') or open('/proc/1/environ','rb').read().split(b'CONTAINER_API_KEY=')[1].split(b'\0')[0].decode()
boot=time.time()
def last_activity():
    t=boot
    try: t=max(t,os.path.getmtime(LOG))
    except OSError: pass
    try: t=max(t,os.path.getmtime('/workspace/eco2x/keepalive'))  # operator work in progress
    except OSError: pass
    try:
        u=int(subprocess.run(['nvidia-smi','--query-gpu=utilization.gpu','--format=csv,noheader,nounits'],capture_output=True,text=True).stdout.split()[0])
        if u>=20: t=time.time()  # GPU work (benchmarks) counts as activity
    except Exception: pass
    try:
        h=json.load(urllib.request.urlopen('http://127.0.0.1:8091/health',timeout=5))
        if h.get('busy'): t=time.time()
    except Exception: pass
    return t
while True:
    idle=time.time()-last_activity()
    if idle>IDLE_S:
        print(json.dumps({'at':time.time(),'event':'idle_stop','idle_s':int(idle)}),flush=True)
        req=urllib.request.Request(f'https://console.vast.ai/api/v0/instances/{iid}/',data=json.dumps({'state':'stopped'}).encode(),method='PUT',headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'})
        try: print(urllib.request.urlopen(req,timeout=20).read()[:200],flush=True)
        except Exception as e: print('stop_failed',type(e).__name__,flush=True)
        time.sleep(120)
    time.sleep(30)
