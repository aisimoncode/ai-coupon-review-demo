import { CouponRedemptionController } from './api/controllers/coupon-redemption-controller';
import { createCouponRouter, type CouponRouter } from './api/routes/coupon-routes';
import type { Coupon } from './domain/entities/coupon';
import {
  CouponRedemptionService,
  type CouponRedemptionServiceOptions,
} from './domain/services/coupon-redemption-service';
import { InMemoryDistributedLock } from './infrastructure/lock/in-memory-distributed-lock';
import { SafeConsoleLogger } from './infrastructure/logging/safe-console-logger';
import { InMemoryCouponRepository } from './infrastructure/repositories/in-memory-coupon-repository';
import { InMemoryRedemptionRepository } from './infrastructure/repositories/in-memory-redemption-repository';

export interface CouponAppOptions {
  readonly initialCoupons?: Coupon[];
  readonly serviceOptions?: CouponRedemptionServiceOptions;
  readonly simulatedLatencyMs?: number;
}

export interface CouponApp {
  readonly couponRepository: InMemoryCouponRepository;
  readonly redemptionRepository: InMemoryRedemptionRepository;
  readonly distributedLock: InMemoryDistributedLock;
  readonly logger: SafeConsoleLogger;
  readonly redemptionService: CouponRedemptionService;
  readonly controller: CouponRedemptionController;
  readonly router: CouponRouter;
}

export function createCouponApp(options: CouponAppOptions = {}): CouponApp {
  const couponRepository = new InMemoryCouponRepository(options.initialCoupons ?? [], {
    simulatedLatencyMs: options.simulatedLatencyMs,
  });
  const redemptionRepository = new InMemoryRedemptionRepository({
    simulatedLatencyMs: options.simulatedLatencyMs,
  });
  const distributedLock = new InMemoryDistributedLock();
  const logger = new SafeConsoleLogger();

  const redemptionService = new CouponRedemptionService(
    {
      couponRepository,
      redemptionRepository,
      distributedLock,
      logger,
    },
    options.serviceOptions,
  );

  const controller = new CouponRedemptionController(redemptionService, logger);
  const router = createCouponRouter(controller);

  return {
    couponRepository,
    redemptionRepository,
    distributedLock,
    logger,
    redemptionService,
    controller,
    router,
  };
}
