import type { DocLineItem } from '../types';

export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatINR(value: number | string | null | undefined, showDecimals = true): string {
  const n = Number(value) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(n);
}

export function formatRs(value: number | string | null | undefined): string {
  const n = Number(value) || 0;
  return `Rs. ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)}`;
}

export function formatINRCompact(value: number | string | null | undefined): string {
  const n = Number(value) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)}L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)}k`;
  return formatINR(n, false);
}

export function formatDateIN(iso: string | null | undefined): string {
  if (!iso) return '—';
  const clean = iso.slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDateShortMonth(iso: string | null | undefined): string {
  if (!iso) return '—';
  const clean = iso.slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!m) return iso;
  const monthIdx = Number(m[2]) - 1;
  return `${Number(m[3])} ${MONTHS_SHORT[monthIdx] || m[2]} ${m[1]}`;
}

export function formatDateTimeIN(date: Date = new Date()): string {
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function wordsBelow1000(num: number): string {
  let s = '';
  const n = Math.floor(num);
  if (n >= 100) {
    s += `${ONES[Math.floor(n / 100)]} Hundred `;
  }
  const rem = n % 100;
  if (rem > 0) {
    if (rem < 20) s += `${ONES[rem]} `;
    else s += `${TENS[Math.floor(rem / 10)]} ${ONES[rem % 10]} `;
  }
  return s.trim();
}

export function amountInWordsINR(amount: number): string {
  const rounded = round2(Math.max(0, Number(amount) || 0));
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);
  if (rupees === 0 && paise === 0) return 'Zero Rupees Only';

  const crore = Math.floor(rupees / 10000000);
  const lakh = Math.floor((rupees % 10000000) / 100000);
  const thousand = Math.floor((rupees % 100000) / 1000);
  const rest = rupees % 1000;

  const parts: string[] = [];
  if (crore) parts.push(`${wordsBelow1000(crore)} Crore`);
  if (lakh) parts.push(`${wordsBelow1000(lakh)} Lakh`);
  if (thousand) parts.push(`${wordsBelow1000(thousand)} Thousand`);
  if (rest) parts.push(wordsBelow1000(rest));

  let result = `${parts.join(' ')} Rupees`.trim();
  if (paise > 0) {
    result += ` and ${wordsBelow1000(paise)} Paise`;
  }
  return `${result} Only`;
}

export function calcDocumentTotals(params: {
  items: DocLineItem[];
  pricing_mode: 'inclusive' | 'exclusive';
  tax_type: 'cgst_sgst' | 'igst';
  overall_discount_type: 'flat' | 'percent';
  overall_discount_value: number;
  transport_charge: number;
  installation_charge: number;
  other_charge: number;
  manual_adjustment: number;
  advance_amount: number;
}) {
  let item_subtotal = 0;
  let bundle_subtotal = 0;
  let combo_subtotal = 0;
  let line_discount_total = 0;
  let sumTaxable = 0;
  let sumTax = 0;

  const lines = params.items.map((raw) => {
    const qty = Math.max(0, Number(raw.qty) || 0);
    const rate = Math.max(0, Number(raw.rate) || 0);
    const discPct = Math.min(100, Math.max(0, Number(raw.discount_pct) || 0));
    const gst = Math.min(100, Math.max(0, Number(raw.gst_rate) || 0));
    const gross = round2(qty * rate);
    const discount_amount = round2((gross * discPct) / 100);
    const net = round2(gross - discount_amount);
    let taxable_amount = 0;
    let tax_amount = 0;
    let line_total = 0;
    if (params.pricing_mode === 'inclusive') {
      line_total = net;
      taxable_amount = gst > 0 ? round2(net / (1 + gst / 100)) : net;
      tax_amount = round2(line_total - taxable_amount);
    } else {
      taxable_amount = net;
      tax_amount = round2((net * gst) / 100);
      line_total = round2(taxable_amount + tax_amount);
    }
    if (raw.line_type === 'bundle') bundle_subtotal = round2(bundle_subtotal + line_total);
    else if (raw.line_type === 'combo') combo_subtotal = round2(combo_subtotal + line_total);
    else item_subtotal = round2(item_subtotal + line_total);
    line_discount_total = round2(line_discount_total + discount_amount);
    sumTaxable = round2(sumTaxable + taxable_amount);
    sumTax = round2(sumTax + tax_amount);
    return { ...raw, discount_amount, taxable_amount, tax_amount, line_total };
  });

  const sumLineTotals = round2(lines.reduce((s, l) => s + l.line_total, 0));
  const discVal = Math.max(0, Number(params.overall_discount_value) || 0);
  const overall_discount_amount =
    params.overall_discount_type === 'percent'
      ? round2(Math.min(sumLineTotals, (sumLineTotals * Math.min(100, discVal)) / 100))
      : round2(Math.min(sumLineTotals, discVal));
  const ratio = sumLineTotals > 0 ? Math.max(0, (sumLineTotals - overall_discount_amount) / sumLineTotals) : 0;
  const taxable_amount = round2(sumTaxable * ratio);
  const totalTax = round2(sumTax * ratio);
  const cgst_amount = params.tax_type === 'cgst_sgst' ? round2(totalTax / 2) : 0;
  const sgst_amount = params.tax_type === 'cgst_sgst' ? round2(totalTax - cgst_amount) : 0;
  const igst_amount = params.tax_type === 'igst' ? totalTax : 0;
  const grand_total = round2(
    Math.max(
      0,
      sumLineTotals -
        overall_discount_amount +
        (Number(params.transport_charge) || 0) +
        (Number(params.installation_charge) || 0) +
        (Number(params.other_charge) || 0) +
        (Number(params.manual_adjustment) || 0),
    ),
  );
  const balance_payable = round2(grand_total - (Number(params.advance_amount) || 0));

  return {
    lines,
    item_subtotal,
    bundle_subtotal,
    combo_subtotal,
    line_discount_total,
    overall_discount_amount,
    taxable_amount,
    cgst_amount,
    sgst_amount,
    igst_amount,
    grand_total,
    balance_payable,
  };
}

export function cleanPhoneForWhatsApp(phone: string | null | undefined): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function safeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(neutralized)) return `"${neutralized.replace(/"/g, '""')}"`;
  return neutralized;
}
