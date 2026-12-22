export interface TokenBucketOptions {
  capacity: number;
  refillPerSec: number;
  maxViolations?: number;
}

export class TokenBucketRateLimiter {
  private tokens: number;
  private lastRefillMs: number;
  private violations = 0;
  private readonly capacity: number;
  private readonly refillPerSec: number;
  private readonly maxViolations: number;

  constructor(options: TokenBucketOptions) {
    this.capacity = options.capacity;
    this.refillPerSec = options.refillPerSec;
    this.maxViolations = options.maxViolations ?? 12;
    this.tokens = options.capacity;
    this.lastRefillMs = Date.now();
  }

  consume(cost = 1, nowMs = Date.now()): { allowed: boolean; shouldDisconnect: boolean } {
    const elapsedSec = Math.max(0, (nowMs - this.lastRefillMs) / 1000);
    if (elapsedSec > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.refillPerSec);
      this.lastRefillMs = nowMs;
    }

    if (this.tokens >= cost) {
      this.tokens -= cost;
      if (this.violations > 0) this.violations = Math.max(0, this.violations - 1);
      return { allowed: true, shouldDisconnect: false };
    }

    this.violations += 1;
    return {
      allowed: false,
      shouldDisconnect: this.violations >= this.maxViolations,
    };
  }
}
