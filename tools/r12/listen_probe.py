"""R13 listening-mouth probe (DAE). Same upstream model and CPU adaptation as cpu_probe; only the audio guidance varies.
Renders 3 s of pure silence per variant and measures inner-lip gap (teeth visibility) and head/face motion."""
import os, json, pathlib, subprocess
src=pathlib.Path(os.environ['R12_REPO'],'tools/r12/cpu_probe.py').read_text().split("speech,sr=")[0]
exec(compile(src,'r12_prelude','exec'))
import numpy as np
from PIL import Image
FR=75;n=7680
VARIANTS=[('cfg1',1.0),('cfg2_base',2.0),('cfg0',0.0)]
try:
    import face_alignment
    fa=face_alignment.FaceAlignment(face_alignment.LandmarksType.TWO_D,device='cpu',flip_input=False)
except Exception as e:
    fa=None;print('NO_LANDMARKS',repr(e),flush=True)
res={}
odir=out/'listen';odir.mkdir(parents=True,exist_ok=True)
for name,cfg in VARIANTS:
    base.cfg.a_cfg_scale=cfg
    sess=module.IMTSession(base,name,seed=121)
    d=odir/name;d.mkdir(exist_ok=True);frames=[];k=0
    z=np.zeros(n,dtype='float32')
    while k<FR:
        blk=sess.push_complete_chunk(z,lookahead=z)
        for f in blk.frames[:FR-k]:
            Image.fromarray(f).save(d/f'f{k:04d}.png');frames.append(np.asarray(f));k+=1
    gaps=[];
    if fa is not None:
        for f in frames[::3]:
            try:
                L=fa.get_landmarks(f)
                if not L:continue
                p=L[0];io=np.linalg.norm(p[36]-p[45])
                g=np.mean([np.linalg.norm(p[a]-p[b]) for a,b in((61,67),(62,66),(63,65))])/io
                gaps.append(float(g))
            except Exception as e:print('lm_err',repr(e),flush=True)
    a=np.stack(frames).astype('int16');motion=float(np.abs(np.diff(a,axis=0)).mean())
    res[name]={'cfg':cfg,'frames':len(frames),'motion':motion,'gap_mean':float(np.mean(gaps)) if gaps else None,'gap_max':float(np.max(gaps)) if gaps else None,'gap_std':float(np.std(gaps)) if gaps else None,'n_landmarks':len(gaps)}
    print('VARIANT',name,json.dumps(res[name]),flush=True)
    subprocess.run(['ffmpeg','-v','error','-y','-framerate','25','-i',str(d/'f%04d.png'),'-c:v','libx264','-pix_fmt','yuv420p',str(odir/f'{name}.mp4')],check=True)
    subprocess.run(['ffmpeg','-v','error','-y','-ss','1.5','-i',str(odir/f'{name}.mp4'),'-frames:v','1',str(odir/f'{name}_mid.png')],check=True)
    for p in d.glob('*.png'):p.unlink()
(odir/'result.json').write_text(json.dumps(res,indent=1))
