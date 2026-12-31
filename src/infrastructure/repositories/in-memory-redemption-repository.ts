import type { RedemptionRecord } from '../../domain/entities/redemption-record';
import type {
  RedemptionRepository,
  SaveRedemptionResult,
} from '../../domain/ports/redemption-repository';

export interface InMemoryRedemptionRepositoryOptions {
  /** 可选：模拟异步 I/O 延迟（毫秒），用于并发测试放大竞态窗口 */
  readonly simulatedLatencyMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class InMemoryRedemptionRepository implements RedemptionRepository {
  private readonly records = new Map<string, RedemptionRecord>();
  private readonly simulatedLatencyMs: number;

  constructor(options: InMemoryRedemptionRepositoryOptions = {}) {
    this.simulatedLatencyMs = options.simulatedLatencyMs ?? 0;
  }

  private buildCompositeKey(userId: string, couponId: string): string {
    return `${userId}:${couponId}`;
  }

  public async findByUserAndCoupon(
    userId: string,
    couponId: string,
  ): Promise<RedemptionRecord | null> {
    if (this.simulatedLatencyMs > 0) {
      await sleep(this.simulatedLatencyMs);
    }
    const existing = this.records.get(this.buildCompositeKey(userId, couponId));
    if (!existing) {
      return null;
    }
    return {
      redemptionId: existing.redemptionId,
      couponId: existing.couponId,
      userId: existing.userId,
      redeemedAt: new Date(existing.redeemedAt.getTime()),
    };
  }

  public async saveIfAbsent(record: RedemptionRecord): Promise<SaveRedemptionResult> {
    if (this.simulatedLatencyMs > 0) {
      await sleep(this.simulatedLatencyMs);
    }
    const key = this.buildCompositeKey(record.userId, record.couponId);
    const existing = this.records.get(key);
    if (existing) {
      return {
        created: false,
        record: {
          redemptionId: existing.redemptionId,
          couponId: existing.couponId,
          userId: existing.userId,
          redeemedAt: new Date(existing.redeemedAt.getTime()),
        },
      };
    }

    const stored: RedemptionRecord = {
      redemptionId: record.redemptionId,
      couponId: record.couponId,
      userId: record.userId,
      redeemedAt: new Date(record.redeemedAt.getTime()),
    };
    this.records.set(key, stored);
    return {
      created: true,
      record: stored,
    };
  }

  public count(): number {
    return this.records.size;
  }

  public listAll(): RedemptionRecord[] {
    return Array.from(this.records.values());
  }
}
