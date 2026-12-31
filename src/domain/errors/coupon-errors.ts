export type CouponErrorCode =
  | 'COUPON_NOT_FOUND'
  | 'COUPON_UNAVAILABLE'
  | 'INSUFFICIENT_STOCK'
  | 'CONCURRENT_REDEMPTION'
  | 'LOCK_ACQUISITION_FAILED';

export class CouponDomainError extends Error {
  public readonly code: CouponErrorCode;

  constructor(code: CouponErrorCode, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class CouponNotFoundError extends CouponDomainError {
  public readonly couponId: string;

  constructor(couponId: string) {
    super('COUPON_NOT_FOUND', `Coupon not found: ${couponId}`);
    this.couponId = couponId;
  }
}

export class CouponUnavailableError extends CouponDomainError {
  public readonly couponId: string;
  public readonly reason: string;

  constructor(couponId: string, reason: string) {
    super('COUPON_UNAVAILABLE', `Coupon ${couponId} is unavailable: ${reason}`);
    this.couponId = couponId;
    this.reason = reason;
  }
}

export class InsufficientStockError extends CouponDomainError {
  public readonly couponId: string;

  constructor(couponId: string) {
    super('INSUFFICIENT_STOCK', `Insufficient stock for coupon: ${couponId}`);
    this.couponId = couponId;
  }
}

export class ConcurrentRedemptionError extends CouponDomainError {
  public readonly userId: string;
  public readonly couponId: string;

  constructor(userId: string, couponId: string) {
    super(
      'CONCURRENT_REDEMPTION',
      `Concurrent duplicate redemption detected for user ${userId} and coupon ${couponId}`,
    );
    this.userId = userId;
    this.couponId = couponId;
  }
}

export class LockAcquisitionError extends CouponDomainError {
  public readonly resourceKey: string;

  constructor(resourceKey: string) {
    super('LOCK_ACQUISITION_FAILED', `Failed to acquire lock for resource: ${resourceKey}`);
    this.resourceKey = resourceKey;
  }
}
