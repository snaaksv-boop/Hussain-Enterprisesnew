import { Router } from 'express';
import { z } from 'zod';
import { all, get, getAllSettings, getFinancialYear, nextSequence, run, transaction } from '../db.ts';
import { calculateDocument, deductLinesFromStock, postAccountingEntry, bankAccountLabel } from '../calc.ts';
import { hasPermission, isValidId, logAudit, requireAuth, requirePermission, resolveBranchScope, resolveWriteBranch } from '../security.ts';

const router = Router();
router.use(requireAuth);

const childItemSchema = z.object({
  product_id: z.coerce.number().int().positive().nullable().optional(),
  item_name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(300).optional().default(''),
  brand: z.string().trim().max(80).optional().default(''),
  model: z.string().trim().max(80).optional().default(''),
  hsn_code: z.string().trim().max(30).optional().default(''),
  qty: z.coerce.number().min(0).default(1),
  unit: z.string().trim().max(30).default('Nos'),
  rate: z.coerce.number().min(0).default(0),
  discount_pct: z.coerce.number().min(0).max(100).default(0),
  gst_rate: z.coerce.number().min(0).max(100).default(5),
  is_optional: z.union([z.boolean(), z.number()]).optional().default(false),
});

const comboSchema = z.object({
  code: z.string().trim().min(2).max(50).optional(),
  name: z.string().trim().min(2).max(200),
  category: z.enum(['On-grid', 'Off-grid', 'Hybrid', 'Custom']).default('On-grid'),
  capacity_kw: z.coerce.number().min(0).default(3),
  description: z.string().trim().max(500).optional().default(''),
  selling_price: z.coerce.number().min(0).default(0),
  gst_rate: z.coerce.number().min(0).max(100).default(5),
  items: z.array(childItemSchema).min(1),
  change_note: z.string().trim().max(250).optional().default(''),
});

function loadComboFull(id: number) {
  const combo = get<Record<string, unknown>>('SELECT * FROM combos WHERE id=? AND deleted_at IS NULL', id);
  if (!combo) return null;
  const items = all('SELECT * FROM combo_items WHERE combo_id=? ORDER BY sort_order ASC, id ASC', id);
  const versions = all('SELECT * FROM combo_versions WHERE combo_id=? ORDER BY version DESC LIMIT 25', id);
  return { ...combo, items, versions };
}

router.get('/combos', (_req, res) => {
  const rows = all<{ id: number } & Record<string, unknown>>('SELECT * FROM combos WHERE deleted_at IS NULL ORDER BY id ASC');
  const combos = rows.map((c) => ({
    ...c,
    items: all('SELECT * FROM combo_items WHERE combo_id=? ORDER BY sort_order ASC, id ASC', c.id),
  }));
  res.json({ combos });
});

router.get('/combos/:id', (req, res) => {
  const id = isValidId(req.params.id);
  const combo = id ? loadComboFull(id) : null;
  if (!combo) { res.status(404).json({ error: 'Combo not found.' }); return; }
  res.json({ combo });
});

router.post('/combos', requirePermission('combos', 'create'), (req, res) => {
  const parsed = comboSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid combo details.' }); return; }
  const d = parsed.data;
  const code = d.code ? d.code.toUpperCase() : `CMB-${Date.now().toString().slice(-5)}`;
  const id = transaction(() => {
    const cid = run(
      `INSERT INTO combos (code, name, category, capacity_kw, description, selling_price, gst_rate, version, default_items_json, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      code, d.name, d.category, d.capacity_kw, d.description, d.selling_price, d.gst_rate, JSON.stringify(d.items), req.user!.id,
    ).lastInsertRowid;
    d.items.forEach((it, idx) => {
      run(
        `INSERT INTO combo_items (combo_id, product_id, item_name, description, brand, model, qty, unit, rate, discount_pct, gst_rate, is_optional, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        cid, it.product_id ?? null, it.item_name, it.description, it.brand, it.model, it.qty, it.unit, it.rate, it.discount_pct, it.gst_rate, it.is_optional ? 1 : 0, idx,
      );
    });
    run(
      `INSERT INTO combo_versions (combo_id, version, name, description, selling_price, gst_rate, items_json, changed_by_name, change_note)
       VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)`,
      cid, d.name, d.description, d.selling_price, d.gst_rate, JSON.stringify(d.items), req.user!.name, d.change_note || 'Created master combo',
    );
    return cid;
  });
  res.status(201).json({ combo: loadComboFull(id) });
});

router.put('/combos/:id', requirePermission('combos', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  const parsed = comboSchema.safeParse(req.body);
  if (!id || !parsed.success) { res.status(400).json({ error: 'Invalid combo update.' }); return; }
  const cur = get<{ version: number }>('SELECT version FROM combos WHERE id=? AND deleted_at IS NULL', id);
  if (!cur) { res.status(404).json({ error: 'Combo not found.' }); return; }
  const d = parsed.data;
  const nextVer = (cur.version || 1) + 1;
  transaction(() => {
    run(
      `UPDATE combos SET name=?, category=?, capacity_kw=?, description=?, selling_price=?, gst_rate=?, version=?, updated_at=datetime('now') WHERE id=?`,
      d.name, d.category, d.capacity_kw, d.description, d.selling_price, d.gst_rate, nextVer, id,
    );
    run('DELETE FROM combo_items WHERE combo_id=?', id);
    d.items.forEach((it, idx) => {
      run(
        `INSERT INTO combo_items (combo_id, product_id, item_name, description, brand, model, qty, unit, rate, discount_pct, gst_rate, is_optional, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, it.product_id ?? null, it.item_name, it.description, it.brand, it.model, it.qty, it.unit, it.rate, it.discount_pct, it.gst_rate, it.is_optional ? 1 : 0, idx,
      );
    });
    run(
      `INSERT INTO combo_versions (combo_id, version, name, description, selling_price, gst_rate, items_json, changed_by_name, change_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, nextVer, d.name, d.description, d.selling_price, d.gst_rate, JSON.stringify(d.items), req.user!.name, d.change_note || 'Updated master combo',
    );
    logAudit({ user: req.user, module: 'combos', action: 'edit', entityId: id, entityRef: d.name, summary: `Updated combo ${d.name} to v${nextVer}` });
  });
  res.json({ combo: loadComboFull(id) });
});

router.post('/combos/:id/duplicate', requirePermission('combos', 'create'), (req, res) => {
  const id = isValidId(req.params.id);
  const src = id ? get<{ name: string; category: string; capacity_kw: number; description: string; selling_price: number; gst_rate: number; default_items_json: string }>('SELECT * FROM combos WHERE id=? AND deleted_at IS NULL', id) : null;
  if (!src) { res.status(404).json({ error: 'Combo not found.' }); return; }
  const items = all<Record<string, unknown>>('SELECT * FROM combo_items WHERE combo_id=? ORDER BY sort_order ASC', id!);
  const newId = transaction(() => {
    const cid = run(
      `INSERT INTO combos (code, name, category, capacity_kw, description, selling_price, gst_rate, version, default_items_json, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      `CMB-DUP-${Date.now().toString().slice(-5)}`, `${src.name} (Copy)`, src.category, src.capacity_kw, src.description, src.selling_price, src.gst_rate, src.default_items_json, req.user!.id,
    ).lastInsertRowid;
    items.forEach((it, idx) => {
      run(
        `INSERT INTO combo_items (combo_id, product_id, item_name, description, brand, model, qty, unit, rate, discount_pct, gst_rate, is_optional, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        cid, it.product_id ?? null, it.item_name, it.description || '', it.brand || '', it.model || '', it.qty, it.unit, it.rate, it.discount_pct || 0, it.gst_rate || 5, it.is_optional ? 1 : 0, idx,
      );
    });
    return cid;
  });
  res.status(201).json({ combo: loadComboFull(newId) });
});

router.post('/combos/:id/restore-default', requirePermission('combos', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  const src = id ? get<{ default_items_json: string; version: number; name: string; description: string; selling_price: number; gst_rate: number }>('SELECT * FROM combos WHERE id=? AND deleted_at IS NULL', id) : null;
  if (!src) { res.status(404).json({ error: 'Combo not found.' }); return; }
  const items = JSON.parse(src.default_items_json || '[]') as Array<Record<string, unknown>>;
  transaction(() => {
    run('DELETE FROM combo_items WHERE combo_id=?', id);
    items.forEach((it, idx) => {
      run(
        `INSERT INTO combo_items (combo_id, product_id, item_name, qty, unit, rate, discount_pct, gst_rate, is_optional, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, it.product_id ?? null, it.item_name, it.qty || 1, it.unit || 'Nos', it.rate || 0, it.discount_pct || 0, it.gst_rate || 5, it.is_optional ? 1 : 0, idx,
      );
    });
    const nextVer = (src.version || 1) + 1;
    run(`UPDATE combos SET version=?, updated_at=datetime('now') WHERE id=?`, nextVer, id);
    run(
      `INSERT INTO combo_versions (combo_id, version, name, description, selling_price, gst_rate, items_json, changed_by_name, change_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Restored default items')`,
      id, nextVer, src.name, src.description, src.selling_price, src.gst_rate, src.default_items_json, req.user!.name,
    );
  });
  res.json({ combo: loadComboFull(id!) });
});

router.delete('/combos/:id', requirePermission('combos', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) { res.status(400).json({ error: 'Invalid ID' }); return; }
  run(`UPDATE combos SET deleted_at=datetime('now') WHERE id=?`, id);
  res.json({ ok: true });
});

// --- QUOTATIONS ---
const docLineSchema = z.object({
  line_type: z.enum(['normal', 'bundle', 'combo']).default('normal'),
  product_id: z.coerce.number().int().positive().nullable().optional(),
  combo_id: z.coerce.number().int().positive().nullable().optional(),
  combo_version_snapshot: z.coerce.number().int().positive().nullable().optional(),
  is_combo_customized: z.union([z.boolean(), z.number()]).optional().default(false),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(500).optional().default(''),
  brand: z.string().trim().max(80).optional().default(''),
  model: z.string().trim().max(80).optional().default(''),
  hsn_code: z.string().trim().max(30).optional().default(''),
  qty: z.coerce.number().positive(),
  unit: z.string().trim().max(30).default('Nos'),
  rate: z.coerce.number().min(0),
  discount_pct: z.coerce.number().min(0).max(100).default(0),
  gst_rate: z.coerce.number().min(0).max(100).default(5),
  child_items: z.array(childItemSchema).optional().default([]),
});

const quotationSchema = z.object({
  branch_id: z.coerce.number().int().positive().optional(),
  customer_id: z.coerce.number().int().positive(),
  quote_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  valid_until: z.string().optional().default(''),
  expected_delivery: z.string().optional().default(''),
  pricing_mode: z.enum(['inclusive', 'exclusive']).default('inclusive'),
  tax_type: z.enum(['cgst_sgst', 'igst']).default('cgst_sgst'),
  overall_discount_type: z.enum(['flat', 'percent']).default('flat'),
  overall_discount_value: z.coerce.number().min(0).default(0),
  transport_charge: z.coerce.number().min(0).default(0),
  installation_charge: z.coerce.number().min(0).default(0),
  other_charge: z.coerce.number().min(0).default(0),
  manual_adjustment: z.coerce.number().default(0),
  advance_amount: z.coerce.number().min(0).default(0),
  terms_text: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  footer_note: z.string().optional().default('All above items Including GST'),
  status: z.enum(['Draft', 'Sent', 'Approved', 'Converted', 'Expired', 'Rejected']).optional(),
  items: z.array(docLineSchema).min(1),
});

function loadQuotationFull(id: number) {
  const q = get<Record<string, unknown>>(
    `SELECT q.*, c.name AS customer_name, c.company_name AS customer_company, c.address AS customer_address,
            c.city AS customer_city, c.state AS customer_state, c.phone AS customer_phone, c.email AS customer_email, c.gstin AS customer_gstin,
            b.name AS branch_name, b.code AS branch_code, b.address AS branch_address, b.phone AS branch_phone, b.email AS branch_email, b.gstin AS branch_gstin
     FROM quotations q JOIN customers c ON c.id=q.customer_id JOIN branches b ON b.id=q.branch_id
     WHERE q.id=? AND q.deleted_at IS NULL`, id,
  );
  if (!q) return null;
  const items = all<{ child_items_json: string } & Record<string, unknown>>('SELECT * FROM quotation_items WHERE quotation_id=? ORDER BY sort_order ASC, id ASC', id)
    .map((it) => ({ ...it, child_items: (() => { try { return JSON.parse(it.child_items_json || '[]'); } catch { return []; } })() }));
  return { ...q, items };
}

router.get('/quotations', requirePermission('quotations', 'view'), (req, res) => {
  const branchId = resolveBranchScope(req);
  const status = String(req.query.status || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();
  const params: unknown[] = [];
  let sql = `SELECT q.*, c.name AS customer_name, c.phone AS customer_phone, b.code AS branch_code,
    (SELECT COUNT(*) FROM quotation_items qi WHERE qi.quotation_id=q.id) AS item_count
    FROM quotations q JOIN customers c ON c.id=q.customer_id JOIN branches b ON b.id=q.branch_id WHERE q.deleted_at IS NULL`;
  if (branchId) { sql += ' AND q.branch_id=?'; params.push(branchId); }
  if (status && status !== 'All') { sql += ' AND q.status=?'; params.push(status); }
  if (q) { sql += ' AND (LOWER(q.quote_no) LIKE ? OR LOWER(c.name) LIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
  sql += ' ORDER BY q.id DESC LIMIT 200';
  res.json({ quotations: all(sql, ...params) });
});

router.get('/quotations/:id', requirePermission('quotations', 'view'), (req, res) => {
  const id = isValidId(req.params.id);
  const quote = id ? loadQuotationFull(id) : null;
  if (!quote) { res.status(404).json({ error: 'Quotation not found.' }); return; }
  res.json({ quotation: quote });
});

router.post('/quotations', requirePermission('quotations', 'create'), (req, res) => {
  const parsed = quotationSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid quotation data.' }); return; }
  const d = parsed.data;
  const branchId = resolveWriteBranch(req);
  const settings = getAllSettings();
  const fy = getFinancialYear(d.quote_date);
  const mm = d.quote_date.slice(5, 7);
  const calc = calculateDocument(d);
  const id = transaction(() => {
    const qNo = nextSequence('quote_seq', `${settings.quote_prefix || 'HE-Q'}/${fy}/${mm}/`, 4);
    const qid = run(
      `INSERT INTO quotations (quote_no, branch_id, customer_id, quote_date, valid_until, expected_delivery, pricing_mode, tax_type, status,
        item_subtotal, bundle_subtotal, combo_subtotal, line_discount_total, overall_discount_type, overall_discount_value, overall_discount_amount,
        taxable_amount, cgst_amount, sgst_amount, igst_amount, transport_charge, installation_charge, other_charge, manual_adjustment,
        grand_total, advance_amount, balance_payable, terms_text, notes, footer_note, created_by, created_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      qNo, branchId, d.customer_id, d.quote_date, d.valid_until, d.expected_delivery, d.pricing_mode, d.tax_type, d.status || 'Draft',
      calc.item_subtotal, calc.bundle_subtotal, calc.combo_subtotal, calc.line_discount_total, d.overall_discount_type, d.overall_discount_value, calc.overall_discount_amount,
      calc.taxable_amount, calc.cgst_amount, calc.sgst_amount, calc.igst_amount, d.transport_charge, d.installation_charge, d.other_charge, d.manual_adjustment,
      calc.grand_total, d.advance_amount, calc.balance_payable, d.terms_text || settings.default_terms || '', d.notes, d.footer_note, req.user!.id, req.user!.name,
    ).lastInsertRowid;
    calc.lines.forEach((l, idx) => {
      run(
        `INSERT INTO quotation_items (quotation_id, line_type, product_id, combo_id, combo_version_snapshot, is_combo_customized, title, description, brand, model, hsn_code, qty, unit, rate, discount_pct, discount_amount, gst_rate, taxable_amount, tax_amount, line_total, child_items_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        qid, l.line_type, l.product_id, l.combo_id, l.combo_version_snapshot, l.is_combo_customized, l.title, l.description, l.brand, l.model, l.hsn_code,
        l.qty, l.unit, l.rate, l.discount_pct, l.discount_amount, l.gst_rate, l.taxable_amount, l.tax_amount, l.line_total, JSON.stringify(l.child_items), idx,
      );
    });
    logAudit({ user: req.user, branchId, module: 'quotations', action: 'create', entityId: qid, entityRef: qNo, summary: `Created quotation ${qNo}` });
    return qid;
  });
  res.status(201).json({ quotation: loadQuotationFull(id) });
});

router.put('/quotations/:id', requirePermission('quotations', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  const parsed = quotationSchema.safeParse(req.body);
  if (!id || !parsed.success) { res.status(400).json({ error: 'Invalid quotation update.' }); return; }
  const d = parsed.data;
  const calc = calculateDocument(d);
  transaction(() => {
    run(
      `UPDATE quotations SET customer_id=?, quote_date=?, valid_until=?, expected_delivery=?, pricing_mode=?, tax_type=?,
        item_subtotal=?, bundle_subtotal=?, combo_subtotal=?, line_discount_total=?, overall_discount_type=?, overall_discount_value=?, overall_discount_amount=?,
        taxable_amount=?, cgst_amount=?, sgst_amount=?, igst_amount=?, transport_charge=?, installation_charge=?, other_charge=?, manual_adjustment=?,
        grand_total=?, advance_amount=?, balance_payable=?, terms_text=?, notes=?, footer_note=?, status=COALESCE(?, status), updated_at=datetime('now') WHERE id=? AND deleted_at IS NULL`,
      d.customer_id, d.quote_date, d.valid_until, d.expected_delivery, d.pricing_mode, d.tax_type,
      calc.item_subtotal, calc.bundle_subtotal, calc.combo_subtotal, calc.line_discount_total, d.overall_discount_type, d.overall_discount_value, calc.overall_discount_amount,
      calc.taxable_amount, calc.cgst_amount, calc.sgst_amount, calc.igst_amount, d.transport_charge, d.installation_charge, d.other_charge, d.manual_adjustment,
      calc.grand_total, d.advance_amount, calc.balance_payable, d.terms_text, d.notes, d.footer_note, d.status ?? null, id,
    );
    run('DELETE FROM quotation_items WHERE quotation_id=?', id);
    calc.lines.forEach((l, idx) => {
      run(
        `INSERT INTO quotation_items (quotation_id, line_type, product_id, combo_id, combo_version_snapshot, is_combo_customized, title, description, brand, model, hsn_code, qty, unit, rate, discount_pct, discount_amount, gst_rate, taxable_amount, tax_amount, line_total, child_items_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, l.line_type, l.product_id, l.combo_id, l.combo_version_snapshot, l.is_combo_customized, l.title, l.description, l.brand, l.model, l.hsn_code,
        l.qty, l.unit, l.rate, l.discount_pct, l.discount_amount, l.gst_rate, l.taxable_amount, l.tax_amount, l.line_total, JSON.stringify(l.child_items), idx,
      );
    });
  });
  res.json({ quotation: loadQuotationFull(id) });
});

router.patch('/quotations/:id/status', requirePermission('quotations', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  const status = String(req.body?.status || '');
  if (!id || !['Draft', 'Sent', 'Approved', 'Expired', 'Rejected'].includes(status)) { res.status(400).json({ error: 'Invalid status.' }); return; }
  run(`UPDATE quotations SET status=?, updated_at=datetime('now') WHERE id=?`, status, id);
  res.json({ ok: true });
});

router.post('/quotations/:id/duplicate', requirePermission('quotations', 'create'), (req, res) => {
  const id = isValidId(req.params.id);
  const src = id ? get<Record<string, unknown>>('SELECT * FROM quotations WHERE id=? AND deleted_at IS NULL', id) : null;
  if (!src) { res.status(404).json({ error: 'Quotation not found.' }); return; }
  const items = all<Record<string, unknown>>('SELECT * FROM quotation_items WHERE quotation_id=? ORDER BY sort_order ASC', id!);
  const settings = getAllSettings();
  const today = new Date().toISOString().slice(0, 10);
  const newId = transaction(() => {
    const qNo = nextSequence('quote_seq', `${settings.quote_prefix || 'HE-Q'}/${getFinancialYear(today)}/${today.slice(5, 7)}/`, 4);
    const qid = run(
      `INSERT INTO quotations (quote_no, branch_id, customer_id, quote_date, valid_until, expected_delivery, pricing_mode, tax_type, status,
        item_subtotal, bundle_subtotal, combo_subtotal, line_discount_total, overall_discount_type, overall_discount_value, overall_discount_amount,
        taxable_amount, cgst_amount, sgst_amount, igst_amount, transport_charge, installation_charge, other_charge, manual_adjustment,
        grand_total, advance_amount, balance_payable, terms_text, notes, footer_note, created_by, created_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      qNo, src.branch_id, src.customer_id, today, src.valid_until || '', src.expected_delivery || '', src.pricing_mode, src.tax_type,
      src.item_subtotal, src.bundle_subtotal, src.combo_subtotal, src.line_discount_total, src.overall_discount_type, src.overall_discount_value, src.overall_discount_amount,
      src.taxable_amount, src.cgst_amount, src.sgst_amount, src.igst_amount, src.transport_charge, src.installation_charge, src.other_charge, src.manual_adjustment,
      src.grand_total, src.advance_amount, src.balance_payable, src.terms_text, src.notes, src.footer_note, req.user!.id, req.user!.name,
    ).lastInsertRowid;
    items.forEach((it, idx) => {
      run(
        `INSERT INTO quotation_items (quotation_id, line_type, product_id, combo_id, combo_version_snapshot, is_combo_customized, title, description, brand, model, hsn_code, qty, unit, rate, discount_pct, discount_amount, gst_rate, taxable_amount, tax_amount, line_total, child_items_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        qid, it.line_type, it.product_id ?? null, it.combo_id ?? null, it.combo_version_snapshot ?? null, it.is_combo_customized || 0, it.title, it.description || '', it.brand || '', it.model || '', it.hsn_code || '',
        it.qty, it.unit, it.rate, it.discount_pct || 0, it.discount_amount || 0, it.gst_rate || 5, it.taxable_amount || 0, it.tax_amount || 0, it.line_total || 0, it.child_items_json || '[]', idx,
      );
    });
    return qid;
  });
  res.status(201).json({ quotation: loadQuotationFull(newId) });
});

router.post('/quotations/:id/convert', requirePermission('sales', 'create'), (req, res) => {
  const id = isValidId(req.params.id);
  const q = id ? get<Record<string, unknown>>('SELECT * FROM quotations WHERE id=? AND deleted_at IS NULL', id) : null;
  if (!q) { res.status(404).json({ error: 'Quotation not found.' }); return; }
  if (q.status === 'Cancelled') { res.status(409).json({ error: 'Cancelled quotation cannot be converted to invoice.' }); return; }
  if (q.converted_invoice_id) { res.status(409).json({ error: 'Quotation already converted to invoice.' }); return; }
  const items = all<{ line_type: string; product_id: number | null; combo_id: number | null; title: string; description: string; brand: string; model: string; hsn_code: string; qty: number; unit: string; rate: number; discount_pct: number; discount_amount: number; gst_rate: number; taxable_amount: number; tax_amount: number; line_total: number; child_items_json: string }>('SELECT * FROM quotation_items WHERE quotation_id=? ORDER BY sort_order ASC', id!);
  const settings = getAllSettings();
  const invDate = String(req.body?.invoice_date || new Date().toISOString().slice(0, 10));
  const saleType = String(req.body?.sale_type || 'gst');
  const paidAmount = Math.max(0, Number(req.body?.paid_amount) || 0);
  const bankId = req.body?.bank_account_id ? Number(req.body.bank_account_id) : null;
  const invId = transaction(() => {
    const invNo = nextSequence('invoice_seq', `${settings.invoice_prefix || 'HE-INV'}/${getFinancialYear(invDate)}/`, 3);
    const grand = Number(q.grand_total) || 0;
    const bal = Math.max(0, grand - paidAmount);
    const status = bal <= 0.01 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid';
    const newInvId = run(
      `INSERT INTO invoices (invoice_no, branch_id, quotation_id, customer_id, invoice_date, due_date, sale_type, pricing_mode, tax_type, status,
        item_subtotal, bundle_subtotal, combo_subtotal, line_discount_total, overall_discount_type, overall_discount_value, overall_discount_amount,
        taxable_amount, cgst_amount, sgst_amount, igst_amount, transport_charge, installation_charge, other_charge, manual_adjustment,
        grand_total, paid_amount, balance_amount, notes, terms_text, created_by, created_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      invNo, q.branch_id, id, q.customer_id, invDate, invDate, saleType, q.pricing_mode, q.tax_type, status,
      q.item_subtotal, q.bundle_subtotal, q.combo_subtotal, q.line_discount_total, q.overall_discount_type, q.overall_discount_value, q.overall_discount_amount,
      q.taxable_amount, q.cgst_amount, q.sgst_amount, q.igst_amount, q.transport_charge, q.installation_charge, q.other_charge, q.manual_adjustment,
      grand, paidAmount, bal, q.notes || '', q.terms_text || '', req.user!.id, req.user!.name,
    ).lastInsertRowid;
    items.forEach((it, idx) => {
      run(
        `INSERT INTO invoice_items (invoice_id, line_type, product_id, combo_id, title, description, brand, model, hsn_code, qty, unit, rate, discount_pct, discount_amount, gst_rate, taxable_amount, tax_amount, line_total, child_items_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newInvId, it.line_type, it.product_id, it.combo_id, it.title, it.description, it.brand, it.model, it.hsn_code, it.qty, it.unit, it.rate, it.discount_pct, it.discount_amount, it.gst_rate, it.taxable_amount, it.tax_amount, it.line_total, it.child_items_json, idx,
      );
    });
    deductLinesFromStock({ branchId: Number(q.branch_id), lines: items, refType: 'invoice', refId: newInvId, refNo: invNo, userId: req.user!.id });
    const cust = get<{ name: string }>('SELECT name FROM customers WHERE id=?', q.customer_id)!;
    postAccountingEntry({ entryNo: nextSequence('voucher_seq', 'HE-VCH-', 4), branchId: Number(q.branch_id), entryDate: invDate, voucherType: 'Sale', debitAccount: `Customer - ${cust.name}`, creditAccount: 'Sales Revenue', partyType: 'customer', partyId: Number(q.customer_id), amount: grand, narration: `Invoice ${invNo} from ${q.quote_no}`, refType: 'invoice', refId: newInvId, refNo: invNo, userId: req.user!.id });
    if (paidAmount > 0 && hasPermission(req.user, 'payments', 'create')) {
      const b = bankId ? get<{ bank_name: string }>('SELECT bank_name FROM bank_accounts WHERE id=?', bankId) : undefined;
      postAccountingEntry({ entryNo: nextSequence('voucher_seq', 'HE-VCH-', 4), branchId: Number(q.branch_id), entryDate: invDate, voucherType: 'Receipt', debitAccount: b ? bankAccountLabel(bankId!, b.bank_name) : 'Cash in Hand', creditAccount: `Customer - ${cust.name}`, partyType: 'customer', partyId: Number(q.customer_id), bankAccountId: bankId, paymentMode: bankId ? 'Bank Transfer' : 'Cash', amount: paidAmount, narration: `Advance/payment on ${invNo}`, refType: 'invoice', refId: newInvId, refNo: invNo, userId: req.user!.id });
    }
    run(`UPDATE quotations SET status='Converted', converted_invoice_id=?, updated_at=datetime('now') WHERE id=?`, newInvId, id);
    return newInvId;
  });
  res.status(201).json({ invoice_id: invId });
});

router.delete('/quotations/:id', requirePermission('quotations', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) { res.status(400).json({ error: 'Invalid ID' }); return; }
  run(`UPDATE quotations SET deleted_at=datetime('now') WHERE id=?`, id);
  res.json({ ok: true });
});

export default router;
