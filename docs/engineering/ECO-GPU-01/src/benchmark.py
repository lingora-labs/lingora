"""A/B/C neural benchmark. Recording is evidence of one persistent session,
not the playback backend. No standalone video is produced per Tutor response.
"""
import argparse
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import time
import wave
from lease import require_lease

class Recording:
    def __init__(self, path, width, height, fps):
        self.proc = subprocess.Popen(['ffmpeg','-loglevel','error','-y',
            '-f','rawvideo','-pix_fmt','rgb24','-s',f'{width}x{height}',
            '-r',str(fps),'-i','pipe:0','-an','-c:v','libx264',
            '-preset','ultrafast','-crf','18',str(path)], stdin=subprocess.PIPE)
    def write(self, frames): self.proc.stdin.write(frames.tobytes())
    def close(self):
        self.proc.stdin.close()
        if self.proc.wait(timeout=20): raise RuntimeError('evidence_encoder_failed')

def run(args):
    lease = require_lease(args.lease)  # evaluated BEFORE CUDA initialization
    remaining = lease['watchdog']['terminate_at_epoch'] - time.time()
    if remaining < 600: raise RuntimeError('less_than_ten_minutes_remaining')
    import numpy as np
    import torch
    from flash_head.inference import get_pipeline
    from persistent import PersistentSession
    if not torch.cuda.is_available(): raise RuntimeError('CUDA_unavailable')
    if torch.cuda.device_count() != 1 or '4090' not in torch.cuda.get_device_name(0):
        raise RuntimeError('unauthorized_GPU')
    output = Path(args.output);output.mkdir(parents=True, exist_ok=True)
    with wave.open(args.audio) as wav:
        if (wav.getframerate(),wav.getnchannels(),wav.getsampwidth()) != (16000,1,2):
            raise ValueError('real speech fixture must be 16kHz mono PCM16 WAV')
        audio = np.frombuffer(wav.readframes(wav.getnframes()),dtype='<i2').astype('float32')/32768
    if len(audio) < 16000: raise ValueError('speech fixture too short')
    log = (output/'metrics.jsonl').open('a',buffering=1)
    def emit(event, **values): log.write(json.dumps({'event':event,'epoch':time.time(),**values})+'\n')
    def deadline():
        # Leave five minutes for export and deletion; never extend the lease.
        if time.time() >= lease['watchdog']['terminate_at_epoch']-300:
            raise TimeoutError('export_and_termination_reserve_reached')
    t0=time.perf_counter()
    base=get_pipeline(1,args.checkpoints,'lite',args.wav2vec)
    torch.cuda.synchronize()
    emit('model_loaded',seconds=time.perf_counter()-t0,gpu=torch.cuda.get_device_name(0),
         allocated=torch.cuda.memory_allocated(),reserved=torch.cuda.memory_reserved())
    cases=[('A',1,args.performance_seconds,False),('B',3,args.concurrency_seconds,True),('C',1,180,True)]
    try:
        for case,count,seconds,paced in cases:
            deadline();torch.cuda.reset_peak_memory_stats()
            prepared_at=time.perf_counter()
            sessions=[PersistentSession(base,args.image,f'{case}-{i+1}',100+i) for i in range(count)]
            emit('sessions_prepared',case=case,count=count,seconds=time.perf_counter()-prepared_at,model_instances=1)
            n=sessions[0].samples_per_chunk;fps=sessions[0].fps;period=n/16000
            recorders={s.name:Recording(output/f'{s.name}.mp4',s.params['width'],s.params['height'],fps) for s in sessions}
            frames={s.name:0 for s in sessions};late={s.name:0 for s in sessions}
            first={};model_total={s.name:0. for s in sessions};phase=time.perf_counter()
            emit('phase_start',case=case,sessions=count,chunk_seconds=period,source='real_speech_fixture_with_explicit_silence',paced=paced)
            try:
                for tick in range(math.ceil(seconds/period)):
                    deadline();source_start=phase+tick*period if paced else time.perf_counter()
                    ready=source_start+period if paced else source_start
                    if paced and ready>time.perf_counter(): time.sleep(ready-time.perf_counter())
                    for session in sessions:
                        # C alternates genuine speech, silence and new speech; same session.
                        begin=(tick*n)%len(audio)
                        pcm=np.resize(audio,len(audio)+n)[begin:begin+n].copy()
                        if case=='C' and (tick*period)%30>=20: pcm.fill(0)
                        block=session.push_complete_chunk(pcm,source_start,ready)
                        if block.epoch != session.epoch: continue
                        if session.name not in first:
                            first[session.name]=block.generated_at-phase
                        late[session.name]+=int(paced and block.generated_at>ready+period)
                        frames[session.name]+=len(block.frames);model_total[session.name]+=block.model_ms+block.audio_embedding_ms
                        emit('block',case=case,session=session.name,frame_start=block.frame_start,
                             frames=len(block.frames),height=int(block.frames.shape[1]),width=int(block.frames.shape[2]),
                             model_ms=block.model_ms,audio_embedding_ms=block.audio_embedding_ms,
                             from_first_sample_ms=(block.generated_at-source_start)*1000 if paced else None,
                             from_complete_chunk_ms=(block.generated_at-ready)*1000,
                             epoch=block.epoch,prepare_calls=session.prepare_calls,
                             vram_allocated=torch.cuda.memory_allocated(),vram_peak=torch.cuda.max_memory_allocated())
                        recorders[session.name].write(block.frames)
                elapsed=time.perf_counter()-phase
                for session in sessions:
                    emit('phase_result',case=case,session=session.name,wall_seconds=elapsed,
                         fps=frames[session.name]/elapsed,frames=frames[session.name],
                         first_block_seconds=first.get(session.name),deadline_misses=late[session.name],
                         inference_frame_rate=frames[session.name]/max(model_total[session.name]/1000,1e-9),
                         prepare_calls=session.prepare_calls,vram_peak=torch.cuda.max_memory_allocated())
            finally:
                for recorder in recorders.values(): recorder.close()
        emit('remaining_tests',D='NO VALIDADO: human audiovisual observation required',
             E='NO VALIDADO: live interruption and transport not executed',
             transport='NO VALIDADO: model frames only; recordings have no audio track')
    except Exception as error:
        emit('run_incomplete',error_type=type(error).__name__,message=str(error)[:200]);raise
    finally: log.close()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--lease',required=True)
    p.add_argument('--image',required=True);p.add_argument('--audio',required=True)
    p.add_argument('--checkpoints',required=True);p.add_argument('--wav2vec',required=True)
    p.add_argument('--output',default='measurements');p.add_argument('--performance-seconds',type=int,default=30)
    p.add_argument('--concurrency-seconds',type=int,default=30)
    run(p.parse_args())
