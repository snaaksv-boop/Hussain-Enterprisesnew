import { Router } from 'express';
import { all, get, run } from '../db.ts';
import { round2 } from '../calc.ts';
import { isValidId, logAudit, requireAuth, requirePermission, resolveBranchScope, resolveWriteBranch } from '../security.ts';

export const partiesRouter = Router();
partiesRouter.use(requireAuth);

// --- CUSTOMERS ---
partiesRouter.get('/customers', requirePermission('customers', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const search = String(req.query.search || '').trim();
  const category = String(req.query.category || '').trim();
  const where = ['c.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (scope) {
    where.push('c.branch_id = ?');
    params.push(scope);
  }
  if (category && category !== 'all') {
    where.push('c.category = ?');
    params.push(category);
  }
  if (search) {
    where.push('(c.name LIKE ? OR c.company_name LIKE ? OR c.phone LIKE ? OR c.gstin LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q);
  }
  const customers = all<Record<string, unknown>>(
    `SELECT c.*, b.name AS branch_name,
            COALESCE((SELECT SUM(i.grand_total) FROM invoices i WHERE i.customer_id = c.id AND i.deleted_at IS NULL AND i.status != 'Cancelled'), 0) AS total_billed,
            COALESCE((SELECT SUM(i.balance_amount) FROM invoices i WHERE i.customer_id = c.id AND i.deleted_at IS NULL AND i.status != 'Cancelled'), 0) AS invoice_due,
            COALESCE((SELECT SUM(CASE WHEN p.direction = 'in' THEN p.total_amount ELSE -p.total_amount END) FROM payments p WHERE p.party_type = 'customer' AND p.party_id = c.id AND p.deleted_at IS NULL), 0) AS total_received,
            COALESCE((SELECT SUM(r.total_amount) FROM sales_returns r WHERE r.customer_id = c.id), 0) AS total_returns,
            COALESCE((SELECT COUNT(*) FROM quotations q WHERE q.customer_id = c.id AND q.deleted_at IS NULL), 0) AS quote_count,
            COALESCE((SELECT COUNT(*) FROM customer_followups f WHERE f.customer_id = c.id AND f.status = 'Pending'), 0) AS pending_followups
     FROM customers c
     JOIN branches b ON b.id = c.branch_id
     WHERE ${where.join(' AND ')}
     ORDER BY c.name ASC`,
    ...params,
  );
  res.json({
    customers: customers.map((c) => ({
      ...c,
      outstanding: round2(
        (Number(c.opening_balance) || 0) +
          (Number(c.total_billed) || 0) -
          (Number(c.total_received) || 0) -
          (Number(c.total_returns) || 0),
      ),
    })),
  });
});

partiesRouter.get('/customers/:id/ledger', requirePermission('customers', 'view'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid customer ID.' });
    return;
  }
  const customer = get<Record<string, unknown>>('SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL', id);
  if (!customer) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }
  const invoices = all<{ id: number; invoice_no: string; invoice_date: string; grand_total: number; paid_amount: number; balance_amount: number; status: string }>(
    `SELECT id, invoice_no, invoice_date, grand_total, paid_amount, balance_amount, status FROM invoices WHERE customer_id = ? AND deleted_at IS NULL AND status != 'Cancelled' ORDER BY invoice_date ASC, id ASC`,
    id,
  );
  const invItemsByInv = new Map<number, string[]>();
  if (invoices.length > 0) {
    const placeholders = invoices.map(() => '?').join(',');
    const invItems = all<{ invoice_id: number; title: string; qty: number; unit: string }>(
      `SELECT invoice_id, title, qty, unit FROM invoice_items WHERE invoice_id IN (${placeholders}) ORDER BY id ASC`,
      ...invoices.map((i) => i.id),
    );
    for (const it of invItems) {
      const list = invItemsByInv.get(it.invoice_id) || [];
      list.push(`${it.title} × ${it.qty}${it.unit ? ` ${it.unit}` : ''}`);
      invItemsByInv.set(it.invoice_id, list);
    }
  }
  const quotations = all<{ id: number; quote_no: string; quote_date: string; grand_total: number; status: string }>(
    'SELECT id, quote_no, quote_date, grand_total, status FROM quotations WHERE customer_id = ? AND deleted_at IS NULL ORDER BY quote_date DESC, id DESC',
    id,
  );
  const payments = all<{ id: number; receipt_no: string; payment_date: string; direction: string; invoice_id: number | null; total_amount: number; ref_no: string; splits_json: string; remarks: string }>(
    `SELECT id, receipt_no, payment_date, direction, invoice_id, total_amount, ref_no, splits_json, remarks
     FROM payments
     WHERE party_type = 'customer' AND party_id = ? AND deleted_at IS NULL
     ORDER BY payment_date ASC, id ASC`,
    id,
  );
  const returns = all<{ id: number; return_no: string; return_date: string; total_amount: number; reason: string }>(
    'SELECT id, return_no, return_date, total_amount, reason FROM sales_returns WHERE customer_id = ? ORDER BY return_date ASC, id ASC',
    id,
  );
  const followups = all(
    'SELECT * FROM customer_followups WHERE customer_id = ? ORDER BY followup_date DESC, id DESC',
    id,
  );

  type LedgerRow = { date: string; ref: string; type: string; particulars: string; debit: number; credit: number; balance: number };
  const entries: LedgerRow[] = [];
  const opening = Number(customer.opening_balance) || 0;
  if (opening !== 0) {
    entries.push({
      date: String(customer.created_at || '').slice(0, 10),
      ref: 'OPENING',
      type: 'Opening',
      particulars: 'Opening Balance',
      debit: opening > 0 ? opening : 0,
      credit: opening < 0 ? Math.abs(opening) : 0,
      balance: opening,
    });
  }
  const combined: Array<{ date: string; sort: number; ref: string; type: string; particulars: string; debit: number; credit: number }> = [];
  let totalBilled = 0;
  let totalReceived = 0;
  let totalReturns = 0;
  for (const inv of invoices) {
    totalBilled = round2(totalBilled + (Number(inv.grand_total) || 0));
    const itemList = invItemsByInv.get(inv.id) || [];
    const summary = itemList.length > 0 ? ` — ${itemList.join(', ')}` : '';
    combined.push({ date: inv.invoice_date, sort: 1, ref: inv.invoice_no, type: 'Invoice', particulars: `Purchase · Tax Invoice (${inv.status})${summary}`, debit: inv.grand_total, credit: 0 });
  }
  for (const pay of payments) {
    let modes = '';
    try {
      const sp = JSON.parse(pay.splits_json || '[]') as Array<{ mode?: string }>;
      modes = [...new Set(sp.map((x) => x.mode).filter(Boolean))].join(', ');
    } catch {
      modes = '';
    }
    const label = pay.remarks || pay.ref_no || (pay.direction === 'out' ? 'Refund Paid' : 'Payment Received');
    const details = modes ? `${label} (${modes})` : label;
    if (pay.direction === 'out') {
      totalReceived = round2(totalReceived - (Number(pay.total_amount) || 0));
      combined.push({ date: pay.payment_date, sort: 2, ref: pay.receipt_no, type: 'Refund', particulars: details, debit: pay.total_amount, credit: 0 });
    } else {
      totalReceived = round2(totalReceived + (Number(pay.total_amount) || 0));
      combined.push({ date: pay.payment_date, sort: 2, ref: pay.receipt_no, type: 'Payment', particulars: details, debit: 0, credit: pay.total_amount });
    }
  }
  for (const ret of returns) {
    totalReturns = round2(totalReturns + (Number(ret.total_amount) || 0));
    combined.push({ date: ret.return_date, sort: 3, ref: ret.return_no, type: 'Credit Note', particulars: ret.reason || 'Sales Return', debit: 0, credit: ret.total_amount });
  }
  combined.sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort);

  let bal = opening;
  for (const row of combined) {
    bal = round2(bal + row.debit - row.credit);
    entries.push({ date: row.date, ref: row.ref, type: row.type, particulars: row.particulars, debit: row.debit, credit: row.credit, balance: bal });
  }

  res.json({
    customer,
    ledger: entries,
    closing_balance: bal,
    total_billed: totalBilled,
    total_received: totalReceived,
    total_returns: totalReturns,
    invoices,
    quotations,
    payments,
    followups,
  });
});

partiesRouter.post('/customers', requirePermission('customers', 'create'), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Customer name is required.' });
    return;
  }
  const branchId = resolveWriteBranch(req);
  const result = run(
    `INSERT INTO customers (branch_id, name, company_name, phone, alt_phone, email, address, city, state, state_code, gstin, category, opening_balance, credit_limit, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    branchId,
    name,
    String(b.company_name || '').trim(),
    String(b.phone || '').trim(),
    String(b.alt_phone || '').trim(),
    String(b.email || '').trim(),
    String(b.address || '').trim(),
    String(b.city || '').trim(),
    String(b.state || 'Assam').trim(),
    String(b.state_code || '18').trim(),
    String(b.gstin || '').trim().toUpperCase(),
    String(b.category || 'Retail').trim(),
    round2(Number(b.opening_balance) || 0),
    round2(Number(b.credit_limit) || 0),
    String(b.notes || '').trim(),
  );
  logAudit({ user: req.user, branchId, module: 'customers', action: 'create', entityId: result.lastInsertRowid, entityRef: name, summary: `Added customer ${name}` });
  res.status(201).json({ customer: get('SELECT * FROM customers WHERE id = ?', result.lastInsertRowid) });
});

partiesRouter.put('/customers/:id', requirePermission('customers', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid customer ID.' });
    return;
  }
  const existing = get('SELECT id FROM customers WHERE id = ? AND deleted_at IS NULL', id);
  if (!existing) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Customer name is required.' });
    return;
  }
  run(
    `UPDATE customers
     SET name = ?, company_name = ?, phone = ?, alt_phone = ?, email = ?, address = ?, city = ?, state = ?, state_code = ?, gstin = ?, category = ?, opening_balance = ?, credit_limit = ?, notes = ?
     WHERE id = ?`,
    name,
    String(b.company_name || '').trim(),
    String(b.phone || '').trim(),
    String(b.alt_phone || '').trim(),
    String(b.email || '').trim(),
    String(b.address || '').trim(),
    String(b.city || '').trim(),
    String(b.state || 'Assam').trim(),
    String(b.state_code || '18').trim(),
    String(b.gstin || '').trim().toUpperCase(),
    String(b.category || 'Retail').trim(),
    round2(Number(b.opening_balance) || 0),
    round2(Number(b.credit_limit) || 0),
    String(b.notes || '').trim(),
    id,
  );
  logAudit({ user: req.user, module: 'customers', action: 'edit', entityId: id, entityRef: name, summary: `Updated customer ${name}` });
  res.json({ customer: get('SELECT * FROM customers WHERE id = ?', id) });
});

partiesRouter.delete('/customers/:id', requirePermission('customers', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid customer ID.' });
    return;
  }
  run(`UPDATE customers SET deleted_at = datetime('now') WHERE id = ?`, id);
  logAudit({ user: req.user, module: 'customers', action: 'delete', entityId: id, summary: `Moved customer #${id} to recycle bin` });
  res.json({ ok: true });
});

// --- FOLLOW-UPS ---
partiesRouter.get('/followups', requirePermission('customers', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const status = String(req.query.status || '').trim();
  const where = ['c.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (scope) {
    where.push('f.branch_id = ?');
    params.push(scope);
  }
  if (status && status !== 'all') {
    where.push('f.status = ?');
    params.push(status);
  }
  const followups = all(
    `SELECT f.*, c.name AS customer_name, c.phone AS customer_phone, b.name AS branch_name
     FROM customer_followups f
     JOIN customers c ON c.id = f.customer_id
     JOIN branches b ON b.id = f.branch_id
     WHERE ${where.join(' AND ')}
     ORDER BY f.followup_date ASC, f.followup_time ASC`,
    ...params,
  );
  res.json({ followups });
});

partiesRouter.post('/followups', requirePermission('customers', 'create'), (req, res) => {
  const b = req.body || {};
  const customerId = isValidId(b.customer_id);
  if (!customerId) {
    res.status(400).json({ error: 'Valid customer is required.' });
    return;
  }
  const branchId = resolveWriteBranch(req);
  const result = run(
    `INSERT INTO customer_followups (customer_id, branch_id, quotation_id, followup_date, followup_time, mode, summary, status, assigned_to, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
    customerId,
    branchId,
    b.quotation_id ? Number(b.quotation_id) : null,
    String(b.followup_date || new Date().toISOString().slice(0, 10)),
    String(b.followup_time || '10:30'),
    String(b.mode || 'Call'),
    String(b.summary || '').trim(),
    String(b.assigned_to || req.user?.name || ''),
    req.user?.id ?? null,
  );
  res.status(201).json({ followup: get('SELECT * FROM customer_followups WHERE id = ?', result.lastInsertRowid) });
});

partiesRouter.patch('/followups/:id', requirePermission('customers', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid follow-up ID.' });
    return;
  }
  const status = String(req.body?.status || 'Done');
  const summary = req.body?.summary !== undefined ? String(req.body.summary).trim() : null;
  if (summary !== null) {
    run('UPDATE customer_followups SET status = ?, summary = ? WHERE id = ?', status, summary, id);
  } else {
    run('UPDATE customer_followups SET status = ? WHERE id = ?', status, id);
  }
  res.json({ followup: get('SELECT * FROM customer_followups WHERE id = ?', id) });
});

partiesRouter.delete('/followups/:id', requirePermission('customers', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid follow-up ID.' });
    return;
  }
  run('DELETE FROM customer_followups WHERE id = ?', id);
  res.json({ ok: true });
});

// --- SUPPLIERS ---
partiesRouter.get('/suppliers', requirePermission('suppliers', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const search = String(req.query.search || '').trim();
  const where = ['s.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (scope) {
    where.push('s.branch_id = ?');
    params.push(scope);
  }
  if (search) {
    where.push('(s.name LIKE ? OR s.contact_person LIKE ? OR s.phone LIKE ? OR s.gstin LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q);
  }
  const suppliers = all<Record<string, unknown>>(
    `SELECT s.*, b.name AS branch_name,
            COALESCE((SELECT SUM(p.grand_total) FROM purchases p WHERE p.supplier_id = s.id AND p.doc_type = 'invoice' AND p.deleted_at IS NULL), 0) AS total_purchased,
            COALESCE((SELECT SUM(p.balance_amount) FROM purchases p WHERE p.supplier_id = s.id AND p.doc_type = 'invoice' AND p.deleted_at IS NULL), 0) AS invoice_due,
            COALESCE((SELECT SUM(CASE WHEN py.direction = 'out' THEN py.total_amount ELSE -py.total_amount END) FROM payments py WHERE py.party_type = 'supplier' AND py.party_id = s.id AND py.deleted_at IS NULL), 0) AS total_paid,
            COALESCE((SELECT SUM(r.total_amount) FROM purchase_returns r WHERE r.supplier_id = s.id), 0) AS total_returns
     FROM suppliers s
     JOIN branches b ON b.id = s.branch_id
     WHERE ${where.join(' AND ')}
     ORDER BY s.name ASC`,
    ...params,
  );
  res.json({
    suppliers: suppliers.map((s) => ({
      ...s,
      outstanding: round2(
        (Number(s.opening_balance) || 0) +
          (Number(s.total_purchased) || 0) -
          (Number(s.total_paid) || 0) -
          (Number(s.total_returns) || 0),
      ),
    })),
  });
});

partiesRouter.get('/suppliers/:id/ledger', requirePermission('suppliers', 'view'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid supplier ID.' });
    return;
  }
  const supplier = get<Record<string, unknown>>('SELECT * FROM suppliers WHERE id = ? AND deleted_at IS NULL', id);
  if (!supplier) {
    res.status(404).json({ error: 'Supplier not found.' });
    return;
  }
  const purchases = all<{ id: number; ref_no: string; purchase_date: string; grand_total: number; paid_amount: number; balance_amount: number; status: string; doc_type: string }>(
    `SELECT id, ref_no, purchase_date, grand_total, paid_amount, balance_amount, status, doc_type
     FROM purchases WHERE supplier_id = ? AND doc_type = 'invoice' AND deleted_at IS NULL ORDER BY purchase_date ASC, id ASC`,
    id,
  );
  const purItemsByPur = new Map<number, string[]>();
  if (purchases.length > 0) {
    const placeholders = purchases.map(() => '?').join(',');
    const purItems = all<{ purchase_id: number; title: string; qty: number; unit: string }>(
      `SELECT purchase_id, title, qty, unit FROM purchase_items WHERE purchase_id IN (${placeholders}) ORDER BY id ASC`,
      ...purchases.map((p) => p.id),
    );
    for (const it of purItems) {
      const list = purItemsByPur.get(it.purchase_id) || [];
      list.push(`${it.title} × ${it.qty}${it.unit ? ` ${it.unit}` : ''}`);
      purItemsByPur.set(it.purchase_id, list);
    }
  }
  const payments = all<{ id: number; receipt_no: string; payment_date: string; direction: string; purchase_id: number | null; total_amount: number; ref_no: string; splits_json: string; remarks: string }>(
    `SELECT id, receipt_no, payment_date, direction, purchase_id, total_amount, ref_no, splits_json, remarks
     FROM payments WHERE party_type = 'supplier' AND party_id = ? AND deleted_at IS NULL ORDER BY payment_date ASC, id ASC`,
    id,
  );
  const returns = all<{ id: number; return_no: string; return_date: string; total_amount: number; reason: string }>(
    'SELECT id, return_no, return_date, total_amount, reason FROM purchase_returns WHERE supplier_id = ? ORDER BY return_date ASC, id ASC',
    id,
  );
  type Row = { date: string; ref: string; type: string; particulars: string; debit: number; credit: number; balance: number };
  const combined: Array<{ date: string; sort: number; ref: string; type: string; particulars: string; debit: number; credit: number }> = [];
  let totalPurchased = 0;
  let totalPaid = 0;
  let totalReturns = 0;
  for (const p of purchases) {
    totalPurchased = round2(totalPurchased + (Number(p.grand_total) || 0));
    const itemList = purItemsByPur.get(p.id) || [];
    const summary = itemList.length > 0 ? ` — ${itemList.join(', ')}` : '';
    combined.push({ date: p.purchase_date, sort: 1, ref: p.ref_no, type: 'Purchase', particulars: `Purchase Bill (${p.status})${summary}`, debit: 0, credit: p.grand_total });
  }
  for (const pay of payments) {
    let modes = '';
    try {
      const sp = JSON.parse(pay.splits_json || '[]') as Array<{ mode?: string }>;
      modes = [...new Set(sp.map((x) => x.mode).filter(Boolean))].join(', ');
    } catch {
      modes = '';
    }
    const label = pay.remarks || pay.ref_no || (pay.direction === 'in' ? 'Refund Received' : 'Payment Made');
    const details = modes ? `${label} (${modes})` : label;
    if (pay.direction === 'in') {
      totalPaid = round2(totalPaid - (Number(pay.total_amount) || 0));
      combined.push({ date: pay.payment_date, sort: 2, ref: pay.receipt_no, type: 'Refund', particulars: details, debit: 0, credit: pay.total_amount });
    } else {
      totalPaid = round2(totalPaid + (Number(pay.total_amount) || 0));
      combined.push({ date: pay.payment_date, sort: 2, ref: pay.receipt_no, type: 'Payment', particulars: details, debit: pay.total_amount, credit: 0 });
    }
  }
  for (const ret of returns) {
    totalReturns = round2(totalReturns + (Number(ret.total_amount) || 0));
    combined.push({ date: ret.return_date, sort: 3, ref: ret.return_no, type: 'Debit Note', particulars: ret.reason || 'Purchase Return', debit: ret.total_amount, credit: 0 });
  }
  combined.sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort);
  const opening = Number(supplier.opening_balance) || 0;
  let bal = opening;
  const ledger: Row[] = [];
  if (opening !== 0) {
    ledger.push({ date: String(supplier.created_at || '').slice(0, 10), ref: 'OPENING', type: 'Opening', particulars: 'Opening Payable', debit: 0, credit: opening, balance: opening });
  }
  for (const row of combined) {
    bal = round2(bal + row.credit - row.debit);
    ledger.push({ date: row.date, ref: row.ref, type: row.type, particulars: row.particulars, debit: row.debit, credit: row.credit, balance: bal });
  }
  res.json({
    supplier,
    ledger,
    closing_balance: bal,
    total_purchased: totalPurchased,
    total_paid: totalPaid,
    total_returns: totalReturns,
    purchases,
    payments,
  });
});

partiesRouter.post('/suppliers', requirePermission('suppliers', 'create'), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Supplier name is required.' });
    return;
  }
  const branchId = resolveWriteBranch(req);
  const result = run(
    `INSERT INTO suppliers (branch_id, name, contact_person, phone, email, address, state, state_code, gstin, bank_name, account_name, account_no, ifsc, opening_balance, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    branchId,
    name,
    String(b.contact_person || '').trim(),
    String(b.phone || '').trim(),
    String(b.email || '').trim(),
    String(b.address || '').trim(),
    String(b.state || 'Assam').trim(),
    String(b.state_code || '18').trim(),
    String(b.gstin || '').trim().toUpperCase(),
    String(b.bank_name || '').trim(),
    String(b.account_name || '').trim(),
    String(b.account_no || '').trim(),
    String(b.ifsc || '').trim().toUpperCase(),
    round2(Number(b.opening_balance) || 0),
    String(b.notes || '').trim(),
  );
  logAudit({ user: req.user, branchId, module: 'suppliers', action: 'create', entityId: result.lastInsertRowid, entityRef: name, summary: `Added supplier ${name}` });
  res.status(201).json({ supplier: get('SELECT * FROM suppliers WHERE id = ?', result.lastInsertRowid) });
});

partiesRouter.put('/suppliers/:id', requirePermission('suppliers', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid supplier ID.' });
    return;
  }
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Supplier name is required.' });
    return;
  }
  run(
    `UPDATE suppliers
     SET name = ?, contact_person = ?, phone = ?, email = ?, address = ?, state = ?, state_code = ?, gstin = ?, bank_name = ?, account_name = ?, account_no = ?, ifsc = ?, opening_balance = ?, notes = ?
     WHERE id = ? AND deleted_at IS NULL`,
    name,
    String(b.contact_person || '').trim(),
    String(b.phone || '').trim(),
    String(b.email || '').trim(),
    String(b.address || '').trim(),
    String(b.state || 'Assam').trim(),
    String(b.state_code || '18').trim(),
    String(b.gstin || '').trim().toUpperCase(),
    String(b.bank_name || '').trim(),
    String(b.account_name || '').trim(),
    String(b.account_no || '').trim(),
    String(b.ifsc || '').trim().toUpperCase(),
    round2(Number(b.opening_balance) || 0),
    String(b.notes || '').trim(),
    id,
  );
  logAudit({ user: req.user, module: 'suppliers', action: 'edit', entityId: id, entityRef: name, summary: `Updated supplier ${name}` });
  res.json({ supplier: get('SELECT * FROM suppliers WHERE id = ?', id) });
});

partiesRouter.delete('/suppliers/:id', requirePermission('suppliers', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid supplier ID.' });
    return;
  }
  run(`UPDATE suppliers SET deleted_at = datetime('now') WHERE id = ?`, id);
  logAudit({ user: req.user, module: 'suppliers', action: 'delete', entityId: id, summary: `Moved supplier #${id} to recycle bin` });
  res.json({ ok: true });
});
