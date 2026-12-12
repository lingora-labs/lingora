"""P0-B local stress detector, isolated monosyllable-nucleus groups in isolated words.
Development calibration: six espeak es-la, 145 wpm words. NOT a blind validation.
No normative stress input in detect(). Inconclusive fails conservative evaluation.
Requires numpy/scipy; no model/API.
"""
import numpy as np
from scipy.io import wavfile
from scipy.signal import find_peaks, resample_poly
from math import gcd
import json, argparse
from pathlib import Path

def detect(path, syllables):
    fs,x=wavfile.read(path)
    if x.ndim!=1:return {'status':'inconclusive','reason':'mono_required'}
    x=x.astype(float)
    if not len(x) or not np.isfinite(x).all() or max(abs(x))==0:return {'status':'inconclusive','reason':'invalid_audio'}
    x=x/max(abs(x));g=gcd(fs,16000);x=resample_poly(x,16000//g,fs//g);fs=16000
    hop=160;width=400
    frames=np.array([x[i:i+width] for i in range(0,len(x)-width+1,hop)])
    if len(frames)<10:return {'status':'inconclusive','reason':'too_short'}
    rms=np.sqrt(np.mean(frames**2,axis=1));peak=float(max(rms))
    peaks,_=find_peaks(rms,distance=9,prominence=peak*.10,height=peak*.18)
    if len(peaks)!=syllables:return {'status':'inconclusive','reason':'nucleus_count','nuclei':len(peaks)}
    data=[]
    for j,p in enumerate(peaks):
        left=0 if j==0 else int((peaks[j-1]+p)/2);right=len(rms)-1 if j==len(peaks)-1 else int((p+peaks[j+1])/2)
        a=b=int(p)
        while a>left and rms[a-1]>=rms[p]*.35:a-=1
        while b<right and rms[b+1]>=rms[p]*.35:b+=1
        pitches=[]
        for i in range(a,b+1):
            seg=x[max(0,i*hop-40):i*hop+600];seg=seg-seg.mean()
            if len(seg)<400 or np.sqrt(np.mean(seg**2))<peak*.08:continue
            corr=np.correlate(seg,seg,mode='full')[len(seg)-1:];corr=corr/max(corr[0],1e-9)
            candidates,_=find_peaks(corr[40:231]);candidates=candidates+40
            if not len(candidates):continue
            lag=int(candidates[np.argmax(corr[candidates])])
            if corr[lag]>=.45:pitches.append(fs/lag)
        if len(pitches)<2:return {'status':'inconclusive','reason':'pitch_unavailable','syllable':j+1}
        data.append([float((b-a+1)*10),float(np.sqrt(np.mean(rms[a:b+1]**2))),float(np.median(pitches))])
    features=np.log(np.array(data));scale=features.std(axis=0);z=(features-features.mean(axis=0))/np.maximum(scale,.07)
    score=z@np.array([.50,.15,.35]);order=np.argsort(score);margin=float(score[order[-1]]-score[order[-2]])
    return {'status':'observed' if margin>=.25 else 'inconclusive','heard_index':int(order[-1]+1) if margin>=.25 else None,'margin':round(margin,3),'features':np.round(data,3).tolist(),'scores':np.round(score,3).tolist()}

def evaluate(manifest, root):
    rows=[]
    for clip in manifest['clips']:
        d=detect(root/clip['file'],clip['syllables'])
        actual_error=clip['actual_stress']!=clip['normative_stress']
        predicted_error=d.get('heard_index')!=clip['normative_stress'] if d['status']=='observed' else None
        rows.append({**clip,'actual_error':actual_error,'predicted_error':predicted_error,**d})
    def metrics(rs):
        pos=[r for r in rs if r['actual_error']];neg=[r for r in rs if not r['actual_error']]
        tp=sum(r['predicted_error'] is True for r in pos);fp=sum(r['predicted_error'] is True for r in neg)
        up=sum(r['predicted_error'] is None for r in pos);un=sum(r['predicted_error'] is None for r in neg)
        return {'n':len(rs),'positive':len(pos),'negative':len(neg),'tp':tp,'fp':fp,'fn':len(pos)-tp-up,'tn':len(neg)-fp-un,'inconclusive_error':up,'inconclusive_correct':un,'sensitivity':tp/len(pos) if pos else None,'false_alarm':fp/len(neg) if neg else None,'conservative_false_alarm':(fp+un)/len(neg) if neg else None,'coverage':sum(r['predicted_error'] is not None for r in rs)/len(rs) if rs else None}
    summary=metrics(rows);speakers=sorted(set(r['speaker'] for r in rows))
    independent=manifest.get('source')=='human_independent_consented' and manifest.get('labels_verified_independently') is True and len(speakers)>=3 and len(rows)>=40 and all(any(r['speaker']==s and r['actual_error'] for r in rows) and any(r['speaker']==s and not r['actual_error'] for r in rows) for s in speakers)
    gate=bool(independent and summary['sensitivity']>=.8 and summary['conservative_false_alarm']<=.1)
    return {'scope':manifest['source'],'human_gate_eligible':independent,'human_gate_pass':gate,'thresholds':{'min_clips':40,'min_speakers':3,'sensitivity':.8,'max_conservative_false_alarm':.1},'summary':summary,'per_speaker':{s:metrics([r for r in rows if r['speaker']==s]) for s in speakers},'rows':rows}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('manifest');p.add_argument('out');args=p.parse_args()
    f=Path(args.manifest);out=evaluate(json.loads(f.read_text()),f.parent);Path(args.out).write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
    print('P0B_DETECTOR '+json.dumps({k:v for k,v in out.items() if k!='rows'},ensure_ascii=False))
    for row in out['rows']:print('P0B_CLIP '+json.dumps({k:v for k,v in row.items() if k not in ['features','scores']},ensure_ascii=False))
