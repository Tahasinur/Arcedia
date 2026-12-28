import { describe, expect, it } from 'vitest';
import { resolveRequestId } from './logging.js';

describe('resolveRequestId (SEC-13)', () => {
  it('preserves valid request IDs and replaces malformed/injected ones with UUIDs', () => {
    expect(resolveRequestId('req_123.abc-456')).toBe('req_123.abc-456');
    const bad1 = resolveRequestId('bad\r\nSet-Cookie: evil=1');
    const bad2 = resolveRequestId('a'.repeat(200));
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(bad1).toMatch(uuidPattern);
    expect(bad2).toMatch(uuidPattern);
  });
});
