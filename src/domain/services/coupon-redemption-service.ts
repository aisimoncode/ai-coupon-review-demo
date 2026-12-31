import type {
  RedeemCouponCommand,
  RedeemCouponResult,
  RedemptionRecord,
} from '../entities/redemption-record';
import {
  ConcurrentRedemptionError,
  CouponNotFoundError,
  CouponUnavailableError,
  InsufficientStockError,
  LockAcquisitionError,
} from '../errors/coupon-errors';
import type { CouponRepository } from '../ports/coupon-repository';
import type { DistributedLock } from '../ports/distributed-lock';
import type { Logger } from '../ports/logger';
import type { RedemptionRepository } from '../ports/redemption-repository';

export interface CouponRedemptionServiceDependencies {
  readonly couponRepository: CouponRepository;
  readonly redemptionRepository: RedemptionRepository;
  readonly distributedLock: DistributedLock;
  readonly logger: Logger;
  readonly now?: () => Date;
  readonly generateId?: () => string;
}

export interface CouponRedemptionServiceOptions {
  readonly userLockTtlMs?: number;
  readonly stockLockTtlMs?: number;
  readonly stockLockWaitTimeoutMs?: number;
}

let fallbackIdCounter = 0;

function defaultGenerateId(): string {
  fallbackIdCounter += 1;
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `rdm_${Date.now().toString(36)}_${fallbackIdCounter.toString(36)}_${randomPart}`;
}

export class CouponRedemptionService {
  private readonly couponRepository: CouponRepository;
  private readonly redemptionRepository: RedemptionRepository;
  private readonly distributedLock: DistributedLock;
  private readonly logger: Logger;
  private readonly now: () => Date;
  private readonly generateId: () => string;
  private readonly userLockTtlMs: number;
  private readonly stockLockTtlMs: number;
  private readonly stockLockWaitTimeoutMs: number;

  constructor(
    deps: CouponRedemptionServiceDependencies,
    options: CouponRedemptionServiceOptions = {},
  ) {
    this.couponRepository = deps.couponRepository;
    this.redemptionRepository = deps.redemptionRepository;
    this.distributedLock = deps.distributedLock;
    this.logger = deps.logger;
    this.now = deps.now ?? (() => new Date());
    this.generateId = deps.generateId ?? defaultGenerateId;
    this.userLockTtlMs = options.userLockTtlMs ?? 5_000;
    this.stockLockTtlMs = options.stockLockTtlMs ?? 5_000;
    this.stockLockWaitTimeoutMs = options.stockLockWaitTimeoutMs ?? 3_000;
  }

  public async redeem(command: RedeemCouponCommand): Promise<RedeemCouponResult> {
    const { couponId, userId } = command;

    // 1. Fast-Path 串行幂等检查：若已有核销记录，直接返回一致结果
    const existingRecord = await this.redemptionRepository.findByUserAndCoupon(userId, couponId);
    if (existingRecord) {
      const coupon = await this.couponRepository.findById(couponId);
      this.logger.info('Idempotent coupon redemption replay hit', {
        couponId,
        userId,
        redemptionId: existingRecord.redemptionId,
      });
      return this.toReplayResult(existingRecord, coupon?.remainingStock ?? 0);
    }

    // 2. 获取用户级非阻塞幂等锁，拦截同一用户的并发重复核销请求
    const userLockKey = `lock:redemption:${couponId}:${userId}`;
    const userLock = await this.distributedLock.acquire(userLockKey, {
      ttlMs: this.userLockTtlMs,
      waitTimeoutMs: 0,
    });

    if (!userLock) {
      this.logger.warn('Concurrent duplicate coupon redemption rejected', {
        couponId,
        userId,
      });
      throw new ConcurrentRedemptionError(userId, couponId);
    }

    try {
      // 3. Double-Check 幂等检查：防止在抢锁瞬间前序请求刚好落库
      const doubleCheckedRecord = await this.redemptionRepository.findByUserAndCoupon(
        userId,
        couponId,
      );
      if (doubleCheckedRecord) {
        const coupon = await this.couponRepository.findById(couponId);
        this.logger.info('Idempotent coupon redemption replay hit after lock', {
          couponId,
          userId,
          redemptionId: doubleCheckedRecord.redemptionId,
        });
        return this.toReplayResult(doubleCheckedRecord, coupon?.remainingStock ?? 0);
      }

      // 4. 获取优惠券库存互斥锁，串行化不同用户的库存扣减
      const stockLockKey = `lock:coupon-stock:${couponId}`;
      const stockLock = await this.distributedLock.acquire(stockLockKey, {
        ttlMs: this.stockLockTtlMs,
        waitTimeoutMs: this.stockLockWaitTimeoutMs,
      });

      if (!stockLock) {
        this.logger.error('Failed to acquire coupon stock lock', {
          couponId,
          userId,
        });
        throw new LockAcquisitionError(stockLockKey);
      }

      try {
        const coupon = await this.couponRepository.findById(couponId);
        if (!coupon) {
          throw new CouponNotFoundError(couponId);
        }

        const currentTime = this.now();
        if (coupon.status !== 'ACTIVE') {
          throw new CouponUnavailableError(couponId, `status is ${coupon.status}`);
        }
        if (coupon.expiresAt.getTime() <= currentTime.getTime()) {
          throw new CouponUnavailableError(couponId, 'coupon has expired');
        }

        // 5. 仓储层原子扣减库存
        const decrementResult = await this.couponRepository.decrementStockAtomically(couponId);
        if (!decrementResult.success) {
          this.logger.warn('Coupon redemption failed due to insufficient stock', {
            couponId,
            userId,
          });
          throw new InsufficientStockError(couponId);
        }

        const newRecord: RedemptionRecord = {
          redemptionId: this.generateId(),
          couponId,
          userId,
          redeemedAt: currentTime,
        };

        // 6. 原子写入核销记录；若落库失败则执行库存补偿回滚
        let saveResult;
        try {
          saveResult = await this.redemptionRepository.saveIfAbsent(newRecord);
        } catch (error) {
          await this.couponRepository.incrementStockAtomically(couponId);
          this.logger.error('Failed to persist redemption record; stock rolled back', {
            couponId,
            userId,
            errorName: error instanceof Error ? error.name : 'UnknownError',
          });
          throw error;
        }

        if (!saveResult.created) {
          // 极端兜底：唯一键已存在，回滚本次多扣的库存并返回已有记录
          const restoredStock = await this.couponRepository.incrementStockAtomically(couponId);
          this.logger.info('Idempotent fallback triggered by unique constraint', {
            couponId,
            userId,
            redemptionId: saveResult.record.redemptionId,
          });
          return this.toReplayResult(saveResult.record, restoredStock);
        }

        this.logger.info('Coupon redeemed successfully', {
          couponId,
          userId,
          redemptionId: saveResult.record.redemptionId,
          remainingStock: decrementResult.remainingStock,
        });

        return {
          redemptionId: saveResult.record.redemptionId,
          couponId: saveResult.record.couponId,
          userId: saveResult.record.userId,
          redeemedAt: saveResult.record.redeemedAt,
          remainingStock: decrementResult.remainingStock,
          idempotentReplay: false,
        };
      } finally {
        await stockLock.release();
      }
    } finally {
      // 务必在 finally 中释放用户级非阻塞锁，防止任何异常导致死锁
      await userLock.release();
    }
  }

  private toReplayResult(record: RedemptionRecord, remainingStock: number): RedeemCouponResult {
    return {
      redemptionId: record.redemptionId,
      couponId: record.couponId,
      userId: record.userId,
      redeemedAt: record.redeemedAt,
      remainingStock,
      idempotentReplay: true,
    };
  }
}
