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
            COALESCE((SELECT SUM(i.grand_total) FROM invoices i WHERE i.customer_id = c.id AND i.deleted_at IS NULL), 0) AS total_billed,
            COALESCE((SELECT SUM(i.balance_amount) FROM invoices i WHERE i.customer_id = c.id AND i.deleted_at IS NULL), 0) AS invoice_due,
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
      outstanding: round2((Number(c.opening_balance) || 0) + (Number(c.invoice_due) || 0)),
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
    'SELECT id, invoice_no, invoice_date, grand_total, paid_amount, balance_amount, status FROM invoices WHERE customer_id = ? AND deleted_at IS NULL ORDER BY invoice_date ASC, id ASC',
    id,
  );
  const quotations = all<{ id: number; quote_no: string; quote_date: string; grand_total: number; status: string }>(
    'SELECT id, quote_no, quote_date, grand_total, status FROM quotations WHERE customer_id = ? AND deleted_at IS NULL ORDER BY quote_date DESC, id DESC',
    id,
  );
  const payments = all<{ id: number; receipt_no: string; payment_date: string; total_amount: number; ref_no: string; remarks: string }>(
    `SELECT id, receipt_no, payment_date, total_amount, ref_no, remarks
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
  for (const inv of invoices) {
    combined.push({ date: inv.invoice_date, sort: 1, ref: inv.invoice_no, type: 'Invoice', particulars: `Tax Invoice (${inv.status})`, debit: inv.grand_total, credit: 0 });
  }
  for (const pay of payments) {
    combined.push({ date: pay.payment_date, sort: 2, ref: pay.receipt_no, type: 'Payment', particulars: pay.remarks || pay.ref_no || 'Payment Received', debit: 0, credit: pay.total_amount });
  }
  for (const ret of returns) {
    combined.push({ date: ret.return_date, sort: 3, ref: ret.return_no, type: 'Credit Note', particulars: ret.reason || 'Sales Return', debit: 0, credit: ret.total_amount });
  }
  combined.sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort);

  let bal = opening;
  for (const row of combined) {
    bal = round2(bal + row.debit - row.credit);
    entries.push({ date: row.date, ref: row.ref, type: row.type, particulars: row.particulars, debit: row.debit, credit: row.credit, balance: bal });
  }

  res.json({ customer, ledger: entries, closing_balance: bal, invoices, quotations, payments, followups });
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
            COALESCE((SELECT SUM(p.balance_amount) FROM purchases p WHERE p.supplier_id = s.id AND p.doc_type = 'invoice' AND p.deleted_at IS NULL), 0) AS invoice_due
     FROM suppliers s
     JOIN branches b ON b.id = s.branch_id
     WHERE ${where.join(' AND ')}
     ORDER BY s.name ASC`,
    ...params,
  );
  res.json({
    suppliers: suppliers.map((s) => ({
      ...s,
      outstanding: round2((Number(s.opening_balance) || 0) + (Number(s.invoice_due) || 0)),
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
  const purchases = all<{ id: number; ref_no: string; purchase_date: string; grand_total: number; status: string; doc_type: string }>(
    `SELECT id, ref_no, purchase_date, grand_total, status, doc_type
     FROM purchases WHERE supplier_id = ? AND doc_type = 'invoice' AND deleted_at IS NULL ORDER BY purchase_date ASC, id ASC`,
    id,
  );
  const payments = all<{ id: number; receipt_no: string; payment_date: string; total_amount: number; remarks: string }>(
    `SELECT id, receipt_no, payment_date, total_amount, remarks
     FROM payments WHERE party_type = 'supplier' AND party_id = ? AND deleted_at IS NULL ORDER BY payment_date ASC, id ASC`,
    id,
  );
  const returns = all<{ id: number; return_no: string; return_date: string; total_amount: number; reason: string }>(
    'SELECT id, return_no, return_date, total_amount, reason FROM purchase_returns WHERE supplier_id = ? ORDER BY return_date ASC, id ASC',
    id,
  );
  type Row = { date: string; ref: string; type: string; particulars: string; debit: number; credit: number; balance: number };
  const combined: Array<{ date: string; sort: number; ref: string; type: string; particulars: string; debit: number; credit: number }> = [];
  for (const p of purchases) {
    combined.push({ date: p.purchase_date, sort: 1, ref: p.ref_no, type: 'Purchase', particulars: `Purchase Bill (${p.status})`, debit: 0, credit: p.grand_total });
  }
  for (const pay of payments) {
    combined.push({ date: pay.payment_date, sort: 2, ref: pay.receipt_no, type: 'Payment', particulars: pay.remarks || 'Payment Made', debit: pay.total_amount, credit: 0 });
  }
  for (const ret of returns) {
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
  res.json({ supplier, ledger, closing_balance: bal, purchases, payments });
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
