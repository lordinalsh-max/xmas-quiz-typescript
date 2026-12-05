import { Logger } from '@aws-lambda-powertools/logger';
import type { Log } from './ports.ts';

/**
 * Structured JSON logs (one object per line) with Lambda context fields, searchable in
 * CloudWatch Logs Insights. Level comes from POWERTOOLS_LOG_LEVEL (SILENT in tests).
 * Never log tokens, passphrases or WebSocket query strings.
 */
export const logger = new Logger({ serviceName: 'xmas-quiz' });

/** Adapts Powertools' variadic API to the narrow `Log` port the application depends on. */
export const log: Log = {
  info: (message, extra = {}) => {
    logger.info(message, extra);
  },
  warn: (message, extra = {}) => {
    logger.warn(message, extra);
  },
  error: (message, extra = {}) => {
    logger.error(message, extra);
  },
};
