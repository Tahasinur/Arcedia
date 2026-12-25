import type { EngagementConfig } from '../config.js';
import { Mailer } from './mailer.js';

it('never lets a title or name become part of an email page', async () => {
  const mailer = new Mailer({ mailFrom: 'a@example.com' } as EngagementConfig);
  const sendMail = vi.fn().mockResolvedValue(undefined);
  Object.assign(mailer, { transport: { sendMail } });
  const title = `<a href="https://evil.example">Click 'here' & pay</a>`;
  await mailer.send('b@example.com', 'New sale', title, `You sold ${title}`, {
    label: '<b>Open</b>',
    url: 'https://example.com/"onmouseover="x',
  });
  const { html, text } = sendMail.mock.calls[0][0];
  expect(html).not.toContain('<a href="https://evil');
  expect(html).not.toContain('<b>');
  expect(html).not.toContain('"onmouseover');
  expect(html).toContain(
    '&lt;a href=&quot;https://evil.example&quot;&gt;Click &#39;here&#39; &amp;',
  );
  expect(text).toContain(title);
});
