#!/usr/bin/env python3
"""Measure the actual CI contrast WAVs using eSpeak phone boundaries and PCM.
No network, models, or dependencies beyond libespeak and Python stdlib.
Boundaries are synthesizer-derived, not human forced alignment.
"""
import ctypes as c, ctypes.util, hashlib, json, math, pathlib, statistics, sys, wave, array
src=pathlib.Path(sys.argv[1]); out=pathlib.Path(sys.argv[2]); out.mkdir(parents=True,exist_ok=True)
class ID(c.Union): _fields_=[('number',c.c_int),('name',c.c_char_p),('string',c.c_char*8)]
class Event(c.Structure): _fields_=[('type',c.c_int),('uid',c.c_uint),('text_position',c.c_int),('length',c.c_int),('audio_position',c.c_int),('sample',c.c_int),('user_data',c.c_void_p),('id',ID)]
lib=c.CDLL(ctypes.util.find_library('espeak'))
CB=c.CFUNCTYPE(c.c_int,c.POINTER(c.c_short),c.c_int,c.POINTER(Event))
if lib.espeak_Initialize(2,0,None,1)<=0: raise RuntimeError('espeak_init')
events=[]
@CB
def cb(w,n,e):
    i=0
    while e[i].type:
        x=e[i]
        if x.type==7: events.append((x.audio_position,x.text_position,x.id.string.decode('ascii','replace')))
        i+=1
    return 0
lib.espeak_SetSynthCallback(cb)
assert lib.espeak_SetVoiceByName(b'es-la')==0
assert lib.espeak_SetParameter(1,145,0)==0
assert lib.espeak_SetParameter(2,100,0)==0
def pitch(x):
    # 8kHz, normalized autocorrelation. Report only voiced windows with a strong peak.
    y=[sum(x[i:i+6])/6 for i in range(0,len(x)-5,6)]
    f=[]
    for i in range(0,len(y)-319,80):
        z=y[i:i+320]; m=sum(z)/len(z); z=[v-m for v in z]
        if sum(v*v for v in z)/len(z)<100**2: continue
        scores={}
        for lag in range(19,115):
            a=z[:-lag]; b=z[lag:]
            den=math.sqrt(sum(v*v for v in a)*sum(v*v for v in b))
            scores[lag]=sum(v*w for v,w in zip(a,b))/den if den else 0
        peaks=[k for k in range(20,114) if scores[k]>=scores[k-1] and scores[k]>=scores[k+1] and scores[k]>=.7]
        if peaks:
            best=max(scores[k] for k in peaks)
            f.append(8000/min(k for k in peaks if scores[k]>=.9*best))
    return round(statistics.median(f),1) if f else None
def measure(data,a,b):
    x=data[round(a*48):round(b*48)]
    rms=math.sqrt(sum(v*v for v in x)/max(1,len(x)))
    return {'startMs':a,'endMs':b,'durationMs':b-a,'rmsDbFS':round(20*math.log10(max(rms,1)/32768),2),'medianF0Hz':pitch(x)}
report={'method':'eSpeak phoneme-event boundaries on post-limiter 48k PCM; RMS is relative dBFS, F0 is voiced-window estimate, not a validated stress classifier','historicalExactFilesAvailable':False,'fixtures':[]}
for i,word,expected in [(12,'favórita',2),(13,'favorita',3)]:
    events.clear()
    s=('Ahora voy a repetir la palabra '+word+', otra vez, '+word+'.').encode()
    assert lib.espeak_Synth(s,len(s)+1,0,1,0,1,None,None)==0
    lib.espeak_Synchronize()
    p=src/f'student{i}.wav'
    with wave.open(str(p),'rb') as w:
        assert (w.getframerate(),w.getnchannels(),w.getsampwidth())==(48000,1,2)
        samples=array.array('h',w.readframes(w.getnframes()))
    if sys.byteorder!='little': samples.byteswap()
    reps=[]
    for j in range(len(events)-8):
        seq=events[j:j+9]; names=[z[2] for z in seq]
        if names[:8]!=['f','a','B','O','**','i','t','a']: continue
        t=[z[0] for z in seq]
        if t[-1]*48>len(samples): raise RuntimeError('boundary_outside_wav')
        # Syllables fa / vo / ri / ta, plus each vowel nucleus separately.
        reps.append([{'syllable':k+1,'segment':measure(samples,t[a],t[b]),'vowel':measure(samples,t[a+1],t[b])} for k,(a,b) in enumerate([(0,2),(2,4),(4,6),(6,8)])])
    if len(reps)!=2: raise RuntimeError('expected_two_occurrences')
    report['fixtures'].append({'fixture':i,'label':word,'expectedStressIndex':expected,'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'durationMs':round(len(samples)/48),'occurrences':reps})
report['durationContrastBothRepetitions']=all(all(r[f['expectedStressIndex']-1]['vowel']['durationMs']>r[2 if f['expectedStressIndex']==2 else 1]['vowel']['durationMs'] for r in f['occurrences']) for f in report['fixtures'])
(out/'signal.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(report,ensure_ascii=False))
if not report['durationContrastBothRepetitions']: sys.exit(1)
