import unittest,numpy as np,sys
from pathlib import Path
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
from reference_axilla_fields import axilla_retention
class AxillaContracts(unittest.TestCase):
 def test_center_retention(self):
  p=np.array([[.182,.03,1.205],[-.182,.03,1.205]])
  for v in (0.,.1,.5,1.):np.testing.assert_allclose(axilla_retention(p,v),v,atol=1e-15)
 def test_outside_exact(self):
  p=np.array([[0,0,1.20],[.40,.03,1.205],[.182,-.10,1.205],[.182,.03,1.4],[.182,.03,.9]])
  np.testing.assert_array_equal(axilla_retention(p,0),1.)
 def test_range(self):
  p=np.random.default_rng(42).uniform([-.4,-.2,.9],[.4,.2,1.5],(10000,3));r=axilla_retention(p,.2);self.assertTrue(np.all((r>=.2-1e-14)&(r<=1)))
 def test_reflection(self):
  p=np.random.default_rng(1).uniform([-.4,-.2,.9],[.4,.2,1.5],(1000,3));q=p.copy();q[:,0]*=-1;np.testing.assert_array_equal(axilla_retention(p),axilla_retention(q))
 def test_immutable_repeat(self):
  p=np.array([[.182,.03,1.205]]);a=p.copy();r=axilla_retention(p);np.testing.assert_array_equal(p,a);np.testing.assert_array_equal(r,axilla_retention(p))
 def test_disabled_exact(self):
  p=np.random.default_rng(1).normal(size=(100,3));np.testing.assert_array_equal(axilla_retention(p,1),1.)
 def test_continuity(self):
  x=np.linspace(.1,.26,10001);p=np.column_stack([x,np.full_like(x,.03),np.full_like(x,1.205)]);r=axilla_retention(p,0)
  self.assertLess(float(np.max(abs(np.diff(r)/np.diff(x)))),50.001);self.assertLess(float(abs(r[0]-1)),1e-15)
 def test_bad_inputs(self):
  for p,v in [(np.zeros((2,2)),0),(np.array([[np.nan,0,0]]),0),(np.zeros((1,3)),-1),(np.zeros((1,3)),2),(np.zeros((1,3)),np.nan)]:
   with self.assertRaises(ValueError):axilla_retention(p,v)
r=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(AxillaContracts))
if not r.wasSuccessful():raise AssertionError('Axilla contracts failed')
print('AXILLA_FIELD_CONTRACT_PASS',r.testsRun)
