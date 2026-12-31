import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCouponApp } from '../../src/app';

describe('Coupon API Router & Controller', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('正常核销与串行幂等重放返回 200，且全链路日志不泄露手机号与 Token', async () => {
    const rawPhone = '13987654321';
    const rawToken = 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOiJ1MSJ9.abcdef123456';

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const app = createCouponApp({
      initialCoupons: [
        {
          id: 'cpn-api-1',
          name: '新人专享券',
          totalStock: 2,
          remainingStock: 2,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      ],
    });

    const firstRes = await app.router.handle({
      method: 'POST',
      path: '/coupons/cpn-api-1/redeem',
      headers: { Authorization: rawToken },
      body: { userId: 'user-api-1', userPhone: rawPhone },
    });

    expect(firstRes.status).toBe(200);
    const firstBody = firstRes.body as {
      code: string;
      data: { redemptionId: string; remainingStock: number; idempotentReplay: boolean };
    };
    expect(firstBody.code).toBe('OK');
    expect(firstBody.data.remainingStock).toBe(1);
    expect(firstBody.data.idempotentReplay).toBe(false);

    const replayRes = await app.router.handle({
      method: 'POST',
      path: '/coupons/cpn-api-1/redeem',
      headers: { Authorization: rawToken },
      body: { userId: 'user-api-1', userPhone: rawPhone },
    });

    expect(replayRes.status).toBe(200);
    const replayBody = replayRes.body as {
      data: { redemptionId: string; remainingStock: number; idempotentReplay: boolean };
    };
    expect(replayBody.data.redemptionId).toBe(firstBody.data.redemptionId);
    expect(replayBody.data.remainingStock).toBe(1);
    expect(replayBody.data.idempotentReplay).toBe(true);

    const allLogs = [
      ...logSpy.mock.calls.flat(),
      ...infoSpy.mock.calls.flat(),
      ...warnSpy.mock.calls.flat(),
      ...errorSpy.mock.calls.flat(),
    ].map(String);

    for (const line of allLogs) {
      expect(line).not.toContain(rawPhone);
      expect(line).not.toContain('abcdef123456');
    }
  });

  it('参数校验失败返回 400 且不回显非法手机号', async () => {
    const app = createCouponApp();
    const invalidPhone = '1381234567899';

    const res = await app.router.handle({
      method: 'POST',
      path: '/coupons/cpn-api-1/redeem',
      body: { userId: '  ', userPhone: invalidPhone },
    });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain(invalidPhone);
  });

  it('领域错误正确映射为 HTTP 状态码（404 券不存在 / 409 库存不足与并发重复核销）', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const app = createCouponApp({
      simulatedLatencyMs: 15,
      initialCoupons: [
        {
          id: 'cpn-empty',
          name: '已抢光券',
          totalStock: 1,
          remainingStock: 0,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 3_600_000),
        },
        {
          id: 'cpn-hot',
          name: '热门券',
          totalStock: 5,
          remainingStock: 5,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      ],
    });

    const notFoundRes = await app.router.handle({
      method: 'POST',
      path: '/coupons/cpn-none/redeem',
      body: { userId: 'u1' },
    });
    expect(notFoundRes.status).toBe(404);

    const outOfStockRes = await app.router.handle({
      method: 'POST',
      path: '/coupons/cpn-empty/redeem',
      body: { userId: 'u1' },
    });
    expect(outOfStockRes.status).toBe(409);
    expect((outOfStockRes.body as { code: string }).code).toBe('INSUFFICIENT_STOCK');

    // 并发重复核销
    const [r1, r2] = await Promise.all([
      app.router.handle({
        method: 'POST',
        path: '/coupons/cpn-hot/redeem',
        body: { userId: 'u-concurrent' },
      }),
      app.router.handle({
        method: 'POST',
        path: '/coupons/cpn-hot/redeem',
        body: { userId: 'u-concurrent' },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    // 路由与方法校验
    const badRoute = await app.router.handle({ method: 'POST', path: '/unknown' });
    expect(badRoute.status).toBe(404);

    const badMethod = await app.router.handle({ method: 'GET', path: '/coupons/cpn-hot/redeem' });
    expect(badMethod.status).toBe(405);
  });
});
