import pino, { type Logger } from 'pino';
import { currentRequest } from './context';
import { env } from './env';

const globalForLogger = globalThis as typeof globalThis & { __orderyLogger?: Logger };

/** Root structured logger (JSON lines on stdout; pipe through `pino-pretty` locally if you like). */
export const logger: Logger =
  globalForLogger.__orderyLogger ??
  pino({
    level: process.env.VITEST ? 'silent' : env.logLevel,
    base: { app: 'ordery-web' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'password',
        '*.password',
        'token',
        '*.token',
        'otp',
        'apiKey',
      ],
      censor: '[redacted]',
    },
  });
globalForLogger.__orderyLogger = logger;

/** Logger of the current request (carries `requestId`), or the root logger outside a request. */
export function log(): Logger {
  return currentRequest()?.log ?? logger;
}
