import { describe, expect, it, vi } from 'vitest';
import type { Coupon } from '../../src/domain/entities/coupon';
import {
  ConcurrentRedemptionError,
  CouponNotFoundError,
  CouponUnavailableError,
  InsufficientStockError,
} from '../../src/domain/errors/coupon-errors';
import type { Logger } from '../../src/domain/ports/logger';
import { CouponRedemptionService } from '../../src/domain/services/coupon-redemption-service';
import { InMemoryDistributedLock } from '../../src/infrastructure/lock/in-memory-distributed-lock';
import { InMemoryCouponRepository } from '../../src/infrastructure/repositories/in-memory-coupon-repository';
import { InMemoryRedemptionRepository } from '../../src/infrastructure/repositories/in-memory-redemption-repository';

function createSilentLogger(): Logger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function createActiveCoupon(overrides: Partial<Coupon> = {}): Coupon {
  return {
    id: 'cpn-001',
    name: '满100减20优惠券',
    totalStock: 10,
    remainingStock: 10,
    status: 'ACTIVE',
    expiresAt: new Date(Date.now() + 60_000 * 60),
    ...overrides,
  };
}

describe('CouponRedemptionService', () => {
  it('正常核销：扣减库存并返回有效核销记录', async () => {
    const couponRepo = new InMemoryCouponRepository([createActiveCoupon({ remainingStock: 5 })]);
    const redemptionRepo = new InMemoryRedemptionRepository();
    const lock = new InMemoryDistributedLock();
    const service = new CouponRedemptionService({
      couponRepository: couponRepo,
      redemptionRepository: redemptionRepo,
      distributedLock: lock,
      logger: createSilentLogger(),
    });

    const result = await service.redeem({ couponId: 'cpn-001', userId: 'user-1' });

    expect(result.couponId).toBe('cpn-001');
    expect(result.userId).toBe('user-1');
    expect(result.redemptionId).toBeTruthy();
    expect(result.remainingStock).toBe(4);
    expect(result.idempotentReplay).toBe(false);
    expect(redemptionRepo.count()).toBe(1);

    const updatedCoupon = await couponRepo.findById('cpn-001');
    expect(updatedCoupon?.remainingStock).toBe(4);
  });

  it('串行幂等重放：同一用户重复核销返回一致结果，不重复扣减库存', async () => {
    const couponRepo = new InMemoryCouponRepository([createActiveCoupon({ remainingStock: 5 })]);
    const redemptionRepo = new InMemoryRedemptionRepository();
    const lock = new InMemoryDistributedLock();
    const service = new CouponRedemptionService({
      couponRepository: couponRepo,
      redemptionRepository: redemptionRepo,
      distributedLock: lock,
      logger: createSilentLogger(),
    });

    const first = await service.redeem({ couponId: 'cpn-001', userId: 'user-1' });
    const second = await service.redeem({ couponId: 'cpn-001', userId: 'user-1' });

    expect(first.idempotentReplay).toBe(false);
    expect(second.idempotentReplay).toBe(true);
    expect(second.redemptionId).toBe(first.redemptionId);
    expect(second.redeemedAt.getTime()).toBe(first.redeemedAt.getTime());
    expect(second.remainingStock).toBe(4);
    expect(redemptionRepo.count()).toBe(1);

    const updatedCoupon = await couponRepo.findById('cpn-001');
    expect(updatedCoupon?.remainingStock).toBe(4);
  });

  it('库存不足（失败路径）：库存为 0 时抛出 InsufficientStockError 且不生成核销记录', async () => {
    const couponRepo = new InMemoryCouponRepository([createActiveCoupon({ remainingStock: 0 })]);
    const redemptionRepo = new InMemoryRedemptionRepository();
    const lock = new InMemoryDistributedLock();
    const service = new CouponRedemptionService({
      couponRepository: couponRepo,
      redemptionRepository: redemptionRepo,
      distributedLock: lock,
      logger: createSilentLogger(),
    });

    await expect(service.redeem({ couponId: 'cpn-001', userId: 'user-1' })).rejects.toBeInstanceOf(
      InsufficientStockError,
    );

    expect(redemptionRepo.count()).toBe(0);
    expect(lock.isLocked('lock:redemption:cpn-001:user-1')).toBe(false);
    expect(lock.isLocked('lock:coupon-stock:cpn-001')).toBe(false);
  });

  it('多用户并发防超卖（失败路径）：3 张库存被 20 名用户同时抢购，恰好 3 人成功、17 人库存不足', async () => {
    const couponRepo = new InMemoryCouponRepository(
      [createActiveCoupon({ totalStock: 3, remainingStock: 3 })],
      { simulatedLatencyMs: 10 },
    );
    const redemptionRepo = new InMemoryRedemptionRepository({ simulatedLatencyMs: 5 });
    const lock = new InMemoryDistributedLock();
    const service = new CouponRedemptionService(
      {
        couponRepository: couponRepo,
        redemptionRepository: redemptionRepo,
        distributedLock: lock,
        logger: createSilentLogger(),
      },
      { stockLockWaitTimeoutMs: 5_000 },
    );

    const requests = Array.from({ length: 20 }, (_, i) =>
      service.redeem({ couponId: 'cpn-001', userId: `user-${i + 1}` }),
    );
    const settled = await Promise.allSettled(requests);

    const fulfilled = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(3);
    expect(rejected).toHaveLength(17);
    for (const item of rejected) {
      expect(item.reason).toBeInstanceOf(InsufficientStockError);
    }

    const coupon = await couponRepo.findById('cpn-001');
    expect(coupon?.remainingStock).toBe(0);
    expect(redemptionRepo.count()).toBe(3);
  });

  it('并发重复核销（失败路径）：同一用户并发发起 10 次请求，仅 1 次成功、9 次抛出 ConcurrentRedemptionError，后续串行重试命中幂等', async () => {
    const couponRepo = new InMemoryCouponRepository(
      [createActiveCoupon({ totalStock: 10, remainingStock: 10 })],
      { simulatedLatencyMs: 15 },
    );
    const redemptionRepo = new InMemoryRedemptionRepository({ simulatedLatencyMs: 15 });
    const lock = new InMemoryDistributedLock();
    const service = new CouponRedemptionService({
      couponRepository: couponRepo,
      redemptionRepository: redemptionRepo,
      distributedLock: lock,
      logger: createSilentLogger(),
    });

    const concurrentRequests = Array.from({ length: 10 }, () =>
      service.redeem({ couponId: 'cpn-001', userId: 'user-same' }),
    );
    const settled = await Promise.allSettled(concurrentRequests);

    const fulfilled = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    for (const item of rejected) {
      expect(item.reason).toBeInstanceOf(ConcurrentRedemptionError);
    }

    // 确认仅扣减 1 次库存，且锁已在 finally 中释放
    const coupon = await couponRepo.findById('cpn-001');
    expect(coupon?.remainingStock).toBe(9);
    expect(redemptionRepo.count()).toBe(1);
    expect(lock.isLocked('lock:redemption:cpn-001:user-same')).toBe(false);

    // 随后串行重试应命中幂等记录，返回一致结果
    const replay = await service.redeem({ couponId: 'cpn-001', userId: 'user-same' });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.redemptionId).toBe(fulfilled[0]?.value.redemptionId);
    expect(replay.remainingStock).toBe(9);
  });

  it('异常时 finally 释放用户级非阻塞锁并补偿回滚库存，避免死锁与库存泄漏', async () => {
    const couponRepo = new InMemoryCouponRepository([createActiveCoupon({ remainingStock: 2 })]);
    const redemptionRepo = new InMemoryRedemptionRepository();
    const lock = new InMemoryDistributedLock();
    const service = new CouponRedemptionService({
      couponRepository: couponRepo,
      redemptionRepository: redemptionRepo,
      distributedLock: lock,
      logger: createSilentLogger(),
    });

    const saveSpy = vi
      .spyOn(redemptionRepo, 'saveIfAbsent')
      .mockRejectedValueOnce(new Error('DB_WRITE_FAILURE'));

    await expect(service.redeem({ couponId: 'cpn-001', userId: 'user-err' })).rejects.toThrow(
      'DB_WRITE_FAILURE',
    );

    // 库存必须已补偿回滚，且所有锁都已在 finally 中释放
    const afterFailureCoupon = await couponRepo.findById('cpn-001');
    expect(afterFailureCoupon?.remainingStock).toBe(2);
    expect(lock.isLocked('lock:redemption:cpn-001:user-err')).toBe(false);
    expect(lock.isLocked('lock:coupon-stock:cpn-001')).toBe(false);

    // 恢复正常后，同一用户可立即重试并成功核销（证明无死锁）
    saveSpy.mockRestore();
    const retryResult = await service.redeem({ couponId: 'cpn-001', userId: 'user-err' });
    expect(retryResult.idempotentReplay).toBe(false);
    expect(retryResult.remainingStock).toBe(1);
  });

  it('优惠券不存在、未激活或已过期时分别抛出对应领域错误', async () => {
    const now = new Date('2026-12-31T12:00:00.000Z');
    const couponRepo = new InMemoryCouponRepository([
      createActiveCoupon({ id: 'cpn-inactive', status: 'INACTIVE' }),
      createActiveCoupon({
        id: 'cpn-expired',
        expiresAt: new Date('2026-12-31T11:59:59.000Z'),
      }),
    ]);
    const redemptionRepo = new InMemoryRedemptionRepository();
    const lock = new InMemoryDistributedLock();
    const service = new CouponRedemptionService({
      couponRepository: couponRepo,
      redemptionRepository: redemptionRepo,
      distributedLock: lock,
      logger: createSilentLogger(),
      now: () => now,
    });

    await expect(
      service.redeem({ couponId: 'cpn-missing', userId: 'user-1' }),
    ).rejects.toBeInstanceOf(CouponNotFoundError);

    await expect(
      service.redeem({ couponId: 'cpn-inactive', userId: 'user-1' }),
    ).rejects.toBeInstanceOf(CouponUnavailableError);

    await expect(
      service.redeem({ couponId: 'cpn-expired', userId: 'user-1' }),
    ).rejects.toBeInstanceOf(CouponUnavailableError);
  });
});
