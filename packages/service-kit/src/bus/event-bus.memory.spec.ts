import { afterEach, describe, expect, it } from 'vitest';
import { redisEnabled } from '../config.js';
import { EventBus } from './event-bus.js';

const PRODUCT = {
  productId: 'p1',
  storeId: 's1',
  title: 'Phone',
  category: 'smartphones',
  priceUsd: 10000,
};

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

describe('redisEnabled', () => {
  it('treats empty and disabled values as off', () => {
    for (const value of [undefined, '', ' ', 'disabled', 'NONE', 'off']) {
      expect(redisEnabled(value)).toBe(false);
    }
    expect(redisEnabled('redis://localhost:6379')).toBe(true);
  });
});

describe('EventBus without Redis', () => {
  let buses: EventBus[] = [];
  const bus = (service: string, consume = true) => {
    const b = new EventBus({ service, redisUrl: 'disabled', stream: 'mem-test', consume });
    buses.push(b);
    return b;
  };

  afterEach(async () => {
    await Promise.all(buses.map((b) => b.onModuleDestroy()));
    buses = [];
  });

  it('delivers each event once to every bus in the process', async () => {
    const producer = bus('catalog');
    const orders = bus('orders');
    const ai = bus('ai');
    const seen: string[] = [];
    orders.on('product.published', async (e) => void seen.push(`orders:${e.data.productId}`));
    ai.on('product.published', async (e) => void seen.push(`ai:${e.data.productId}`));

    const event = await producer.publish('product.published', PRODUCT);
    await producer.publishEnvelope(event); // a redelivery of the same id is ignored
    await tick();

    expect(seen.sort()).toEqual(['ai:p1', 'orders:p1']);
  });

  it('retries a failing handler', async () => {
    const producer = bus('catalog');
    const orders = bus('orders');
    let calls = 0;
    orders.on('product.published', async () => {
      calls += 1;
      if (calls === 1) throw new Error('boom');
    });

    await producer.publish('product.published', PRODUCT);
    await tick(1200);

    expect(calls).toBe(2);
  });

  it('skips buses that do not consume', async () => {
    const producer = bus('catalog');
    const quiet = bus('orders', false);
    let calls = 0;
    quiet.on('product.published', async () => void calls++);

    await producer.publish('product.published', PRODUCT);
    await tick();

    expect(calls).toBe(0);
  });

  it('prevents concurrent duplicate execution of the same event id and cancels retries on destroy', async () => {
    const orders = bus('orders');
    let concurrentCalls = 0;
    orders.on('product.published', async () => {
      concurrentCalls += 1;
      await tick(50);
    });
    const event = orders.build('product.published', PRODUCT);
    await Promise.all([orders.deliver(event), orders.deliver(event)]);
    expect(concurrentCalls).toBe(1);

    const flaky = bus('flaky');
    let flakyCalls = 0;
    flaky.on('product.updated', async () => {
      flakyCalls += 1;
      throw new Error('transient');
    });
    await flaky.deliver(flaky.build('product.updated', { productId: 'p2', storeId: 's1' }));
    await flaky.onModuleDestroy();
    await tick(1100);
    expect(flakyCalls).toBe(1);
  });
});
