import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalId } from './secureLocalId';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('secure local identity', () => {
  it('uses the native UUID API without ambient randomness', () => {
    const uuid = '11111111-1111-4111-8111-111111111111';
    const randomUUID = vi.fn(() => uuid);
    const random = vi.spyOn(Math, 'random').mockImplementation(() => { throw Error('unexpected random'); });
    vi.stubGlobal('crypto', { randomUUID });
    expect(createLocalId()).toBe(uuid);
    expect(randomUUID).toHaveBeenCalledOnce();
    expect(random).not.toHaveBeenCalled();
  });
  it('uses 16 secure bytes with RFC UUID version and variant bits when randomUUID is unavailable', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => bytes.fill(255));
    vi.stubGlobal('crypto', { getRandomValues });
    expect(createLocalId()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(getRandomValues).toHaveBeenCalledOnce();
    expect(getRandomValues.mock.calls[0][0]).toHaveLength(16);
  });
  it('fails closed without crypto', () => {
    vi.stubGlobal('crypto', undefined);
    expect(() => createLocalId()).toThrow('Secure local identity unavailable');
  });
  it('does not silently replace a failed native generator', () => {
    const getRandomValues = vi.fn();
    vi.stubGlobal('crypto', { randomUUID: () => { throw Error('entropy unavailable'); }, getRandomValues });
    expect(() => createLocalId()).toThrow('entropy unavailable');
    expect(getRandomValues).not.toHaveBeenCalled();
  });
});
