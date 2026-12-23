"""Deterministic variety: 32-bit integer hash and a small seeded generator.

`hash32` and `mulberry32` are specified so that `src/core/hash.js` can compute the
same values: all arithmetic is modulo 2**32.
"""
import numpy as np

_M = 0xFFFFFFFF


def _mix(h):
    h ^= h >> 16
    h = h * 0x85EBCA6B & _M
    h ^= h >> 13
    h = h * 0xC2B2AE35 & _M
    return h ^ (h >> 16)


def hash32(*ints):
    """Hash of any number of integers (taken modulo 2**32) to an unsigned 32-bit int."""
    h = 0x9E3779B9
    for v in ints:
        h = _mix((h ^ (int(v) & _M)) * 0x01000193 & _M)
    return h


def hash_string(s):
    """FNV-1a of the UTF-8 bytes, finalised; unsigned 32-bit."""
    h = 0x811C9DC5
    for b in s.encode("utf-8"):
        h = (h ^ b) * 0x01000193 & _M
    return _mix(h)


def hash32_array(*columns):
    """Vectorised hash32: one value per row of the given integer arrays (uint32)."""
    cols = np.broadcast_arrays(*[np.asarray(c, dtype=np.int64) for c in columns])
    m = np.uint64(_M)
    h = np.full(cols[0].shape, 0x9E3779B9, dtype=np.uint64)
    for c in cols:
        h = (h ^ (c.astype(np.uint64) & m)) * np.uint64(0x01000193) & m
        h ^= h >> np.uint64(16)
        h = h * np.uint64(0x85EBCA6B) & m
        h ^= h >> np.uint64(13)
        h = h * np.uint64(0xC2B2AE35) & m
        h ^= h >> np.uint64(16)
    return h.astype(np.uint32)


def unit(*columns):
    """Uniform floats in [0, 1) from integer keys (vectorised hash32)."""
    return hash32_array(*columns) / 4294967296.0


def mulberry32(seed):
    """Generator function: returns next() -> float in [0, 1)."""
    state = seed & _M

    def imul(a, b):
        return a * b & _M

    def next_():
        nonlocal state
        state = (state + 0x6D2B79F5) & _M
        t = imul(state ^ (state >> 15), 1 | state)
        t = ((t + imul(t ^ (t >> 7), 61 | t)) & _M) ^ t
        return ((t ^ (t >> 14)) & _M) / 4294967296.0
    return next_
