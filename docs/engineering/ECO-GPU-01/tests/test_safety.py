import copy
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src'))
from lease import gate
from reaper import terminate_once
from frame_queue import FrameQueue
from economics import actual_cost, scenarios

class Safety(unittest.TestCase):
    def valid_unit_fixture(self):
        return {'gpu':'NVIDIA GeForce RTX 4090','gpu_count':1,'gpu_hourly_usd':.34,
          'max_billable_seconds':3600,'capacity_available':True,'balance_usd':10,
          'lease_started_epoch':1000,'persistent_volumes':[],
          'watchdog':{'armed':True,'independent_verified':True,'verification_reference':'UNIT_TEST_ONLY',
          'survives_work_and_container_failure':True,'action':'terminate','terminate_at_epoch':4000}}
    def test_armed_fixture_only(self): self.assertTrue(gate(self.valid_unit_fixture(),1001)['allowed'])
    def test_unarmed_blocks(self):
        c=self.valid_unit_fixture();c['watchdog']['armed']=False
        self.assertIn('independent_termination_not_verified',gate(c,1001)['reasons'])
    def test_cannot_expand_gpu_or_time(self):
        for key,value in [('gpu','RTX 5090'),('gpu_count',3),('gpu_hourly_usd',.90),('max_billable_seconds',3601)]:
            c=self.valid_unit_fixture();c[key]=value;self.assertFalse(gate(c,1001)['allowed'])
    def test_expired_and_no_balance_and_capacity(self):
        c=self.valid_unit_fixture();c['balance_usd']=0;c['capacity_available']=False
        r=gate(c,4001);self.assertFalse(r['allowed']);self.assertIn('no_balance',r['reasons'])
    def test_exact_resource_deletion(self):
        class Fake:
            def __init__(self): self.removed=[]
            def find(self,name): return [{'id':'only-test-pod','name':name}]
            def delete(self,id): self.removed.append(id)
            def exists(self,id): return id not in self.removed
        api=Fake();r=terminate_once(api,'LINGORA-ECO-GPU-01-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')
        self.assertEqual(api.removed,['only-test-pod']);self.assertTrue(r[0]['absent'])
        with self.assertRaises(ValueError): terminate_once(api,'production')
    def test_interrupt_discards_old_epoch(self):
        q=FrameQueue(2);q.put(0,'old',0);q.interrupt()
        self.assertFalse(q.put(0,'late',1));self.assertTrue(q.put(1,'new',2))
        self.assertEqual(q.pop(),('new',2));self.assertIsNone(q.pop())
    def test_queue_is_bounded(self):
        q=FrameQueue(2)
        for i in range(5): q.put(0,i,i)
        self.assertEqual(len(q.items),2);self.assertEqual(q.dropped,3)
    def test_no_video_cost_is_undefined(self): self.assertIsNone(actual_cost(0,0,0)['usd_per_generated_av_minute'])
    def test_scenarios_are_not_measurements(self):
        rows=scenarios(.34);self.assertAlmostEqual(rows[-1]['gpu_usd_per_av_minute'],.34/180)
        self.assertEqual(rows[0]['status'],'HYPOTHETICAL_NOT_MEASURED')
if __name__=='__main__':unittest.main()
