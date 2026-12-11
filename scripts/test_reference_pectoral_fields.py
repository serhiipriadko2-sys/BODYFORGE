"""Pure artist-field invariants. Passing is not anatomical or visual acceptance."""
import sys, unittest, numpy as np
from pathlib import Path
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
from reference_pectoral_fields import pectoral_field
class PectoralContracts(unittest.TestCase):
 def test_positive_broad_growth(self):
  p=np.array([[.085,-.12,1.235],[.085,-.12,1.28],[.085,-.12,1.315]])
  d=pectoral_field(p,'VOLUME');self.assertTrue(np.all(-d[:,1]>.012))
  self.assertLess(float(np.max(-d[:,1])/np.min(-d[:,1])),1.8)
 def test_amplitude_bound(self):
  x,z=np.meshgrid(np.linspace(-.24,.24,161),np.linspace(1.13,1.42,161));p=np.column_stack((x.ravel(),np.full(x.size,-.12),z.ravel()))
  d=pectoral_field(p,'VOLUME')+pectoral_field(p,'RELIEF');self.assertGreater(float(-d[:,1].min()),.018);self.assertLessEqual(float(np.linalg.norm(d,axis=1).max()),.027001)
 def test_compact_support(self):
  p=np.array([[0,-.12,1.25],[.25,-.12,1.25],[.08,.03,1.25],[.08,-.12,1.10],[.08,-.12,1.43]])
  np.testing.assert_array_equal(pectoral_field(p,'VOLUME'),np.zeros_like(p))
 def test_symmetry(self):
  p=np.array([[.04,-.11,1.22],[.1,-.12,1.30],[.17,-.08,1.29]]);q=p.copy();q[:,0]*=-1
  np.testing.assert_allclose(pectoral_field(p,'VOLUME'),pectoral_field(q,'VOLUME'),rtol=0,atol=1e-14)
 def test_no_lateral_or_vertical_motion(self):
  p=np.array([[.08,-.12,1.25],[.13,-.09,1.32]]);d=pectoral_field(p,'RELIEF');np.testing.assert_array_equal(d[:,[0,2]],0);self.assertTrue(np.all(d[:,1]<=0))
 def test_smooth_falloff(self):
  z=np.linspace(1.14,1.41,5001);p=np.column_stack((np.full(len(z),.09),np.full(len(z),-.12),z));d=pectoral_field(p,'VOLUME')[:,1]
  self.assertGreater(float(d.max()-d.min()),.01);self.assertLess(float(np.max(np.abs(np.diff(d)/np.diff(z)))),1.5)
 def test_input_immutable_repeat(self):
  p=np.array([[.08,-.11,1.30]]);b=p.copy();a=pectoral_field(p,'VOLUME');np.testing.assert_array_equal(b,p);np.testing.assert_array_equal(a,pectoral_field(p,'VOLUME'))
 def test_invalid_inputs(self):
  for p,key in [(np.zeros((2,2)),'VOLUME'),(np.array([[np.nan,0,0]]),'RELIEF'),(np.zeros((1,3)),'UNKNOWN')]:
   with self.assertRaises(ValueError):pectoral_field(p,key)
if __name__=='__main__':
 r=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(PectoralContracts))
 if not r.wasSuccessful():raise AssertionError('Pectoral field contracts failed')
 print('PECTORAL_FIELD_CONTRACT_PASS',r.testsRun)
