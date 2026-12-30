import { get, run } from './db.ts';

export interface ChildLineInput {
  product_id?: number | null;
  item_name: string;
  description?: string;
  brand?: string;
  model?: string;
  hsn_code?: string;
  qty: number;
  unit: string;
  rate: number;
  discount_pct?: number;
  gst_rate?: number;
  is_optional?: boolean | number;
}

export interface DocLineInput {
  line_type: 'normal' | 'bundle' | 'combo';
  product_id?: number | null;
  combo_id?: number | null;
  combo_version_snapshot?: number | null;
  is_combo_customized?: boolean | number;
  title: string;
  description?: string;
  brand?: string;
  model?: string;
  hsn_code?: string;
  qty: number;
  unit: string;
  rate: number;
  discount_pct?: number;
  gst_rate?: number;
  child_items?: ChildLineInput[];
}

export interface ComputedDocLine {
  line_type: 'normal' | 'bundle' | 'combo';
  product_id: number | null;
  combo_id: number | null;
  combo_version_snapshot: number | null;
  is_combo_customized: number;
  title: string;
  description: string;
  brand: string;
  model: string;
  hsn_code: string;
  qty: number;
  unit: string;
  rate: number;
  discount_pct: number;
  discount_amount: number;
  gst_rate: number;
  taxable_amount: number;
  tax_amount: number;
  line_total: number;
  child_items: ChildLineInput[];
}

export interface DocCalcResult {
  lines: ComputedDocLine[];
  item_subtotal: number;
  bundle_subtotal: number;
  combo_subtotal: number;
  line_discount_total: number;
  overall_discount_amount: number;
  taxable_amount: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  grand_total: number;
  balance_payable: number;
}

export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calculateDocument(params: {
  items: DocLineInput[];
  pricing_mode: 'inclusive' | 'exclusive';
  tax_type: 'cgst_sgst' | 'igst';
  overall_discount_type?: 'flat' | 'percent';
  overall_discount_value?: number;
  transport_charge?: number;
  installation_charge?: number;
  other_charge?: number;
  manual_adjustment?: number;
  advance_amount?: number;
}): DocCalcResult {
  const pricingMode = params.pricing_mode === 'exclusive' ? 'exclusive' : 'inclusive';
  const taxType = params.tax_type === 'igst' ? 'igst' : 'cgst_sgst';
  const discType = params.overall_discount_type === 'percent' ? 'percent' : 'flat';
  const discVal = Math.max(0, Number(params.overall_discount_value) || 0);

  let item_subtotal = 0;
  let bundle_subtotal = 0;
  let combo_subtotal = 0;
  let line_discount_total = 0;

  const lines: ComputedDocLine[] = params.items.map((raw) => {
    const qty = Math.max(0, Number(raw.qty) || 0);
    const rate = Math.max(0, Number(raw.rate) || 0);
    const discount_pct = Math.min(100, Math.max(0, Number(raw.discount_pct) || 0));
    const gst_rate = Math.min(100, Math.max(0, Number(raw.gst_rate ?? 5) || 0));

    const gross = round2(qty * rate);
    const discount_amount = round2((gross * discount_pct) / 100);
    const net = round2(gross - discount_amount);

    let taxable_amount = 0;
    let tax_amount = 0;
    let line_total = 0;

    if (pricingMode === 'inclusive') {
      line_total = net;
      taxable_amount = gst_rate > 0 ? round2(net / (1 + gst_rate / 100)) : net;
      tax_amount = round2(line_total - taxable_amount);
    } else {
      taxable_amount = net;
      tax_amount = round2((net * gst_rate) / 100);
      line_total = round2(taxable_amount + tax_amount);
    }

    if (raw.line_type === 'bundle') bundle_subtotal = round2(bundle_subtotal + line_total);
    else if (raw.line_type === 'combo') combo_subtotal = round2(combo_subtotal + line_total);
    else item_subtotal = round2(item_subtotal + line_total);

    line_discount_total = round2(line_discount_total + discount_amount);

    const children: ChildLineInput[] = Array.isArray(raw.child_items)
      ? raw.child_items.map((c) => ({
          product_id: c.product_id ? Number(c.product_id) : null,
          item_name: String(c.item_name || '').trim(),
          description: String(c.description || '').trim(),
          brand: String(c.brand || '').trim(),
          model: String(c.model || '').trim(),
          hsn_code: String(c.hsn_code || '').trim(),
          qty: Math.max(0, Number(c.qty) || 0),
          unit: String(c.unit || 'Nos').trim(),
          rate: Math.max(0, Number(c.rate) || 0),
          discount_pct: Math.min(100, Math.max(0, Number(c.discount_pct) || 0)),
          gst_rate: Math.min(100, Math.max(0, Number(c.gst_rate ?? gst_rate) || 0)),
          is_optional: Boolean(c.is_optional),
        })).filter((c) => c.item_name.length > 0)
      : [];

    return {
      line_type: raw.line_type === 'bundle' || raw.line_type === 'combo' ? raw.line_type : 'normal',
      product_id: raw.product_id ? Number(raw.product_id) : null,
      combo_id: raw.combo_id ? Number(raw.combo_id) : null,
      combo_version_snapshot: raw.combo_version_snapshot ? Number(raw.combo_version_snapshot) : null,
      is_combo_customized: raw.is_combo_customized ? 1 : 0,
      title: String(raw.title || 'Item').trim(),
      description: String(raw.description || '').trim(),
      brand: String(raw.brand || '').trim(),
      model: String(raw.model || '').trim(),
      hsn_code: String(raw.hsn_code || '').trim(),
      qty,
      unit: String(raw.unit || 'Nos').trim(),
      rate,
      discount_pct,
      discount_amount,
      gst_rate,
      taxable_amount,
      tax_amount,
      line_total,
      child_items: children,
    };
  });

  const sumLineTotals = round2(lines.reduce((s, l) => s + l.line_total, 0));
  const sumTaxable = round2(lines.reduce((s, l) => s + l.taxable_amount, 0));
  const sumTax = round2(lines.reduce((s, l) => s + l.tax_amount, 0));

  const overall_discount_amount =
    discType === 'percent'
      ? round2(Math.min(sumLineTotals, (sumLineTotals * Math.min(100, discVal)) / 100))
      : round2(Math.min(sumLineTotals, discVal));

  const ratio = sumLineTotals > 0 ? Math.max(0, (sumLineTotals - overall_discount_amount) / sumLineTotals) : 0;
  const taxable_amount = round2(sumTaxable * ratio);
  const totalTax = round2(sumTax * ratio);

  const cgst_amount = taxType === 'cgst_sgst' ? round2(totalTax / 2) : 0;
  const sgst_amount = taxType === 'cgst_sgst' ? round2(totalTax - cgst_amount) : 0;
  const igst_amount = taxType === 'igst' ? totalTax : 0;

  const transport = Math.max(0, Number(params.transport_charge) || 0);
  const installation = Math.max(0, Number(params.installation_charge) || 0);
  const other = Math.max(0, Number(params.other_charge) || 0);
  const adjustment = Number.isFinite(Number(params.manual_adjustment)) ? Number(params.manual_adjustment) : 0;

  const grand_total = round2(Math.max(0, sumLineTotals - overall_discount_amount + transport + installation + other + adjustment));
  const advance = Math.max(0, Number(params.advance_amount) || 0);
  const balance_payable = round2(grand_total - advance);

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

export function ensureBranchStockRow(branchId: number, productId: number): void {
  run(
    `INSERT OR IGNORE INTO branch_stock (branch_id, product_id, qty, reserved_qty, damaged_qty) VALUES (?, ?, 0, 0, 0)`,
    branchId,
    productId,
  );
}

export function adjustStock(params: {
  branchId: number;
  productId: number;
  deltaQty: number;
  deltaReserved?: number;
  deltaDamaged?: number;
  movementType: string;
  unitCost?: number;
  refType?: string;
  refId?: number | null;
  refNo?: string;
  notes?: string;
  targetBranchId?: number | null;
  userId?: number | null;
}): void {
  ensureBranchStockRow(params.branchId, params.productId);
  run(
    `UPDATE branch_stock
     SET qty = qty + ?, reserved_qty = MAX(0, reserved_qty + ?), damaged_qty = MAX(0, damaged_qty + ?)
     WHERE branch_id = ? AND product_id = ?`,
    params.deltaQty,
    params.deltaReserved || 0,
    params.deltaDamaged || 0,
    params.branchId,
    params.productId,
  );
  run(
    `INSERT INTO stock_movements (branch_id, target_branch_id, product_id, movement_type, qty, unit_cost, ref_type, ref_id, ref_no, notes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params.branchId,
    params.targetBranchId ?? null,
    params.productId,
    params.movementType,
    Math.abs(params.deltaQty || params.deltaReserved || params.deltaDamaged || 0),
    params.unitCost || 0,
    params.refType || 'manual',
    params.refId ?? null,
    params.refNo || '',
    params.notes || '',
    params.userId ?? null,
  );
}

export function deductLinesFromStock(params: {
  branchId: number;
  lines: Array<{ line_type: string; product_id: number | null; qty: number; rate: number; child_items_json?: string; child_items?: ChildLineInput[] }>;
  refType: string;
  refId: number;
  refNo: string;
  userId: number | null;
  reverse?: boolean;
}): void {
  const sign = params.reverse ? 1 : -1;
  const mType = params.reverse ? 'return_in' : 'out';
  for (const line of params.lines) {
    if (line.line_type === 'normal') {
      if (line.product_id && line.qty > 0) {
        adjustStock({
          branchId: params.branchId,
          productId: line.product_id,
          deltaQty: sign * line.qty,
          movementType: mType,
          unitCost: line.rate,
          refType: params.refType,
          refId: params.refId,
          refNo: params.refNo,
          notes: params.reverse ? `Reversed ${params.refNo}` : `Sold via ${params.refNo}`,
          userId: params.userId,
        });
      }
    } else {
      let children: ChildLineInput[] = [];
      if (Array.isArray(line.child_items)) {
        children = line.child_items;
      } else if (line.child_items_json) {
        try {
          children = JSON.parse(line.child_items_json) as ChildLineInput[];
        } catch {
          children = [];
        }
      }
      const multiplier = Math.max(1, Number(line.qty) || 1);
      for (const ch of children) {
        if (ch.is_optional) continue;
        let pid = ch.product_id ? Number(ch.product_id) : null;
        if (!pid && ch.item_name) {
          const found = get<{ id: number }>('SELECT id FROM products WHERE LOWER(name) = LOWER(?) AND deleted_at IS NULL', ch.item_name.trim());
          if (found) pid = found.id;
        }
        if (pid && ch.qty > 0) {
          adjustStock({
            branchId: params.branchId,
            productId: pid,
            deltaQty: sign * round2(ch.qty * multiplier),
            movementType: mType,
            unitCost: ch.rate || 0,
            refType: params.refType,
            refId: params.refId,
            refNo: params.refNo,
            notes: `${params.reverse ? 'Reversed' : 'Kit component via'} ${params.refNo}`,
            userId: params.userId,
          });
        }
      }
    }
  }
}

export function recalcBankBalance(bankAccountId: number): void {
  const bank = get<{ id: number; opening_balance: number; bank_name: string }>(
    'SELECT id, opening_balance, bank_name FROM bank_accounts WHERE id = ?',
    bankAccountId,
  );
  if (!bank) return;
  const label = `Bank - ${bank.bank_name} (#${bank.id})`;
  const debits = get<{ total: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM accounting_entries WHERE deleted_at IS NULL AND (debit_account = ? OR (bank_account_id = ? AND voucher_type IN ('Receipt','Income') AND debit_account LIKE 'Bank%'))`,
    label,
    bank.id,
  );
  const credits = get<{ total: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM accounting_entries WHERE deleted_at IS NULL AND (credit_account = ? OR (bank_account_id = ? AND voucher_type IN ('Payment','Expense') AND credit_account LIKE 'Bank%'))`,
    label,
    bank.id,
  );
  const current = round2((bank.opening_balance || 0) + (debits?.total || 0) - (credits?.total || 0));
  run('UPDATE bank_accounts SET current_balance = ? WHERE id = ?', current, bank.id);
}

export function bankAccountLabel(bankId: number, bankName: string): string {
  return `Bank - ${bankName} (#${bankId})`;
}

export function postAccountingEntry(params: {
  entryNo: string;
  branchId: number;
  entryDate: string;
  voucherType: string;
  debitAccount: string;
  creditAccount: string;
  partyType?: string | null;
  partyId?: number | null;
  bankAccountId?: number | null;
  paymentMode?: string;
  amount: number;
  narration: string;
  refType?: string;
  refId?: number | null;
  refNo?: string;
  userId?: number | null;
}): number {
  const res = run(
    `INSERT INTO accounting_entries (entry_no, branch_id, entry_date, voucher_type, debit_account, credit_account, party_type, party_id, bank_account_id, payment_mode, amount, narration, ref_type, ref_id, ref_no, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params.entryNo,
    params.branchId,
    params.entryDate,
    params.voucherType,
    params.debitAccount,
    params.creditAccount,
    params.partyType ?? null,
    params.partyId ?? null,
    params.bankAccountId ?? null,
    params.paymentMode || '',
    round2(params.amount),
    params.narration,
    params.refType || '',
    params.refId ?? null,
    params.refNo || '',
    params.userId ?? null,
  );

  const ids = new Set<number>();
  if (params.bankAccountId) ids.add(params.bankAccountId);
  for (const acc of [params.debitAccount, params.creditAccount]) {
    const m = /\(#(\d+)\)$/.exec(acc);
    if (m) ids.add(Number(m[1]));
  }
  for (const id of ids) {
    recalcBankBalance(id);
  }
  return res.lastInsertRowid;
}
