import unittest,numpy as np,sys
from pathlib import Path
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
from reference_leg_detail_v2_fields import KEYS,leg_delta
class LegContracts(unittest.TestCase):
 def setUp(self):
  self.p=np.array([[.12,-.09,.64],[.18,-.07,.65],[.07,-.055,.56],[.17,.063,.64],[.08,.06,.61],[.123,.091,.35],[.19,.084,.39],[.18,.080,.26],[.12,-.1,.74],[.16,.06,.16],[.125,-.04,.49],[.14,.03,1.1],[0.,0.,.65]])
  self.old=np.zeros_like(self.p)
 def f(self,k,p=None,**kw):return leg_delta(self.p if p is None else p,self.old,k,**kw)
 def test_each_field_nonempty(self):
  for v in (1,2):
   for k in KEYS:self.assertGreater(np.linalg.norm(self.f(k,variant=v)),.001,k)
 def test_protected(self):
  for k in KEYS:
   for v in (1,2):np.testing.assert_array_equal(self.f(k,variant=v)[8:],np.zeros((5,3)))
 def test_mirror(self):
  q=self.p.copy();q[:,0]*=-1
  for k in KEYS:
   d=self.f(k);d[:,0]*=-1;np.testing.assert_allclose(d,self.f(k,q),atol=1e-12)
 def test_zero_and_determinism(self):
  for k in KEYS:
   np.testing.assert_array_equal(self.f(k,strength=0),self.old)
   np.testing.assert_array_equal(self.f(k),self.f(k))
 def test_bound(self):
  for k in KEYS:
   for v in (1,2):self.assertLess(np.linalg.norm(self.f(k,variant=v),axis=1).max(),.025)
 def test_bad_input(self):
  with self.assertRaises(ValueError):self.f('missing')
  with self.assertRaises(ValueError):self.f(KEYS[0],variant=4)
 def test_distinct_variants(self):
  for k in KEYS:self.assertGreater(np.linalg.norm(self.f(k,variant=2)-self.f(k,variant=1)),1e-5)
if __name__=='__main__':unittest.main(argv=['test'],verbosity=2)
