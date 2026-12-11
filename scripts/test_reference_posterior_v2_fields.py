import unittest,numpy as np
import sys
from pathlib import Path
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
from reference_posterior_v2_fields import KEYS,posterior_delta
class PosteriorContracts(unittest.TestCase):
 def setUp(self):
  self.p=np.array([[.09,.095,1.29],[.105,.09,1.17],[.05,.08,1.07],[.215,.075,1.33],[.05,.09,1.35],[.18,.05,1.20],[.09,-.08,1.29],[.09,.09,1.45],[.09,.09,.95],[0,.09,1.27]])
  self.n=np.tile([0,1,0],(len(self.p),1));self.t=np.ones(len(self.p));self.a=np.ones(len(self.p));self.old=np.tile([0,.01,0],(len(self.p),1))
 def f(self,k,p=None,**kw):return posterior_delta(self.p if p is None else p,self.n,self.t,self.a,self.old,k,**kw)
 def test_each_field_nonempty(self):
  for k in KEYS:self.assertGreater(np.linalg.norm(self.f(k)),.0001,k)
 def test_protected(self):
  for k in KEYS:self.assertTrue(np.array_equal(self.f(k)[5:9],np.zeros((4,3))),k)
 def test_disabled(self):
  for k in KEYS:self.assertTrue(np.array_equal(self.f(k,strength=0),np.zeros_like(self.p)))
 def test_mirror(self):
  q=self.p.copy();q[:,0]*=-1
  for k in KEYS:
   d=self.f(k);d[:,0]*=-1;np.testing.assert_allclose(d,self.f(k,q),atol=1e-12)
 def test_bounded(self):
  for k in KEYS:self.assertLessEqual(np.linalg.norm(self.f(k),axis=1).max(),.020)
 def test_repeat_and_immutable(self):
  p=self.p.copy();o=self.old.copy()
  for k in KEYS:np.testing.assert_array_equal(self.f(k),self.f(k))
  np.testing.assert_array_equal(p,self.p);np.testing.assert_array_equal(o,self.old)
 def test_bad_input(self):
  with self.assertRaises(ValueError):self.f('missing')
  with self.assertRaises(ValueError):self.f(KEYS[0],strength=2)
if __name__=='__main__':unittest.main(argv=['test'],verbosity=2)
