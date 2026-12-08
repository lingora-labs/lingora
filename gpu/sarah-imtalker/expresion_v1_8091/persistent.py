"""Persistent neural session adapter; no Gradio, per-response video or avatar reset.
Upstream API pinned by config/provenance.json. GPU execution measured on Vast RTX 4090; see raw logs and report for scope.
"""
import copy
import time
from collections import deque
from dataclasses import dataclass

@dataclass
class FrameBlock:
    session: str
    epoch: int
    frames: object
    frame_start: int
    source_start: float
    source_ready: float
    generated_at: float
    model_ms: float
    audio_embedding_ms: float

class PersistentSession:
    def __init__(self, base, image, session_id, seed):
        import numpy as np
        import torch
        from flash_head.inference import get_base_data, get_infer_params
        self.np, self.torch = np, torch
        # Model/VAE/audio weights are shared. A single scheduler serializes all
        # model calls. Generator, visual reference and latent history are per session.
        self.pipe = copy.copy(base)
        get_base_data(self.pipe, image, seed, False)
        self.prepare_calls = 1
        self.params = get_infer_params()
        self.fps, self.sr = self.params['tgt_fps'], self.params['sample_rate']
        self.frames_per_chunk = self.params['frame_num'] - self.params['motion_frames_num']
        self.samples_per_chunk = self.frames_per_chunk * self.sr // self.fps
        self.audio = deque([0.] * (self.sr * self.params['cached_audio_duration']),
                           maxlen=self.sr * self.params['cached_audio_duration'])
        self.name, self.epoch, self.frame_cursor = session_id, 0, 0
        self.model_identity = id(base.model)

    def interrupt(self):
        # Drop queued output by epoch. Preserve face preparation and latent history.
        self.epoch += 1
        self.audio.clear()
        self.audio.extend([0.] * self.audio.maxlen)

    def push_complete_chunk(self, pcm, first_sample_at, complete_chunk_at):
        from flash_head.inference import get_audio_embedding, run_pipeline
        if len(pcm) != self.samples_per_chunk:
            raise ValueError('one complete incremental PCM chunk required')
        self.audio.extend(pcm)
        end = self.params['cached_audio_duration'] * self.fps
        start = end - self.params['frame_num']
        self.torch.cuda.synchronize()
        t0 = time.perf_counter()
        embedding = get_audio_embedding(self.pipe, self.np.asarray(self.audio), start, end)
        self.torch.cuda.synchronize()
        t1 = time.perf_counter()
        frames = run_pipeline(self.pipe, embedding)[self.params['motion_frames_num']:]
        self.torch.cuda.synchronize()
        t2 = time.perf_counter()
        array = frames.to('cpu').numpy().astype(self.np.uint8)
        result = FrameBlock(self.name, self.epoch, array, self.frame_cursor,
                            first_sample_at, complete_chunk_at, time.perf_counter(),
                            (t2-t1)*1000, (t1-t0)*1000)
        self.frame_cursor += len(array)
        return result
