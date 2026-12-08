"""Streaming IMTalker session (code Apache-2.0, weights MIT) with the PersistentSession interface used by the ECO 2 protocol.
Each 0.96 s block (15360 samples, 24 frames @25 fps) -> one flow-matching chunk conditioned on the previous 10 motion latents
(autoregressive continuity across blocks), then renderer decode. Silence blocks give IMTalker's own idle/listening motion."""
import os, sys, time, math
from dataclasses import dataclass
import numpy as np, torch
IMT='/workspace/IMTalker'
@dataclass
class Block:
    frames: object
    model_ms: float
    audio_embedding_ms: float
class IMTBase:
    def __init__(self, image, nfe=10, cfg=2.0):
        cwd=os.getcwd(); os.chdir(IMT); sys.path.insert(0,IMT)
        src=open('app.py').read().replace('import gradio as gr','').split('print("Initializing Configuration...")')[0].replace('\nensure_checkpoints()\n','\n')
        g={'__name__':'imt_app','__file__':os.path.join(IMT,'app.py')}; exec(src,g)
        c=g['AppConfig'](); c.nfe=nfe; c.a_cfg_scale=cfg
        self.agent=g['InferenceAgent'](c); self.cfg=c; os.chdir(cwd)
        self.R,self.G,self.dp=self.agent.renderer,self.agent.generator,self.agent.data_processor
        if os.environ.get('IMT_COMPILE','1')=='1':
            torch.backends.cuda.matmul.allow_tf32=True; torch.backends.cudnn.allow_tf32=True; torch.backends.cudnn.benchmark=True
            self.R.decode=torch.compile(self.R.decode,mode='max-autotune-no-cudagraphs',dynamic=False)
        from PIL import Image
        s=self.dp.transform(self.dp.process_img(Image.open(image).convert('RGB'))).unsqueeze(0).cuda()
        with torch.no_grad():
            self.f_r,self.g_r=self.R.dense_feature_encoder(s); t=self.R.latent_token_encoder(s)
            self.t_lat=t[0] if isinstance(t,tuple) else t
            self.m_r=self.R.latent_token_decoder(self.R.adapt(self.t_lat,self.g_r))
            # Reconstruct the reference pose, not a stochastic speech sample.
            neutral=self.R.decode(self.m_r,self.m_r,self.f_r).float()
            neutral=(neutral.clamp(-1,1)+1)/2 if neutral.min()<0 else neutral.clamp(0,1)
            self.neutral_frame=(neutral[0].permute(1,2,0)*255).byte().cpu().numpy()
        from transformers import Wav2Vec2FeatureExtractor
        self.fe=self.dp.wav2vec_preprocessor if hasattr(self.dp,'wav2vec_preprocessor') else Wav2Vec2FeatureExtractor.from_pretrained(os.path.join(IMT,'checkpoints/wav2vec2-base-960h'))
class IMTSession:
    SR=16000; FPS=25; F=int(os.environ.get('IMT_F','24')); PREV=10; CTX_S=1.0
    def __init__(self, base, session_id, seed=121):
        self.b=base; self.samples_per_chunk=self.F*640; self.prepare_calls=1
        self.hist=np.zeros(int(self.CTX_S*self.SR),'float32'); self.prev_x=None; self.prev_a=None
        self.gen=torch.Generator('cuda'); self.gen.manual_seed(seed)
    def interrupt(self):
        self.hist[:]=0
        self.prev_x=None
        self.prev_a=None
    @torch.no_grad()
    def push_complete_chunk(self, pcm, first_sample_at=0, complete_chunk_at=0, lookahead=None):
        b=self.b; G=b.G; R=b.R; N=G.num_frames_for_clip; P=self.PREV
        torch.cuda.synchronize(); t0=time.perf_counter()
        if self.F<P or self.F>N or len(pcm)!=self.samples_per_chunk:
            raise ValueError('invalid_stream_geometry')
        pad=np.zeros((N-self.F)*self.SR//self.FPS,'float32')
        if lookahead is not None:
            future=np.asarray(lookahead,dtype='float32')
            if future.ndim!=1 or len(future)>len(pad): raise ValueError('invalid_lookahead')
            pad[:len(future)]=future
        # Future audio is conditioning only, never committed to the past twice.
        win=np.concatenate([self.hist,pcm.astype('float32'),pad])
        a=torch.from_numpy(b.fe(win,sampling_rate=16000,return_tensors='np').input_values[0]).unsqueeze(0).cuda()
        T=int(round(len(win)*self.FPS/self.SR)); fa=G.audio_projection(G.audio_encoder.inference(a,seq_len=T))
        c0=int(self.CTX_S*self.FPS); a_t=fa[:,c0:c0+N]
        if a_t.shape[1]!=N: raise ValueError('audio_motion_window_mismatch')
        if self.prev_a is None: self.prev_a=torch.zeros(1,P,fa.shape[-1],device='cuda'); self.prev_x=torch.zeros(1,P,G.opt.dim_c,device='cuda')
        torch.cuda.synchronize(); t1=time.perf_counter()
        z=lambda n: torch.zeros(1,n,G.opt.dim_c,device='cuda')
        x0=torch.randn(1,N,G.opt.dim_w,device='cuda',generator=self.gen)
        from torchdiffeq import odeint
        def f(tt,zt): return G.fmt.forward_with_cfg(t=tt.unsqueeze(0),x=zt,a=a_t,prev_x=self.prev_x,prev_a=self.prev_a,ref_x=b.t_lat,
                      gaze=z(N),prev_gaze=z(P),pose=z(N),prev_pose=z(P),cam=z(N),prev_cam=z(P),a_cfg_scale=b.cfg.a_cfg_scale)[:,P:]
        lat=odeint(f,x0,torch.linspace(0,1,b.cfg.nfe,device='cuda'),**G.odeint_kwargs)[-1][:,:self.F]
        self.prev_x=lat[:,-P:]; self.prev_a=a_t[:,self.F-P:self.F]
        frames=[]
        for t in range(self.F):
            out=R.decode(R.latent_token_decoder(R.adapt(lat[:,t],b.g_r)),b.m_r,b.f_r).float()
            out=(out.clamp(-1,1)+1)/2 if out.min()<0 else out.clamp(0,1)
            frames.append(out[0])
        arr=(torch.stack(frames).permute(0,2,3,1)*255).byte().cpu().numpy()
        self.hist=np.concatenate([self.hist,pcm.astype('float32')])[-len(self.hist):]
        torch.cuda.synchronize(); t2=time.perf_counter()
        return Block(arr,(t2-t0)*1000,(t1-t0)*1000)
