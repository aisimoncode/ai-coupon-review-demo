import {
  ConcurrentRedemptionError,
  CouponDomainError,
  CouponNotFoundError,
  CouponUnavailableError,
  InsufficientStockError,
  LockAcquisitionError,
} from '../../domain/errors/coupon-errors';
import type { Logger } from '../../domain/ports/logger';
import type { CouponRedemptionService } from '../../domain/services/coupon-redemption-service';
import {
  RequestValidationError,
  validateRedeemCouponInput,
} from '../validators/redeem-coupon-validator';

export interface HttpRequest {
  readonly method: string;
  readonly path: string;
  readonly params?: Record<string, string | undefined>;
  readonly headers?: Record<string, string | undefined>;
  readonly body?: Record<string, unknown>;
}

export interface HttpResponse<TBody = unknown> {
  readonly status: number;
  readonly body: TBody;
}

export class CouponRedemptionController {
  private readonly redemptionService: CouponRedemptionService;
  private readonly logger: Logger;

  constructor(redemptionService: CouponRedemptionService, logger: Logger) {
    this.redemptionService = redemptionService;
    this.logger = logger;
  }

  public async redeem(request: HttpRequest): Promise<HttpResponse> {
    try {
      const authorizationHeader =
        request.headers?.['authorization'] ?? request.headers?.['Authorization'];
      const command = validateRedeemCouponInput({
        couponId: request.params?.['couponId'] ?? request.body?.['couponId'],
        userId: request.body?.['userId'],
        userPhone: request.body?.['userPhone'],
        authToken: authorizationHeader ?? request.body?.['authToken'],
      });

      const result = await this.redemptionService.redeem(command);

      return {
        status: 200,
        body: {
          code: 'OK',
          data: {
            redemptionId: result.redemptionId,
            couponId: result.couponId,
            userId: result.userId,
            redeemedAt: result.redeemedAt.toISOString(),
            remainingStock: result.remainingStock,
            idempotentReplay: result.idempotentReplay,
          },
        },
      };
    } catch (error) {
      return this.handleError(error);
    }
  }

  private handleError(error: unknown): HttpResponse {
    if (error instanceof RequestValidationError) {
      return {
        status: 400,
        body: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      };
    }

    if (error instanceof CouponNotFoundError) {
      return {
        status: 404,
        body: {
          code: error.code,
          message: error.message,
        },
      };
    }

    if (error instanceof CouponUnavailableError) {
      return {
        status: 400,
        body: {
          code: error.code,
          message: error.message,
        },
      };
    }

    if (error instanceof InsufficientStockError || error instanceof ConcurrentRedemptionError) {
      return {
        status: 409,
        body: {
          code: error.code,
          message: error.message,
        },
      };
    }

    if (error instanceof LockAcquisitionError) {
      return {
        status: 503,
        body: {
          code: error.code,
          message: error.message,
        },
      };
    }

    if (error instanceof CouponDomainError) {
      return {
        status: 400,
        body: {
          code: error.code,
          message: error.message,
        },
      };
    }

    this.logger.error('Unhandled error in coupon redemption API', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });

    return {
      status: 500,
      body: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    };
  }
}
