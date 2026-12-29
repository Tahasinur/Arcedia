/**
 * Default tax share when no buyer tax jurisdiction is supplied.
 * When a buyer country code is provided at checkout, `taxRateForCountry()` applies regional
 * digital-goods VAT/GST (EU OSS, UK VAT, BD VAT, AU GST) for Merchant-of-Record compliance.
 */
export const TAX_RATE = 0;

export const REGIONAL_TAX_RATES: Readonly<Record<string, number>> = {
  BD: 0.05, // Bangladesh digital service VAT (5%)
  GB: 0.2, // UK digital VAT (20%)
  DE: 0.19, // Germany EU OSS VAT (19%)
  FR: 0.2, // France EU OSS VAT (20%)
  ES: 0.21, // Spain EU OSS VAT (21%)
  NL: 0.21, // Netherlands EU OSS VAT (21%)
  AU: 0.1, // Australia GST (10%)
  CA: 0.05, // Canada federal GST (5%)
};

export function taxRateForCountry(countryCode?: string | null): number {
  if (!countryCode) return TAX_RATE;
  const code = countryCode.trim().toUpperCase();
  return REGIONAL_TAX_RATES[code] ?? TAX_RATE;
}
