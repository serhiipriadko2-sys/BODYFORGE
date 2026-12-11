import unittest,sys
from pathlib import Path
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
import numpy as np
from reference_projection import detail_ratio, sample_bilinear, blend_detail
class ProjectionContracts(unittest.TestCase):
 def test_constant_has_no_lighting(self):
  a=np.full((17,23,3),.2);np.testing.assert_allclose(detail_ratio(a,3),1,atol=1e-12)
 def test_exposure_invariant(self):
  a=np.full((21,21,3),.3);a[10,10]=.12
  np.testing.assert_allclose(detail_ratio(a,3),detail_ratio(a*.7,3),atol=1e-12)
 def test_retains_fine_dark_feature(self):
  a=np.full((21,21,3),.3);a[10,10]=.12;r=detail_ratio(a,3)
  self.assertLess(float(r[10,10,0]),.65);self.assertGreater(float(r[10,9,0]),1)
 def test_bilinear_and_invalid(self):
  a=np.arange(12,dtype=float).reshape(2,2,3);v,valid=sample_bilinear(a,np.array([.5,-1,2]),np.array([.5,0,1]))
  np.testing.assert_allclose(v[0],[4.5,5.5,6.5]);np.testing.assert_array_equal(valid,[True,False,False])
 def test_mask_exact_and_bounded(self):
  base=np.array([[.2,.3,.4],[.4,.5,.6]],dtype=np.float32);old=base.copy()
  out=blend_detail(base,np.full_like(base,.55),np.array([0.,1.]),.6)
  np.testing.assert_array_equal(out[0],base[0]);np.testing.assert_array_equal(base,old)
  self.assertTrue(np.all(out[1]<base[1]));self.assertTrue(np.all(out>=0))
 def test_rejects_bad_inputs(self):
  with self.assertRaises(ValueError):detail_ratio(np.array([1.,2.]),2)
  with self.assertRaises(ValueError):detail_ratio(np.ones((4,4,3)),0)
  with self.assertRaises(ValueError):blend_detail(np.ones((2,3)),np.ones((2,3)),np.array([0.,1.]),1.2)
if __name__=='__main__':
 r=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(ProjectionContracts))
 if not r.wasSuccessful():raise AssertionError('Projection contracts failed')
 print('PROJECTION_CONTRACT_PASS',r.testsRun)
