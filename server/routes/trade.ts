import { Router } from 'express';
import { z } from 'zod';
import { all, get, getAllSettings, getFinancialYear, nextSequence, run, transaction } from '../db.ts';
import { bankAccountLabel, calculateDocument, deductLinesFromStock, postAccountingEntry, adjustStock, round2 } from '../calc.ts';
import { isValidId, logAudit, requireAuth, requirePermission, resolveBranchScope, resolveWriteBranch } from '../security.ts';

const router = Router();
router.use(requireAuth);

const childLineSchema = z.object({
  product_id: z.coerce.number().int().positive().nullable().optional(),
  item_name: z.string().trim().min(1).max(200),
  hsn_code: z.string().trim().max(30).optional().default(''),
  qty: z.coerce.number().min(0).default(1),
  unit: z.string().trim().max(30).default('Nos'),
  rate: z.coerce.number().min(0).default(0),
  discount_pct: z.coerce.number().min(0).max(100).optional().default(0),
  gst_rate: z.coerce.number().min(0).max(100).optional().default(5),
  is_optional: z.union([z.boolean(), z.number()]).optional().default(false),
});

const invoiceLineSchema = z.object({
  line_type: z.enum(['normal', 'bundle', 'combo']).default('normal'),
  product_id: z.coerce.number().int().positive().nullable().optional(),
  combo_id: z.coerce.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(400).optional().default(''),
  brand: z.string().trim().max(80).optional().default(''),
  model: z.string().trim().max(80).optional().default(''),
  hsn_code: z.string().trim().max(30).optional().default(''),
  qty: z.coerce.number().positive(),
  unit: z.string().trim().max(30).default('Nos'),
  rate: z.coerce.number().min(0),
  discount_pct: z.coerce.number().min(0).max(100).default(0),
  gst_rate: z.coerce.number().min(0).max(100).default(5),
  child_items: z.array(childLineSchema).optional().default([]),
});

function loadInvoiceFull(id: number): Record<string, unknown> | null {
  const inv = get<Record<string, unknown>>(
    `SELECT i.*, c.name AS customer_name, c.address AS customer_address, c.phone AS customer_phone, c.email AS customer_email, c.gstin AS customer_gstin,
            b.name AS branch_name, b.code AS branch_code, q.quote_no,
            (SELECT dc.id FROM delivery_challans dc WHERE dc.invoice_id=i.id AND dc.deleted_at IS NULL ORDER BY dc.id DESC LIMIT 1) AS challan_id,
            (SELECT dc.challan_no FROM delivery_challans dc WHERE dc.invoice_id=i.id AND dc.deleted_at IS NULL ORDER BY dc.id DESC LIMIT 1) AS challan_no
     FROM invoices i JOIN customers c ON c.id=i.customer_id JOIN branches b ON b.id=i.branch_id LEFT JOIN quotations q ON q.id=i.quotation_id
     WHERE i.id=? AND i.deleted_at IS NULL`, id,
  );
  if (!inv) return null;
  const items = all<Record<string, unknown>>('SELECT * FROM invoice_items WHERE invoice_id=? ORDER BY sort_order ASC, id ASC', id)
    .map((it) => ({ ...it, child_items: (() => { try { return JSON.parse(String(it.child_items_json || '[]')); } catch { return []; } })() }));
  const payments = all<Record<string, unknown>>('SELECT * FROM payments WHERE invoice_id=? AND deleted_at IS NULL ORDER BY id DESC', id)
    .map((p) => ({ ...p, splits: (() => { try { return JSON.parse(String(p.splits_json || '[]')); } catch { return []; } })() }));
  return { ...inv, items, payments };
}

// --- INVOICES ---
router.get('/invoices', requirePermission('sales', 'view'), (req, res) => {
  const branchId = resolveBranchScope(req);
  const status = String(req.query.status || '').trim();
  const params: unknown[] = [];
  let sql = `SELECT i.*, c.name AS customer_name, c.phone AS customer_phone, b.code AS branch_code, q.quote_no,
      (SELECT dc.id FROM delivery_challans dc WHERE dc.invoice_id=i.id AND dc.deleted_at IS NULL ORDER BY dc.id DESC LIMIT 1) AS challan_id,
      (SELECT dc.challan_no FROM delivery_challans dc WHERE dc.invoice_id=i.id AND dc.deleted_at IS NULL ORDER BY dc.id DESC LIMIT 1) AS challan_no
    FROM invoices i JOIN customers c ON c.id=i.customer_id JOIN branches b ON b.id=i.branch_id LEFT JOIN quotations q ON q.id=i.quotation_id
    WHERE i.deleted_at IS NULL`;
  if (branchId) { sql += ' AND i.branch_id=?'; params.push(branchId); }
  if (status && status !== 'All') { sql += ' AND i.status=?'; params.push(status); }
  sql += ' ORDER BY i.id DESC LIMIT 200';
  res.json({ invoices: all(sql, ...params) });
});

router.get('/invoices/:id', requirePermission('sales', 'view'), (req, res) => {
  const id = isValidId(req.params.id);
  const invoice = id ? loadInvoiceFull(id) : null;
  if (!invoice) { res.status(404).json({ error: 'Invoice not found.' }); return; }
  res.json({ invoice });
});

router.post('/invoices', requirePermission('sales', 'create'), (req, res) => {
  const schema = z.object({
    branch_id: z.coerce.number().int().positive().optional(),
    customer_id: z.coerce.number().int().positive(),
    invoice_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    due_date: z.string().optional().default(''),
    sale_type: z.enum(['cash', 'credit', 'gst']).default('gst'),
    pricing_mode: z.enum(['inclusive', 'exclusive']).default('inclusive'),
    tax_type: z.enum(['cgst_sgst', 'igst']).default('cgst_sgst'),
    overall_discount_type: z.enum(['flat', 'percent']).default('flat'),
    overall_discount_value: z.coerce.number().min(0).default(0),
    transport_charge: z.coerce.number().min(0).default(0),
    installation_charge: z.coerce.number().min(0).default(0),
    other_charge: z.coerce.number().min(0).default(0),
    manual_adjustment: z.coerce.number().default(0),
    notes: z.string().optional().default(''),
    terms_text: z.string().optional().default(''),
    items: z.array(invoiceLineSchema).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid invoice details.' }); return; }
  const d = parsed.data;
  const branchId = resolveWriteBranch(req);
  const settings = getAllSettings();
  const calc = calculateDocument(d);
  const id = transaction(() => {
    const invNo = nextSequence('invoice_seq', `${settings.invoice_prefix || 'HE-INV'}/${getFinancialYear(d.invoice_date)}/`, 3);
    const invId = run(
      `INSERT INTO invoices (invoice_no, branch_id, customer_id, invoice_date, due_date, sale_type, pricing_mode, tax_type, status,
        item_subtotal, bundle_subtotal, combo_subtotal, line_discount_total, overall_discount_type, overall_discount_value, overall_discount_amount,
        taxable_amount, cgst_amount, sgst_amount, igst_amount, transport_charge, installation_charge, other_charge, manual_adjustment,
        grand_total, paid_amount, balance_amount, notes, terms_text, created_by, created_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Unpaid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      invNo, branchId, d.customer_id, d.invoice_date, d.due_date || d.invoice_date, d.sale_type, d.pricing_mode, d.tax_type,
      calc.item_subtotal, calc.bundle_subtotal, calc.combo_subtotal, calc.line_discount_total, d.overall_discount_type, d.overall_discount_value, calc.overall_discount_amount,
      calc.taxable_amount, calc.cgst_amount, calc.sgst_amount, calc.igst_amount, d.transport_charge, d.installation_charge, d.other_charge, d.manual_adjustment,
      calc.grand_total, calc.grand_total, d.notes, d.terms_text || settings.default_terms || '', req.user!.id, req.user!.name,
    ).lastInsertRowid;
    calc.lines.forEach((l, idx) => {
      run(
        `INSERT INTO invoice_items (invoice_id, line_type, product_id, combo_id, title, description, brand, model, hsn_code, qty, unit, rate, discount_pct, discount_amount, gst_rate, taxable_amount, tax_amount, line_total, child_items_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        invId, l.line_type, l.product_id, l.combo_id, l.title, l.description, l.brand, l.model, l.hsn_code, l.qty, l.unit, l.rate, l.discount_pct, l.discount_amount, l.gst_rate, l.taxable_amount, l.tax_amount, l.line_total, JSON.stringify(l.child_items), idx,
      );
    });
    deductLinesFromStock({ branchId, lines: calc.lines.map((l) => ({ ...l })), refType: 'invoice', refId: invId, refNo: invNo, userId: req.user!.id });
    const cust = get<{ name: string }>('SELECT name FROM customers WHERE id=?', d.customer_id)!;
    postAccountingEntry({ entryNo: nextSequence('voucher_seq', 'HE-VCH-', 4), branchId, entryDate: d.invoice_date, voucherType: 'Sale', debitAccount: `Customer - ${cust.name}`, creditAccount: 'Sales Revenue', partyType: 'customer', partyId: d.customer_id, amount: calc.grand_total, narration: `Tax Invoice ${invNo}`, refType: 'invoice', refId: invId, refNo: invNo, userId: req.user!.id });
    return invId;
  });
  res.status(201).json({ invoice: loadInvoiceFull(id) });
});

router.delete('/invoices/:id', requirePermission('sales', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) { res.status(400).json({ error: 'Invalid ID' }); return; }
  run(`UPDATE invoices SET deleted_at=datetime('now') WHERE id=?`, id);
  res.json({ ok: true });
});

// --- SALES RETURNS ---
router.get('/sales-returns', requirePermission('sales', 'view'), (req, res) => {
  const branchId = resolveBranchScope(req);
  const rows = all(
    `SELECT sr.*, i.invoice_no, c.name AS customer_name FROM sales_returns sr JOIN invoices i ON i.id=sr.invoice_id JOIN customers c ON c.id=sr.customer_id
     WHERE 1=1${branchId ? ' AND sr.branch_id=?' : ''} ORDER BY sr.id DESC`,
    ...(branchId ? [branchId] : []),
  );
  res.json({ returns: rows });
});

router.post('/sales-returns', requirePermission('sales', 'create'), (req, res) => {
  const schema = z.object({ invoice_id: z.coerce.number().int().positive(), return_date: z.string(), total_amount: z.coerce.number().positive(), reason: z.string().trim().min(2) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid sales return.' }); return; }
  const d = parsed.data;
  const inv = get<{ branch_id: number; customer_id: number; invoice_no: string; balance_amount: number }>('SELECT branch_id, customer_id, invoice_no, balance_amount FROM invoices WHERE id=?', d.invoice_id);
  if (!inv) { res.status(404).json({ error: 'Invoice not found.' }); return; }
  transaction(() => {
    const rno = nextSequence('voucher_seq', 'HE-SR-', 4);
    run(`INSERT INTO sales_returns (return_no, invoice_id, branch_id, customer_id, return_date, total_amount, reason, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, rno, d.invoice_id, inv.branch_id, inv.customer_id, d.return_date, d.total_amount, d.reason, req.user!.id);
    const cust = get<{ name: string }>('SELECT name FROM customers WHERE id=?', inv.customer_id)!;
    postAccountingEntry({ entryNo: rno, branchId: inv.branch_id, entryDate: d.return_date, voucherType: 'Credit Note', debitAccount: 'Sales Returns', creditAccount: `Customer - ${cust.name}`, partyType: 'customer', partyId: inv.customer_id, amount: d.total_amount, narration: `Sales return on ${inv.invoice_no}: ${d.reason}`, refNo: rno, userId: req.user!.id });
  });
  res.status(201).json({ ok: true });
});

// --- DELIVERY CHALLANS (exact replica of HE-DC/2026-27/12/3097 — zero prices/payments) ---
const challanChildSchema = z.object({
  product_id: z.coerce.number().int().positive().nullable().optional(),
  item_name: z.string().trim().min(1).max(200),
  hsn_code: z.string().trim().max(30).optional().default(''),
  qty: z.coerce.number().min(0).default(1),
  unit: z.string().trim().max(30).optional().default('Nos'),
});

const challanLineSchema = z.object({
  line_type: z.enum(['normal', 'bundle', 'combo']).default('normal'),
  product_id: z.coerce.number().int().positive().nullable().optional(),
  combo_id: z.coerce.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(200),
  hsn_code: z.string().trim().max(30).optional().default(''),
  qty: z.coerce.number().positive(),
  unit: z.string().trim().max(30).default('Nos'),
  child_items: z.array(challanChildSchema).optional().default([]),
});

const challanSchema = z.object({
  branch_id: z.coerce.number().int().positive().optional(),
  customer_id: z.coerce.number().int().positive(),
  invoice_id: z.coerce.number().int().positive().nullable().optional(),
  quotation_id: z.coerce.number().int().positive().nullable().optional(),
  challan_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dispatch_date: z.string().optional().default(''),
  vehicle_no: z.string().trim().max(60).optional().default(''),
  deliver_to_address: z.string().trim().max(500).optional().default(''),
  driver_name: z.string().trim().max(120).optional().default(''),
  transport_name: z.string().trim().max(160).optional().default(''),
  status: z.enum(['Draft', 'Dispatched', 'Delivered', 'Cancelled']).optional().default('Draft'),
  notes: z.string().trim().max(600).optional().default(''),
  items: z.array(challanLineSchema).min(1),
});

function loadChallanFull(id: number) {
  const dc = get<Record<string, unknown>>(
    `SELECT dc.*, c.name AS customer_name, c.address AS customer_address, c.phone AS customer_phone, c.gstin AS customer_gstin,
            b.name AS branch_name, b.code AS branch_code, b.address AS branch_address, b.phone AS branch_phone, b.email AS branch_email, b.gstin AS branch_gstin,
            i.invoice_no, q.quote_no
     FROM delivery_challans dc
     JOIN customers c ON c.id=dc.customer_id
     JOIN branches b ON b.id=dc.branch_id
     LEFT JOIN invoices i ON i.id=dc.invoice_id
     LEFT JOIN quotations q ON q.id=dc.quotation_id
     WHERE dc.id=? AND dc.deleted_at IS NULL`, id,
  );
  if (!dc) return null;
  const items = all<{ child_items_json: string } & Record<string, unknown>>(
    'SELECT * FROM delivery_challan_items WHERE challan_id=? ORDER BY sort_order ASC, id ASC', id,
  ).map((it) => ({
    ...it,
    child_items: (() => { try { return JSON.parse(it.child_items_json || '[]'); } catch { return []; } })(),
  }));
  return { ...dc, items };
}

router.get('/delivery-challans', requirePermission('sales', 'view'), (req, res) => {
  const branchId = resolveBranchScope(req);
  const status = String(req.query.status || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();
  const params: unknown[] = [];
  let sql = `SELECT dc.*, c.name AS customer_name, c.phone AS customer_phone, b.code AS branch_code, i.invoice_no, q.quote_no,
    (SELECT COUNT(*) FROM delivery_challan_items dci WHERE dci.challan_id=dc.id) AS item_count
    FROM delivery_challans dc
    JOIN customers c ON c.id=dc.customer_id
    JOIN branches b ON b.id=dc.branch_id
    LEFT JOIN invoices i ON i.id=dc.invoice_id
    LEFT JOIN quotations q ON q.id=dc.quotation_id
    WHERE dc.deleted_at IS NULL`;
  if (branchId) { sql += ' AND dc.branch_id=?'; params.push(branchId); }
  if (status && status !== 'All') { sql += ' AND dc.status=?'; params.push(status); }
  if (q) { sql += ' AND (LOWER(dc.challan_no) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(dc.vehicle_no) LIKE ?)'; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  sql += ' ORDER BY dc.id DESC LIMIT 200';
  res.json({ challans: all(sql, ...params) });
});

router.get('/delivery-challans/:id', requirePermission('sales', 'view'), (req, res) => {
  const id = isValidId(req.params.id);
  const challan = id ? loadChallanFull(id) : null;
  if (!challan) { res.status(404).json({ error: 'Delivery challan not found.' }); return; }
  res.json({ challan });
});

router.post('/delivery-challans', requirePermission('sales', 'create'), (req, res) => {
  const parsed = challanSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid delivery challan details.' }); return; }
  const d = parsed.data;
  const branchId = resolveWriteBranch(req);
  const settings = getAllSettings();
  const fy = getFinancialYear(d.challan_date);
  const mm = d.challan_date.slice(5, 7);
  const id = transaction(() => {
    const chNo = nextSequence('challan_seq', `${settings.challan_prefix || 'HE-DC'}/${fy}/${mm}/`, 4);
    const dcId = run(
      `INSERT INTO delivery_challans (challan_no, branch_id, customer_id, invoice_id, quotation_id, challan_date, dispatch_date, vehicle_no, deliver_to_address, driver_name, transport_name, status, notes, created_by, created_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      chNo, branchId, d.customer_id, d.invoice_id ?? null, d.quotation_id ?? null, d.challan_date, d.dispatch_date, d.vehicle_no, d.deliver_to_address, d.driver_name, d.transport_name, d.status, d.notes, req.user!.id, req.user!.name,
    ).lastInsertRowid;
    d.items.forEach((it, idx) => {
      run(
        `INSERT INTO delivery_challan_items (challan_id, line_type, product_id, combo_id, title, hsn_code, qty, unit, child_items_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        dcId, it.line_type, it.product_id ?? null, it.combo_id ?? null, it.title, it.hsn_code, it.qty, it.unit, JSON.stringify(it.child_items), idx,
      );
    });
    logAudit({ user: req.user, branchId, module: 'sales', action: 'create_challan', entityId: dcId, entityRef: chNo, summary: `Created delivery challan ${chNo}` });
    return dcId;
  });
  res.status(201).json({ challan: loadChallanFull(id) });
});

function cancelDeliveryChallanSideEffects(
  dcId: number,
  user: { id: number; name: string },
): { restocked_items: number; cancelled_invoice_no: string | null; cancelled_quote_no: string | null; kept_advance_amount: number } {
  const dc = get<{
    id: number;
    challan_no: string;
    branch_id: number;
    customer_id: number;
    invoice_id: number | null;
    quotation_id: number | null;
    status: string;
  }>('SELECT id, challan_no, branch_id, customer_id, invoice_id, quotation_id, status FROM delivery_challans WHERE id=? AND deleted_at IS NULL', dcId);
  if (!dc) return { restocked_items: 0, cancelled_invoice_no: null, cancelled_quote_no: null, kept_advance_amount: 0 };

  let restockedItems = 0;
  let keptAdvanceAmount = 0;
  const cancelledInvNos: string[] = [];
  const cancelledQuoteNos: string[] = [];
  const invIdsToCancel = new Set<number>();
  const quoteIdsToCancel = new Set<number>();

  if (dc.invoice_id) invIdsToCancel.add(Number(dc.invoice_id));
  if (dc.quotation_id) {
    quoteIdsToCancel.add(Number(dc.quotation_id));
    const quoteInvs = all<{ id: number }>(
      'SELECT id FROM invoices WHERE quotation_id=? AND deleted_at IS NULL',
      dc.quotation_id,
    );
    for (const qi of quoteInvs) invIdsToCancel.add(Number(qi.id));
  }

  // Guard against double-restocking if already reversed
  const alreadyRestocked = get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM stock_movements WHERE ref_type='challan_cancel' AND ref_id=?`,
    dc.id,
  );
  if (!alreadyRestocked || Number(alreadyRestocked.cnt) === 0) {
    const items = all<{
      line_type: string;
      product_id: number | null;
      qty: number;
      child_items_json: string;
    }>('SELECT line_type, product_id, qty, child_items_json FROM delivery_challan_items WHERE challan_id=?', dc.id);

    if (items.length > 0) {
      deductLinesFromStock({
        branchId: dc.branch_id,
        lines: items.map((it) => ({
          line_type: it.line_type,
          product_id: it.product_id ?? null,
          qty: Number(it.qty) || 0,
          rate: 0,
          child_items_json: it.child_items_json || '[]',
        })),
        refType: 'challan_cancel',
        refId: dc.id,
        refNo: dc.challan_no,
        userId: user.id,
        reverse: true,
      });
      restockedItems = items.length;
    }
  }

  // Cancel all linked invoices (keep deleted_at NULL so Cancelled status shows visibly on Sales page, while ledger/reports exclude status='Cancelled')
  for (const invId of invIdsToCancel) {
    const inv = get<{
      id: number;
      invoice_no: string;
      quotation_id: number | null;
      paid_amount: number;
      status: string;
      deleted_at: string | null;
    }>('SELECT id, invoice_no, quotation_id, paid_amount, status, deleted_at FROM invoices WHERE id=?', invId);

    if (!inv || inv.deleted_at) continue;
    if (inv.quotation_id) quoteIdsToCancel.add(Number(inv.quotation_id));

    const linkedQuotes = all<{ id: number }>(
      'SELECT id FROM quotations WHERE converted_invoice_id=? AND deleted_at IS NULL',
      inv.id,
    );
    for (const lq of linkedQuotes) quoteIdsToCancel.add(Number(lq.id));

    if (inv.status !== 'Cancelled') {
      cancelledInvNos.push(inv.invoice_no);
      keptAdvanceAmount = round2(keptAdvanceAmount + (Number(inv.paid_amount) || 0));
      run(
        `UPDATE invoices SET status='Cancelled', balance_amount=0, updated_at=datetime('now') WHERE id=?`,
        inv.id,
      );
      run(`DELETE FROM accounting_entries WHERE ref_type='invoice' AND ref_id=?`, inv.id);

      // Keep any previously linked payments as refundable Customer Advance on the ledger
      const linkedPays = all<{ id: number; remarks: string }>(
        `SELECT id, remarks FROM payments WHERE invoice_id=? AND deleted_at IS NULL`,
        inv.id,
      );
      for (const p of linkedPays) {
        const note = p.remarks
          ? `${p.remarks} · Challan ${dc.challan_no} cancelled (kept as Advance)`
          : `Advance · Challan ${dc.challan_no} cancelled`;
        run(`UPDATE payments SET invoice_id=NULL, remarks=? WHERE id=?`, note, p.id);
      }
    }
  }

  // Cancel all linked quotations (keep deleted_at NULL so Cancelled status shows visibly on Quotations page)
  for (const qId of quoteIdsToCancel) {
    const qRow = get<{ id: number; quote_no: string; status: string; deleted_at: string | null }>(
      'SELECT id, quote_no, status, deleted_at FROM quotations WHERE id=?',
      qId,
    );
    if (!qRow || qRow.deleted_at || qRow.status === 'Cancelled') continue;
    cancelledQuoteNos.push(qRow.quote_no);
    run(`UPDATE quotations SET status='Cancelled', updated_at=datetime('now') WHERE id=?`, qRow.id);
  }

  const cancelledInvoiceNo = cancelledInvNos.length > 0 ? cancelledInvNos.join(', ') : null;
  const cancelledQuoteNo = cancelledQuoteNos.length > 0 ? cancelledQuoteNos.join(', ') : null;

  logAudit({
    user: user as Express.Request['user'],
    branchId: dc.branch_id,
    module: 'sales',
    action: 'cancel_challan',
    entityId: dc.id,
    entityRef: dc.challan_no,
    summary: `Cancelled challan ${dc.challan_no}${restockedItems ? ` · restocked ${restockedItems} line(s)` : ''}${cancelledInvoiceNo ? ` · cancelled invoice ${cancelledInvoiceNo}` : ''}${cancelledQuoteNo ? ` · cancelled quotation ${cancelledQuoteNo}` : ''}`,
  });

  return {
    restocked_items: restockedItems,
    cancelled_invoice_no: cancelledInvoiceNo,
    cancelled_quote_no: cancelledQuoteNo,
    kept_advance_amount: keptAdvanceAmount,
  };
}

router.put('/delivery-challans/:id', requirePermission('sales', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  const parsed = challanSchema.safeParse(req.body);
  if (!id || !parsed.success) { res.status(400).json({ error: 'Invalid delivery challan update.' }); return; }
  const d = parsed.data;
  const prev = get<{ status: string }>('SELECT status FROM delivery_challans WHERE id=? AND deleted_at IS NULL', id);
  if (!prev) { res.status(404).json({ error: 'Delivery challan not found.' }); return; }
  transaction(() => {
    run(
      `UPDATE delivery_challans SET customer_id=?, invoice_id=?, quotation_id=?, challan_date=?, dispatch_date=?, vehicle_no=?, deliver_to_address=?, driver_name=?, transport_name=?, status=?, notes=?, updated_at=datetime('now') WHERE id=? AND deleted_at IS NULL`,
      d.customer_id, d.invoice_id ?? null, d.quotation_id ?? null, d.challan_date, d.dispatch_date, d.vehicle_no, d.deliver_to_address, d.driver_name, d.transport_name, d.status, d.notes, id,
    );
    run('DELETE FROM delivery_challan_items WHERE challan_id=?', id);
    d.items.forEach((it, idx) => {
      run(
        `INSERT INTO delivery_challan_items (challan_id, line_type, product_id, combo_id, title, hsn_code, qty, unit, child_items_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, it.line_type, it.product_id ?? null, it.combo_id ?? null, it.title, it.hsn_code, it.qty, it.unit, JSON.stringify(it.child_items), idx,
      );
    });
    if (d.status === 'Cancelled' && prev.status !== 'Cancelled') {
      cancelDeliveryChallanSideEffects(id, req.user!);
    }
  });
  res.json({ challan: loadChallanFull(id) });
});

router.patch('/delivery-challans/:id/status', requirePermission('sales', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  const status = String(req.body?.status || '');
  if (!id || !['Draft', 'Dispatched', 'Delivered', 'Cancelled'].includes(status)) {
    res.status(400).json({ error: 'Invalid challan status.' }); return;
  }
  const prev = get<{ status: string }>('SELECT status FROM delivery_challans WHERE id=? AND deleted_at IS NULL', id);
  if (!prev) { res.status(404).json({ error: 'Delivery challan not found.' }); return; }

  let cancelSummary: { restocked_items: number; cancelled_invoice_no: string | null; cancelled_quote_no: string | null; kept_advance_amount: number } | null = null;
  transaction(() => {
    run(`UPDATE delivery_challans SET status=?, updated_at=datetime('now') WHERE id=?`, status, id);
    if (status === 'Cancelled' && prev.status !== 'Cancelled') {
      cancelSummary = cancelDeliveryChallanSideEffects(id, req.user!);
    }
  });
  res.json({ ok: true, cancel_summary: cancelSummary });
});

router.post('/delivery-challans/from-invoice/:invoiceId', requirePermission('sales', 'create'), (req, res) => {
  const invoiceId = isValidId(req.params.invoiceId);
  const inv = invoiceId ? loadInvoiceFull(invoiceId) : null;
  if (!inv) { res.status(404).json({ error: 'Invoice not found.' }); return; }
  const existing = get<{ id: number }>(
    'SELECT id FROM delivery_challans WHERE invoice_id=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
    invoiceId,
  );
  if (existing) {
    res.json({ challan: loadChallanFull(existing.id), already_existed: true });
    return;
  }
  const settings = getAllSettings();
  const today = new Date().toISOString().slice(0, 10);
  const id = transaction(() => {
    const chNo = nextSequence('challan_seq', `${settings.challan_prefix || 'HE-DC'}/${getFinancialYear(today)}/${today.slice(5, 7)}/`, 4);
    const dcId = run(
      `INSERT INTO delivery_challans (challan_no, branch_id, customer_id, invoice_id, challan_date, dispatch_date, vehicle_no, deliver_to_address, driver_name, transport_name, status, notes, created_by, created_by_name)
       VALUES (?, ?, ?, ?, ?, '', '', ?, '', '', 'Draft', ?, ?, ?)`,
      chNo, inv.branch_id, inv.customer_id, invoiceId, today, String(inv.customer_address || ''), `Created from Invoice ${inv.invoice_no}`, req.user!.id, req.user!.name,
    ).lastInsertRowid;
    const invItems = (inv.items || []) as Array<{ line_type: string; product_id: number | null; combo_id: number | null; title: string; hsn_code: string; qty: number; unit: string; child_items: Array<{ product_id?: number | null; item_name: string; hsn_code?: string; qty: number; unit?: string }> }>;
    invItems.forEach((it, idx) => {
      const cleanChildren = (it.child_items || []).map((c) => ({
        product_id: c.product_id ?? null,
        item_name: c.item_name,
        hsn_code: c.hsn_code || '85414300',
        qty: c.qty,
        unit: c.unit || 'Nos',
      }));
      run(
        `INSERT INTO delivery_challan_items (challan_id, line_type, product_id, combo_id, title, hsn_code, qty, unit, child_items_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        dcId, it.line_type, it.product_id, it.combo_id, it.title, it.hsn_code || '85414300', it.qty, it.unit, JSON.stringify(cleanChildren), idx,
      );
    });
    logAudit({ user: req.user, branchId: Number(inv.branch_id), module: 'sales', action: 'create_challan', entityId: dcId, entityRef: chNo, summary: `Generated delivery challan ${chNo} from ${inv.invoice_no}` });
    return dcId;
  });
  res.status(201).json({ challan: loadChallanFull(id) });
});

router.delete('/delivery-challans/:id', requirePermission('sales', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) { res.status(400).json({ error: 'Invalid ID' }); return; }
  run(`UPDATE delivery_challans SET deleted_at=datetime('now') WHERE id=?`, id);
  res.json({ ok: true });
});

// --- PURCHASES ---
router.get('/purchases', requirePermission('purchases', 'view'), (req, res) => {
  const branchId = resolveBranchScope(req);
  const docType = String(req.query.doc_type || '').trim();
  const params: unknown[] = [];
  let sql = `SELECT p.*, s.name AS supplier_name, b.code AS branch_code, b.name AS branch_name FROM purchases p JOIN suppliers s ON s.id=p.supplier_id JOIN branches b ON b.id=p.branch_id WHERE p.deleted_at IS NULL`;
  if (branchId) { sql += ' AND p.branch_id=?'; params.push(branchId); }
  if (docType && docType !== 'all') { sql += ' AND p.doc_type=?'; params.push(docType); }
  sql += ' ORDER BY p.id DESC LIMIT 200';
  const rows = all<Record<string, unknown>>(sql, ...params);
  const purchases = rows.map((row) => {
    const items = all<{ title: string; qty: number; unit: string; rate: number }>(
      'SELECT title, qty, unit, rate FROM purchase_items WHERE purchase_id=? ORDER BY id ASC',
      row.id,
    );
    const summary = items
      .slice(0, 3)
      .map((it) => `${it.qty} ${it.unit || 'Nos'} × ${it.title}`)
      .join(', ');
    const more = items.length > 3 ? ` +${items.length - 3} more` : '';
    return {
      ...row,
      item_count: items.length,
      items_summary: items.length > 0 ? `${summary}${more}` : '',
    };
  });
  res.json({ purchases });
});

router.get('/purchases/:id', requirePermission('purchases', 'view'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) { res.status(400).json({ error: 'Invalid ID' }); return; }
  const purchase = get<Record<string, unknown>>(
    `SELECT p.*, s.name AS supplier_name, s.phone AS supplier_phone, s.address AS supplier_address,
            s.email AS supplier_email, s.gstin AS supplier_gstin,
            b.code AS branch_code, b.name AS branch_name, u.name AS created_by_name
     FROM purchases p
     JOIN suppliers s ON s.id=p.supplier_id
     JOIN branches b ON b.id=p.branch_id
     LEFT JOIN users u ON u.id=p.created_by
     WHERE p.id=? AND p.deleted_at IS NULL`,
    id,
  );
  if (!purchase) { res.status(404).json({ error: 'Purchase not found.' }); return; }
  const items = all('SELECT * FROM purchase_items WHERE purchase_id=? ORDER BY id ASC', id);
  res.json({ purchase: { ...purchase, items } });
});

router.post('/purchases', requirePermission('purchases', 'create'), (req, res) => {
  const schema = z.object({
    branch_id: z.coerce.number().int().positive().optional(),
    supplier_id: z.coerce.number().int().positive(),
    doc_type: z.enum(['po', 'invoice']).default('invoice'),
    purchase_date: z.string(),
    supplier_invoice_no: z.string().optional().default(''),
    notes: z.string().optional().default(''),
    items: z.array(z.object({ product_id: z.coerce.number().int().positive().nullable().optional(), title: z.string(), hsn_code: z.string().optional().default(''), qty: z.coerce.number().positive(), unit: z.string().default('Nos'), rate: z.coerce.number().min(0), gst_rate: z.coerce.number().min(0).default(5) })).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid purchase details.' }); return; }
  const d = parsed.data;
  const branchId = resolveWriteBranch(req);
  const settings = getAllSettings();
  let taxable = 0; let tax = 0;
  for (const it of d.items) { const t = round2(it.qty * it.rate); taxable = round2(taxable + t); tax = round2(tax + (t * it.gst_rate) / 100); }
  const cgst = round2(tax / 2); const sgst = round2(tax - cgst); const grand = round2(taxable + tax);
  const id = transaction(() => {
    const refNo = nextSequence('purchase_seq', `${d.doc_type === 'po' ? (settings.po_prefix || 'HE-PO') : (settings.purchase_prefix || 'HE-PUR')}-`, 3);
    const pid = run(
      `INSERT INTO purchases (ref_no, doc_type, branch_id, supplier_id, purchase_date, supplier_invoice_no, status, taxable_amount, cgst_amount, sgst_amount, grand_total, paid_amount, balance_amount, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      refNo, d.doc_type, branchId, d.supplier_id, d.purchase_date, d.supplier_invoice_no, d.doc_type === 'po' ? 'Ordered' : 'Received', taxable, cgst, sgst, grand, grand, d.notes, req.user!.id,
    ).lastInsertRowid;
    for (const it of d.items) {
      const t = round2(it.qty * it.rate); const tx = round2((t * it.gst_rate) / 100);
      run(`INSERT INTO purchase_items (purchase_id, product_id, title, hsn_code, qty, unit, rate, gst_rate, taxable_amount, tax_amount, line_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, pid, it.product_id ?? null, it.title, it.hsn_code, it.qty, it.unit, it.rate, it.gst_rate, t, tx, round2(t + tx));
      if (d.doc_type === 'invoice' && it.product_id) adjustStock({ branchId, productId: it.product_id, deltaQty: it.qty, movementType: 'in', unitCost: it.rate, refType: 'purchase', refId: pid, refNo, userId: req.user!.id });
    }
    if (d.doc_type === 'invoice') {
      const sup = get<{ name: string }>('SELECT name FROM suppliers WHERE id=?', d.supplier_id)!;
      postAccountingEntry({ entryNo: nextSequence('voucher_seq', 'HE-VCH-', 4), branchId, entryDate: d.purchase_date, voucherType: 'Purchase', debitAccount: 'Purchase / Inventory', creditAccount: `Supplier - ${sup.name}`, partyType: 'supplier', partyId: d.supplier_id, amount: grand, narration: `Purchase ${refNo}`, refType: 'purchase', refId: pid, refNo, userId: req.user!.id });
    }
    return pid;
  });
  res.status(201).json({ purchase: get('SELECT * FROM purchases WHERE id=?', id) });
});

router.post('/purchases/:id/receive', requirePermission('purchases', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  const pur = id ? get<{ id: number; branch_id: number; supplier_id: number; ref_no: string; purchase_date: string; grand_total: number; doc_type: string }>('SELECT * FROM purchases WHERE id=? AND deleted_at IS NULL', id) : null;
  if (!pur || pur.doc_type !== 'po') { res.status(400).json({ error: 'Purchase order not found.' }); return; }
  const items = all<{ product_id: number | null; qty: number; rate: number }>('SELECT product_id, qty, rate FROM purchase_items WHERE purchase_id=?', id!);
  transaction(() => {
    run(`UPDATE purchases SET doc_type='invoice', status='Received' WHERE id=?`, id);
    for (const it of items) {
      if (it.product_id) adjustStock({ branchId: pur.branch_id, productId: it.product_id, deltaQty: it.qty, movementType: 'in', unitCost: it.rate, refType: 'purchase', refId: pur.id, refNo: pur.ref_no, userId: req.user!.id });
    }
    const sup = get<{ name: string }>('SELECT name FROM suppliers WHERE id=?', pur.supplier_id)!;
    postAccountingEntry({ entryNo: nextSequence('voucher_seq', 'HE-VCH-', 4), branchId: pur.branch_id, entryDate: new Date().toISOString().slice(0, 10), voucherType: 'Purchase', debitAccount: 'Purchase / Inventory', creditAccount: `Supplier - ${sup.name}`, partyType: 'supplier', partyId: pur.supplier_id, amount: pur.grand_total, narration: `Received PO ${pur.ref_no}`, refType: 'purchase', refId: pur.id, refNo: pur.ref_no, userId: req.user!.id });
  });
  res.json({ ok: true });
});

router.get('/purchase-returns', requirePermission('purchases', 'view'), (req, res) => {
  const branchId = resolveBranchScope(req);
  const rows = all(
    `SELECT pr.*, p.ref_no, s.name AS supplier_name FROM purchase_returns pr JOIN purchases p ON p.id=pr.purchase_id JOIN suppliers s ON s.id=pr.supplier_id
     WHERE 1=1${branchId ? ' AND pr.branch_id=?' : ''} ORDER BY pr.id DESC`,
    ...(branchId ? [branchId] : []),
  );
  res.json({ returns: rows });
});

router.post('/purchase-returns', requirePermission('purchases', 'create'), (req, res) => {
  const schema = z.object({ purchase_id: z.coerce.number().int().positive(), return_date: z.string(), total_amount: z.coerce.number().positive(), reason: z.string().trim().min(2) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid purchase return.' }); return; }
  const d = parsed.data;
  const pur = get<{ branch_id: number; supplier_id: number; ref_no: string }>('SELECT branch_id, supplier_id, ref_no FROM purchases WHERE id=?', d.purchase_id);
  if (!pur) { res.status(404).json({ error: 'Purchase not found.' }); return; }
  transaction(() => {
    const rno = nextSequence('voucher_seq', 'HE-PR-', 4);
    run(`INSERT INTO purchase_returns (return_no, purchase_id, branch_id, supplier_id, return_date, total_amount, reason, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, rno, d.purchase_id, pur.branch_id, pur.supplier_id, d.return_date, d.total_amount, d.reason, req.user!.id);
    const sup = get<{ name: string }>('SELECT name FROM suppliers WHERE id=?', pur.supplier_id)!;
    postAccountingEntry({ entryNo: rno, branchId: pur.branch_id, entryDate: d.return_date, voucherType: 'Debit Note', debitAccount: `Supplier - ${sup.name}`, creditAccount: 'Purchase Returns', partyType: 'supplier', partyId: pur.supplier_id, amount: d.total_amount, narration: `Purchase return on ${pur.ref_no}: ${d.reason}`, refNo: rno, userId: req.user!.id });
  });
  res.status(201).json({ ok: true });
});

router.delete('/purchases/:id', requirePermission('purchases', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) { res.status(400).json({ error: 'Invalid ID' }); return; }
  run(`UPDATE purchases SET deleted_at=datetime('now') WHERE id=?`, id);
  res.json({ ok: true });
});

// --- PAYMENTS (SPLIT PAYMENTS) ---
router.get('/payments', requirePermission('payments', 'view'), (req, res) => {
  const branchId = resolveBranchScope(req);
  const direction = String(req.query.direction || '').trim();
  const params: unknown[] = [];
  let sql = `SELECT p.*, b.code AS branch_code FROM payments p JOIN branches b ON b.id=p.branch_id WHERE p.deleted_at IS NULL`;
  if (branchId) { sql += ' AND p.branch_id=?'; params.push(branchId); }
  if (direction === 'in' || direction === 'out') { sql += ' AND p.direction=?'; params.push(direction); }
  sql += ' ORDER BY p.payment_date DESC, p.id DESC LIMIT 200';
  const rows = all<{ splits_json: string } & Record<string, unknown>>(sql, ...params).map((r) => ({
    ...r, splits: (() => { try { return JSON.parse(r.splits_json || '[]'); } catch { return []; } })(),
  }));
  res.json({ payments: rows });
});

router.post('/payments', requirePermission('payments', 'create'), (req, res) => {
  const schema = z.object({
    branch_id: z.coerce.number().int().positive().optional(),
    direction: z.enum(['in', 'out']),
    party_type: z.enum(['customer', 'supplier', 'other']),
    party_id: z.coerce.number().int().positive().nullable().optional(),
    party_name: z.string().trim().min(1).max(160),
    invoice_id: z.coerce.number().int().positive().nullable().optional(),
    purchase_id: z.coerce.number().int().positive().nullable().optional(),
    ref_no: z.string().optional().default(''),
    payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    remarks: z.string().optional().default(''),
    splits: z.array(z.object({
      mode: z.enum(['Cash', 'UPI', 'Bank Transfer', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Card']),
      amount: z.coerce.number().positive(),
      bank_account_id: z.coerce.number().int().positive().nullable().optional(),
      transaction_id: z.string().optional().default(''),
    })).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid payment details.' }); return; }
  const d = parsed.data;
  const branchId = resolveWriteBranch(req);
  const total = round2(d.splits.reduce((s, sp) => s + sp.amount, 0));
  const settings = getAllSettings();
  const allocated: Array<{ ref_no: string; amount: number }> = [];
  transaction(() => {
    const rNo = nextSequence('payment_seq', `${d.direction === 'in' ? (settings.receipt_prefix || 'HE-RCP') : (settings.payment_prefix || 'HE-PAY')}-`, 4);
    const pid = run(
      `INSERT INTO payments (receipt_no, branch_id, direction, party_type, party_id, party_name, invoice_id, purchase_id, ref_no, payment_date, total_amount, splits_json, remarks, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      rNo, branchId, d.direction, d.party_type, d.party_id ?? null, d.party_name, d.invoice_id ?? null, d.purchase_id ?? null, d.ref_no, d.payment_date, total, JSON.stringify(d.splits), d.remarks, req.user!.id,
    ).lastInsertRowid;
    for (const sp of d.splits) {
      let moneyAcc = 'Cash in Hand';
      if (sp.mode !== 'Cash' && sp.bank_account_id) {
        const b = get<{ bank_name: string }>('SELECT bank_name FROM bank_accounts WHERE id=?', sp.bank_account_id);
        if (b) moneyAcc = bankAccountLabel(sp.bank_account_id, b.bank_name);
      }
      const partyAcc = d.party_type === 'customer' ? `Customer - ${d.party_name}` : d.party_type === 'supplier' ? `Supplier - ${d.party_name}` : 'Other Party';
      postAccountingEntry({
        entryNo: nextSequence('voucher_seq', 'HE-VCH-', 4), branchId, entryDate: d.payment_date,
        voucherType: d.direction === 'in' ? 'Receipt' : 'Payment',
        debitAccount: d.direction === 'in' ? moneyAcc : partyAcc,
        creditAccount: d.direction === 'in' ? partyAcc : moneyAcc,
        partyType: d.party_type, partyId: d.party_id ?? null, bankAccountId: sp.bank_account_id ?? null,
        paymentMode: sp.mode, amount: sp.amount, narration: `${rNo}: ${d.party_name} (${sp.mode})`, refType: 'payment', refId: pid, refNo: d.ref_no || rNo, userId: req.user!.id,
      });
    }

    if (d.invoice_id) {
      const inv = get<{ invoice_no: string; grand_total: number; paid_amount: number }>('SELECT invoice_no, grand_total, paid_amount FROM invoices WHERE id=?', d.invoice_id);
      if (inv) {
        const np = round2(inv.paid_amount + total);
        const nb = round2(Math.max(0, inv.grand_total - np));
        run('UPDATE invoices SET paid_amount=?, balance_amount=?, status=? WHERE id=?', np, nb, nb <= 0.01 ? 'Paid' : 'Partial', d.invoice_id);
        allocated.push({ ref_no: inv.invoice_no, amount: round2(total) });
      }
    } else if (d.direction === 'in' && d.party_type === 'customer' && d.party_id) {
      // On-account customer payment: automatically adjust oldest unpaid/partial invoices first (FIFO)
      const openInvoices = all<{ id: number; invoice_no: string; grand_total: number; paid_amount: number; balance_amount: number }>(
        `SELECT id, invoice_no, grand_total, paid_amount, balance_amount
         FROM invoices
         WHERE customer_id = ? AND deleted_at IS NULL AND status != 'Cancelled' AND balance_amount > 0.01
         ORDER BY invoice_date ASC, id ASC`,
        d.party_id,
      );
      let remaining = total;
      for (const inv of openInvoices) {
        if (remaining <= 0.005) break;
        const alloc = round2(Math.min(remaining, Number(inv.balance_amount) || 0));
        if (alloc <= 0) continue;
        const np = round2((Number(inv.paid_amount) || 0) + alloc);
        const nb = round2(Math.max(0, (Number(inv.grand_total) || 0) - np));
        run('UPDATE invoices SET paid_amount=?, balance_amount=?, status=? WHERE id=?', np, nb, nb <= 0.01 ? 'Paid' : 'Partial', inv.id);
        allocated.push({ ref_no: inv.invoice_no, amount: alloc });
        remaining = round2(remaining - alloc);
      }
      if (allocated.length > 0) {
        const adjSummary = allocated.map((a) => `${a.ref_no} (Rs. ${a.amount.toFixed(2)})`).join(', ');
        const updatedRemarks = d.remarks ? `${d.remarks} · Auto-adjusted: ${adjSummary}` : `Auto-adjusted: ${adjSummary}`;
        run('UPDATE payments SET remarks=? WHERE id=?', updatedRemarks, pid);
      }
    }

    if (d.purchase_id) {
      const pur = get<{ ref_no: string; grand_total: number; paid_amount: number }>('SELECT ref_no, grand_total, paid_amount FROM purchases WHERE id=?', d.purchase_id);
      if (pur) {
        const np = round2(pur.paid_amount + total);
        const nb = round2(Math.max(0, pur.grand_total - np));
        run('UPDATE purchases SET paid_amount=?, balance_amount=?, status=? WHERE id=?', np, nb, nb <= 0.01 ? 'Paid' : 'Partial', d.purchase_id);
        allocated.push({ ref_no: pur.ref_no, amount: round2(total) });
      }
    } else if (d.direction === 'out' && d.party_type === 'supplier' && d.party_id) {
      // On-account supplier payment: automatically adjust oldest unpaid/partial purchase bills first (FIFO)
      const openBills = all<{ id: number; ref_no: string; grand_total: number; paid_amount: number; balance_amount: number }>(
        `SELECT id, ref_no, grand_total, paid_amount, balance_amount
         FROM purchases
         WHERE supplier_id = ? AND doc_type = 'invoice' AND deleted_at IS NULL AND balance_amount > 0.01
         ORDER BY purchase_date ASC, id ASC`,
        d.party_id,
      );
      let remaining = total;
      for (const pur of openBills) {
        if (remaining <= 0.005) break;
        const alloc = round2(Math.min(remaining, Number(pur.balance_amount) || 0));
        if (alloc <= 0) continue;
        const np = round2((Number(pur.paid_amount) || 0) + alloc);
        const nb = round2(Math.max(0, (Number(pur.grand_total) || 0) - np));
        run('UPDATE purchases SET paid_amount=?, balance_amount=?, status=? WHERE id=?', np, nb, nb <= 0.01 ? 'Paid' : 'Partial', pur.id);
        allocated.push({ ref_no: pur.ref_no, amount: alloc });
        remaining = round2(remaining - alloc);
      }
      if (allocated.length > 0) {
        const adjSummary = allocated.map((a) => `${a.ref_no} (Rs. ${a.amount.toFixed(2)})`).join(', ');
        const updatedRemarks = d.remarks ? `${d.remarks} · Auto-adjusted: ${adjSummary}` : `Auto-adjusted: ${adjSummary}`;
        run('UPDATE payments SET remarks=? WHERE id=?', updatedRemarks, pid);
      }
    }
  });
  res.status(201).json({ ok: true, allocated });
});

export default router;
