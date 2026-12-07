"""Epoch-aware incremental frame queue for a future WebRTC VideoStreamTrack.
No file-based backend; no microphone or separate intelligence here.
"""
from collections import deque

class FrameQueue:
    def __init__(self, capacity=75):
        self.epoch = 0
        self.capacity = capacity
        self.items = deque()
        self.dropped = 0
    def interrupt(self):
        self.epoch += 1
        self.dropped += len(self.items)
        self.items.clear()
        return self.epoch
    def put(self, epoch, frame, pts):
        if epoch != self.epoch:
            self.dropped += 1
            return False
        if len(self.items) >= self.capacity:
            self.dropped += 1
            self.items.popleft()
        self.items.append((frame, pts))
        return True
    def pop(self):
        return self.items.popleft() if self.items else None
