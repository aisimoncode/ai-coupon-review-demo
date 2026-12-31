export type CouponStatus = 'ACTIVE' | 'INACTIVE' | 'EXPIRED';

export interface Coupon {
  readonly id: string;
  readonly name: string;
  readonly totalStock: number;
  readonly remainingStock: number;
  readonly status: CouponStatus;
  readonly expiresAt: Date;
}
