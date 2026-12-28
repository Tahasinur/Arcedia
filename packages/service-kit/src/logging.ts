import { LoggerModule } from 'nestjs-pino';

const SAFE_REQUEST_ID = /^[a-zA-Z0-9._-]{1,128}$/;

/** Sanitizes an incoming x-request-id or generates a fresh UUID to prevent header injection / ERR_INVALID_CHAR. */
export function resolveRequestId(raw: string | string[] | undefined): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  return candidate && SAFE_REQUEST_ID.test(candidate) ? candidate : crypto.randomUUID();
}

/** JSON logs with request ids; OpenTelemetry adds trace ids when tracing is enabled. */
export function loggingModule(service: string) {
  return LoggerModule.forRoot({
    pinoHttp: {
      name: service,
      level: process.env.LOG_LEVEL ?? 'info',
      genReqId: (req, res) => {
        const id = resolveRequestId(req.headers['x-request-id']);
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: { ignore: (req) => ['/health', '/metrics'].includes(req.url ?? '') },
      redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-internal-key"]'],
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    },
  });
}
