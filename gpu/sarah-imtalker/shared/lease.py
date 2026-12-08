"""Validate runtime authorization before importing CUDA. Provider deletion is separate."""
import json
import time
from pathlib import Path

GPU = 'NVIDIA GeForce RTX 4090'

def gate(config, now=None):
    now = time.time() if now is None else now
    reasons = []
    if config.get('gpu') != GPU or config.get('gpu_count') != 1:
        reasons.append('gpu_not_authorized')
    if not 0 < config.get('gpu_hourly_usd', 999) <= .89:
        reasons.append('gpu_rate_above_authorization')
    authorized = config.get('director_authorized_seconds', 3600)
    if not 0 < authorized <= 7200 or not 0 < config.get('max_billable_seconds', 0) <= authorized:
        reasons.append('invalid_time_limit')
    if config.get('capacity_available') is not True:
        reasons.append('no_capacity')
    if config.get('balance_usd', 0) <= 0:
        reasons.append('no_balance')
    w = config.get('watchdog', {})
    # An in-pod sleep, stopped container, local Work process, or unsigned JSON
    # assertion is NOT independent/durable evidence of a provider-side lease.
    if not config.get('director_waived_independent_precondition', False) and (w.get('armed') is not True or w.get('independent_verified') is not True
            or not w.get('verification_reference')
            or w.get('action') != 'terminate'
            or w.get('survives_work_and_container_failure') is not True):
        reasons.append('independent_termination_not_verified')
    if not (config.get('lease_started_epoch', now+1) <= now < w.get('terminate_at_epoch', 0)
            <= config.get('lease_started_epoch', 0)+config.get('max_billable_seconds', 0)):
        reasons.append('deadline_missing_expired_or_over_budget')
    if config.get('persistent_volumes'):
        reasons.append('persistent_storage_not_authorized')
    return {'allowed': not reasons, 'reasons': reasons}

def require_lease(file):
    config = json.loads(Path(file).read_text())
    result = gate(config)
    if not result['allowed']:
        raise RuntimeError('LEASE_BLOCKED:' + ','.join(result['reasons']))
    return config
