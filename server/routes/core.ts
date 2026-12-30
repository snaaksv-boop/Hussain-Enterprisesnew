import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, transaction } from '../db.ts';
import { adjustStock, ensureBranchStockRow, round2 } from '../calc.ts';
import { isValidId, logAudit, requireAuth, requirePermission, resolveBranchScope, resolveWriteBranch } from '../security.ts';

const router = Router();
router.use(requireAuth);

router.get('/dashboard', requirePermission('dashboard', 'view'), (req, res) => {
  const branchId = resolveBranchScope(req);
  const bf = (alias = '') => (branchId ? ` AND ${alias}branch_id = ?` : '');
  const bp = branchId ? [branchId] : [];
  const today = new Date().toISOString().slice(0, 10);
  const monthPrefix = today.slice(0, 7);

  const totalSales = get<{ v: number }>(`SELECT COALESCE(SUM(grand_total),0) AS v FROM invoices WHERE deleted_at IS NULL AND status != 'Cancelled'${bf()}`, ...bp)?.v || 0;
  const todaySales = get<{ v: number }>(`SELECT COALESCE(SUM(grand_total),0) AS v FROM invoices WHERE deleted_at IS NULL AND status != 'Cancelled' AND invoice_date = ?${bf()}`, today, ...bp)?.v || 0;
  const monthlySales = get<{ v: number }>(`SELECT COALESCE(SUM(grand_total),0) AS v FROM invoices WHERE deleted_at IS NULL AND status != 'Cancelled' AND invoice_date LIKE ?${bf()}`, `${monthPrefix}%`, ...bp)?.v || 0;

  const totalPurchase = get<{ v: number }>(`SELECT COALESCE(SUM(grand_total),0) AS v FROM purchases WHERE deleted_at IS NULL AND doc_type='invoice' AND status != 'Cancelled'${bf()}`, ...bp)?.v || 0;
  const monthlyPurchase = get<{ v: number }>(`SELECT COALESCE(SUM(grand_total),0) AS v FROM purchases WHERE deleted_at IS NULL AND doc_type='invoice' AND status != 'Cancelled' AND purchase_date LIKE ?${bf()}`, `${monthPrefix}%`, ...bp)?.v || 0;

  const totalExpenses = get<{ v: number }>(`SELECT COALESCE(SUM(amount),0) AS v FROM expenses WHERE deleted_at IS NULL AND status='Approved'${bf()}`, ...bp)?.v || 0;
  const monthlyExpenses = get<{ v: number }>(`SELECT COALESCE(SUM(amount),0) AS v FROM expenses WHERE deleted_at IS NULL AND status='Approved' AND expense_date LIKE ?${bf()}`, `${monthPrefix}%`, ...bp)?.v || 0;

  const receivables = get<{ v: number }>(`SELECT COALESCE(SUM(balance_amount),0) AS v FROM invoices WHERE deleted_at IS NULL AND status IN ('Unpaid','Partial')${bf()}`, ...bp)?.v || 0;
  const payables = get<{ v: number }>(`SELECT COALESCE(SUM(balance_amount),0) AS v FROM purchases WHERE deleted_at IS NULL AND doc_type='invoice' AND status IN ('Received','Partial')${bf()}`, ...bp)?.v || 0;

  const cashOpen = get<{ v: number }>(`SELECT COALESCE(SUM(cash_opening_balance),0) AS v FROM branches WHERE deleted_at IS NULL${branchId ? ' AND id = ?' : ''}`, ...bp)?.v || 0;
  const cashIn = get<{ v: number }>(`SELECT COALESCE(SUM(amount),0) AS v FROM accounting_entries WHERE deleted_at IS NULL AND debit_account='Cash in Hand'${bf()}`, ...bp)?.v || 0;
  const cashOut = get<{ v: number }>(`SELECT COALESCE(SUM(amount),0) AS v FROM accounting_entries WHERE deleted_at IS NULL AND credit_account='Cash in Hand'${bf()}`, ...bp)?.v || 0;
  const availableCash = round2(cashOpen + cashIn - cashOut);
  const bankBalance = get<{ v: number }>(`SELECT COALESCE(SUM(current_balance),0) AS v FROM bank_accounts WHERE deleted_at IS NULL AND active=1${bf()}`, ...bp)?.v || 0;

  const stockValuation = get<{ v: number }>(
    `SELECT COALESCE(SUM(bs.qty * p.purchase_rate),0) AS v FROM branch_stock bs JOIN products p ON p.id=bs.product_id WHERE p.deleted_at IS NULL${bf('bs.')}`,
    ...bp,
  )?.v || 0;

  const lowStockRows = all(
    `SELECT p.id, p.sku, p.name, p.category, p.unit, p.min_stock, bs.qty, b.name AS branch_name
     FROM branch_stock bs JOIN products p ON p.id=bs.product_id JOIN branches b ON b.id=bs.branch_id
     WHERE p.deleted_at IS NULL AND bs.qty <= p.min_stock${bf('bs.')}
     ORDER BY (p.min_stock - bs.qty) DESC LIMIT 10`,
    ...bp,
  );

  const pendingQuotes = get<{ c: number; v: number }>(`SELECT COUNT(*) AS c, COALESCE(SUM(grand_total),0) AS v FROM quotations WHERE deleted_at IS NULL AND status IN ('Draft','Sent')${bf()}`, ...bp);
  const confirmedOrders = get<{ c: number }>(`SELECT COUNT(*) AS c FROM quotations WHERE deleted_at IS NULL AND status IN ('Approved','Converted')${bf()}`, ...bp)?.c || 0;
  const pendingDeliveries = get<{ c: number }>(`SELECT COUNT(*) AS c FROM delivery_challans WHERE deleted_at IS NULL AND status IN ('Draft','Dispatched')${bf()}`, ...bp)?.c || 0;
  const todayFollowups = all(
    `SELECT f.id, c.name AS customer_name, c.phone, f.followup_time, f.mode, f.summary, f.assigned_to, f.status
     FROM customer_followups f JOIN customers c ON c.id=f.customer_id
     WHERE f.followup_date = ? AND f.status = 'Pending'${bf('f.')} ORDER BY f.followup_time ASC LIMIT 10`,
    today, ...bp,
  );

  const months: string[] = [];
  const baseDate = new Date(`${today}T00:00:00`);
  for (let i = 5; i >= 0; i--) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const salesByMonth = months.map((m) => round2(get<{ v: number }>(`SELECT COALESCE(SUM(grand_total),0) AS v FROM invoices WHERE deleted_at IS NULL AND status!='Cancelled' AND invoice_date LIKE ?${bf()}`, `${m}%`, ...bp)?.v || 0));
  const purchaseByMonth = months.map((m) => round2(get<{ v: number }>(`SELECT COALESCE(SUM(grand_total),0) AS v FROM purchases WHERE deleted_at IS NULL AND doc_type='invoice' AND status!='Cancelled' AND purchase_date LIKE ?${bf()}`, `${m}%`, ...bp)?.v || 0));
  const expenseByCategory = all(`SELECT category, ROUND(SUM(amount),2) AS total FROM expenses WHERE deleted_at IS NULL AND status='Approved'${bf()} GROUP BY category ORDER BY total DESC LIMIT 8`, ...bp);
  const paymentsRaw = all<{ splits_json: string }>(`SELECT splits_json FROM payments WHERE deleted_at IS NULL AND direction='in'${bf()}`, ...bp);
  const collectionByMode: Record<string, number> = {};
  for (const r of paymentsRaw) {
    try {
      for (const s of JSON.parse(r.splits_json) as Array<{ mode: string; amount: number }>) {
        collectionByMode[s.mode || 'Other'] = round2((collectionByMode[s.mode || 'Other'] || 0) + (Number(s.amount) || 0));
      }
    } catch { /* ignore */ }
  }
  const productSales = all(
    `SELECT ii.title, ROUND(SUM(ii.line_total),2) AS total FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.deleted_at IS NULL AND i.status!='Cancelled'${bf('i.')} GROUP BY ii.title ORDER BY total DESC LIMIT 6`,
    ...bp,
  );
  const branchPerformance = all(
    `SELECT b.name,
      COALESCE((SELECT SUM(grand_total) FROM invoices WHERE branch_id=b.id AND deleted_at IS NULL AND status!='Cancelled'),0) AS sales,
      COALESCE((SELECT SUM(grand_total) FROM purchases WHERE branch_id=b.id AND deleted_at IS NULL AND doc_type='invoice' AND status!='Cancelled'),0) AS purchases,
      COALESCE((SELECT SUM(amount) FROM expenses WHERE branch_id=b.id AND deleted_at IS NULL AND status='Approved'),0) AS expenses
     FROM branches b WHERE b.deleted_at IS NULL ORDER BY b.id ASC`,
  );
  const recentQuotations = all(
    `SELECT q.id, q.quote_no, q.quote_date, q.grand_total, q.status, c.name AS customer_name, b.code AS branch_code
     FROM quotations q JOIN customers c ON c.id=q.customer_id JOIN branches b ON b.id=q.branch_id
     WHERE q.deleted_at IS NULL${bf('q.')} ORDER BY q.id DESC LIMIT 5`,
    ...bp,
  );

  res.json({
    kpis: {
      total_sales: round2(totalSales),
      today_sales: round2(todaySales),
      monthly_sales: round2(monthlySales),
      total_purchase: round2(totalPurchase),
      total_expenses: round2(totalExpenses),
      total_outstanding: round2(receivables),
      customer_receivables: round2(receivables),
      supplier_payables: round2(payables),
      available_cash: availableCash,
      total_bank_balance: round2(bankBalance),
      stock_valuation: round2(stockValuation),
      low_stock_alerts: lowStockRows.length,
      pending_quotations: pendingQuotes?.c || 0,
      pending_quotations_value: round2(pendingQuotes?.v || 0),
      confirmed_orders: confirmedOrders,
      pending_deliveries: pendingDeliveries,
      today_followups: todayFollowups.length,
      monthly_profit_loss: round2(monthlySales - monthlyPurchase - monthlyExpenses),
    },
    charts: { months, sales_by_month: salesByMonth, purchase_by_month: purchaseByMonth, expense_by_category: expenseByCategory, collection_by_mode: collectionByMode, product_sales: productSales, branch_performance: branchPerformance },
    low_stock_items: lowStockRows,
    today_followups: todayFollowups,
    recent_quotations: recentQuotations,
  });
});

router.get('/notifications', (req, res) => {
  const branchId = resolveBranchScope(req);
  const bf = (a = '') => (branchId ? ` AND ${a}branch_id=?` : '');
  const bp = branchId ? [branchId] : [];
  const today = new Date().toISOString().slice(0, 10);
  const items: Array<{ id: string; kind: string; severity: 'info' | 'warning' | 'danger'; title: string; detail: string; route: string }> = [];

  for (const l of all<{ id: number; name: string; qty: number; min_stock: number; code: string }>(
    `SELECT p.id, p.name, bs.qty, p.min_stock, b.code FROM branch_stock bs JOIN products p ON p.id=bs.product_id JOIN branches b ON b.id=bs.branch_id WHERE p.deleted_at IS NULL AND bs.qty<=p.min_stock${bf('bs.')} LIMIT 5`, ...bp,
  )) {
    items.push({ id: `stk-${l.id}-${l.code}`, kind: 'Low Stock', severity: 'danger', title: `${l.name} (${l.code})`, detail: `${l.qty} left (min ${l.min_stock})`, route: 'inventory' });
  }
  for (const f of all<{ id: number; name: string; followup_time: string; summary: string }>(
    `SELECT f.id, c.name, f.followup_time, f.summary FROM customer_followups f JOIN customers c ON c.id=f.customer_id WHERE f.followup_date=? AND f.status='Pending'${bf('f.')} LIMIT 4`, today, ...bp,
  )) {
    items.push({ id: `fu-${f.id}`, kind: 'Follow-up', severity: 'info', title: `${f.name} at ${f.followup_time}`, detail: f.summary, route: 'customers' });
  }
  for (const dc of all<{ id: number; challan_no: string; name: string }>(
    `SELECT dc.id, dc.challan_no, c.name FROM delivery_challans dc JOIN customers c ON c.id=dc.customer_id WHERE dc.deleted_at IS NULL AND dc.status='Draft'${bf('dc.')} LIMIT 3`, ...bp,
  )) {
    items.push({ id: `dc-${dc.id}`, kind: 'Draft Challan', severity: 'warning', title: `${dc.challan_no} — ${dc.name}`, detail: 'Pending dispatch confirmation', route: 'delivery_challans' });
  }
  res.json({ count: items.length, items });
});

router.get('/branches', (_req, res) => {
  res.json({ branches: all('SELECT * FROM branches WHERE deleted_at IS NULL ORDER BY id ASC') });
});

const branchSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(150),
  address: z.string().trim().max(400).default(''),
  city: z.string().trim().max(80).default(''),
  state: z.string().trim().max(80).default('Assam'),
  state_code: z.string().trim().max(5).default('18'),
  pin: z.string().trim().max(12).default(''),
  phone: z.string().trim().max(30).default(''),
  email: z.string().trim().max(150).default(''),
  gstin: z.string().trim().max(20).default(''),
  is_head_office: z.boolean().default(false),
  cash_opening_balance: z.coerce.number().min(0).default(0),
});

router.post('/branches', requirePermission('branches', 'create'), (req, res) => {
  const parsed = branchSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid branch details.' }); return; }
  const d = parsed.data;
  const id = transaction(() => {
    const r = run(
      `INSERT INTO branches (code, name, address, city, state, state_code, pin, phone, email, gstin, is_head_office, cash_opening_balance)
       VALUES (UPPER(?), ?, ?, ?, ?, ?, ?, ?, ?, UPPER(?), ?, ?)`,
      d.code, d.name, d.address, d.city, d.state, d.state_code, d.pin, d.phone, d.email, d.gstin, d.is_head_office ? 1 : 0, d.cash_opening_balance,
    ).lastInsertRowid;
    for (const p of all<{ id: number }>('SELECT id FROM products WHERE deleted_at IS NULL')) ensureBranchStockRow(r, p.id);
    logAudit({ user: req.user, branchId: r, module: 'branches', action: 'create', entityId: r, entityRef: d.code, summary: `Created branch ${d.name}` });
    return r;
  });
  res.status(201).json({ branch: get('SELECT * FROM branches WHERE id = ?', id) });
});

router.put('/branches/:id', requirePermission('branches', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  const parsed = branchSchema.safeParse(req.body);
  if (!id || !parsed.success) { res.status(400).json({ error: 'Invalid branch details.' }); return; }
  const d = parsed.data;
  run(
    `UPDATE branches SET code=UPPER(?), name=?, address=?, city=?, state=?, state_code=?, pin=?, phone=?, email=?, gstin=UPPER(?), is_head_office=?, cash_opening_balance=? WHERE id=?`,
    d.code, d.name, d.address, d.city, d.state, d.state_code, d.pin, d.phone, d.email, d.gstin, d.is_head_office ? 1 : 0, d.cash_opening_balance, id,
  );
  res.json({ branch: get('SELECT * FROM branches WHERE id = ?', id) });
});

function listProducts(req: Parameters<typeof resolveBranchScope>[0], includeBranchBreakdown: boolean) {
  const branchId = resolveBranchScope(req);
  const category = String(req.query.category || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();
  const params: unknown[] = [];
  let sql = `SELECT p.*, COALESCE((SELECT SUM(bs.qty) FROM branch_stock bs WHERE bs.product_id=p.id${branchId ? ' AND bs.branch_id=?' : ''}),0) AS stock_qty,
    COALESCE((SELECT SUM(bs.reserved_qty) FROM branch_stock bs WHERE bs.product_id=p.id${branchId ? ' AND bs.branch_id=?' : ''}),0) AS reserved_qty,
    COALESCE((SELECT SUM(bs.damaged_qty) FROM branch_stock bs WHERE bs.product_id=p.id${branchId ? ' AND bs.branch_id=?' : ''}),0) AS damaged_qty
    FROM products p WHERE p.deleted_at IS NULL`;
  if (branchId) params.push(branchId, branchId, branchId);
  if (category && category !== 'All') { sql += ' AND p.category=?'; params.push(category); }
  if (q) { sql += ' AND (LOWER(p.name) LIKE ? OR LOWER(p.sku) LIKE ? OR LOWER(p.brand) LIKE ? OR LOWER(p.hsn_code) LIKE ?)'; params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  sql += ' ORDER BY p.id ASC';
  const rows = all<{ id: number } & Record<string, unknown>>(sql, ...params);
  if (!includeBranchBreakdown) return rows;
  return rows.map((r) => ({
    ...r,
    branch_stocks: all(
      `SELECT bs.branch_id, b.name AS branch_name, b.code AS branch_code, bs.qty FROM branch_stock bs JOIN branches b ON b.id=bs.branch_id WHERE bs.product_id=?`,
      r.id,
    ),
  }));
}

router.get('/products', requirePermission('inventory', 'view'), (req, res) => {
  res.json({ products: listProducts(req, true) });
});

router.get('/catalog/products', (req, res) => {
  res.json({ products: listProducts(req, false) });
});

const productSchema = z.object({
  sku: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(500).optional().default(''),
  category: z.string().trim().min(2).max(80),
  brand: z.string().trim().max(80).optional().default(''),
  model: z.string().trim().max(80).optional().default(''),
  unit: z.string().trim().max(30).default('Nos'),
  hsn_code: z.string().trim().max(20).optional().default(''),
  gst_rate: z.coerce.number().min(0).max(100).default(5),
  purchase_rate: z.coerce.number().min(0).default(0),
  wholesale_rate: z.coerce.number().min(0).default(0),
  retail_rate: z.coerce.number().min(0).default(0),
  min_stock: z.coerce.number().min(0).default(5),
  opening_stock: z.coerce.number().min(0).optional().default(0),
});

router.post('/products', requirePermission('inventory', 'create'), (req, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid product details.' }); return; }
  const d = parsed.data;
  const branchId = resolveWriteBranch(req);
  try {
    const id = transaction(() => {
      const pid = run(
        `INSERT INTO products (sku, name, description, category, brand, model, unit, hsn_code, gst_rate, purchase_rate, wholesale_rate, retail_rate, min_stock)
         VALUES (UPPER(?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        d.sku, d.name, d.description, d.category, d.brand, d.model, d.unit, d.hsn_code, d.gst_rate, d.purchase_rate, d.wholesale_rate, d.retail_rate, d.min_stock,
      ).lastInsertRowid;
      for (const b of all<{ id: number }>('SELECT id FROM branches WHERE deleted_at IS NULL')) ensureBranchStockRow(b.id, pid);
      if (d.opening_stock > 0) {
        adjustStock({ branchId, productId: pid, deltaQty: d.opening_stock, movementType: 'in', unitCost: d.purchase_rate, refType: 'opening', notes: 'Opening stock', userId: req.user!.id });
      }
      return pid;
    });
    res.status(201).json({ product: get('SELECT * FROM products WHERE id=?', id) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

router.put('/products/:id', requirePermission('inventory', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  const parsed = productSchema.safeParse(req.body);
  if (!id || !parsed.success) { res.status(400).json({ error: 'Invalid product details.' }); return; }
  const d = parsed.data;
  run(
    `UPDATE products SET sku=UPPER(?), name=?, description=?, category=?, brand=?, model=?, unit=?, hsn_code=?, gst_rate=?, purchase_rate=?, wholesale_rate=?, retail_rate=?, min_stock=? WHERE id=? AND deleted_at IS NULL`,
    d.sku, d.name, d.description, d.category, d.brand, d.model, d.unit, d.hsn_code, d.gst_rate, d.purchase_rate, d.wholesale_rate, d.retail_rate, d.min_stock, id,
  );
  res.json({ product: get('SELECT * FROM products WHERE id=?', id) });
});

router.delete('/products/:id', requirePermission('inventory', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) { res.status(400).json({ error: 'Invalid ID' }); return; }
  run(`UPDATE products SET deleted_at=datetime('now') WHERE id=?`, id);
  res.json({ ok: true });
});

router.post('/stock/move', requirePermission('inventory', 'edit'), (req, res) => {
  const schema = z.object({
    branch_id: z.coerce.number().int().positive().optional(),
    target_branch_id: z.coerce.number().int().positive().nullable().optional(),
    product_id: z.coerce.number().int().positive(),
    movement_type: z.enum(['in', 'out', 'transfer', 'adjustment', 'damage', 'reserve', 'release']),
    qty: z.coerce.number().positive(),
    notes: z.string().trim().max(300).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid stock movement.' }); return; }
  const d = parsed.data;
  const branchId = resolveWriteBranch(req);
  transaction(() => {
    if (d.movement_type === 'in') adjustStock({ branchId, productId: d.product_id, deltaQty: d.qty, movementType: 'in', notes: d.notes, userId: req.user!.id });
    else if (d.movement_type === 'out') adjustStock({ branchId, productId: d.product_id, deltaQty: -d.qty, movementType: 'out', notes: d.notes, userId: req.user!.id });
    else if (d.movement_type === 'adjustment') adjustStock({ branchId, productId: d.product_id, deltaQty: d.qty, movementType: 'adjustment', notes: d.notes, userId: req.user!.id });
    else if (d.movement_type === 'damage') adjustStock({ branchId, productId: d.product_id, deltaQty: -d.qty, deltaDamaged: d.qty, movementType: 'damage', notes: d.notes, userId: req.user!.id });
    else if (d.movement_type === 'reserve') adjustStock({ branchId, productId: d.product_id, deltaQty: 0, deltaReserved: d.qty, movementType: 'reserve', notes: d.notes, userId: req.user!.id });
    else if (d.movement_type === 'release') adjustStock({ branchId, productId: d.product_id, deltaQty: 0, deltaReserved: -d.qty, movementType: 'release', notes: d.notes, userId: req.user!.id });
    else if (d.movement_type === 'transfer' && d.target_branch_id) {
      adjustStock({ branchId, targetBranchId: d.target_branch_id, productId: d.product_id, deltaQty: -d.qty, movementType: 'transfer_out', notes: d.notes, userId: req.user!.id });
      adjustStock({ branchId: d.target_branch_id, targetBranchId: branchId, productId: d.product_id, deltaQty: d.qty, movementType: 'transfer_in', notes: d.notes, userId: req.user!.id });
    }
  });
  res.json({ ok: true });
});

router.get('/stock/movements', requirePermission('inventory', 'view'), (req, res) => {
  const branchId = resolveBranchScope(req);
  const rows = all(
    `SELECT sm.*, p.name AS product_name, p.sku, b.code AS branch_code
     FROM stock_movements sm JOIN products p ON p.id=sm.product_id JOIN branches b ON b.id=sm.branch_id
     WHERE 1=1${branchId ? ' AND sm.branch_id=?' : ''} ORDER BY sm.id DESC LIMIT 150`,
    ...(branchId ? [branchId] : []),
  );
  res.json({ movements: rows });
});

export default router;
