import type { IncomingMessage } from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { isIPv6 } from 'node:net';

export function sameSecret(given: unknown, expected: string | undefined) {
  if (!expected || typeof given !== 'string') return false;
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function applyClientIdentity(
  req: Pick<IncomingMessage, 'headers' | 'socket'> & { ip?: string },
  webKey: string | undefined,
): string {
  const claimed = req.headers['x-client-ip'];
  const trusted = sameSecret(req.headers['x-web-key'], webKey);
  delete req.headers['x-web-key'];
  const ip =
    (trusted && typeof claimed === 'string' && claimed.slice(0, 64)) ||
    req.ip ||
    req.socket?.remoteAddress ||
    'unknown';
  req.headers['x-client-ip'] = ip;
  if (!trusted) delete req.headers['x-client-user-agent'];
  return ip;
}

/**
 * Decides who the client is, once, before anything else reads it. The website calls from its own
 * server and forwards the visitor's address with a secret; from anyone else the header is
 * replaced by the address the request really came from. Services can then trust `x-client-ip`.
 */
export function clientIdentity(webKey: string | undefined) {
  return (req: Request, _res: Response, next: NextFunction) => {
    applyClientIdentity(req, webKey);
    next();
  };
}

/** One home connection usually owns a whole IPv6 /64, so that is what counts as one client. */
export function rateLimitClient(ip: string) {
  if (!isIPv6(ip)) return ip;
  if (ip.toLowerCase().startsWith('::ffff:') && ip.includes('.')) return ip.slice(7);
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}
