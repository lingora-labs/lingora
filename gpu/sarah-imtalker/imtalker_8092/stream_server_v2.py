"""IMT server v2 (flow-controlled): ack-based backpressure, adaptive JPEG quality, speech priority.
IMT bench server: IMTalker (Apache-2.0/MIT) behind the ECO 2 wire protocol (/health, HMAC token, block WebSocket). Port 8092, separate tunnel.
Same wire protocol and token format as ECO 2. Separate dir, port, log and tunnel; ECO 2 untouched.
No microphone, transcript, independent video responses or conversational model.
"""
import argparse, asyncio, base64, hashlib, hmac, json, os, struct, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from aiohttp import web, WSMsgType


def verify_token(token, key, now=None):
    payload, signature = token.split('.')
    expected=base64.urlsafe_b64encode(hmac.new(key.encode(),payload.encode(),hashlib.sha256).digest()).decode().rstrip('=')
    if not hmac.compare_digest(signature,expected): raise ValueError('invalid_token')
    data=json.loads(base64.urlsafe_b64decode(payload+'='*(-len(payload)%4)))
    now=time.time() if now is None else now
    if data.get('aud')!='lingora-eco2' or not now < data.get('exp',0) <= now+180: raise ValueError('expired_token')
    if not isinstance(data.get('sid'),str) or len(data['sid'])<16: raise ValueError('invalid_session')
    return data


JPEG_QUALITY=80
# R11a (DAE, 13 Dec): keep 512 px under congestion; degrade JPEG quality, never resolution.
LADDER=[(512,70),(512,58),(512,48),(512,40)]
def packet(meta, pcm, frames, quality=None, size=None):
    from PIL import Image
    import io
    encoded=[]
    for frame in frames:
        out=io.BytesIO();im=Image.fromarray(frame)
        if size and size!=im.width: im=im.resize((size,size),Image.BILINEAR)
        im.save(out,format='JPEG',quality=quality or JPEG_QUALITY)
        encoded.append(out.getvalue())
    header=json.dumps({**meta,'audioBytes':len(pcm),'frameSizes':[len(x) for x in encoded]},separators=(',',':')).encode()
    return struct.pack('<I',len(header))+header+pcm+b''.join(encoded)

LISTEN_CFG=1.0
class Engine:
    def __init__(self,args):
        from lease import require_lease
        require_lease(args.lease)
        from imt_engine import IMTBase, IMTSession
        self.base=IMTBase(args.image,nfe=args.nfe,cfg=args.cfg); self.speech_cfg=args.cfg; self.size=512; self.cls=IMTSession
        warm=self.create('warmup')
        for _ in range(2): warm.push_complete_chunk(np.zeros(warm.samples_per_chunk,dtype='float32'))
        self.samples=warm.samples_per_chunk
        self.lookahead_samples=self.samples if self.samples<=8000 and self.base.G.num_frames_for_clip>=2*warm.F else 0
        self.neutral_frame=self.base.neutral_frame
        print(json.dumps({'event':'imt_model_ready','samples':self.samples,'fps':25}),flush=True)
    def create(self,name): return self.cls(self.base,name)
    def generate(self,session,pcm,reset=False,lookahead=None,idle=False):
        if reset: session.interrupt()
        # R13 (DAE, CEO decision 13 Dec): listening keeps a closed mouth (no teeth). Audio guidance 1.0 while idle, normal while speaking.
        self.base.cfg.a_cfg_scale=LISTEN_CFG if idle else self.speech_cfg
        start=time.perf_counter();block=session.push_complete_chunk(pcm,lookahead=lookahead)
        return block.frames,(time.perf_counter()-start)*1000

class Service:
    def __init__(self,engine,key,log_path,max_seconds=600):
        self.engine=engine;self.key=key;self.log_path=Path(log_path)
        self.pool=ThreadPoolExecutor(max_workers=1);self.occupied=False;self.used={}
        self.max_seconds=max_seconds
    def log(self,**data):
        with self.log_path.open('a') as f:f.write(json.dumps({'at':time.time(),**data})+'\n')
    async def health(self,request): return web.json_response({'ready':True,'engine':'IMTalker','variant':'imt-v2-acoustic-context','resolution':self.engine.size,'jpegQuality':JPEG_QUALITY,'slots':1,'busy':self.occupied,'fps':25,'blockSamples':self.engine.samples})
    async def websocket(self,request):
        ws=web.WebSocketResponse(heartbeat=20,max_msg_size=65536)
        await ws.prepare(request)
        claimed=False;worker=None;queue=asyncio.Queue(maxsize=3);epoch=0;reset_pending=False;closed=False
        started=time.monotonic();frames_sent=0;session=None
        neutral_mode=False;lookahead_samples=0;neutral_epoch=None
        fc={'seq':0,'inflight':{},'flow':False,'lvl':0,'q':JPEG_QUALITY,'good':0,'min_rtt':None,'bytes':0}
        dur=self.engine.samples/16000
        async def send_blocks():
            nonlocal reset_pending,frames_sent,neutral_epoch
            next_idle=time.monotonic()
            loop=asyncio.get_running_loop()
            while not closed and not ws.closed:
                if time.monotonic()-started>self.max_seconds: await ws.close(code=1000,message=b'evaluation_complete');break
                inf=fc['inflight']
                if inf and time.monotonic()-min(v[0] for v in inf.values())>6: self.log(event='ack_timeout',pending=len(inf));inf.clear()
                item=None
                try: item=queue.get_nowait()
                except asyncio.QueueEmpty:
                    now=time.monotonic(); blocked=fc['flow'] and len(inf)>=2
                    if neutral_mode and neutral_epoch==epoch:
                        try: item=await asyncio.wait_for(queue.get(),timeout=.1)
                        except asyncio.TimeoutError: continue
                    timeout=.02 if blocked else max(.001,next_idle-now)
                    if item is None:
                        try: item=await asyncio.wait_for(queue.get(),timeout=timeout)
                        except asyncio.TimeoutError:
                            if blocked: continue
                            item={'id':0,'epoch':epoch,'validSamples':self.engine.samples,'last':False,'pcm':bytes(self.engine.samples*2)}
                if item['epoch']!=epoch: continue
                if item['id'] and fc['flow']:
                    t_wait=time.monotonic()
                    while len(fc['inflight'])>=3 and time.monotonic()-t_wait<3 and not ws.closed: await asyncio.sleep(.01)
                generation=epoch
                neutral=neutral_mode and item['id']==0
                if neutral:
                    # One actual reference image per epoch; no CUDA speech inference during silence.
                    frames=[self.engine.neutral_frame];model_ms=0
                else:
                    reset=reset_pending;reset_pending=False
                    pcm=np.frombuffer(item['pcm'],dtype='<i2').astype('float32')/32768
                    frames,model_ms=await loop.run_in_executor(self.pool,self.engine.generate,session,pcm,reset,item.get('lookahead'),item['id']==0)
                if generation!=epoch or ws.closed:continue
                fc['seq']+=1;seq=fc['seq'];px,q=LADDER[fc['lvl']]
                meta={'type':'block','id':item['id'],'epoch':epoch,'index':item.get('index',0),'last':item['last'],'validSamples':item['validSamples'],'fps':25,'modelMs':model_ms,'seq':seq,'q':q,'px':px}
                if neutral: meta['idleHold']=True
                data=await loop.run_in_executor(self.pool,packet,meta,item['pcm'],frames,q,px)
                if generation!=epoch or ws.closed:continue
                fc['inflight'][seq]=(time.monotonic(),len(data),bool(item['id']));fc['bytes']+=len(data)
                await ws.send_bytes(data);frames_sent+=len(frames)
                if neutral:
                    neutral_epoch=generation
                    self.log(event='neutral_reference',epoch=generation,seq=seq,bytes=len(data))
                elif item['id']:
                    self.log(event='block',epoch=epoch,segment=item['id'],index=item.get('index',0),frames=len(frames),model_ms=model_ms,bytes=len(data),q=q,seq=seq,prepare_calls=session.prepare_calls,lookahead_samples=0 if item.get('lookahead') is None else len(item['lookahead']))
                    if neutral_mode and item['last']: reset_pending=True
                else: next_idle=max(next_idle+dur,time.monotonic())
        def on_ack(data):
            v=fc['inflight'].pop(data.get('seq'),None)
            if not v: return
            fc['flow']=True;rtt=time.monotonic()-v[0]
            fc['min_rtt']=rtt if fc['min_rtt'] is None else min(fc['min_rtt'],rtt)
            excess=rtt-fc['min_rtt']
            if excess>.5*dur: fc['lvl']=min(len(LADDER)-1,fc['lvl']+1);fc['good']=0
            elif excess<.2*dur:
                fc['good']+=1
                if fc['good']>=8: fc['lvl']=max(0,fc['lvl']-1);fc['good']=0
            else: fc['good']=0
            fc['q']=LADDER[fc['lvl']][1]
            self.log(event='ack',seq=data.get('seq'),speech=v[2],rtt_ms=round(rtt*1000),bytes=v[1],px=LADDER[fc['lvl']][0],q=fc['q'])
        try:
            auth=await asyncio.wait_for(ws.receive_json(),timeout=10)
            claims=verify_token(auth.get('token',''),self.key)
            caps=auth.get('capabilities')
            if not isinstance(caps,list): caps=[]
            neutral_mode='neutral-hold-v1' in caps and 'lookahead-v1' in caps and self.engine.lookahead_samples>0
            # R9a: lookahead is negotiated on its own; idle blocks are rendered from silence unless neutral-hold is requested.
            lookahead_samples=self.engine.lookahead_samples if 'lookahead-v1' in caps and self.engine.lookahead_samples>0 else 0
            self.used={k:v for k,v in self.used.items() if v>time.time()}
            if claims['sid'] in self.used: raise ValueError('token_already_used')
            if self.occupied: await ws.send_json({'type':'error','message':'Sarah está en otra sesión de evaluación.'});return ws
            self.occupied=True;claimed=True;self.used[claims['sid']]=claims['exp']
            loop=asyncio.get_running_loop();session=await loop.run_in_executor(self.pool,self.engine.create,claims['sid'])
            await ws.send_json({'type':'ready','samples':self.engine.samples,'fps':25,'maxSeconds':self.max_seconds,'flow':'ack','idleHold':neutral_mode,'lookaheadSamples':lookahead_samples})
            self.log(event='session_open',prepare_calls=session.prepare_calls)
            async def guarded_worker():
                try: await send_blocks()
                except asyncio.CancelledError: raise
                except Exception as error:
                    self.log(event='stream_error',error_type=type(error).__name__)
                    if not ws.closed:
                        await ws.send_json({'type':'error','message':'La generación de Sarah se interrumpió.'})
                        await ws.close()
            worker=asyncio.create_task(guarded_worker())
            async for message in ws:
                if message.type!=WSMsgType.TEXT: continue
                data=json.loads(message.data)
                if data.get('type')=='interrupt':
                    new_epoch=data.get('epoch')
                    if not isinstance(new_epoch,int) or new_epoch<=epoch or new_epoch>epoch+10:raise ValueError('invalid_epoch')
                    epoch=new_epoch;reset_pending=True
                    while not queue.empty():queue.get_nowait()
                    self.log(event='interrupt',epoch=epoch)
                elif data.get('type')=='audio':
                    if data.get('epoch')!=epoch:continue
                    pcm=base64.b64decode(data.get('pcm',''),validate=True)
                    if len(pcm)!=self.engine.samples*2 or not isinstance(data.get('id'),int) or data['id']<=0:raise ValueError('invalid_pcm')
                    valid=data.get('validSamples',self.engine.samples)
                    if not isinstance(valid,int) or not 0<valid<=self.engine.samples:raise ValueError('invalid_length')
                    if queue.full():raise ValueError('input_backpressure')
                    future=None
                    if 'lookaheadPcm' in data:
                        if not lookahead_samples: raise ValueError('lookahead_not_negotiated')
                        raw=base64.b64decode(data['lookaheadPcm'],validate=True)
                        if not 0<len(raw)<=lookahead_samples*2 or len(raw)%2: raise ValueError('invalid_lookahead')
                        future=np.frombuffer(raw,dtype='<i2').astype('float32')/32768
                    queue.put_nowait({**data,'validSamples':valid,'pcm':pcm,'lookahead':future,'last':data.get('last') is True})
                elif data.get('type')=='ack':on_ack(data)
                elif data.get('type')=='close':break
        except (ValueError,KeyError,TypeError,asyncio.TimeoutError):
            if not ws.closed:await ws.send_json({'type':'error','message':'No se pudo autorizar la sesión de Sarah.'})
        finally:
            closed=True
            if worker:
                worker.cancel()
                try:await worker
                except asyncio.CancelledError:pass
            # Wait for any in-flight CUDA work before reusing shared weights.
            if claimed:
                await asyncio.get_running_loop().run_in_executor(self.pool,lambda:None)
                self.occupied=False;self.log(event='session_close',seconds=time.monotonic()-started,frames=frames_sent,bytes=fc['bytes'],final_q=fc['q'],final_px=LADDER[fc['lvl']][0],flow=fc['flow'])
            await ws.close()
        return ws
    def app(self):
        app=web.Application(client_max_size=65536)
        app.router.add_get('/health',self.health);app.router.add_get('/stream',self.websocket)
        return app

if __name__=='__main__':
    p=argparse.ArgumentParser()
    for name in ['lease','image','secret-file']:p.add_argument('--'+name,required=True)
    p.add_argument('--nfe',type=int,default=10);p.add_argument('--cfg',type=float,default=2.0)
    p.add_argument('--port',type=int,default=8092);p.add_argument('--log',default='/workspace/imtx/stream_metrics.jsonl')
    p.add_argument('--size',type=int,default=512);p.add_argument('--jpeg-quality',type=int,default=80)
    a=p.parse_args();JPEG_QUALITY=a.jpeg_quality
    if a.size%32 or not 384<=a.size<=1024: raise RuntimeError('invalid_size')
    key=Path(a.secret_file).read_text().strip()
    if len(key)<32:raise RuntimeError('missing_signing_secret')
    service=Service(Engine(a),key,a.log)
    web.run_app(service.app(),host='127.0.0.1',port=a.port,access_log=None)
