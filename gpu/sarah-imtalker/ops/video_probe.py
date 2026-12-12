"""One bounded technical video test using existing repository synthetic audio fixture.
Runs on Sarah's GPU; signing key stays on host. No conversational API, no changes to engine.
"""
import asyncio, base64, hashlib, hmac, io, json, math, os, re, struct, sys, time, uuid, wave
from pathlib import Path
import numpy as np
from PIL import Image
from aiohttp import ClientSession, ClientTimeout, WSMsgType
def emit(**d): print("SARAH_VIDEO_PROBE "+json.dumps(d,separators=(",",":")),flush=True)
def enc(b): return base64.urlsafe_b64encode(b).decode().rstrip("=")
def audio(path):
    with wave.open(path,"rb") as w:
        assert w.getsampwidth()==2 and w.getcomptype()=="NONE"
        fs=w.getframerate();ch=w.getnchannels()
        a=np.frombuffer(w.readframes(w.getnframes()),dtype="<i2").reshape(-1,ch).astype(np.float64).mean(axis=1)
    assert len(a)>fs and 8000<=fs<=96000
    if fs!=16000:a=np.interp(np.arange(int(len(a)*16000/fs))*fs/16000,np.arange(len(a)),a)
    a=np.clip(a,-32768,32767).astype("<i2")
    rms=np.array([np.sqrt(np.mean(a[i:i+320].astype(float)**2)) for i in range(0,len(a)-320+1,320)])
    active=np.flatnonzero(rms>max(100,float(np.max(rms))*.12))
    assert len(active)>5,"fixture lacks audible signal"
    start=max(0,int(active[0])*320-640)
    return a[start:start+32000],fs
async def main():
    url=Path("/workspace/imtx/tunnel_url.txt").read_text().strip()
    assert re.fullmatch(r"https://[a-z0-9-]+\.trycloudflare\.com",url),"unexpected tunnel"
    async with ClientSession(timeout=ClientTimeout(total=65)) as s:
        async with s.get("http://127.0.0.1:8092/health") as r:
            r.raise_for_status();local=await r.json()
        async with s.get(url+"/health") as r:
            r.raise_for_status();public=await r.json()
        assert local.get("ready") is True and public.get("ready") is True
        if local.get("busy") or public.get("busy"):
            emit(status="SKIPPED_BUSY",video_verified=False);return
        assert public.get("engine")=="IMTalker" and public.get("variant")=="imt-v2-acoustic-context"
        key=Path("/workspace/eco2/private/signing.key").read_text().strip()
        payload=enc(json.dumps({"aud":"lingora-eco2","sid":uuid.uuid4().hex,"exp":int(time.time())+120},separators=(",",":")).encode())
        token=payload+"."+enc(hmac.new(key.encode(),payload.encode(),hashlib.sha256).digest())
        data,fs=audio(sys.argv[1]);fixture_sha=hashlib.sha256(Path(sys.argv[1]).read_bytes()).hexdigest()
        start=time.monotonic();latencies=[];model=[];hashes=[];means=[];sizes=[];speech_blocks=0;valid_total=0;prior=None;pixel_changes=[]
        async with s.ws_connect(url.replace("https://","wss://",1)+"/stream",max_msg_size=8*1024*1024,heartbeat=15) as ws:
            await ws.send_json({"token":token,"capabilities":["neutral-hold-v1","lookahead-v1"]})
            ready=await ws.receive_json(timeout=15)
            if ready.get("type")!="ready":
                if "otra sesión" in ready.get("message",""):
                    emit(status="SKIPPED_BUSY",video_verified=False);return
                raise RuntimeError("session rejected")
            n=int(ready["samples"]);assert 0<n<=16000
            chunks=[data[i:i+n] for i in range(0,len(data),n)][:4];assert len(chunks)>=2
            for i,chunk in enumerate(chunks):
                raw=np.pad(chunk,(0,n-len(chunk))).astype("<i2").tobytes()
                msg={"type":"audio","id":1,"epoch":0,"index":i,"last":i==len(chunks)-1,"validSamples":len(chunk),"pcm":base64.b64encode(raw).decode()}
                if ready.get("lookaheadSamples") and i+1<len(chunks):
                    msg["lookaheadPcm"]=base64.b64encode(chunks[i+1][:ready["lookaheadSamples"]].astype("<i2").tobytes()).decode()
                t=time.monotonic();await ws.send_json(msg)
                while True:
                    m=await ws.receive(timeout=20)
                    if m.type==WSMsgType.TEXT:
                        if json.loads(m.data).get("type")=="error":raise RuntimeError("stream error")
                        continue
                    if m.type!=WSMsgType.BINARY:raise RuntimeError("websocket closed")
                    packet=m.data;hl=struct.unpack_from("<I",packet)[0];assert 0<hl<16384
                    h=json.loads(packet[4:4+hl]);off=4+hl
                    await ws.send_json({"type":"ack","seq":h["seq"]})
                    if h.get("id")!=1:continue
                    assert h["index"]==i and h["epoch"]==0 and h["validSamples"]==len(chunk)
                    assert h["audioBytes"]==len(raw) and packet[off:off+len(raw)]==raw,"PCM mismatch"
                    off+=len(raw);assert h["modelMs"]>0 and not h.get("idleHold") and h["fps"]==25
                    for sz in h["frameSizes"]:
                        im=Image.open(io.BytesIO(packet[off:off+sz]));im.load();off+=sz
                        assert im.format=="JPEG" and im.width==im.height and im.width>=320
                        a=np.array(im.convert("RGB"),dtype=np.int16);hashes.append(hashlib.sha256(a.tobytes()).hexdigest());sizes.append(im.width)
                        if prior is not None and prior.shape==a.shape:pixel_changes.append(float(np.mean(np.abs(a-prior))))
                        prior=a
                    assert off==len(packet)
                    speech_blocks+=1;valid_total+=len(chunk);model.append(h["modelMs"]);latencies.append(round((time.monotonic()-t)*1000));break
            await ws.send_json({"type":"close"})
        assert speech_blocks>=2 and len(hashes)>=12 and len(set(hashes))>=3 and max(pixel_changes or [0])>.1,"insufficient generated motion"
        emit(status="PASS",video_verified=True,engine=public["engine"],variant=public["variant"],tunnel=url,source="tools/p0a/wav/student1.wav",fixture_sha256=fixture_sha,source_rate=fs,blocks=speech_blocks,frames=len(hashes),distinct_frames=len(set(hashes)),frame_sizes=sorted(set(sizes)),valid_audio_ms=round(valid_total/16,2),pcm_verified=True,model_ms=[round(x,2) for x in model],block_rtt_ms=latencies,mean_abs_pixel_delta=round(float(np.mean(pixel_changes)),4),max_abs_pixel_delta=round(max(pixel_changes),4),elapsed_ms=round((time.monotonic()-start)*1000),frame_hashes=hashes)
try: asyncio.run(asyncio.wait_for(main(),timeout=70))
except Exception as e:
    emit(status="FAIL",video_verified=False,error_type=type(e).__name__,reason=str(e)[:160] if isinstance(e,(AssertionError,RuntimeError)) else "bounded technical probe failed")
    sys.exit(1)
