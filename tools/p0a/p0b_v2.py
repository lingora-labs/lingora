"""V2.0 frozen candidate: ZIPA phone alignment + V1 acoustic measures.
No normative stress, stress head, coaching, or calibrated probabilities used for decision.
Reference text is required to align; not a free-conversation recognizer.
"""
import numpy as np
from scipy.signal import find_peaks
from pronunciada.acoustic import AcousticModel
from pronunciada.align import score_reference
from pronunciada.audio import load_audio
from pronunciada.text import get_g2p
class Detector:
    def __init__(self):
        self.model=AcousticModel(precision='q4',threads=2)
        self.g2p=get_g2p('es')
    def detect(self,path,word,syllables):
        fail=lambda reason:dict(status='inconclusive',reason=reason,heard_index=None)
        x=load_audio(str(path)).astype(float)
        if len(x)<1600 or not np.isfinite(x).all() or np.max(np.abs(x))<=0:return fail('invalid_audio')
        x=x/np.max(np.abs(x))
        ref=self.g2p(word)
        if len(ref.words)!=1 or len(ref.syllables)!=syllables:return fail('reference_syllables')
        for sy in ref.syllables:sy.stress=None
        ref.validate()
        # Fixed silence padding avoids lost word-edge tokens. Alignment only.
        pad=3200
        ev=score_reference(self.model.posteriors(np.pad(x.astype(np.float32),(pad,pad))),ref)
        if not np.isfinite(ev.L_can) or ev.L_can<=-1e5:return fail('alignment_impossible')
        spans=[]
        for sy in ref.syllables:
            idx=[i for i in range(*sy.phones) if ref.phones[i].is_nucleus]
            if len(idx)!=1:return fail('reference_nucleus')
            s=ev.slots[idx[0]]
            if s.end_frame<=s.start_frame or s.alt_index<0:return fail('missing_aligned_nucleus')
            a=.02*s.start_frame+.03-pad/16000;b=.02*s.end_frame+.03-pad/16000
            a,b=max(0.,a),min(len(x)/16000,b)
            if b<=a:return fail('nucleus_outside_audio')
            spans.append((a,b))
        if any(a[1]>b[0]+1e-6 for a,b in zip(spans,spans[1:])):return fail('overlapping_nuclei')
        hop=160;width=400
        frames=np.array([x[i:i+width] for i in range(0,len(x)-width+1,hop)])
        if len(frames)<10:return fail('too_short')
        rms=np.sqrt(np.mean(frames**2,axis=1));peak=float(max(rms))
        times=(np.arange(len(rms))*hop+width/2)/16000
        data=[]
        for j,(start,end) in enumerate(spans):
            left=0 if j==0 else int(np.searchsorted(times,(spans[j-1][1]+start)/2))
            right=len(rms)-1 if j==len(spans)-1 else int(np.searchsorted(times,(end+spans[j+1][0])/2))-1
            candidates=np.flatnonzero((times>=start-.02)&(times<=end+.02)&(np.arange(len(rms))>=left)&(np.arange(len(rms))<=right))
            if not len(candidates):return fail('no_nucleus_frames')
            p=int(candidates[np.argmax(rms[candidates])])
            if rms[p]<.18*peak:return fail('weak_nucleus')
            a=b=p
            while a>left and rms[a-1]>=rms[p]*.35:a-=1
            while b<right and rms[b+1]>=rms[p]*.35:b+=1
            pitches=[]
            for i in range(a,b+1):
                seg=x[max(0,i*hop-40):i*hop+600];seg=seg-seg.mean()
                if len(seg)<400 or np.sqrt(np.mean(seg**2))<peak*.08:continue
                corr=np.correlate(seg,seg,mode='full')[len(seg)-1:];corr=corr/max(corr[0],1e-9)
                cand,_=find_peaks(corr[40:231]);cand=cand+40
                if not len(cand):continue
                lag=int(cand[np.argmax(corr[cand])])
                if corr[lag]>=.45:pitches.append(16000/lag)
            if len(pitches)<2:return fail('pitch_unavailable')
            data.append([float((b-a+1)*10),float(np.sqrt(np.mean(rms[a:b+1]**2))),float(np.median(pitches))])
        feat=np.log(np.array(data));z=(feat-feat.mean(axis=0))/np.maximum(feat.std(axis=0),.07)
        score=z@np.array([.50,.15,.35]);order=np.argsort(score);margin=float(score[order[-1]]-score[order[-2]])
        return dict(status='observed' if margin>=.25 else 'inconclusive',heard_index=int(order[-1]+1) if margin>=.25 else None,margin=round(margin,3),scores=np.round(score,3).tolist(),nucleus_spans=spans)
