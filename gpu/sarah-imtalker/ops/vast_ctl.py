#!/usr/bin/env python3
"""Minimal Vast.ai control for Sarah's GPU. Instance is pinned to 64758901.
Never destroys. Never touches 64609434. Reads the API key from env VAST_API_KEY; never prints it."""
import json, os, sys, time, urllib.request

INSTANCE = 64758901
FORBIDDEN = {64609434}
API = "https://console.vast.ai/api/v0"

def call(method, path, body=None):
    key = os.environ.get("VAST_API_KEY", "").strip()
    if not key:
        sys.exit("VAST_API_KEY missing")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method,
                                 headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode() or "{}")

def info():
    assert INSTANCE not in FORBIDDEN
    i = call("GET", f"/instances/{INSTANCE}/").get("instances") or {}
    ports = (i.get("ports") or {}).get("22/tcp") or []
    return {
        "id": i.get("id"), "actual_status": i.get("actual_status"), "intended_status": i.get("intended_status"),
        "gpu": i.get("gpu_name"), "dph_total": i.get("dph_total"),
        "ssh_direct_host": i.get("public_ipaddr"), "ssh_direct_port": ports[0]["HostPort"] if ports else None,
        "ssh_proxy_host": i.get("ssh_host"), "ssh_proxy_port": i.get("ssh_port"),
    }

def credit():
    return call("GET", "/users/current/").get("credit")

def set_state(state):
    if state not in ("running", "stopped"):
        sys.exit("refused state")
    return call("PUT", f"/instances/{INSTANCE}/", {"state": state})

def wait(status, timeout=900):
    t0 = time.time()
    while time.time() - t0 < timeout:
        cur = info()
        if (cur["actual_status"] in ("exited", "stopped") and cur["intended_status"] == "stopped") if status == "stopped" else cur["actual_status"] == status:
            return cur
        time.sleep(15)
    sys.exit(f"timeout waiting for {status}; last={cur}")

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "info"
    if cmd == "info":
        out = info(); out["credit_usd"] = credit(); print(json.dumps(out))
    elif cmd == "start":
        print(json.dumps(set_state("running"))); print(json.dumps(wait("running")))
    elif cmd == "stop":
        print(json.dumps(set_state("stopped"))); print(json.dumps(wait("stopped", 600)))
    else:
        sys.exit("usage: vast_ctl.py info|start|stop")
