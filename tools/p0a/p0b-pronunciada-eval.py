import hashlib,json,sys,math,statistics
from pathlib import Path
bank=Path(sys.argv[1]);stage=Path(sys.argv[2]);out=Path(sys.argv[3])
sha=lambda b:hashlib.sha256(b).hexdigest()
manifest=bank/'manifest.json'
assert sha(manifest.read_bytes())=='6bcda1e8650ea03f46417ad544268318ebd0141ba34e8d6f7ca5449abddce6af'
files=sorted(bank.glob('clip-*.wav'))
assert len(files)==24 and sha(b''.join(hashlib.sha256(p.read_bytes()).digest() for p in files))=='12fa3f0c176d00701f8ab5b7648a71d457f1c27f2148cce0625448a963a1c257'
clips=json.loads(manifest.read_text())['clips']
if sys.argv[4]=='prepare':
    import shutil
    stage.mkdir(parents=True,exist_ok=True)
    for f in files:shutil.copyfile(f,stage/f.name)
    (stage/'blind.json').write_text(json.dumps([{k:c[k] for k in ('file','word','syllables')} for c in clips]))
    sys.exit(0)
rows=json.loads((out/'predictions.json').read_text())
assert len(rows)==24 and len({x['file'] for x in rows})==24
pred={x['file']:x for x in rows};results=[]
for c in clips:
    r=pred[c['file']];p=r.get('distribution');heard=None
    if isinstance(p,list) and len(p)==c['syllables'] and all(type(x) in (int,float) and math.isfinite(x) and 0<=x<=1 for x in p) and abs(sum(p)-1)<1e-4:
        order=sorted(range(len(p)),key=lambda i:p[i],reverse=True)
        if p[order[0]]-p[order[1]]>=.25:heard=order[0]+1
    assert heard==r.get('heard_index')
    actual=c['actual_stress']!=c['normative_stress']
    predicted=heard!=c['normative_stress'] if heard else None
    results.append({**c,'heard_index':heard,'actual_error':actual,'predicted_error':predicted,'distribution':p,'elapsed_ms':r.get('elapsed_ms')})
def metrics(rs):
    pos=[r for r in rs if r['actual_error']];neg=[r for r in rs if not r['actual_error']]
    tp=sum(r['predicted_error'] is True for r in pos);fp=sum(r['predicted_error'] is True for r in neg)
    up=sum(r['predicted_error'] is None for r in pos);un=sum(r['predicted_error'] is None for r in neg)
    return dict(n=len(rs),tp=tp,fp=fp,fn=len(pos)-tp-up,tn=len(neg)-fp-un,inconclusive_error=up,inconclusive_correct=un,sensitivity=tp/len(pos),false_alarm=fp/len(neg),conservative_false_alarm=(fp+un)/len(neg),coverage=(len(rs)-up-un)/len(rs),exact_index_correct=sum(r['heard_index']==r['actual_stress'] for r in rs))
summary=metrics(results)
report={'scope':'synthetic_only','source_artifact':16612719054,'source_commit':'8005a6295f2365088f6d562f9f613992b0091b73','model_sha256':'17156f4e9342140d795fc24f65637a51109a0c5f4958771801f5fbfa4dc042d5','margin':.25,'summary':summary,'synthetic_gate_pass':summary['sensitivity']>=.8 and summary['conservative_false_alarm']<=.1,'human_gate_pass':False,'v1_original':json.loads((bank/'report.json').read_text())['summary'],'per_word':{w:metrics([r for r in results if r['word']==w]) for w in sorted({r['word'] for r in results})},'rows':results}
(out/'comparison.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print('P0B_PRONUNCIADA '+json.dumps({k:v for k,v in report.items() if k!='rows'},ensure_ascii=False))
