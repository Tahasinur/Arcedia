import { Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Currency, ListingType } from '@arcedia/contracts';
import { CONFIG, type TradesConfig } from '../config.js';

export interface InternalOrder {
  id: string;
  number: number;
  buyerId: string;
  buyerName: string;
  status: string;
  currency: Currency;
  brief: string | null;
  sellers: {
    sellerOrderId: string;
    storeId: string;
    storeName: string;
    total: number;
    line: {
      productId: string;
      title: string;
      image: string | null;
      quantity: number;
      listingType: ListingType;
      deliveryDays: number | null;
      revisions: number | null;
      brief?: string | null;
      referenceUrls?: string[];
      license?: 'personal' | 'commercial';
      assetVersion?: string | null;
      requireAcceptance?: boolean;
    };
  }[];
}

@Injectable()
export class OrdersClient {
  constructor(@Inject(CONFIG) private readonly config: TradesConfig) {}

  async get(orderId: string): Promise<InternalOrder> {
    let response: Response;
    try {
      response = await fetch(`${this.config.ordersUrl}/internal/orders/${orderId}`, {
        headers: { 'x-internal-key': this.config.internalKey },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new ServiceUnavailableException('Orders service is unavailable');
    }
    if (response.status === 404) throw new NotFoundException('Order not found');
    if (!response.ok) throw new ServiceUnavailableException(`Orders responded ${response.status}`);
    return (await response.json()) as InternalOrder;
  }
}
