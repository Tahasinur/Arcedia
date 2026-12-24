/** Health check de Render: no depende del gateway, así que un API dormido no tumba la web. */
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ status: 'up' });
}
