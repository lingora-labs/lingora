"""CPU-only R12 probe. Preserve the upstream model and streaming math; device adaptation is isolated here."""
import os, time, json, pathlib, subprocess, sys
import numpy as np
import torch
import soundfile as sf
from PIL import Image
root=pathlib.Path(os.environ['R12_REPO'])
imt=pathlib.Path(os.environ['IMT_ROOT'])
out=pathlib.Path(os.environ['R12_OUT'])
assert not torch.cuda.is_available()
torch.set_num_threads(4)
# Adapt explicit CUDA device selections in an ephemeral upstream checkout.
# No CUDA availability spoofing or replacement of neural operators.
import re
def cpu_source(src):
    src=re.sub(r'(["\x27])cuda(?::\d+)?\1', '"cpu"',src)
    src=re.sub(r'\.cuda\(\s*\)', '.to("cpu")',src)
    src=src.replace('torch.cuda.synchronize()', 'None')
    return src
for p in imt.rglob('*.py'):
    if 'checkpoints' in p.parts: continue
    s=p.read_text()
    t=cpu_source(s)
    if t!=s:p.write_text(t)
# Explicit map_location for checkpoints saved on CUDA.
load=torch.load
def cpu_load(*a,**kw):
    if len(a)<2:kw['map_location']='cpu'
    kw.setdefault('weights_only',False)
    return load(*a,**kw)
torch.load=cpu_load
src=cpu_source((root/'gpu/sarah-imtalker/imtalker_8092/imt_engine.py').read_text())
src=src.replace("IMT='/workspace/IMTalker'",'IMT='+repr(str(imt)))
ns={'__name__':'r12_engine'}
import types
module=types.ModuleType('r12_engine');sys.modules[module.__name__]=module
exec(compile(src,'r12_cpu_engine','exec'),module.__dict__)
t0=time.monotonic()
base=module.IMTBase(str(root/'gpu/sarah-imtalker/shared/ref_sarah_expresion_v1.png'))
session=module.IMTSession(base,'r12',seed=121)
print('MODEL_READY_SECONDS',time.monotonic()-t0,flush=True)
speech,sr=sf.read(out/'speech.wav',dtype='float32')
assert sr==16000 and speech.ndim==1
pcm=np.concatenate([np.zeros(160000,dtype='float32'),speech[:160000]])
assert len(pcm)==320000
n=7680
frames=0
start=time.monotonic()
last=start
with open(out/'timing.jsonl','w',buffering=1) as log:
    for pos in range(0,len(pcm),n):
        chunk=pcm[pos:pos+n]
        future=pcm[pos+n:pos+2*n]
        block=session.push_complete_chunk(np.pad(chunk,(0,n-len(chunk))),lookahead=future)
        count=min(len(block.frames),500-frames)
        for frame in block.frames[:count]:
            Image.fromarray(frame).save(out/f'frame-{frames:06d}.png')
            frames+=1
            if frames%25==0:
                now=time.monotonic()
                record={'video_seconds':frames/25,'elapsed_seconds':now-start,'seconds_for_last_video_second':now-last,'frames':frames}
                print(json.dumps(record),flush=True);log.write(json.dumps(record)+'\n');last=now
        print('BLOCK',frames,block.model_ms,flush=True)
        if frames>=500:break
assert frames==500
