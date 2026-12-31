import { afterEach, describe, expect, it, vi } from 'vitest';
import { SafeConsoleLogger } from '../../src/infrastructure/logging/safe-console-logger';

describe('SafeConsoleLogger', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('绝不在日志消息或元数据中打印完整手机号与 Token', () => {
    const rawPhone = '13812345678';
    const rawJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEifQ.signature123';
    const rawBearer = `Bearer ${rawJwt}`;

    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const logger = new SafeConsoleLogger();
    logger.info(`User ${rawPhone} redeemed coupon with ${rawBearer}`, {
      userPhone: rawPhone,
      authToken: rawJwt,
      nested: {
        mobile: rawPhone,
        authorization: rawBearer,
      },
    });
    logger.warn(`Duplicate attempt from ${rawPhone}`, { token: 'secret-token-xyz' });
    logger.error(`Auth failed for ${rawJwt}`, { phone: rawPhone });

    const allOutputs = [
      ...infoSpy.mock.calls.flat(),
      ...warnSpy.mock.calls.flat(),
      ...errorSpy.mock.calls.flat(),
    ].map(String);

    expect(allOutputs.length).toBe(3);

    for (const output of allOutputs) {
      expect(output).not.toContain(rawPhone);
      expect(output).not.toContain(rawJwt);
      expect(output).not.toContain('secret-token-xyz');
    }

    expect(allOutputs[0]).toContain('138****5678');
    expect(allOutputs[0]).toContain('[REDACTED]');
  });
});
