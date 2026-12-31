import { randomUUID } from 'node:crypto';
import type {
  DistributedLock,
  LockAcquireOptions,
  LockHandle,
} from '../../domain/ports/distributed-lock';

interface ActiveLockEntry {
  readonly token: string;
  readonly expiresAt: number;
  readonly ttlTimer: ReturnType<typeof setTimeout>;
}

interface LockWaiter {
  readonly ttlMs: number;
  readonly resolve: (handle: LockHandle | null) => void;
  readonly timeoutTimer: ReturnType<typeof setTimeout>;
  settled: boolean;
}

export class InMemoryDistributedLock implements DistributedLock {
  private readonly activeLocks = new Map<string, ActiveLockEntry>();
  private readonly waitQueues = new Map<string, LockWaiter[]>();

  public async acquire(key: string, options: LockAcquireOptions): Promise<LockHandle | null> {
    const ttlMs = Math.max(1, options.ttlMs);
    const waitTimeoutMs = Math.max(0, options.waitTimeoutMs);

    const existing = this.activeLocks.get(key);
    if (!existing || existing.expiresAt <= Date.now()) {
      if (existing) {
        clearTimeout(existing.ttlTimer);
        this.activeLocks.delete(key);
      }
      return this.grantLock(key, ttlMs);
    }

    // 非阻塞模式：拿不到锁立即返回 null
    if (waitTimeoutMs === 0) {
      return null;
    }

    // 阻塞等待模式：加入 FIFO 等待队列，直到锁释放或超时
    return new Promise<LockHandle | null>((resolve) => {
      const waiter: LockWaiter = {
        ttlMs,
        resolve,
        settled: false,
        timeoutTimer: setTimeout(() => {
          if (waiter.settled) {
            return;
          }
          waiter.settled = true;
          this.removeWaiter(key, waiter);
          resolve(null);
        }, waitTimeoutMs),
      };

      const queue = this.waitQueues.get(key) ?? [];
      queue.push(waiter);
      this.waitQueues.set(key, queue);
    });
  }

  public isLocked(key: string): boolean {
    const entry = this.activeLocks.get(key);
    return Boolean(entry && entry.expiresAt > Date.now());
  }

  private grantLock(key: string, ttlMs: number): LockHandle {
    const token = randomUUID();
    const expiresAt = Date.now() + ttlMs;
    const ttlTimer = setTimeout(() => {
      this.releaseByToken(key, token);
    }, ttlMs);

    this.activeLocks.set(key, {
      token,
      expiresAt,
      ttlTimer,
    });

    return {
      key,
      token,
      release: async () => {
        this.releaseByToken(key, token);
      },
    };
  }

  private releaseByToken(key: string, token: string): void {
    const current = this.activeLocks.get(key);
    if (!current || current.token !== token) {
      return;
    }

    clearTimeout(current.ttlTimer);
    this.activeLocks.delete(key);

    // 唤醒队列中的下一个有效等待者
    const queue = this.waitQueues.get(key);
    if (!queue || queue.length === 0) {
      return;
    }

    while (queue.length > 0) {
      const next = queue.shift();
      if (!next || next.settled) {
        continue;
      }
      next.settled = true;
      clearTimeout(next.timeoutTimer);
      if (queue.length === 0) {
        this.waitQueues.delete(key);
      }
      const handle = this.grantLock(key, next.ttlMs);
      next.resolve(handle);
      return;
    }

    this.waitQueues.delete(key);
  }

  private removeWaiter(key: string, target: LockWaiter): void {
    const queue = this.waitQueues.get(key);
    if (!queue) {
      return;
    }
    const index = queue.indexOf(target);
    if (index >= 0) {
      queue.splice(index, 1);
    }
    if (queue.length === 0) {
      this.waitQueues.delete(key);
    }
  }
}
