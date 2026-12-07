import asyncio,base64,hashlib,hmac,json,tempfile,time,unittest
from types import SimpleNamespace
from pathlib import Path
import numpy as np
from aiohttp.test_utils import TestServer,TestClient
from stream_server import Service,verify_token
KEY='local-test-only-not-a-deployed-secret'
def token(sid='1234567890123456'):
    data=base64.urlsafe_b64encode(json.dumps({'aud':'lingora-eco2','sid':sid,'exp':int(time.time())+60}).encode()).decode().rstrip('=')
    sig=base64.urlsafe_b64encode(hmac.new(KEY.encode(),data.encode(),hashlib.sha256).digest()).decode().rstrip('=')
    return data+'.'+sig
class FakeEngine:
    samples=5120
    def __init__(self):self.creations=0;self.resets=0
    def create(self,name):self.creations+=1;return SimpleNamespace(prepare_calls=1)
    def generate(self,session,pcm,reset=False):
        if reset:self.resets+=1
        return np.zeros((8,32,32,3),dtype=np.uint8),1.
class Transport(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.engine=FakeEngine();self.service=Service(self.engine,KEY,Path(self.tmp.name)/'events.jsonl')
        self.client=TestClient(TestServer(self.service.app()));await self.client.start_server()
    async def asyncTearDown(self):
        await self.client.close();self.service.pool.shutdown(wait=True);self.tmp.cleanup()
    async def open(self,sid='1234567890123456'):
        ws=await self.client.ws_connect('/stream');await ws.send_json({'token':token(sid)});self.assertEqual((await ws.receive_json())['type'],'ready');return ws
    async def receive_block(self,ws,id,epoch):
        for _ in range(20):
            data=await asyncio.wait_for(ws.receive_bytes(),2)
            n=int.from_bytes(data[:4],'little');meta=json.loads(data[4:4+n])
            if meta['id']==id and meta['epoch']==epoch:return meta,data[4+n:]
        self.fail('expected audio block missing')
    async def test_invalid_auth_allocates_no_context(self):
        ws=await self.client.ws_connect('/stream');await ws.send_json({'token':token()+'bad'})
        self.assertEqual((await ws.receive_json())['type'],'error');self.assertEqual(self.engine.creations,0);await ws.close()
    async def test_exact_audio_returned_with_incremental_frames(self):
        ws=await self.open();pcm=np.arange(5120,dtype='<i2').tobytes()
        await ws.send_json({'type':'audio','id':1,'epoch':0,'index':0,'validSamples':5120,'last':True,'pcm':base64.b64encode(pcm).decode()})
        meta,data=await self.receive_block(ws,1,0)
        self.assertEqual(data[:meta['audioBytes']],pcm);self.assertEqual(len(meta['frameSizes']),8);self.assertTrue(meta['last']);self.assertEqual(self.engine.creations,1);await ws.close()
    async def test_busy_does_not_allocate_second_context(self):
        first=await self.open();second=await self.client.ws_connect('/stream');await second.send_json({'token':token('other-12345678901234')})
        self.assertEqual((await second.receive_json())['type'],'error');self.assertEqual(self.engine.creations,1);await second.close();await first.close()
    async def test_interrupt_preserves_context_and_advances_epoch(self):
        ws=await self.open();await ws.send_json({'type':'interrupt','epoch':1})
        await ws.send_json({'type':'audio','id':7,'epoch':1,'index':0,'validSamples':1000,'last':True,'pcm':base64.b64encode(bytes(10240)).decode()})
        meta,_=await self.receive_block(ws,7,1)
        self.assertEqual(meta['validSamples'],1000);self.assertEqual(self.engine.creations,1);self.assertEqual(self.engine.resets,1);await ws.close()
    async def test_health_exposes_no_credentials(self):
        response=await self.client.get('/health');data=await response.json();self.assertEqual(data['slots'],1);self.assertNotIn('secret',data);self.assertNotIn(KEY,json.dumps(data))
if __name__=='__main__':unittest.main()
