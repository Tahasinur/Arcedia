import { BadRequestException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatService } from '../chat/chat.service.js';
import { RealtimeGateway } from './realtime.gateway.js';

describe('RealtimeGateway & ChatService Sprint 2 regressions (SEC-07, SEC-14)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('disconnects Socket.IO clients automatically when their JWT exp elapses', async () => {
    vi.useFakeTimers();
    const expSeconds = Math.floor(Date.now() / 1000) + 10;
    const auth = {
      verify: vi.fn().mockResolvedValue({ sub: 'u1', roles: ['buyer'], exp: expSeconds }),
    };
    const gw = new RealtimeGateway(auth as never);
    const socket = {
      connected: true,
      handshake: { auth: { token: 'tok' } },
      data: {} as Record<string, unknown>,
      join: vi.fn().mockResolvedValue(undefined),
      emit: vi.fn(),
      disconnect: vi.fn(),
    };
    await gw.handleConnection(socket as never);
    expect(socket.join).toHaveBeenCalledWith('user:u1');
    expect(socket.disconnect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(10_500);
    expect(socket.emit).toHaveBeenCalledWith('error', 'token_expired');
    expect(socket.disconnect).toHaveBeenCalledWith(true);

    gw.handleDisconnect(socket as never);
    expect(socket.data.expiryTimer).toBeUndefined();
  });

  it('rejects starting a chat with a product belonging to another store (SEC-14)', async () => {
    const stores = {
      findById: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({ _id: 'store-a', ownerId: 'seller-a', name: 'Store A' }),
      }),
    };
    const clients = {
      products: vi
        .fn()
        .mockResolvedValue([
          { id: 'prod-b', title: 'Sword', store: { id: 'store-b', name: 'Store B', slug: 'b' } },
        ]),
    };
    const chat = new ChatService(
      {} as never,
      {} as never,
      stores as never,
      {} as never,
      {} as never,
      clients as never,
    );
    await expect(
      chat.start({ sub: 'buyer-1', name: 'Buyer', roles: ['buyer'] } as never, {
        storeId: 'store-a',
        productId: 'prod-b',
        text: 'Hello',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
