const inrWholeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrExactFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Parse a user money string (e.g. "1,234.50", "₹ 500", "450.5") into integer paise.
 * Never uses floating-point addition/subtraction on financial totals.
 */
export function toPaise(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return 0;
    return Math.round(input * 100);
  }
  const cleaned = input.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return 0;
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  if (!/^\d+(\.\d*)?$/.test(unsigned)) return 0;

  const [wholePart, fracPart = ''] = unsigned.split('.');
  const rupees = parseInt(wholePart || '0', 10);
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const paise = parseInt(paddedFrac, 10);
  const total = rupees * 100 + paise;
  return negative ? -total : total;
}

/**
 * Format integer paise as Indian Rupees with en-IN lakh grouping.
 * Shows decimals only when paise % 100 !== 0 unless showDecimals is true.
 */
export function formatINR(paise: number, options?: { showDecimals?: boolean; compact?: boolean; signed?: boolean }): string {
  const safe = Math.round(paise);
  const absPaise = Math.abs(safe);
  const rupees = absPaise / 100;

  let formatted: string;
  if (options?.compact) {
    if (rupees >= 10000000) {
      formatted = `₹${(rupees / 10000000).toFixed(2).replace(/\.00$/, '')}Cr`;
    } else if (rupees >= 100000) {
      formatted = `₹${(rupees / 100000).toFixed(2).replace(/\.00$/, '')}L`;
    } else if (rupees >= 1000) {
      formatted = `₹${(rupees / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    } else {
      formatted = inrWholeFormatter.format(rupees);
    }
  } else if (options?.showDecimals || absPaise % 100 !== 0) {
    formatted = inrExactFormatter.format(rupees);
  } else {
    formatted = inrWholeFormatter.format(rupees);
  }

  if (safe < 0) return `−${formatted}`;
  if (options?.signed && safe > 0) return `+${formatted}`;
  return formatted;
}

export function formatRupeeInput(paise: number): string {
  if (paise === 0) return '';
  const abs = Math.abs(Math.round(paise));
  if (abs % 100 === 0) return String(abs / 100);
  return (abs / 100).toFixed(2);
}

export function maskAmount(formatted: string, hidden: boolean): string {
  return hidden ? '••••' : formatted;
}
