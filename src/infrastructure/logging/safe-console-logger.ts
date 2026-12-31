import type { Logger } from '../../domain/ports/logger';
import { maskSensitiveText, sanitizeMeta } from './sensitive-masker';

export class SafeConsoleLogger implements Logger {
  public info(message: string, meta?: Record<string, unknown>): void {
    this.emit('info', message, meta);
  }

  public warn(message: string, meta?: Record<string, unknown>): void {
    this.emit('warn', message, meta);
  }

  public error(message: string, meta?: Record<string, unknown>): void {
    this.emit('error', message, meta);
  }

  private emit(
    level: 'info' | 'warn' | 'error',
    message: string,
    meta?: Record<string, unknown>,
  ): void {
    const safeMessage = maskSensitiveText(message);
    const safeMeta = sanitizeMeta(meta);
    const payload = safeMeta ? `${safeMessage} ${JSON.stringify(safeMeta)}` : safeMessage;

    if (level === 'info') {
      console.info(payload);
    } else if (level === 'warn') {
      console.warn(payload);
    } else {
      console.error(payload);
    }
  }
}
