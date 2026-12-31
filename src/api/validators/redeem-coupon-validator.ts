import type { RedeemCouponCommand } from '../../domain/entities/redemption-record';

export class RequestValidationError extends Error {
  public readonly code = 'VALIDATION_ERROR';
  public readonly details: readonly string[];

  constructor(details: string[]) {
    super(`Invalid request parameters: ${details.join('; ')}`);
    this.name = 'RequestValidationError';
    this.details = details;
  }
}

export interface RedeemCouponRawInput {
  readonly couponId?: unknown;
  readonly userId?: unknown;
  readonly userPhone?: unknown;
  readonly authToken?: unknown;
}

const PHONE_FORMAT_PATTERN = /^1[3-9]\d{9}$/;

export function validateRedeemCouponInput(input: RedeemCouponRawInput): RedeemCouponCommand {
  const errors: string[] = [];

  const couponId = typeof input.couponId === 'string' ? input.couponId.trim() : '';
  if (!couponId) {
    errors.push('couponId must be a non-empty string');
  }

  const userId = typeof input.userId === 'string' ? input.userId.trim() : '';
  if (!userId) {
    errors.push('userId must be a non-empty string');
  }

  let userPhone: string | undefined;
  if (input.userPhone !== undefined && input.userPhone !== null) {
    if (typeof input.userPhone !== 'string' || !PHONE_FORMAT_PATTERN.test(input.userPhone.trim())) {
      // 严禁在校验错误消息中回显原始手机号
      errors.push('userPhone format is invalid');
    } else {
      userPhone = input.userPhone.trim();
    }
  }

  let authToken: string | undefined;
  if (input.authToken !== undefined && input.authToken !== null) {
    if (typeof input.authToken !== 'string' || input.authToken.trim().length === 0) {
      // 严禁在校验错误消息中回显原始 Token
      errors.push('authToken must be a non-empty string when provided');
    } else {
      authToken = input.authToken.trim();
    }
  }

  if (errors.length > 0) {
    throw new RequestValidationError(errors);
  }

  return {
    couponId,
    userId,
    userPhone,
    authToken,
  };
}
