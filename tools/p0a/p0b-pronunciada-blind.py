# Frozen adapter: no tuning, no label access; read native posterior from original stress head.
import json, math, time
from pathlib import Path
from pronunciada import Scorer
from pronunciada.prosody import ProsodyScorer
captured=[]
original=ProsodyScorer.score
def observed(self,*a,**kw):
    out=original(self,*a,**kw)
    for item in out:
        if item.get('stress_dist') is not None:
            captured.append([float(x) for x in item['stress_dist']])
    return out
ProsodyScorer.score=observed
scorer=Scorer('es',precision='q4',threads=2)
rows=[]
for c in json.loads(Path('/input/bank/blind.json').read_text()):
    captured.clear()
    t=time.perf_counter()
    row={'file':c['file'],'heard_index':None,'status':'inconclusive'}
    try:
        scorer.score('/input/bank/'+c['file'], c['word'])
        ds=[p for p in captured if len(p)==c['syllables'] and all(math.isfinite(x) and 0<=x<=1 for x in p) and abs(sum(p)-1)<1e-4]
        unique={tuple(round(x,8) for x in p) for p in ds}
        if len(unique)==1:
            p=list(next(iter(unique)));order=sorted(range(len(p)),key=lambda i:p[i],reverse=True)
            margin=p[order[0]]-p[order[1]]
            row.update(distribution=p,margin=margin)
            if margin>=.25:
                row.update(status='observed',heard_index=order[0]+1)
        else:row['reason']='missing_or_conflicting_distribution'
    except Exception as e:
        row['reason']='scoring_exception'
        row['exception_type']=type(e).__name__
    row['elapsed_ms']=round((time.perf_counter()-t)*1000,1)
    rows.append(row)
Path('/output/predictions.json').write_text(json.dumps(rows,indent=2)+'\n')
