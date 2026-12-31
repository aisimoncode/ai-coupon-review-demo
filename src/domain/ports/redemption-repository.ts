import type { RedemptionRecord } from '../entities/redemption-record';

export interface SaveRedemptionResult {
  readonly created: boolean;
  readonly record: RedemptionRecord;
}

export interface RedemptionRepository {
  /**
   * 按 (userId, couponId) 复合幂等键查询核销记录。
   */
  findByUserAndCoupon(userId: string, couponId: string): Promise<RedemptionRecord | null>;
  /**
   * 原子写入核销记录：若 (userId, couponId) 已存在则返回已有记录且 created=false。
   */
  saveIfAbsent(record: RedemptionRecord): Promise<SaveRedemptionResult>;
}
