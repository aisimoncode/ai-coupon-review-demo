import type { Coupon } from '../entities/coupon';

export interface StockDecrementResult {
  readonly success: boolean;
  readonly remainingStock: number;
}

export interface CouponRepository {
  findById(couponId: string): Promise<Coupon | null>;
  /**
   * 原子扣减库存：仅当 remainingStock > 0 时扣减 1 并返回最新库存。
   */
  decrementStockAtomically(couponId: string): Promise<StockDecrementResult>;
  /**
   * 补偿回滚：当核销记录写入失败时恢复库存。
   */
  incrementStockAtomically(couponId: string): Promise<number>;
}
