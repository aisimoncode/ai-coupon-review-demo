import type { Coupon } from '../../domain/entities/coupon';
import type {
  CouponRepository,
  StockDecrementResult,
} from '../../domain/ports/coupon-repository';

interface MutableCoupon {
  id: string;
  name: string;
  totalStock: number;
  remainingStock: number;
  status: Coupon['status'];
  expiresAt: Date;
}

export interface InMemoryCouponRepositoryOptions {
  /** 可选：模拟异步 I/O 延迟（毫秒），用于并发测试放大竞态窗口 */
  readonly simulatedLatencyMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class InMemoryCouponRepository implements CouponRepository {
  private readonly store = new Map<string, MutableCoupon>();
  private readonly simulatedLatencyMs: number;

  constructor(initialCoupons: Coupon[] = [], options: InMemoryCouponRepositoryOptions = {}) {
    this.simulatedLatencyMs = options.simulatedLatencyMs ?? 0;
    for (const coupon of initialCoupons) {
      this.seed(coupon);
    }
  }

  public seed(coupon: Coupon): void {
    this.store.set(coupon.id, {
      id: coupon.id,
      name: coupon.name,
      totalStock: coupon.totalStock,
      remainingStock: coupon.remainingStock,
      status: coupon.status,
      expiresAt: new Date(coupon.expiresAt.getTime()),
    });
  }

  public async findById(couponId: string): Promise<Coupon | null> {
    if (this.simulatedLatencyMs > 0) {
      await sleep(this.simulatedLatencyMs);
    }
    const found = this.store.get(couponId);
    if (!found) {
      return null;
    }
    return {
      id: found.id,
      name: found.name,
      totalStock: found.totalStock,
      remainingStock: found.remainingStock,
      status: found.status,
      expiresAt: new Date(found.expiresAt.getTime()),
    };
  }

  public async decrementStockAtomically(couponId: string): Promise<StockDecrementResult> {
    if (this.simulatedLatencyMs > 0) {
      await sleep(this.simulatedLatencyMs);
    }
    const found = this.store.get(couponId);
    if (!found || found.remainingStock <= 0) {
      return {
        success: false,
        remainingStock: found ? found.remainingStock : 0,
      };
    }

    found.remainingStock -= 1;
    return {
      success: true,
      remainingStock: found.remainingStock,
    };
  }

  public async incrementStockAtomically(couponId: string): Promise<number> {
    if (this.simulatedLatencyMs > 0) {
      await sleep(this.simulatedLatencyMs);
    }
    const found = this.store.get(couponId);
    if (!found) {
      return 0;
    }
    found.remainingStock = Math.min(found.totalStock, found.remainingStock + 1);
    return found.remainingStock;
  }
}
