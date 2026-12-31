export interface RedemptionRecord {
  readonly redemptionId: string;
  readonly couponId: string;
  readonly userId: string;
  readonly redeemedAt: Date;
}

export interface RedeemCouponCommand {
  readonly couponId: string;
  readonly userId: string;
  /** 可选：用于业务审计，严禁在日志中明文打印 */
  readonly userPhone?: string;
  /** 可选：请求鉴权令牌，严禁在日志中明文打印 */
  readonly authToken?: string;
}

export interface RedeemCouponResult {
  readonly redemptionId: string;
  readonly couponId: string;
  readonly userId: string;
  readonly redeemedAt: Date;
  readonly remainingStock: number;
  /** 是否为幂等重放命中（true 表示未重复扣减库存） */
  readonly idempotentReplay: boolean;
}
