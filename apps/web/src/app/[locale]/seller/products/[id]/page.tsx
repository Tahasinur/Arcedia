import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ProductForm } from '@/components/seller/ProductForm';
import { api, ApiError } from '@/lib/api';
import type { Category, ProductDetail } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: t('editProduct') };
}

export default async function EditProductPage({
  params,
}: PageProps<'/[locale]/seller/products/[id]'>) {
  const { id } = await params;
  const t = await getTranslations('seller');
  const [categories, product] = await Promise.all([
    api<Category[]>('/categories', { auth: false, revalidate: 300 }),
    api<ProductDetail & { status: 'draft' | 'active' | 'archived' | 'blocked' }>(
      `/seller/products/${id}`,
    ).catch((err) => {
      if (err instanceof ApiError && [400, 403, 404].includes(err.status)) notFound();
      throw err;
    }),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-3xl">{t('editProduct')}</h1>
      <ProductForm categories={categories} product={product} />
    </div>
  );
}
