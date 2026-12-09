# Independent recognizer; no expected text or prompts given to ASR. CPU only.
import json, pathlib, re, unicodedata, hashlib, statistics, math, sys
from faster_whisper import WhisperModel
root=pathlib.Path('p0a-out/tts-proof')
report=json.loads((root/'results.json').read_text())
rows=report['rows']
def norm(s):
    return ' '.join(re.findall(r'[^\W_]+',unicodedata.normalize('NFC',s).casefold()))
model=WhisperModel('small',device='cpu',compute_type='int8',cpu_threads=4)
out=[]
for row in rows:
    p=root/row.get('wav','missing.wav')
    if not p.is_file():
        out.append({'name':row['name'],'decision':'sin_evidencia'})
        continue
    assert hashlib.sha256(p.read_bytes()).hexdigest()==row['sha256']
    segments,info=model.transcribe(str(p),language='es',beam_size=5,condition_on_previous_text=False,vad_filter=False)
    heard=''.join(s.text for s in segments).strip()
    out.append({'name':row['name'],'heard':heard,'expected':row['expected'],'decision':'preservado' if norm(heard)==norm(row['expected']) else 'alterado'})
times=sorted(r['firstAudioMs'] for r in rows if r.get('firstAudioMs') is not None)
summary={'ref':report['ref'],'independentRecognizer':'faster-whisper small CPU int8 (no reference prompt); not human listening or phonetic certification','planned':report['planned'],'observed':len(out),'literal':sum(r['decision']=='preservado' for r in out),'altered':sum(r['decision']=='alterado' for r in out),'noEvidence':sum(r['decision']=='sin_evidencia' for r in out),'firstAudioP50Ms':statistics.median(times) if times else None,'firstAudioP95NearestRankMs':times[math.ceil(.95*len(times))-1] if times else None,'rows':out,'voiceOnlyViability':len(rows)==report['planned'] and all(r['ok'] and r['completed'] and r['nonAudioDeltas']==0 for r in rows) and all(r['decision']=='preservado' for r in out)}
(root/'independent.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(summary,ensure_ascii=False))
sys.exit(0 if summary['voiceOnlyViability'] else 1)
