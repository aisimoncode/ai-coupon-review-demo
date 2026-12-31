import type {
  CouponRedemptionController,
  HttpRequest,
  HttpResponse,
} from '../controllers/coupon-redemption-controller';

const REDEEM_PATH_PATTERN = /^\/coupons\/([^/]+)\/redeem\/?$/;

export interface CouponRouter {
  handle(request: HttpRequest): Promise<HttpResponse>;
}

export function createCouponRouter(controller: CouponRedemptionController): CouponRouter {
  return {
    async handle(request: HttpRequest): Promise<HttpResponse> {
      const match = REDEEM_PATH_PATTERN.exec(request.path);
      if (!match) {
        return {
          status: 404,
          body: {
            code: 'ROUTE_NOT_FOUND',
            message: `Route not found: ${request.path}`,
          },
        };
      }

      if (request.method.toUpperCase() !== 'POST') {
        return {
          status: 405,
          body: {
            code: 'METHOD_NOT_ALLOWED',
            message: `Method ${request.method} is not allowed for ${request.path}`,
          },
        };
      }

      const couponId = decodeURIComponent(match[1] ?? '');
      return controller.redeem({
        ...request,
        params: {
          ...request.params,
          couponId,
        },
      });
    },
  };
}
