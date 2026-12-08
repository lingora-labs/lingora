"""ECO 2X (expresion-v1): second instance of the ECO 2 FlashHead Lite stream server with tuned neural settings.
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
def packet(meta, pcm, frames):
    from PIL import Image
    import io
    encoded=[]
    for frame in frames:
        out=io.BytesIO();Image.fromarray(frame).save(out,format='JPEG',quality=JPEG_QUALITY)
        encoded.append(out.getvalue())
    header=json.dumps({**meta,'audioBytes':len(pcm),'frameSizes':[len(x) for x in encoded]},separators=(',',':')).encode()
    return struct.pack('<I',len(header))+header+pcm+b''.join(encoded)

class Engine:
    def __init__(self,args):
        from lease import require_lease
        require_lease(args.lease)
        import flash_head.inference as inference
        from persistent import PersistentSession
        # Keep the pinned upstream temporal geometry; the 17-frame override
        # was never validated for sustained portrait fidelity.
        self.base=inference.get_pipeline(1,args.checkpoints,'lite',args.wav2vec)
        inference.infer_params['height']=inference.infer_params['width']=args.size
        self.size=args.size
        self.image=args.image;self.session_cls=PersistentSession
        warm=self.create('warmup')
        warm.push_complete_chunk(np.zeros(warm.samples_per_chunk,dtype='float32'),time.perf_counter(),time.perf_counter())
        self.samples=warm.samples_per_chunk
        print(json.dumps({'event':'eco2_model_ready','samples':self.samples,'fps':25,'frame_num':warm.params['frame_num'],'motion_frames_num':warm.params['motion_frames_num']}),flush=True)
    def create(self,name): return self.session_cls(self.base,self.image,name,121)
    def generate(self,session,pcm,reset=False):
        if reset: session.interrupt()
        start=time.perf_counter();block=session.push_complete_chunk(pcm,start,start)
        return block.frames,(time.perf_counter()-start)*1000

class Service:
    def __init__(self,engine,key,log_path,max_seconds=600):
        self.engine=engine;self.key=key;self.log_path=Path(log_path)
        self.pool=ThreadPoolExecutor(max_workers=1);self.occupied=False;self.used={}
        self.max_seconds=max_seconds
    def log(self,**data):
        with self.log_path.open('a') as f:f.write(json.dumps({'at':time.time(),**data})+'\n')
    async def health(self,request): return web.json_response({'ready':True,'engine':'FlashHead Lite','variant':'expresion-v1','resolution':self.engine.size,'jpegQuality':JPEG_QUALITY,'slots':1,'busy':self.occupied,'fps':25,'blockSamples':self.engine.samples})
    async def websocket(self,request):
        ws=web.WebSocketResponse(heartbeat=20,max_msg_size=65536)
        await ws.prepare(request)
        claimed=False;worker=None;queue=asyncio.Queue(maxsize=3);epoch=0;reset_pending=False;closed=False
        started=time.monotonic();frames_sent=0;session=None
        async def send_blocks():
            nonlocal reset_pending,frames_sent
            next_idle=time.monotonic()
            loop=asyncio.get_running_loop()
            while not closed and not ws.closed:
                if time.monotonic()-started>self.max_seconds: await ws.close(code=1000,message=b'evaluation_complete');break
                wait=max(.001,next_idle-time.monotonic())
                try: item=await asyncio.wait_for(queue.get(),timeout=wait)
                except asyncio.TimeoutError: item={'id':0,'epoch':epoch,'validSamples':self.engine.samples,'last':False,'pcm':bytes(self.engine.samples*2)}
                if item['epoch']!=epoch: continue
                generation=epoch;reset=reset_pending;reset_pending=False
                pcm=np.frombuffer(item['pcm'],dtype='<i2').astype('float32')/32768
                frames,model_ms=await loop.run_in_executor(self.pool,self.engine.generate,session,pcm,reset)
                if generation!=epoch or ws.closed:continue
                meta={'type':'block','id':item['id'],'epoch':epoch,'index':item.get('index',0),'last':item['last'],'validSamples':item['validSamples'],'fps':25,'modelMs':model_ms}
                data=await loop.run_in_executor(self.pool,packet,meta,item['pcm'],frames)
                await ws.send_bytes(data);frames_sent+=len(frames)
                if item['id']:self.log(event='block',epoch=epoch,segment=item['id'],index=item.get('index',0),frames=len(frames),model_ms=model_ms,prepare_calls=session.prepare_calls)
                next_idle=max(next_idle+self.engine.samples/16000,time.monotonic())
        try:
            auth=await asyncio.wait_for(ws.receive_json(),timeout=10)
            claims=verify_token(auth.get('token',''),self.key)
            self.used={k:v for k,v in self.used.items() if v>time.time()}
            if claims['sid'] in self.used: raise ValueError('token_already_used')
            if self.occupied: await ws.send_json({'type':'error','message':'Sarah está en otra sesión de evaluación.'});return ws
            self.occupied=True;claimed=True;self.used[claims['sid']]=claims['exp']
            loop=asyncio.get_running_loop();session=await loop.run_in_executor(self.pool,self.engine.create,claims['sid'])
            await ws.send_json({'type':'ready','samples':self.engine.samples,'fps':25,'maxSeconds':self.max_seconds})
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
                    queue.put_nowait({**data,'validSamples':valid,'pcm':pcm,'last':data.get('last') is True})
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
                self.occupied=False;self.log(event='session_close',seconds=time.monotonic()-started,frames=frames_sent)
            await ws.close()
        return ws
    def app(self):
        app=web.Application(client_max_size=65536)
        app.router.add_get('/health',self.health);app.router.add_get('/stream',self.websocket)
        return app

if __name__=='__main__':
    p=argparse.ArgumentParser()
    for name in ['lease','image','checkpoints','wav2vec','secret-file']:p.add_argument('--'+name,required=True)
    p.add_argument('--port',type=int,default=8091);p.add_argument('--log',default='/workspace/eco2x/stream_metrics.jsonl')
    p.add_argument('--size',type=int,default=512);p.add_argument('--jpeg-quality',type=int,default=80)
    a=p.parse_args();JPEG_QUALITY=a.jpeg_quality
    if a.size%32 or not 384<=a.size<=1024: raise RuntimeError('invalid_size')
    key=Path(a.secret_file).read_text().strip()
    if len(key)<32:raise RuntimeError('missing_signing_secret')
    service=Service(Engine(a),key,a.log)
    web.run_app(service.app(),host='127.0.0.1',port=a.port,access_log=None)
