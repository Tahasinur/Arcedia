import { describe, expect, it } from 'vitest';
import { buildPdf, licenseTerms, signCertificate } from './pdf.js';

describe('PDF generator & license certificates (BIZ-11)', () => {
  it('produces a valid PDF 1.4 binary with xref table, sections, and HMAC seal', () => {
    const seal = signCertificate('TR-1001:sha256', 'test-secret');
    expect(seal).toMatch(/^[A-F0-9]{32}$/);
    expect(licenseTerms('commercial')[0]).toContain('Commercial License');
    expect(licenseTerms('personal')[0]).toContain('Personal License');

    const pdf = buildPdf({
      title: 'Signed License Certificate',
      subtitle: 'Trade TR-1001',
      metadata: { 'License ID': 'LIC-1001', 'Verification Seal': seal },
      sections: [
        { heading: 'Grant of Rights', lines: licenseTerms('commercial') },
        { heading: 'Deliverables', lines: ['tileset.zip (SHA-256: abcdef123456)'] },
      ],
      footer: 'Issued by Arcedia SafeTrade',
    });

    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('xref');
    expect(text).toContain('%%EOF');
    expect(text).toContain('Signed License Certificate');
    expect(text).toContain(seal);
  });
});
