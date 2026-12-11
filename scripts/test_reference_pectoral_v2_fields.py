"""Revised artist brief: higher lower border and low sternum bridge.
The numbers constrain this calibrated mesh only, not human anatomy in general.
"""
import sys,unittest,numpy as np
from pathlib import Path
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
from reference_pectoral_v2_fields import pectoral_field
class PectoralV2Contracts(unittest.TestCase):
 def test_no_low_hanging_growth(self):
  p=np.array([[.09,-.12,1.190],[.14,-.12,1.199]])
  np.testing.assert_array_equal(pectoral_field(p,'VOLUME'),0)
 def test_small_continuous_sternum_bridge(self):
  p=np.array([[0,-.12,1.26],[0,-.12,1.30]])
  d=-pectoral_field(p,'VOLUME')[:,1];self.assertTrue(np.all(d>.003));self.assertTrue(np.all(d<.010))
 def test_broad_upper_crown(self):
  p=np.array([[.085,-.12,1.245],[.085,-.12,1.28],[.085,-.12,1.315]])
  d=-pectoral_field(p,'VOLUME')[:,1];self.assertTrue(np.all(d>.011));self.assertLess(float(d.max()/d.min()),1.9)
 def test_bound_and_support(self):
  x,z=np.meshgrid(np.linspace(-.25,.25,201),np.linspace(1.13,1.45,201));p=np.column_stack((x.ravel(),np.full(x.size,-.12),z.ravel()));d=pectoral_field(p,'VOLUME')+pectoral_field(p,'RELIEF')
  self.assertGreater(float(-d[:,1].min()),.018);self.assertLess(float(np.linalg.norm(d,axis=1).max()),.027001)
  q=np.array([[.25,-.12,1.25],[.08,.03,1.25],[.08,-.12,1.10],[.08,-.12,1.43]])
  np.testing.assert_array_equal(pectoral_field(q,'VOLUME'),0)
 def test_symmetry_and_direction(self):
  p=np.array([[.04,-.11,1.24],[.1,-.12,1.30],[.17,-.08,1.29]]);q=p.copy();q[:,0]*=-1
  a=pectoral_field(p,'VOLUME');b=pectoral_field(q,'VOLUME');np.testing.assert_allclose(a,b,rtol=0,atol=1e-14);np.testing.assert_array_equal(a[:,[0,2]],0);self.assertTrue(np.all(a[:,1]<=0))
 def test_smooth_and_immutable(self):
  z=np.linspace(1.14,1.42,5001);p=np.column_stack((np.full(len(z),.09),np.full(len(z),-.12),z));copy=p.copy();d=pectoral_field(p,'VOLUME')[:,1]
  self.assertLess(float(np.max(abs(np.diff(d)/np.diff(z)))),1.5);np.testing.assert_array_equal(copy,p);np.testing.assert_array_equal(d,pectoral_field(p,'VOLUME')[:,1])
 def test_invalid_inputs(self):
  for p,key in [(np.zeros((2,2)),'VOLUME'),(np.array([[np.inf,0,0]]),'RELIEF'),(np.zeros((1,3)),'UNKNOWN')]:
   with self.assertRaises(ValueError):pectoral_field(p,key)
if __name__=='__main__':
 r=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(PectoralV2Contracts))
 if not r.wasSuccessful():raise AssertionError('Pectoral V2 contracts failed')
 print('PECTORAL_V2_FIELD_CONTRACT_PASS',r.testsRun)
