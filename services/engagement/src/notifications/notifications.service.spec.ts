import { describe, expect, it, vi } from 'vitest';
import { NotificationsService } from './notifications.service.js';

describe('NotificationsService.notifyMany (PERF-01)', () => {
  it('batches 250 watchers into <=2 identity contact lookups and caps concurrent SMTP sends', async () => {
    const insertMany = vi.fn(async (rows: Array<{ userId: string }>) =>
      rows.map((r) => ({ ...r, toObject: () => r })),
    );
    const toUser = vi.fn();
    let inFlight = 0;
    let maxInFlight = 0;
    const send = vi.fn(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight -= 1;
    });
    const contacts = vi.fn(async (ids: string[]) =>
      ids.map((id) => ({ id, email: `${id}@test.local`, name: id, locale: 'en' })),
    );

    const svc = new NotificationsService(
      { insertMany } as never,
      { siteUrl: 'https://arcedia.example' } as never,
      { toUser } as never,
      { send } as never,
      { contacts } as never,
    );

    const userIds = Array.from({ length: 250 }, (_, i) => `u-${i}`);
    await svc.notifyMany(
      userIds,
      'price_drop',
      { title: 'Boss Theme', productId: 'p1' },
      '/wishlist',
      true,
      5,
    );

    expect(contacts).toHaveBeenCalledTimes(2);
    expect(insertMany).toHaveBeenCalledTimes(2);
    expect(toUser).toHaveBeenCalledTimes(250);
    expect(send).toHaveBeenCalledTimes(250);
    expect(maxInFlight).toBeLessThanOrEqual(5);
  });

  it('isolates per-recipient email failures without aborting remaining watchers', async () => {
    const insertMany = vi.fn(async (rows: Array<{ userId: string }>) =>
      rows.map((r) => ({ ...r, toObject: () => r })),
    );
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('smtp bounce'))
      .mockResolvedValue(undefined);
    const contacts = vi.fn(async (ids: string[]) =>
      ids.map((id) => ({ id, email: `${id}@test.local`, name: id, locale: 'en' })),
    );
    const svc = new NotificationsService(
      { insertMany } as never,
      { siteUrl: 'https://arcedia.example' } as never,
      { toUser: vi.fn() } as never,
      { send } as never,
      { contacts } as never,
    );
    await expect(
      svc.notifyMany(
        ['u1', 'u2', 'u3'],
        'price_drop',
        { title: 'Art', productId: 'p1' },
        '/wishlist',
        true,
        2,
      ),
    ).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(3);
  });
});
