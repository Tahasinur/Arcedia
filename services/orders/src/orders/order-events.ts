import type { EventBus } from '@arcedia/service-kit';
import { stageEvent } from '@arcedia/service-kit';
import type { EventPayloads, EventType } from '@arcedia/contracts';

interface Queryable {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

/** Builds an event and stages it in the outbox inside the caller's transaction. */
export function stage<T extends EventType>(
  bus: EventBus,
  client: Queryable,
  type: T,
  data: EventPayloads[T],
  orderId: string,
) {
  return stageEvent(client, bus.build(type, data, orderId));
}
