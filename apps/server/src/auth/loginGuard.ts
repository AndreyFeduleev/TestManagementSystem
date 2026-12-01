export interface LoginLockoutOptions {
  maxAttempts: number;
  lockoutMinutes: number;
  now?: () => number;
}

export interface LoginLockCheckResult {
  locked: boolean;
  retryAfterSeconds: number;
}

export interface LoginFailureRecordResult {
  locked: boolean;
  retryAfterSeconds: number;
  failures: number;
}

interface LockoutEntry {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

/**
 * Tracks failed login attempts per `(identifier, ip)` pair and enforces temporary
 * lockouts to mitigate brute-force and credential-stuffing attacks.
 */
export class LoginLockoutGuard {
  private readonly maxAttempts: number;
  private readonly lockoutMs: number;
  private readonly now: () => number;
  private readonly entries = new Map<string, LockoutEntry>();

  constructor(options: LoginLockoutOptions) {
    this.maxAttempts = options.maxAttempts;
    this.lockoutMs = Math.max(1, options.lockoutMinutes) * 60 * 1000;
    this.now = options.now ?? (() => Date.now());
  }

  private key(identifier: string, ip: string): string {
    return `${identifier.trim().toLowerCase()}::${ip}`;
  }

  private pruneExpired(currentNow: number): void {
    if (this.entries.size <= 1000) return;
    for (const [k, entry] of this.entries) {
      const expiredLock = entry.lockedUntil > 0 && entry.lockedUntil <= currentNow;
      const expiredWindow =
        entry.lockedUntil === 0 && currentNow - entry.firstFailureAt > this.lockoutMs;
      if (expiredLock || expiredWindow) {
        this.entries.delete(k);
      }
    }
  }

  check(identifier: string, ip: string): LoginLockCheckResult {
    if (this.maxAttempts <= 0) {
      return { locked: false, retryAfterSeconds: 0 };
    }

    const k = this.key(identifier, ip);
    const entry = this.entries.get(k);
    if (!entry) {
      return { locked: false, retryAfterSeconds: 0 };
    }

    const currentNow = this.now();
    if (entry.lockedUntil > currentNow) {
      return {
        locked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - currentNow) / 1000)),
      };
    }

    if (entry.lockedUntil > 0 || currentNow - entry.firstFailureAt > this.lockoutMs) {
      this.entries.delete(k);
    }

    return { locked: false, retryAfterSeconds: 0 };
  }

  recordFailure(identifier: string, ip: string): LoginFailureRecordResult {
    if (this.maxAttempts <= 0) {
      return { locked: false, retryAfterSeconds: 0, failures: 0 };
    }

    const currentNow = this.now();
    this.pruneExpired(currentNow);

    const k = this.key(identifier, ip);
    const existing = this.entries.get(k);

    let entry: LockoutEntry;
    if (
      !existing ||
      (existing.lockedUntil > 0 && existing.lockedUntil <= currentNow) ||
      (existing.lockedUntil === 0 && currentNow - existing.firstFailureAt > this.lockoutMs)
    ) {
      entry = {
        failures: 1,
        firstFailureAt: currentNow,
        lockedUntil: 0,
      };
    } else {
      entry = {
        failures: existing.failures + 1,
        firstFailureAt: existing.firstFailureAt,
        lockedUntil: existing.lockedUntil,
      };
    }

    if (entry.failures >= this.maxAttempts && entry.lockedUntil <= currentNow) {
      entry.lockedUntil = currentNow + this.lockoutMs;
    }

    this.entries.set(k, entry);

    const locked = entry.lockedUntil > currentNow;
    return {
      locked,
      retryAfterSeconds: locked
        ? Math.max(1, Math.ceil((entry.lockedUntil - currentNow) / 1000))
        : 0,
      failures: entry.failures,
    };
  }

  reset(identifier: string, ip: string): void {
    this.entries.delete(this.key(identifier, ip));
  }
}
