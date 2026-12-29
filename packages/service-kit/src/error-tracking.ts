import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

export interface ErrorContext {
  service: string;
  requestId?: string;
  path?: string;
  method?: string;
  tags?: Record<string, string>;
}

export type ErrorReporter = (error: unknown, context: ErrorContext) => void;

const logger = new Logger('ErrorTracking');
let reporter: ErrorReporter | null = null;
let initializedService: string | null = null;

/** Registers a custom error reporter (e.g. Sentry, Datadog, OpenTelemetry) or clears it with null. */
export function setErrorReporter(fn: ErrorReporter | null) {
  reporter = fn;
}

/**
 * Initializes process-level error tracking hooks. When `SENTRY_DSN` is configured and
 * `@sentry/node` is installed in the deployment image, it attaches automatically via dynamic import.
 */
export function initErrorTracking(service: string) {
  initializedService = service;
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn || reporter) return;
  const moduleName = '@sentry/node';
  void import(/* @vite-ignore */ moduleName)
    .then((sentry: Record<string, unknown>) => {
      if (typeof sentry.init === 'function') {
        sentry.init({
          dsn,
          environment: process.env.NODE_ENV ?? 'development',
          serverName: service,
        });
      }
      if (typeof sentry.captureException === 'function') {
        const cap = sentry.captureException as (
          err: unknown,
          ctx?: Record<string, unknown>,
        ) => void;
        setErrorReporter((error, context) => {
          cap(error, { tags: { service: context.service, ...context.tags }, extra: context });
        });
      }
    })
    .catch(() => {
      logger.warn('SENTRY_DSN is set but @sentry/node is not installed; logging errors locally');
    });
}

/** Reports an unexpected server error to the configured error tracker and structured logs. */
export function captureException(error: unknown, context: Partial<ErrorContext> = {}) {
  const ctx: ErrorContext = {
    service: context.service ?? initializedService ?? 'unknown',
    requestId: context.requestId,
    path: context.path,
    method: context.method,
    tags: context.tags,
  };
  if (reporter) {
    try {
      reporter(error, ctx);
    } catch {
      // Never let telemetry crash request handling.
    }
  }
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  logger.error(
    `[${ctx.service}] ${ctx.method ?? ''} ${ctx.path ?? ''} (${ctx.requestId ?? '-'}) ${message}`.trim(),
  );
}

/** Captures unhandled 5xx exceptions across NestJS services while preserving Nest's JSON error shape. */
@Catch()
export class ErrorTrackingFilter implements ExceptionFilter {
  constructor(private readonly service: string) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        captureException(exception, {
          service: this.service,
          requestId: req.headers['x-request-id'] as string | undefined,
          method: req.method,
          path: req.url,
        });
      }
      const body = exception.getResponse();
      res
        .status(status)
        .json(typeof body === 'string' ? { statusCode: status, message: body } : body);
      return;
    }

    captureException(exception, {
      service: this.service,
      requestId: req.headers['x-request-id'] as string | undefined,
      method: req.method,
      path: req.url,
    });
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    });
  }
}
