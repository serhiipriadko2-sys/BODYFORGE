"""Pure field invariants. Does not assert identity or visual acceptance."""
import sys,unittest
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).parent))
import numpy as np
from reference_portrait_fields import portrait_delta

class PortraitContracts(unittest.TestCase):
 def test_zero_and_outside_exact(self):
  p=np.array([[.04,-.12,1.49],[.36,-.10,.82],[0,-.05,1.20],[.085,-.05,1.55],[0,0,1.69]])
  self.assertTrue(np.array_equal(portrait_delta(p,0),np.zeros_like(p)))
  self.assertTrue(np.array_equal(portrait_delta(p)[1:],np.zeros((4,3))))
 def test_jaw_and_chin_effect(self):
  p=np.array([[.058,-.078,1.478],[.014,-.132,1.465]])
  d=portrait_delta(p)
  self.assertGreater(d[0,0],.003)
  self.assertLess(d[1,1],-.002)
 def test_brow_effect(self):
  d=portrait_delta(np.array([[.034,-.138,1.605]]))
  self.assertLess(d[0,2],-.002)
 def test_eye_contact_reserve(self):
  x,z=np.meshgrid(np.linspace(.010,.057,10),np.linspace(1.551,1.592,10))
  p=np.column_stack((x.ravel(),np.full(x.size,-.133),z.ravel()))
  self.assertTrue(np.array_equal(portrait_delta(p),np.zeros_like(p)))
 def test_lip_contact_reserve(self):
  p=np.array([[.03,-.12,1.50],[0,-.14,1.51],[-.039,-.118,1.491]])
  self.assertTrue(np.array_equal(portrait_delta(p),np.zeros_like(p)))
 def test_symmetry(self):
  p=np.array([[.058,-.078,1.478],[.014,-.132,1.465],[.034,-.138,1.605],[.05,-.10,1.534]])
  flip=np.array([-1,1,1]);np.testing.assert_allclose(portrait_delta(p*flip),portrait_delta(p)*flip,atol=1e-14)
 def test_bound_and_no_mutation(self):
  rng=np.random.default_rng(311);p=rng.uniform([-.12,-.19,1.3],[.12,.08,1.75],(3000,3));copy=p.copy()
  d=portrait_delta(p);self.assertTrue(np.isfinite(d).all());self.assertLess(np.linalg.norm(d,axis=1).max(),.012)
  self.assertTrue(np.array_equal(p,copy));self.assertTrue(np.array_equal(d,portrait_delta(p)))
 def test_linear_strength(self):
  p=np.array([[.058,-.078,1.478],[.014,-.132,1.465],[.034,-.138,1.605]])
  np.testing.assert_allclose(portrait_delta(p,.5),portrait_delta(p)*.5,atol=1e-14)
 def test_invalid(self):
  for p,s in [(np.array([[np.nan,0,0]]),1),(np.ones((2,2)),1),(np.ones((2,3)),-.1),(np.ones((2,3)),1.1)]:
   with self.assertRaises(ValueError):portrait_delta(p,s)

result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(PortraitContracts))
if not result.wasSuccessful():raise AssertionError('Portrait field contracts failed')
print('PORTRAIT_FIELD_CONTRACT_PASS',result.testsRun)
