'use client';

import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;
let connecting: Promise<Socket | null> | null = null;
let generation = 0;

/** Tears down the shared Socket.IO connection and cancels any in-flight connect attempt. */
export function disconnectRealtime() {
  generation += 1;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  connecting = null;
}

async function connect(expectedGen: number): Promise<Socket | null> {
  const res = await fetch('/api/realtime-token', { cache: 'no-store' });
  if (!res.ok || generation !== expectedGen) return null;
  const { token, url, path } = (await res.json()) as { token: string; url: string; path: string };
  if (generation !== expectedGen) return null;
  let initialToken: string | null = token;
  const s = io(url, {
    path,
    transports: ['websocket'],
    // Consume the initial token once; fetch a fresh short-lived token on every reconnect.
    auth: (cb) => {
      if (generation !== expectedGen) {
        cb({});
        return;
      }
      if (initialToken) {
        const next = initialToken;
        initialToken = null;
        cb({ token: next });
        return;
      }
      fetch('/api/realtime-token', { cache: 'no-store' })
        .then(async (r) => {
          if (r.status === 401 || generation !== expectedGen) {
            if (generation === expectedGen) disconnectRealtime();
            cb({});
            return;
          }
          if (!r.ok) {
            cb({});
            return;
          }
          const body = (await r.json()) as { token: string };
          cb({ token: body.token });
        })
        .catch(() => cb({}));
    },
  });
  // Server disconnects sockets when their short-lived JWT expires (`io server disconnect`).
  // Socket.IO disables auto-reconnect on server-initiated disconnects, so re-trigger connect()
  // once after a brief backoff so the `auth` callback refreshes the token seamlessly.
  s.on('disconnect', (reason) => {
    if (reason === 'io server disconnect' && generation === expectedGen) {
      setTimeout(() => {
        if (generation === expectedGen && socket === s && !s.connected) s.connect();
      }, 500);
    }
  });
  socket = s;
  return s;
}

/** One shared Socket.IO connection per tab, opened lazily by the first subscriber. */
export function sharedSocket() {
  if (socket) return Promise.resolve(socket);
  const myGen = generation;
  connecting ??= connect(myGen).finally(() => {
    if (generation === myGen) connecting = null;
  });
  return connecting;
}

/** Subscribe to a realtime event (`message`, `notification`, `trade`) while the component is mounted. */
export function useRealtime<T>(event: string, handler: (payload: T) => void, enabled = true) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let current: Socket | null = null;
    const listener = (payload: T) => ref.current(payload);
    sharedSocket()
      .then((s) => {
        if (!s || !active) return;
        current = s;
        s.on(event, listener);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      current?.off(event, listener);
    };
  }, [event, enabled]);
}
