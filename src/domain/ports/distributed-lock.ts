export interface LockHandle {
  readonly key: string;
  readonly token: string;
  release(): Promise<void>;
}

export interface LockAcquireOptions {
  /** 锁自动过期时间（毫秒），防止持锁方异常导致死锁 */
  readonly ttlMs: number;
  /**
   * 等待获取锁的最大超时时间（毫秒）。
   * 设为 0 表示非阻塞尝试（tryAcquire），拿不到锁立即返回 null。
   */
  readonly waitTimeoutMs: number;
}

export interface DistributedLock {
  acquire(key: string, options: LockAcquireOptions): Promise<LockHandle | null>;
}
