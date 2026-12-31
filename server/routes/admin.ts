import { Router } from 'express';
import { all, db, get, getAllSettings, run, setSetting, transaction } from '../db.ts';
import { recalcBankBalance } from '../calc.ts';
import { MYSQL_SCHEMA_SQL } from '../mysqlSchema.ts';
import {
  MODULES,
  csvEscape,
  hashPassword,
  isValidId,
  logAudit,
  requireAuth,
  requirePermission,
  resolveBranchScope,
  resolveUploadFilePath,
  saveBase64Upload,
} from '../security.ts';

export const adminRouter = Router();
adminRouter.use(requireAuth);

// --- REPORTS (15 reports + CSV export) ---
adminRouter.get('/reports/:key', requirePermission('reports', 'view'), (req, res) => {
  const key = String(req.params.key);
  const scope = resolveBranchScope(req);
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  const bClause = (col: string) => (scope ? ` AND ${col} = ${Number(scope)}` : '');
  const dClause = (col: string) => {
    let s = '';
    if (from) s += ` AND ${col} >= '${from.replace(/'/g, '')}'`;
    if (to) s += ` AND ${col} <= '${to.replace(/'/g, '')}'`;
    return s;
  };

  let title = key;
  let columns: string[] = [];
  let rows: Record<string, unknown>[] = [];

  switch (key) {
    case 'sales':
      title = 'Sales Report';
      columns = ['invoice_no', 'invoice_date', 'customer_name', 'branch_name', 'taxable_amount', 'gst_total', 'grand_total', 'paid_amount', 'balance_amount', 'status'];
      rows = all(`SELECT i.invoice_no, i.invoice_date, c.name AS customer_name, b.name AS branch_name, i.taxable_amount, ROUND(i.cgst_amount+i.sgst_amount+i.igst_amount,2) AS gst_total, i.grand_total, i.paid_amount, i.balance_amount, i.status FROM invoices i JOIN customers c ON c.id=i.customer_id JOIN branches b ON b.id=i.branch_id WHERE i.deleted_at IS NULL AND i.status!='Cancelled'${bClause('i.branch_id')}${dClause('i.invoice_date')} ORDER BY i.invoice_date DESC`);
      break;
    case 'purchase':
      title = 'Purchase Report';
      columns = ['ref_no', 'purchase_date', 'supplier_name', 'branch_name', 'taxable_amount', 'gst_total', 'grand_total', 'paid_amount', 'balance_amount', 'status'];
      rows = all(`SELECT p.ref_no, p.purchase_date, s.name AS supplier_name, b.name AS branch_name, p.taxable_amount, ROUND(p.cgst_amount+p.sgst_amount+p.igst_amount,2) AS gst_total, p.grand_total, p.paid_amount, p.balance_amount, p.status FROM purchases p JOIN suppliers s ON s.id=p.supplier_id JOIN branches b ON b.id=p.branch_id WHERE p.doc_type='invoice' AND p.deleted_at IS NULL${bClause('p.branch_id')}${dClause('p.purchase_date')} ORDER BY p.purchase_date DESC`);
      break;
    case 'quotation':
      title = 'Quotation Report';
      columns = ['quote_no', 'quote_date', 'customer_name', 'branch_name', 'pricing_mode', 'grand_total', 'advance_amount', 'balance_payable', 'status'];
      rows = all(`SELECT q.quote_no, q.quote_date, c.name AS customer_name, b.name AS branch_name, q.pricing_mode, q.grand_total, q.advance_amount, q.balance_payable, q.status FROM quotations q JOIN customers c ON c.id=q.customer_id JOIN branches b ON b.id=q.branch_id WHERE q.deleted_at IS NULL${bClause('q.branch_id')}${dClause('q.quote_date')} ORDER BY q.quote_date DESC`);
      break;
    case 'profit':
      title = 'Profit Report';
      columns = ['period', 'sales_taxable', 'purchases_taxable', 'expenses', 'net_profit'];
      rows = all(`
        SELECT strftime('%Y-%m', invoice_date) AS period,
               ROUND(SUM(taxable_amount),2) AS sales_taxable,
               ROUND(COALESCE((SELECT SUM(taxable_amount) FROM purchases p WHERE p.doc_type='invoice' AND p.deleted_at IS NULL AND strftime('%Y-%m',p.purchase_date)=strftime('%Y-%m',i.invoice_date)${bClause('p.branch_id')}),0),2) AS purchases_taxable,
               ROUND(COALESCE((SELECT SUM(amount) FROM expenses e WHERE e.status='Approved' AND e.deleted_at IS NULL AND strftime('%Y-%m',e.expense_date)=strftime('%Y-%m',i.invoice_date)${bClause('e.branch_id')}),0),2) AS expenses,
               ROUND(SUM(taxable_amount) - COALESCE((SELECT SUM(taxable_amount) FROM purchases p WHERE p.doc_type='invoice' AND p.deleted_at IS NULL AND strftime('%Y-%m',p.purchase_date)=strftime('%Y-%m',i.invoice_date)${bClause('p.branch_id')}),0) - COALESCE((SELECT SUM(amount) FROM expenses e WHERE e.status='Approved' AND e.deleted_at IS NULL AND strftime('%Y-%m',e.expense_date)=strftime('%Y-%m',i.invoice_date)${bClause('e.branch_id')}),0),2) AS net_profit
        FROM invoices i WHERE i.deleted_at IS NULL AND i.status!='Cancelled'${bClause('i.branch_id')}${dClause('i.invoice_date')}
        GROUP BY period ORDER BY period DESC
      `);
      break;
    case 'stock':
      title = 'Stock Valuation Report';
      columns = ['sku', 'name', 'category', 'brand', 'branch_name', 'qty', 'min_stock', 'purchase_rate', 'stock_value'];
      rows = all(`SELECT p.sku, p.name, p.category, p.brand, b.name AS branch_name, bs.qty, p.min_stock, p.purchase_rate, ROUND(bs.qty * p.purchase_rate, 2) AS stock_value FROM branch_stock bs JOIN products p ON p.id=bs.product_id JOIN branches b ON b.id=bs.branch_id WHERE p.deleted_at IS NULL${bClause('bs.branch_id')} ORDER BY p.category, p.name`);
      break;
    case 'gst':
      title = 'GST Summary Report';
      columns = ['doc_type', 'doc_no', 'doc_date', 'party_name', 'taxable_amount', 'cgst', 'sgst', 'igst', 'grand_total'];
      rows = all(`
        SELECT 'Output (Sale)' AS doc_type, i.invoice_no AS doc_no, i.invoice_date AS doc_date, c.name AS party_name, i.taxable_amount, i.cgst_amount AS cgst, i.sgst_amount AS sgst, i.igst_amount AS igst, i.grand_total FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.deleted_at IS NULL AND i.status!='Cancelled'${bClause('i.branch_id')}${dClause('i.invoice_date')}
        UNION ALL
        SELECT 'Input (Purchase)' AS doc_type, p.ref_no AS doc_no, p.purchase_date AS doc_date, s.name AS party_name, p.taxable_amount, p.cgst_amount AS cgst, p.sgst_amount AS sgst, p.igst_amount AS igst, p.grand_total FROM purchases p JOIN suppliers s ON s.id=p.supplier_id WHERE p.doc_type='invoice' AND p.deleted_at IS NULL${bClause('p.branch_id')}${dClause('p.purchase_date')}
        ORDER BY doc_date DESC
      `);
      break;
    case 'expense':
      title = 'Expense Report';
      columns = ['voucher_no', 'expense_date', 'category', 'vendor_name', 'branch_name', 'payment_mode', 'amount', 'status'];
      rows = all(`SELECT e.voucher_no, e.expense_date, e.category, e.vendor_name, b.name AS branch_name, e.payment_mode, e.amount, e.status FROM expenses e JOIN branches b ON b.id=e.branch_id WHERE e.deleted_at IS NULL${bClause('e.branch_id')}${dClause('e.expense_date')} ORDER BY e.expense_date DESC`);
      break;
    case 'outstanding':
      title = 'Customer Outstanding Report';
      columns = ['name', 'phone', 'city', 'category', 'branch_name', 'total_billed', 'balance_due'];
      rows = all(`SELECT c.name, c.phone, c.city, c.category, b.name AS branch_name, COALESCE((SELECT SUM(grand_total) FROM invoices i WHERE i.customer_id=c.id AND i.deleted_at IS NULL AND i.status!='Cancelled'),0) AS total_billed, ROUND(c.opening_balance + COALESCE((SELECT SUM(balance_amount) FROM invoices i WHERE i.customer_id=c.id AND i.deleted_at IS NULL AND i.status!='Cancelled'),0),2) AS balance_due FROM customers c JOIN branches b ON b.id=c.branch_id WHERE c.deleted_at IS NULL${bClause('c.branch_id')} ORDER BY balance_due DESC`);
      break;
    case 'collection':
      title = 'Payment Collection Report';
      columns = ['receipt_no', 'payment_date', 'direction', 'party_type', 'party_name', 'ref_no', 'total_amount', 'remarks'];
      rows = all(`SELECT receipt_no, payment_date, direction, party_type, party_name, ref_no, total_amount, remarks FROM payments WHERE deleted_at IS NULL${bClause('branch_id')}${dClause('payment_date')} ORDER BY payment_date DESC`);
      break;
    case 'customer':
      title = 'Customer Analysis Report';
      columns = ['name', 'company_name', 'phone', 'gstin', 'category', 'invoices', 'total_sales', 'outstanding'];
      rows = all(`SELECT c.name, c.company_name, c.phone, c.gstin, c.category, COALESCE((SELECT COUNT(*) FROM invoices i WHERE i.customer_id=c.id AND i.deleted_at IS NULL AND i.status!='Cancelled'),0) AS invoices, COALESCE((SELECT SUM(grand_total) FROM invoices i WHERE i.customer_id=c.id AND i.deleted_at IS NULL AND i.status!='Cancelled'),0) AS total_sales, COALESCE((SELECT SUM(balance_amount) FROM invoices i WHERE i.customer_id=c.id AND i.deleted_at IS NULL AND i.status!='Cancelled'),0) AS outstanding FROM customers c WHERE c.deleted_at IS NULL${bClause('c.branch_id')} ORDER BY total_sales DESC`);
      break;
    case 'supplier':
      title = 'Supplier Analysis Report';
      columns = ['name', 'contact_person', 'phone', 'gstin', 'bills', 'total_purchased', 'payable'];
      rows = all(`SELECT s.name, s.contact_person, s.phone, s.gstin, COALESCE((SELECT COUNT(*) FROM purchases p WHERE p.supplier_id=s.id AND p.doc_type='invoice' AND p.deleted_at IS NULL),0) AS bills, COALESCE((SELECT SUM(grand_total) FROM purchases p WHERE p.supplier_id=s.id AND p.doc_type='invoice' AND p.deleted_at IS NULL),0) AS total_purchased, COALESCE((SELECT SUM(balance_amount) FROM purchases p WHERE p.supplier_id=s.id AND p.doc_type='invoice' AND p.deleted_at IS NULL),0) AS payable FROM suppliers s WHERE s.deleted_at IS NULL${bClause('s.branch_id')} ORDER BY total_purchased DESC`);
      break;
    case 'product':
      title = 'Product-wise Sales Report';
      columns = ['title', 'line_type', 'total_qty', 'total_revenue'];
      rows = all(`SELECT ii.title, ii.line_type, ROUND(SUM(ii.qty),2) AS total_qty, ROUND(SUM(ii.line_total),2) AS total_revenue FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.deleted_at IS NULL AND i.status!='Cancelled'${bClause('i.branch_id')}${dClause('i.invoice_date')} GROUP BY ii.title, ii.line_type ORDER BY total_revenue DESC`);
      break;
    case 'solar':
      title = 'Solar Project Report';
      columns = ['project_code', 'customer_name', 'capacity_kw', 'system_type', 'status', 'contract_value', 'paid_amount', 'warranty_end_date'];
      rows = all(`SELECT sp.project_code, c.name AS customer_name, sp.capacity_kw, sp.system_type, sp.status, sp.contract_value, sp.paid_amount, sp.warranty_end_date FROM solar_projects sp JOIN customers c ON c.id=sp.customer_id WHERE sp.deleted_at IS NULL${bClause('sp.branch_id')} ORDER BY sp.id DESC`);
      break;
    case 'subsidy':
      title = 'PM Surya Ghar Subsidy Report';
      columns = ['application_no', 'customer_name', 'consumer_no', 'discom', 'sanctioned_kw', 'subsidy_amount', 'subsidy_status', 'installation_status', 'inspection_status'];
      rows = all(`SELECT ps.application_no, c.name AS customer_name, ps.consumer_no, ps.discom, ps.sanctioned_kw, ps.subsidy_amount, ps.subsidy_status, ps.installation_status, ps.inspection_status FROM pm_surya_ghar ps JOIN customers c ON c.id=ps.customer_id WHERE ps.deleted_at IS NULL${bClause('ps.branch_id')} ORDER BY ps.id DESC`);
      break;
    case 'branch':
      title = 'Branch Performance Report';
      columns = ['branch_name', 'city', 'sales_total', 'purchase_total', 'expense_total', 'quotations', 'customers'];
      rows = all(`
        SELECT b.name AS branch_name, b.city,
               COALESCE((SELECT SUM(grand_total) FROM invoices i WHERE i.branch_id=b.id AND i.deleted_at IS NULL AND i.status!='Cancelled'${dClause('i.invoice_date')}),0) AS sales_total,
               COALESCE((SELECT SUM(grand_total) FROM purchases p WHERE p.branch_id=b.id AND p.doc_type='invoice' AND p.deleted_at IS NULL${dClause('p.purchase_date')}),0) AS purchase_total,
               COALESCE((SELECT SUM(amount) FROM expenses e WHERE e.branch_id=b.id AND e.status='Approved' AND e.deleted_at IS NULL${dClause('e.expense_date')}),0) AS expense_total,
               COALESCE((SELECT COUNT(*) FROM quotations q WHERE q.branch_id=b.id AND q.deleted_at IS NULL),0) AS quotations,
               COALESCE((SELECT COUNT(*) FROM customers c WHERE c.branch_id=b.id AND c.deleted_at IS NULL),0) AS customers
        FROM branches b WHERE b.deleted_at IS NULL ORDER BY sales_total DESC
      `);
      break;
    default:
      res.status(404).json({ error: 'Unknown report key.' });
      return;
  }

  if (req.query.format === 'csv') {
    const csvLines = [
      columns.map(csvEscape).join(','),
      ...rows.map((r) => columns.map((c) => csvEscape(r[c])).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="he_${key}_report.csv"`);
    res.send(csvLines.join('\n'));
    return;
  }

  res.json({ key, title, columns, rows });
});

// --- SETTINGS ---
adminRouter.get('/settings', (_req, res) => {
  res.json({ settings: getAllSettings() });
});

adminRouter.put('/settings', requirePermission('settings', 'edit'), (req, res) => {
  const incoming = req.body?.settings;
  if (!incoming || typeof incoming !== 'object') {
    res.status(400).json({ error: 'Settings object required.' });
    return;
  }
  const allowedKeys = new Set([
    'company_name', 'company_address', 'company_phone', 'company_email', 'company_website', 'company_gstin',
    'company_state', 'company_state_code', 'upi_id', 'quote_prefix', 'quote_seq', 'invoice_prefix', 'invoice_seq',
    'challan_prefix', 'challan_seq', 'purchase_prefix', 'purchase_seq', 'payment_prefix', 'payment_seq',
    'expense_prefix', 'expense_seq', 'default_terms', 'default_footer_note', 'default_pricing_mode', 'logo_upload_id',
  ]);
  transaction(() => {
    for (const [k, v] of Object.entries(incoming as Record<string, unknown>)) {
      if (allowedKeys.has(k)) setSetting(k, String(v ?? ''));
    }
  });
  logAudit({ user: req.user, module: 'settings', action: 'edit', summary: 'Updated company and ERP settings' });
  res.json({ settings: getAllSettings() });
});

// --- USERS & ROLES ---
adminRouter.get('/users', requirePermission('users', 'view'), (_req, res) => {
  const users = all(
    `SELECT u.id, u.name, u.email, u.phone, u.role_id, r.name AS role_name, u.branch_id, b.name AS branch_name, u.is_super_admin, u.active, u.created_at,
            CASE WHEN u.password_hash IS NOT NULL THEN 1 ELSE 0 END AS has_password
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN branches b ON b.id = u.branch_id
     WHERE u.deleted_at IS NULL
     ORDER BY u.id ASC`,
  );
  res.json({ users });
});

adminRouter.post('/users', requirePermission('users', 'create'), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const email = String(b.email || '').trim().toLowerCase();
  const password = String(b.password || '');
  const roleId = isValidId(b.role_id);
  if (!name || !email || !roleId) {
    res.status(400).json({ error: 'Name, email, and role are required.' });
    return;
  }
  if (password && password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters.' });
    return;
  }
  const result = run(
    `INSERT INTO users (name, email, phone, password_hash, role_id, branch_id, is_super_admin, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
    name, email, String(b.phone || '').trim(), password ? hashPassword(password) : null, roleId, b.branch_id ? Number(b.branch_id) : null, b.is_super_admin ? 1 : 0,
  );
  logAudit({ user: req.user, module: 'users', action: 'create', entityId: result.lastInsertRowid, entityRef: email, summary: `Created user ${name}` });
  res.status(201).json({ id: result.lastInsertRowid });
});

adminRouter.put('/users/:id', requirePermission('users', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const b = req.body || {};
  const password = String(b.password || '');
  if (password && password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters.' });
    return;
  }
  if (password) {
    run(
      `UPDATE users SET name = ?, phone = ?, role_id = ?, branch_id = ?, active = ?, password_hash = ? WHERE id = ? AND deleted_at IS NULL`,
      String(b.name || '').trim(), String(b.phone || '').trim(), Number(b.role_id), b.branch_id ? Number(b.branch_id) : null, b.active === false || b.active === 0 ? 0 : 1, hashPassword(password), id,
    );
  } else {
    run(
      `UPDATE users SET name = ?, phone = ?, role_id = ?, branch_id = ?, active = ? WHERE id = ? AND deleted_at IS NULL`,
      String(b.name || '').trim(), String(b.phone || '').trim(), Number(b.role_id), b.branch_id ? Number(b.branch_id) : null, b.active === false || b.active === 0 ? 0 : 1, id,
    );
  }
  logAudit({ user: req.user, module: 'users', action: 'edit', entityId: id, summary: `Updated user #${id}` });
  res.json({ ok: true });
});

adminRouter.get('/roles', requirePermission('users', 'view'), (_req, res) => {
  const roles = all<{ id: number; name: string; description: string }>('SELECT * FROM roles ORDER BY id ASC');
  const perms = all<{ role_id: number; module: string; can_view: number; can_create: number; can_edit: number; can_delete: number; can_approve: number }>('SELECT * FROM role_permissions');
  res.json({
    modules: MODULES,
    roles: roles.map((r) => ({
      ...r,
      permissions: Object.fromEntries(
        MODULES.map((m) => {
          const p = perms.find((x) => x.role_id === r.id && x.module === m);
          return [m, { view: Boolean(p?.can_view), create: Boolean(p?.can_create), edit: Boolean(p?.can_edit), delete: Boolean(p?.can_delete), approve: Boolean(p?.can_approve) }];
        }),
      ),
    })),
  });
});

adminRouter.put('/roles/:id/permissions', requirePermission('users', 'edit'), (req, res) => {
  const roleId = isValidId(req.params.id);
  if (!roleId) {
    res.status(400).json({ error: 'Invalid role ID.' });
    return;
  }
  const permissions = req.body?.permissions;
  if (!permissions || typeof permissions !== 'object') {
    res.status(400).json({ error: 'Permissions map required.' });
    return;
  }
  transaction(() => {
    for (const mod of MODULES) {
      const p = (permissions as Record<string, Record<string, boolean>>)[mod] || {};
      run(
        `INSERT INTO role_permissions (role_id, module, can_view, can_create, can_edit, can_delete, can_approve)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(role_id, module) DO UPDATE SET
           can_view = excluded.can_view, can_create = excluded.can_create, can_edit = excluded.can_edit,
           can_delete = excluded.can_delete, can_approve = excluded.can_approve`,
        roleId, mod, p.view ? 1 : 0, p.create ? 1 : 0, p.edit ? 1 : 0, p.delete ? 1 : 0, p.approve ? 1 : 0,
      );
    }
  });
  logAudit({ user: req.user, module: 'users', action: 'edit', entityId: roleId, summary: `Updated permissions for role #${roleId}` });
  res.json({ ok: true });
});

// --- AUDIT LOGS & RECYCLE BIN ---
adminRouter.get('/audit-logs', requirePermission('settings', 'view'), (req, res) => {
  const moduleFilter = String(req.query.module || '').trim();
  const where = moduleFilter && moduleFilter !== 'all' ? 'WHERE module = ?' : '';
  const params = moduleFilter && moduleFilter !== 'all' ? [moduleFilter] : [];
  res.json({ logs: all(`SELECT * FROM audit_logs ${where} ORDER BY id DESC LIMIT 200`, ...params) });
});

adminRouter.get('/recycle-bin', requirePermission('settings', 'view'), (_req, res) => {
  const tables: Array<{ table: string; label: string; refCol: string }> = [
    { table: 'quotations', label: 'Quotation', refCol: 'quote_no' },
    { table: 'invoices', label: 'Invoice', refCol: 'invoice_no' },
    { table: 'delivery_challans', label: 'Delivery Challan', refCol: 'challan_no' },
    { table: 'purchases', label: 'Purchase', refCol: 'ref_no' },
    { table: 'products', label: 'Product', refCol: 'name' },
    { table: 'customers', label: 'Customer', refCol: 'name' },
    { table: 'suppliers', label: 'Supplier', refCol: 'name' },
    { table: 'combos', label: 'Combo', refCol: 'name' },
    { table: 'expenses', label: 'Expense', refCol: 'voucher_no' },
  ];
  const items: Array<{ entity: string; label: string; id: number; ref: string; deleted_at: string }> = [];
  for (const t of tables) {
    const rows = all<{ id: number; ref: string; deleted_at: string }>(
      `SELECT id, ${t.refCol} AS ref, deleted_at FROM ${t.table} WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 50`,
    );
    for (const r of rows) {
      items.push({ entity: t.table, label: t.label, id: r.id, ref: r.ref, deleted_at: r.deleted_at });
    }
  }
  res.json({ items });
});

adminRouter.post('/recycle-bin/restore', requirePermission('settings', 'edit'), (req, res) => {
  const allowed = new Set(['quotations', 'invoices', 'delivery_challans', 'purchases', 'products', 'customers', 'suppliers', 'combos', 'expenses']);
  const entity = String(req.body?.entity || '');
  const id = isValidId(req.body?.id);
  if (!allowed.has(entity) || !id) {
    res.status(400).json({ error: 'Invalid restore request.' });
    return;
  }
  run(`UPDATE ${entity} SET deleted_at = NULL WHERE id = ?`, id);
  logAudit({ user: req.user, module: 'settings', action: 'restore', entityId: id, entityRef: entity, summary: `Restored ${entity} #${id}` });
  res.json({ ok: true });
});

// --- UPLOADS ---
adminRouter.post('/uploads', (req, res) => {
  try {
    const saved = saveBase64Upload({
      dataUrl: String(req.body?.data_url || ''),
      originalName: String(req.body?.original_name || 'upload.png'),
      category: String(req.body?.category || 'general'),
      userId: req.user?.id ?? null,
    });
    res.status(201).json({ upload: saved });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

adminRouter.get('/uploads/:id', (req, res) => {
  const row = get<{ id: string; stored_name: string; mime_type: string; original_name: string }>(
    'SELECT id, stored_name, mime_type, original_name FROM uploads WHERE id = ?',
    String(req.params.id),
  );
  if (!row) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  const fullPath = resolveUploadFilePath(row.stored_name);
  if (!fullPath) {
    res.status(404).json({ error: 'File missing on disk.' });
    return;
  }
  res.setHeader('Content-Type', row.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(fullPath);
});

// --- BACKUP & MYSQL SCHEMA ---
const BACKUP_TABLES = [
  'settings', 'branches', 'roles', 'role_permissions', 'products', 'branch_stock', 'stock_movements',
  'combos', 'combo_items', 'combo_versions', 'customers', 'customer_followups', 'suppliers', 'bank_accounts',
  'quotations', 'quotation_items', 'invoices', 'invoice_items', 'delivery_challans', 'delivery_challan_items',
  'sales_returns', 'purchases', 'purchase_items', 'purchase_returns', 'payments', 'expense_categories',
  'expenses', 'accounting_entries', 'solar_projects', 'pm_surya_ghar', 'employees', 'attendance', 'leaves',
  'salary_advances', 'salary_payments',
];

adminRouter.get('/backup/export', requirePermission('settings', 'view'), (_req, res) => {
  const data: Record<string, Record<string, unknown>[]> = {};
  for (const t of BACKUP_TABLES) {
    data[t] = all(`SELECT * FROM ${t}`);
  }
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="hussain_erp_backup_${new Date().toISOString().slice(0, 10)}.json"`);
  res.send(JSON.stringify({ app: 'Hussain Enterprise ERP', exported_at: new Date().toISOString(), tables: data }));
});

adminRouter.post('/backup/restore', requirePermission('settings', 'delete'), (req, res) => {
  const tables = req.body?.tables;
  if (!tables || typeof tables !== 'object') {
    res.status(400).json({ error: 'Invalid backup payload.' });
    return;
  }
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    transaction(() => {
      for (const t of BACKUP_TABLES) {
        if (!Array.isArray((tables as Record<string, unknown>)[t])) continue;
        const rows = (tables as Record<string, Record<string, unknown>[]>)[t];
        const validCols = new Set(all<{ name: string }>(`PRAGMA table_info(${t})`).map((c) => c.name));
        run(`DELETE FROM ${t}`);
        for (const row of rows) {
          const cols = Object.keys(row).filter((k) => validCols.has(k));
          if (cols.length === 0) continue;
          const sql = `INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
          run(sql, ...cols.map((c) => row[c] ?? null));
        }
      }
    });
    logAudit({ user: req.user, module: 'settings', action: 'restore', summary: 'Restored ERP database from JSON backup' });
    res.json({ ok: true });
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
});

adminRouter.post('/admin/launch-reset', requirePermission('settings', 'delete'), (req, res) => {
  if (!req.user?.is_super_admin) {
    res.status(403).json({ error: 'Only the Super Admin can run Launch Reset.' });
    return;
  }
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    transaction(() => {
      // Zero all branch stock and clear stock history
      run('UPDATE branch_stock SET qty = 0');
      run('DELETE FROM stock_movements');

      // Clear customer/supplier linked records and parties
      const clearTables = [
        'customer_followups',
        'solar_projects',
        'pm_surya_ghar',
        'delivery_challan_items',
        'delivery_challans',
        'sales_returns',
        'invoice_items',
        'invoices',
        'quotation_items',
        'quotations',
        'purchase_returns',
        'purchase_items',
        'purchases',
        'payments',
        'customers',
        'suppliers',
      ];
      for (const t of clearTables) {
        run(`DELETE FROM ${t}`);
        try {
          run(`DELETE FROM sqlite_sequence WHERE name = ?`, t);
        } catch { /* ignore */ }
      }

      // Remove party/trade accounting entries and recalculate bank balances
      run(
        `DELETE FROM accounting_entries
         WHERE party_type IN ('customer', 'supplier')
            OR ref_type IN ('invoice', 'purchase', 'payment', 'sales_return', 'purchase_return')`,
      );
      const banks = all<{ id: number }>('SELECT id FROM bank_accounts');
      for (const b of banks) recalcBankBalance(b.id);

      // Reset trade document sequences for clean launch numbering
      for (const seqKey of ['quote_seq', 'invoice_seq', 'challan_seq', 'purchase_seq', 'payment_seq', 'project_seq']) {
        setSetting(seqKey, '1');
      }
    });
    logAudit({
      user: req.user,
      module: 'settings',
      action: 'launch_reset',
      summary: 'Reset all stock to 0 and cleared customers, suppliers, and demo transactions for launch',
    });
    res.json({ ok: true });
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
});

adminRouter.get('/mysql-schema', requirePermission('settings', 'view'), (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hussain_erp_mysql8.sql"');
  res.send(MYSQL_SCHEMA_SQL);
});
