"""External-host termination worker. Prepared, NOT armed in this experiment.

Must be hosted on independently verified durable infrastructure before rental.
No provisioning or billing API is called by this script. No token is logged.
"""
import argparse
import json
import os
import time
import urllib.error
import urllib.request

class Runpod:
    def __init__(self, token): self.token = token
    def request(self, method, path):
        req = urllib.request.Request('https://api.runpod.io/v2' + path,
            headers={'Authorization': 'Bearer ' + self.token}, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as response:
                body = response.read()
                return json.loads(body) if body else None
        except urllib.error.HTTPError as error:
            if error.code == 404: return None
            raise RuntimeError('runpod_http_' + str(error.code)) from None
    def find(self, name):
        data = self.request('GET', '/pods')
        pods = data.get('pods', data.get('data')) if isinstance(data, dict) else data
        if not isinstance(pods, list): raise RuntimeError('unrecognized_pod_list_schema')
        return [p for p in pods if p.get('name') == name]
    def delete(self, pod_id): self.request('DELETE', '/pods/' + pod_id)
    def exists(self, pod_id): return self.request('GET', '/pods/' + pod_id) is not None

def terminate_once(api, exact_name):
    if not exact_name.startswith('LINGORA-ECO-GPU-01-') or len(exact_name) < 40:
        raise ValueError('unique_test_name_required')
    found = api.find(exact_name)
    result = []
    for pod in found:
        api.delete(pod['id'])
        result.append({'id': pod['id'], 'absent': not api.exists(pod['id'])})
    return result

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--name', required=True)
    parser.add_argument('--deadline', required=True, type=float)
    args = parser.parse_args()
    if args.deadline > time.time() + 3600: raise SystemExit('deadline_exceeds_authorization')
    api = Runpod(os.environ['RUNPOD_API_KEY'])
    # Keep checking the same absolute deadline; retries never extend the lease.
    while time.time() < args.deadline: time.sleep(min(2, args.deadline-time.time()))
    for attempt in range(12):
        try:
            result = terminate_once(api, args.name)
            print(json.dumps({'event': 'termination_check', 'at': time.time(), 'resources': result}), flush=True)
            if all(p['absent'] for p in result): return
        except Exception as error:
            print(json.dumps({'event': 'termination_retry', 'at': time.time(), 'type': type(error).__name__}), flush=True)
        time.sleep(2)
    raise SystemExit('TERMINATION_NOT_CONFIRMED')
if __name__ == '__main__': main()
