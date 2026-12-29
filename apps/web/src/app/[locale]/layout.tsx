import type { Metadata } from 'next';
import { Pixelify_Sans, Rubik } from 'next/font/google';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AssistantWidget } from '@/components/AssistantWidget';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { ScrollProgress } from '@/components/motion/ScrollProgress';
import { NavigationProgress } from '@/components/ui/NavigationProgress';
import { Toaster } from '@/components/ui/Toaster';
import { routing } from '@/i18n/routing';
import { currency, session } from '@/lib/api';
import '../globals.css';

const body = Rubik({ variable: '--font-body', subsets: ['latin', 'latin-ext'] });
const pixel = Pixelify_Sans({ variable: '--font-pixel', subsets: ['latin', 'latin-ext'] });

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    title: { default: t('title'), template: '%s | Arcedia' },
    description: t('description'),
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const [cur, user] = await Promise.all([currency(), session()]);
  return (
    <html lang={locale} className={`${body.variable} ${pixel.variable}`}>
      <body className="flex min-h-screen flex-col">
        <NextIntlClientProvider>
          <ScrollProgress />
          <NavigationProgress />
          <Header />
          <main className="min-w-0 flex-1 pb-28 md:pb-16">{children}</main>
          <div className="pb-16 md:pb-0">
            <Footer />
          </div>
          <MobileBottomNav signedIn={Boolean(user)} />
          <AssistantWidget currency={cur} />
          <Toaster />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
