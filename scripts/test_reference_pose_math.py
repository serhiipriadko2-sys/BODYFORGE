"""Mathematical contracts; these do not grade anatomy or artistic likeness."""
import sys
import unittest
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).parent))
from reference_pose_math import bend_segment


class BendContracts(unittest.TestCase):
    def test_zero_is_exact(self):
        p=np.random.default_rng(42).normal(size=(40,3))*.04
        np.testing.assert_array_equal(bend_segment(p,.08,0,0),p)

    def test_proximal_is_exact(self):
        p=np.array([[-.01,.02,-.01],[0,.01,.02]])
        np.testing.assert_array_equal(bend_segment(p,.08,40,12),p)

    def test_curl_is_effective(self):
        p=np.array([[.08,0,0]])
        q=bend_segment(p,.08,40,0)
        self.assertGreater(q[0,2],.020)
        self.assertLess(q[0,0],.078)

    def test_centreline_length(self):
        s=np.linspace(0,.08,2001);p=np.column_stack([s,np.zeros_like(s),np.zeros_like(s)])
        q=bend_segment(p,.08,42,-12)
        self.assertAlmostEqual(float(np.linalg.norm(np.diff(q,axis=0),axis=1).sum()),.08,places=6)
        self.assertGreater(float(q[-1,2]),.02)

    def test_cross_section_preserved(self):
        p=np.array([[.065,0,0],[.065,.006,0],[.065,0,.005]])
        q=bend_segment(p,.08,48,17);a=q[1]-q[0];b=q[2]-q[0]
        self.assertAlmostEqual(float(np.linalg.norm(a)),.006,places=10)
        self.assertAlmostEqual(float(np.linalg.norm(b)),.005,places=10)
        self.assertAlmostEqual(float(a@b),0,places=12)

    def test_splay_sign(self):
        p=np.array([[.08,0,0]])
        self.assertGreater(bend_segment(p,.08,0,15)[0,1],.005)
        self.assertLess(bend_segment(p,.08,0,-15)[0,1],-.005)

    def test_repeat_and_input_unchanged(self):
        p=np.array([[0,0,0],[.04,.006,-.003],[.10,0,0]]);old=p.copy()
        a=bend_segment(p,.08,35,7);b=bend_segment(p,.08,35,7)
        np.testing.assert_array_equal(p,old);np.testing.assert_array_equal(a,b)
        self.assertTrue(np.isfinite(a).all())

    def test_invalid_is_rejected(self):
        for p,l,c,s in [(np.ones(3),.08,20,0),(np.array([[np.nan,0,0]]),.08,20,0),(np.zeros((1,3)),0,20,0),(np.zeros((1,3)),.08,100,0),(np.zeros((1,3)),.08,20,50)]:
            with self.assertRaises(ValueError):bend_segment(p,l,c,s)


suite=unittest.defaultTestLoader.loadTestsFromTestCase(BendContracts)
result=unittest.TextTestRunner(verbosity=2).run(suite)
if not result.wasSuccessful():raise AssertionError('Reference pose mathematics failed')
print('REFERENCE_POSE_MATH_PASS',result.testsRun,flush=True)
