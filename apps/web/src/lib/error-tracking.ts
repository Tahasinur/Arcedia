export interface WebErrorContext {
  source: string;
  digest?: string;
}

type WebErrorReporter = (error: unknown, context: WebErrorContext) => void;

let reporter: WebErrorReporter | null = null;

/** Registers a client-side error reporter (e.g. Sentry browser SDK) or clears it with null. */
export function setWebErrorReporter(fn: WebErrorReporter | null) {
  reporter = fn;
}

/** Captures an unexpected frontend error in Error Boundaries without exposing stack traces to users. */
export function captureWebError(error: unknown, context: WebErrorContext) {
  if (reporter) {
    try {
      reporter(error, context);
      return;
    } catch {
      // Never throw inside an error boundary reporter.
    }
  }
  const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : null;
  const sentry = win?.Sentry as
    { captureException?: (err: unknown, ctx?: unknown) => void } | undefined;
  if (typeof sentry?.captureException === 'function') {
    sentry.captureException(error, { extra: context });
    return;
  }
  if (process.env.NODE_ENV !== 'test') {
    console.error(`[arcedia:web:${context.source}]`, context.digest ?? '', error);
  }
}
