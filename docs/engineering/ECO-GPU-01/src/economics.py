"""Scenario calculator; never converts a published FPS claim to measured capacity."""
import csv
import json
from pathlib import Path

def scenarios(hourly, sessions=3, storage_hourly=0):
    if hourly < 0 or storage_hourly < 0 or sessions < 1: raise ValueError('invalid_input')
    return [{'occupancy':o,'sessions_assumed':sessions,
             'gpu_usd_per_av_minute':hourly/(60*sessions*o),
             'storage_usd_per_av_minute':storage_hourly/(60*sessions*o),
             'gpu_plus_storage_usd_per_av_minute':(hourly+storage_hourly)/(60*sessions*o),
             'status':'HYPOTHETICAL_NOT_MEASURED'} for o in (.25,.5,.75,1)]

def actual_cost(billed_seconds, gpu_hourly, video_minutes, extras=0):
    cost=billed_seconds/3600*gpu_hourly+extras
    return {'gpu_and_extra_usd':cost,'billed_seconds':billed_seconds,
            'generated_av_minutes':video_minutes,
            'usd_per_generated_av_minute':cost/video_minutes if video_minutes>0 else None}

if __name__=='__main__':
    out=Path(__file__).resolve().parents[1]/'reports'
    rows=[dict(gpu_hourly_usd=price,**r) for price in (.34,.89) for r in scenarios(price,3,.007)]
    with (out/'occupancy_scenarios.csv').open('w') as f:
        writer=csv.DictWriter(f,fieldnames=rows[0].keys());writer.writeheader();writer.writerows(rows)
    (out/'actual_cost.json').write_text(json.dumps(actual_cost(0,0,0),indent=2)+'\n')
