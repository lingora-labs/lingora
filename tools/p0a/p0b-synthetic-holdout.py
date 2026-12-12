# Frozen detector evaluation: distinct synthetic variants, not human or archived original audio.
import subprocess,json,random
from pathlib import Path
root=Path('p0b-synthetic');root.mkdir(exist_ok=True)
pairs=[('favorita','favórita',4,3,2),('pretérito','preteríto',4,2,3),('escribí','escríbi',3,3,2)]
clips=[]
for voice,speed in [('es-la+m2',130),('es-la+f2',160),('es-la+m3',155),('es-la+f3',125)]:
 for good,bad,n,norm,wrong in pairs:
  for word,index in [(good,norm),(bad,wrong)]:
   name=f'clip-{len(clips)+1:03}.wav'
   subprocess.run(['espeak','-v',voice,'-s',str(speed),'-a','100','-w',str(root/name),word],check=True)
   clips.append({'file':name,'speaker':voice+'-'+str(speed),'word':good,'syllables':n,'normative_stress':norm,'actual_stress':index,'synthetic_written_label':word})
random.Random(20261212).shuffle(clips)
(root/'manifest.json').write_text(json.dumps({'source':'synthetic_espeak_heldout_variants_not_humans','labels_verified_independently':False,'clips':clips},ensure_ascii=False,indent=2)+'\n')
