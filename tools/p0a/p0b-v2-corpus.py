"""Exploratory human speech contrast test; no identity resolution, no audio publication.
Fixed selection before running V1. Lexical labels are not independent acoustic adjudication.
"""
import csv, io, json, hashlib, pathlib, tarfile, urllib.request, urllib.parse, subprocess, tempfile, random, collections, sys, time
import importlib.util
spec=importlib.util.spec_from_file_location('frozen_v1',pathlib.Path(__file__).with_name('p0b-stress-detector.py'))
v1=importlib.util.module_from_spec(spec);spec.loader.exec_module(v1)
PAIRS=[('canto','cantó',2,1,2),('paso','pasó',2,1,2),('caso','casó',2,1,2),('tomo','tomó',2,1,2),('miro','miró',2,1,2),('hablo','habló',2,1,2),('trabajo','trabajó',3,2,3),('termino','terminó',3,2,3),('término','termino',3,1,2),('público','publico',3,1,2),('publico','publicó',3,2,3),('camino','caminó',3,2,3),('llego','llegó',2,1,2),('cambio','cambió',2,1,2),('compro','compró',2,1,2),('llevo','llevó',2,1,2),('dejo','dejó',2,1,2),('llamo','llamó',2,1,2),('uso','usó',2,1,2),('paro','paró',2,1,2),('peso','pesó',2,1,2),('trato','trató',2,1,2),('bailo','bailó',2,1,2),('salto','saltó',2,1,2),('gasto','gastó',2,1,2),('regreso','regresó',3,2,3),('estudio','estudió',3,2,3),('visito','visitó',3,2,3),('cocino','cocinó',3,2,3)]
BASE='https://huggingface.co/datasets/MLCommons/ml_spoken_words/resolve/'
API='https://huggingface.co/api/datasets/MLCommons/ml_spoken_words'
def get(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'LINGORA-research/1.0'}),timeout=60)
def small(url,limit):
    with get(url) as f:
        b=f.read(limit+1)
    if len(b)>limit:raise RuntimeError('metadata_size_limit')
    return b
sha=lambda b:hashlib.sha256(b).hexdigest()
def canon(s):return str(s).strip().replace('\\','/').strip('./').replace('/','_')
def metrics(rows):
    pos=[r for r in rows if r['actual_error']];neg=[r for r in rows if not r['actual_error']]
    tp=sum(r['predicted_error'] is True for r in pos);fp=sum(r['predicted_error'] is True for r in neg)
    up=sum(r['predicted_error'] is None for r in pos);un=sum(r['predicted_error'] is None for r in neg)
    return {'n':len(rows),'positive':len(pos),'negative':len(neg),'tp':tp,'fp':fp,'tn':len(neg)-fp-un,'fn':len(pos)-tp-up,'inconclusive_error':up,'inconclusive_correct':un,'sensitivity':tp/len(pos) if pos else None,'false_alarm':fp/len(neg) if neg else None,'conservative_false_alarm':(fp+un)/len(neg) if neg else None,'coverage':(len(rows)-up-un)/len(rows) if rows else None,'exact_heard':sum(r['heard_index']==r['actual_stress'] for r in rows)}
def main():
    from p0b_v2 import Detector
    split=sys.argv[1] if len(sys.argv)>1 else 'test'
    assert split in ('test','validation','dev')
    revision='0bc9df68e92fd6bb54176bf7eb29e2b9e97cb218'
    root=BASE+revision+'/data/'
    print('MSWC_REVISION '+revision,flush=True)
    meta=small(root+'splits/es/splits.tar.gz',100_000_000)
    print('MSWC_METADATA '+json.dumps({'sha256':sha(meta),'bytes':len(meta)}),flush=True)
    words={w for a,b,*_ in PAIRS for w in (a,b)}
    by=collections.defaultdict(list);valids=collections.Counter()
    with tarfile.open(fileobj=io.BytesIO(meta),mode='r:gz') as tar:
        for f in tar:
            if not f.isfile() or pathlib.PurePosixPath(f.name).name!=split+'.csv':continue
            reader=csv.reader(io.TextIOWrapper(tar.extractfile(f),encoding='utf-8-sig'))
            header=next(reader);print('MSWC_HEADER '+json.dumps(header),flush=True)
            if len(header)!=5:raise RuntimeError('schema_unexpected')
            for row in reader:
                if len(row)!=5:continue
                path,word,valid,speaker,gender=row
                valids[valid]+=1
                if word.casefold() not in words or valid.strip().lower() not in {'true','1','yes','valid'} or not speaker.strip() or speaker.strip().lower() in {'none','nan','na','unknown'}:continue
                by[word.casefold(),speaker].append(path)
    print('MSWC_COUNTS '+json.dumps({'valid_flags':dict(valids),'keywords':{w:sum(len(v) for (x,s),v in by.items() if x==w) for w in sorted(words)},'speakers':len({s for w,s in by})},ensure_ascii=False),flush=True)
    # Match same speaker and segmental word pair. Do not use audio features or detector output.
    options=[]
    for a,b,n,i,j in PAIRS:
        sa={s for w,s in by if w==a};sb={s for w,s in by if w==b}
        for s in sorted(sa&sb):
            options.append((a,b,n,i,j,s))
    rng=random.Random(20261212);rng.shuffle(options)
    chosen=[];used=set();per_s=collections.Counter();per_pair=collections.Counter()
    for a,b,n,i,j,s in options:
        if per_s[s]>=4 or per_pair[a,b]>=4:continue
        aa=sorted(by[a,s]);bb=sorted(by[b,s])
        pa=next((x for x in aa if canon(x) not in used),None)
        pb=next((x for x in bb if canon(x) not in used),None)
        if not pa or not pb:continue
        used.update([canon(pa),canon(pb)]);per_s[s]+=1;per_pair[a,b]+=1
        chosen.append((a,b,n,i,j,s,pa,pb))
        if len(chosen)>=30:break
    print('MSWC_MATCHED '+json.dumps({'available_pairs':len(options),'selected_pairs':len(chosen),'speakers':len(per_s),'pair_types':len(per_pair)}),flush=True)
    if not chosen:raise RuntimeError('no_same_speaker_pairs')
    # Reference first word for both members of each pair. The second is a valid other word,
    # serving as a controlled reference mismatch, not a learner's real error.
    targets={}
    for idx,(a,b,n,i,j,s,pa,pb) in enumerate(chosen):
        for k,(word,actual,path) in enumerate([(a,i,pa),(b,j,pb)]):
            key=canon(path);targets[key]={'id':f'pair-{idx+1:02d}-{k+1}','pair':idx+1,'reference':a,'spoken_word_label':word,'syllables':n,'normative_stress':i,'actual_stress':actual,'speaker':f'S{list(per_s).index(s)+1:02d}'}
    # Match archive member names to flattened split paths, no extraction of paths.
    aliases={}
    for k in targets:
        for a in (k,pathlib.PurePosixPath(k).stem):
            if a in aliases and aliases[a]!=k:aliases[a]=None
            else:aliases[a]=k
    nfiles=int(small(root+f'opus/es/{split}/n_files.txt',100).decode().strip())
    print('MSWC_ARCHIVES '+str(nfiles),flush=True)
    if not 1<=nfiles<=80:raise RuntimeError('archive_count_limit')
    found={};bytes_audio=0
    with tempfile.TemporaryDirectory() as td:
        for idx in range(nfiles):
            if len(found)==len(targets):break
            url=root+f'opus/es/{split}/audio/{idx}.tar.gz'
            with get(url) as f:
                with tarfile.open(fileobj=f,mode='r|gz') as tar:
                    for member in tar:
                        if not member.isfile():continue
                        name=canon(member.name)
                        key=aliases.get(name) or aliases.get(pathlib.PurePosixPath(name).stem) or aliases.get(pathlib.PurePosixPath(member.name).name) or aliases.get(pathlib.PurePosixPath(member.name).stem)
                        if key is None or key in found or not 0<member.size<=1_000_000:continue
                        data=tar.extractfile(member).read();bytes_audio+=len(data)
                        p=pathlib.Path(td)/f'{targets[key]["id"]}.opus';p.write_bytes(data)
                        found[key]=(p,sha(data))
            print('MSWC_ARCHIVE_DONE '+json.dumps({'archive':idx,'found':len(found),'target':len(targets)}),flush=True)
        # Only complete pairs, selected before any model inference. Do not publish voices or source IDs.
        complete={p for p in range(1,len(chosen)+1) if sum(targets[k]['pair']==p for k in found)==2}
        rows=[]
        detector=Detector()
        for key,t in targets.items():
            if t['pair'] not in complete:continue
            p,digest=found[key];wav=p.with_suffix('.wav')
            subprocess.run(['ffmpeg','-nostdin','-v','error','-i',str(p),'-ac','1','-ar','16000','-c:a','pcm_s16le',str(wav)],check=True,timeout=15,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            res=detector.detect(wav,t['reference'],t['syllables']);heard=res.get('heard_index') if res['status']=='observed' else None
            rows.append({**t,'actual_error':t['actual_stress']!=t['normative_stress'],'predicted_error':heard!=t['normative_stress'] if heard is not None else None,'heard_index':heard,'detector_status':res['status'],'reason':res.get('reason'),'audio_sha256':digest})
        earlier=[]
        for r in rows:
            if r['actual_error']:continue
            others=[q for q in rows if q['pair']==r['pair'] and q['actual_error']]
            if len(others)!=1:continue
            q=others[0]
            if q['actual_stress']!=r['actual_stress']+1:continue
            # Same segmental contrast, reverse reference comparison using the stress-neutral estimate.
            earlier.append({'pair':r['pair'],'heard_index':r['heard_index'],'actual_stress':r['actual_stress'],'reference_stress':q['actual_stress'],'exact':r['heard_index']==r['actual_stress']})
        report={'v2_earlier_adjacent_exact':{'n':len(earlier),'detected':sum(r['exact'] for r in earlier),'note':'reverse comparison of the same recorded controls, not independent clips or learner mistakes'},'scope':'human_recorded_lexical_contrasts_exploratory','source':'MLCommons/ml_spoken_words','source_revision':revision,'source_split':'es/'+split,'license':'CC BY 4.0, no identity inference','metadata_sha256':sha(meta),'label_basis':'dataset lexical transcription, not independently adjudicated acoustic labels','human_gate_eligible':False,'human_gate_pass':False,'selection':'deterministic matched-speaker pairs; same reference for both members; no tuning','speakers':len({r['speaker'] for r in rows}),'pair_types':len({r['reference'] for r in rows}),'complete_pairs':len(complete),'summary':metrics(rows),'rows':rows}
        pathlib.Path('v2-'+split+'-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
        print('MSWC_RESULT '+json.dumps({k:v for k,v in report.items() if k!='rows'},ensure_ascii=False),flush=True)
        if not rows:sys.exit(2)
if __name__=='__main__':main()

