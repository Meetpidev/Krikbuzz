import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hashPassword, signToken, verifyPassword, verifyToken } from '../auth.ts';
import { SlidingWindowRateLimiter } from '../rateLimiter.ts';

describe('Auth utilities & rate limiter', () => {
  it('hashes and verifies passwords with scrypt securely', async () => {
    const hash = await hashPassword('StrongCricketPass!99');
    assert.ok(hash.includes(':'));
    assert.equal(await verifyPassword('StrongCricketPass!99', hash), true);
    assert.equal(await verifyPassword('wrong-password', hash), false);
    assert.equal(await verifyPassword('StrongCricketPass!99', 'invalid-hash'), false);
  });

  it('signs JWTs and rejects tampered tokens or wrong secret', () => {
    const token = signToken({
      id: 'usr_123',
      email: 'fan@example.com',
      name: 'Virat Fan',
      role: 'fan',
    });

    const verified = verifyToken(token);
    assert.ok(verified);
    assert.equal(verified.sub, 'usr_123');
    assert.equal(verified.role, 'fan');

    // Tamper payload
    const parts = token.split('.');
    parts[1] = Buffer.from(JSON.stringify({ sub: 'usr_123', role: 'admin', exp: 9999999999 })).toString('base64url');
    assert.equal(verifyToken(parts.join('.')), null);

    // Wrong secret
    assert.equal(verifyToken(token, 'completely-different-secret'), null);
  });

  it('enforces sliding window rate limit of 5 messages per 10 seconds', () => {
    const limiter = new SlidingWindowRateLimiter(5, 10_000);
    const t0 = 1_000_000;

    for (let i = 0; i < 5; i++) {
      const check = limiter.check('usr_1', t0 + i * 500);
      assert.equal(check.allowed, true);
    }

    const sixth = limiter.check('usr_1', t0 + 3_000);
    assert.equal(sixth.allowed, false);
    assert.ok(sixth.retryAfterMs > 0);

    // Different user is independent
    assert.equal(limiter.check('usr_2', t0 + 3_000).allowed, true);

    // After window elapses, user is allowed again
    assert.equal(limiter.check('usr_1', t0 + 10_500).allowed, true);
  });
});
