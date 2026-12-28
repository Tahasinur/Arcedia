import { Inject, Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { JwtAuthGuard, serviceEnv } from '@arcedia/service-kit';

const MAX_TIMER_MS = 24 * 60 * 60 * 1000;

function allowedCorsOrigins(): string[] {
  return serviceEnv('engagement', 'CORS_ORIGINS', 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

/**
 * Socket.IO endpoint for chat and live notifications. The browser authenticates with its
 * access token; each socket joins `user:<id>` and, for sellers, `store:<storeId>`, and is
 * disconnected automatically when its JWT expires (triggering browser token refresh).
 */
@WebSocketGateway({
  path: '/realtime/socket.io',
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || allowedCorsOrigins().includes(origin)) callback(null, true);
      else callback(new Error('Origin not allowed'), false);
    },
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);
  @WebSocketServer() server: Server;

  constructor(@Inject(JwtAuthGuard) private readonly auth: JwtAuthGuard) {}

  async handleConnection(socket: Socket) {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) throw new Error('missing token');
      const user = await this.auth.verify(token);
      if (!socket.connected) return;
      socket.data.user = user;
      await socket.join(`user:${user.sub}`);
      if (user.storeId) await socket.join(`store:${user.storeId}`);
      if (!socket.connected) return;
      const exp = (user as { exp?: number }).exp;
      if (typeof exp === 'number') {
        const remainingMs = Math.min(Math.max(0, exp * 1000 - Date.now()), MAX_TIMER_MS);
        const timer = setTimeout(() => {
          this.logger.debug(`disconnecting expired socket for user ${user.sub}`);
          socket.emit('error', 'token_expired');
          socket.disconnect(true);
        }, remainingMs);
        timer.unref?.();
        socket.data.expiryTimer = timer;
      }
    } catch {
      socket.emit('error', 'unauthorized');
      socket.disconnect(true);
    }
  }

  handleDisconnect(socket: Socket) {
    const timer = socket.data?.expiryTimer as ReturnType<typeof setTimeout> | undefined;
    if (timer) {
      clearTimeout(timer);
      socket.data.expiryTimer = undefined;
    }
  }

  toUser(userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }

  toStore(storeId: string, event: string, payload: unknown) {
    this.server?.to(`store:${storeId}`).emit(event, payload);
  }

  get connections() {
    return this.server?.engine?.clientsCount ?? 0;
  }
}
