"""Pure rest-space pose mathematics, independent of Blender."""
import numpy as np


def bend_segment(points: np.ndarray, length: float, curl_deg: float, splay_deg: float = 0.0) -> np.ndarray:
    """Return local points with an inextensible smoothly bending centreline."""
    points = np.asarray(points, dtype=np.float64)
    if points.ndim != 2 or points.shape[1] != 3 or not np.isfinite(points).all():
        raise ValueError('Expected finite Nx3 points')
    if not np.isfinite([length, curl_deg, splay_deg]).all() or length <= 0:
        raise ValueError('Invalid pose parameters')
    if abs(curl_deg) > 85 or abs(splay_deg) > 45:
        raise ValueError('Pose outside bounded review range')
    if curl_deg == 0 and splay_deg == 0:
        return points.copy()
    result = points.copy()
    active = points[:, 0] > 0
    if not active.any():
        return result
    # Centreline is integrated from unit tangents, so it cannot shrink or
    # stretch longitudinally. Local cross sections remain orthonormal.
    grid = np.linspace(0.0, length, 2049)
    t = grid / length
    ease = t * t * (3.0 - 2.0 * t)
    curl = np.deg2rad(curl_deg) * ease
    yaw = np.deg2rad(splay_deg) * ease
    tangents = np.column_stack((np.cos(yaw)*np.cos(curl), np.sin(yaw)*np.cos(curl), np.sin(curl)))
    increments = (tangents[1:] + tangents[:-1]) * (length / 2048 / 2)
    centre = np.vstack((np.zeros((1, 3)), np.cumsum(increments, axis=0)))
    local = points[active]
    s = local[:, 0]
    sc = np.minimum(s, length)
    path = np.column_stack([np.interp(sc, grid, centre[:, j]) for j in range(3)])
    path += np.maximum(0.0, s-length)[:, None] * tangents[-1]
    u = np.clip(s / length, 0, 1)
    angle = u*u*(3-2*u)
    phi = angle * np.deg2rad(curl_deg)
    theta = angle * np.deg2rad(splay_deg)
    across = np.column_stack((-np.sin(theta), np.cos(theta), np.zeros(len(theta))))
    palm = np.column_stack((-np.cos(theta)*np.sin(phi), -np.sin(theta)*np.sin(phi), np.cos(phi)))
    result[active] = path + local[:, 1, None]*across + local[:, 2, None]*palm
    return result
