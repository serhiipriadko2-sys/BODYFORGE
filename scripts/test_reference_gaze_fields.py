import sys,unittest
from pathlib import Path
sys.dont_write_bytecode=True;sys.path.insert(0,str(Path(__file__).parent))
import numpy as np
from reference_gaze_fields import gaze_delta
C=np.array([[.03287,-.12182,1.573696],[-.03287,-.12182,1.573696]])
def arc(theta,r=.013):
 return C[0]+np.column_stack((np.zeros(len(theta)),-r*np.cos(theta),r*np.sin(theta)))
class GazeContracts(unittest.TestCase):
 def test_upper_moves_down(self):
  p=arc(np.array([.30]));d=gaze_delta(p,C);self.assertLess(d[0,2],-.0007)
 def test_lower_moves_up(self):
  p=arc(np.array([-.52]));d=gaze_delta(p,C);self.assertGreater(d[0,2],.00020)
 def test_radial_distance_preserved(self):
  p=arc(np.linspace(-1.3,1.3,500));q=p+gaze_delta(p,C)
  np.testing.assert_allclose(np.linalg.norm(q-C[0],axis=1),np.linalg.norm(p-C[0],axis=1),atol=5e-16)
 def test_horizontal_and_monotonic(self):
  p=arc(np.linspace(-1.3,1.3,2000));q=p+gaze_delta(p,C,.14,.08)
  np.testing.assert_array_equal(q[:,0],p[:,0]);a=np.arctan2(q[:,2]-C[0,2],-(q[:,1]-C[0,1]));self.assertTrue(np.all(np.diff(a)>0))
 def test_symmetry(self):
  p=arc(np.linspace(-.9,.9,200));q=p.copy();q[:,0]*=-1;d=gaze_delta(p,C);e=gaze_delta(q,C);e[:,0]*=-1;np.testing.assert_allclose(d,e,atol=2e-16)
 def test_outside_and_zero_exact(self):
  p=np.array([[0,0,0],[.033,-.12,1.49],[.09,-.13,1.57],[0,-.17,1.58],[.033,.01,1.57]])
  np.testing.assert_array_equal(gaze_delta(p,C),0)
  np.testing.assert_array_equal(gaze_delta(arc(np.array([.2])),C,0,0),0)
 def test_input_repeat_bound(self):
  p=arc(np.linspace(-1.4,1.4,100));old=p.copy();d=gaze_delta(p,C);np.testing.assert_array_equal(p,old);np.testing.assert_array_equal(d,gaze_delta(p,C));self.assertLess(np.linalg.norm(d,axis=1).max(),.002)
 def test_invalid(self):
  for p,c,u,l in [(np.zeros((2,2)),C,.1,.02),(np.array([[np.nan,0,0]]),C,.1,.02),(np.zeros((1,3)),C[:1],.1,.02),(np.zeros((1,3)),C,.15,.02),(np.zeros((1,3)),C,.1,-.01)]:
   with self.assertRaises(ValueError):gaze_delta(p,c,u,l)
if __name__=='__main__':
 result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(GazeContracts))
 if not result.wasSuccessful():raise AssertionError('Gaze field contracts failed')
 print('GAZE_FIELD_CONTRACT_PASS',result.testsRun)
