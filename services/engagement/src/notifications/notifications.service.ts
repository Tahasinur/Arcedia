import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { ServiceClients } from '../clients/clients.js';
import { CONFIG, type EngagementConfig } from '../config.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { Notification } from '../schemas.js';
import { Mailer } from './mailer.js';

type Params = Record<string, string | number>;

/** Short email copy per notification type, in both languages. */
const EMAIL: Record<string, { es: [string, string]; en: [string, string] }> = {
  order_paid: {
    es: [
      'Pago confirmado',
      'Recibimos el pago de tu pedido #{number}. Lo retenemos hasta que apruebes el trabajo.',
    ],
    en: [
      'Payment confirmed',
      'We received the payment for order #{number}. We hold it until you approve the work.',
    ],
  },
  new_sale: {
    es: ['Nueva venta', 'Vendiste «{title}». El pago ya está retenido por Arcedia.'],
    en: ['New sale', 'You sold “{title}”. The payment is already held by Arcedia.'],
  },
  work_ready: {
    es: [
      'Tu encargo está listo',
      '«{title}» está listo. Revísalo antes de que termine el plazo; después se paga al creador.',
    ],
    en: [
      'Your work is ready',
      '“{title}” is ready. Check it before the review ends; after that the creator is paid.',
    ],
  },
  changes_requested: {
    es: ['El comprador pidió cambios', 'Hay cambios pedidos en «{title}».'],
    en: ['Changes requested', 'The buyer asked for changes to “{title}”.'],
  },
  trade_completed: {
    es: ['Venta completada', '«{title}» está completado y te enviaremos el pago.'],
    en: ['Sale completed', '“{title}” is completed and your payment is on its way.'],
  },
  trade_refunded: {
    es: ['Venta reembolsada', 'El pago de «{title}» vuelve al comprador.'],
    en: ['Sale refunded', 'The payment for “{title}” goes back to the buyer.'],
  },
  order_cancelled: {
    es: [
      'Pedido cancelado',
      'Tu pedido #{number} fue cancelado. Si ya habías pagado, el reembolso está en camino.',
    ],
    en: [
      'Order cancelled',
      'Order #{number} was cancelled. If you had paid, the refund is on its way.',
    ],
  },
  price_drop: {
    es: ['¡Bajó de precio!', '{title} de tu lista de favoritos bajó de precio.'],
    en: ['Price drop!', '{title} from your wishlist is cheaper now.'],
  },
  refund: {
    es: ['Reembolso aprobado', 'Aprobamos un reembolso de tu pedido #{number}.'],
    en: ['Refund approved', 'We approved a refund for order #{number}.'],
  },
  welcome: {
    es: [
      'Bienvenido a Arcedia',
      'Hola {name}, ya puedes comprar trabajo hecho por creadores de juegos.',
    ],
    en: ['Welcome to Arcedia', 'Hi {name}, you can now buy work made by game creators.'],
  },
};

const fill = (text: string, params: Params) =>
  text.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name) private readonly notifications: Model<Notification>,
    @Inject(CONFIG) private readonly config: EngagementConfig,
    private readonly realtime: RealtimeGateway,
    private readonly mailer: Mailer,
    private readonly clients: ServiceClients,
  ) {}

  /** Stores the notification, pushes it live and (optionally) emails it. */
  async notify(userId: string, type: string, params: Params, link: string, email = false) {
    const doc = await this.notifications.create({ userId, type, params, link });
    this.realtime.toUser(userId, 'notification', doc.toObject());
    if (email && EMAIL[type]) {
      const [contact] = await this.clients.contacts([userId]);
      if (contact) {
        const copy = EMAIL[type][contact.locale === 'en' ? 'en' : 'es'];
        const params2 = { name: contact.name.split(' ')[0], ...params };
        await this.mailer.send(
          contact.email,
          fill(copy[0], params2),
          fill(copy[0], params2),
          fill(copy[1], params2),
          {
            label: contact.locale === 'en' ? 'Open Arcedia' : 'Ir a Arcedia',
            url: `${this.config.siteUrl}/${contact.locale === 'en' ? 'en' : 'es'}${link}`,
          },
        );
      }
    }
    return doc;
  }

  list(userId: string) {
    return this.notifications.find({ userId }).sort({ createdAt: -1 }).limit(50).lean();
  }

  async unread(userId: string) {
    return { count: await this.notifications.countDocuments({ userId, read: false }) };
  }

  async markRead(userId: string, ids?: string[]) {
    await this.notifications.updateMany(
      { userId, ...(ids?.length && { _id: { $in: ids } }) },
      { read: true },
    );
  }
}
