import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'hussain_erp.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

function toPlain<T>(row: Record<string, unknown>): T {
  const obj: Record<string, unknown> = {};
  for (const k of Object.keys(row)) {
    obj[k] = row[k];
  }
  return obj as T;
}

export function all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
  const stmt = db.prepare(sql);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return stmt.all(...(params as any[])).map((r) => toPlain<T>(r));
}

export function get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
  const stmt = db.prepare(sql);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = stmt.get(...(params as any[]));
  return r ? toPlain<T>(r) : undefined;
}

export function run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number } {
  const stmt = db.prepare(sql);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = stmt.run(...(params as any[]));
  return { changes: Number(res.changes), lastInsertRowid: Number(res.lastInsertRowid) };
}

let txDepth = 0;
export function transaction<T>(fn: () => T): T {
  const isOuter = txDepth === 0;
  txDepth += 1;
  if (isOuter) db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    if (isOuter) db.exec('COMMIT;');
    return result;
  } catch (err) {
    if (isOuter) {
      try { db.exec('ROLLBACK;'); } catch { /* ignore */ }
    }
    throw err;
  } finally {
    txDepth -= 1;
  }
}

export function getAllSettings(): Record<string, string> {
  const rows = all<{ key: string; value: string }>('SELECT key, value FROM settings');
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

export function setSetting(key: string, value: string): void {
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}

export function getFinancialYear(dateIso?: string): string {
  const d = dateIso ? new Date(`${dateIso}T00:00:00`) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  if (month >= 4) {
    return `${year}-${String(year + 1).slice(-2)}`;
  }
  return `${year - 1}-${String(year).slice(-2)}`;
}

export function nextSequence(seqKey: string, prefix: string, pad = 4): string {
  return transaction(() => {
    const row = get<{ value: string }>('SELECT value FROM settings WHERE key = ?', seqKey);
    const current = Math.max(1, Number(row?.value) || 1);
    const next = current + 1;
    setSetting(seqKey, String(next));
    return `${prefix}${String(current).padStart(pad, '0')}`;
  });
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS branches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT 'Assam',
      state_code TEXT NOT NULL DEFAULT '18',
      pin TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      is_head_office INTEGER NOT NULL DEFAULT 0,
      cash_opening_balance REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL,
      module TEXT NOT NULL,
      can_view INTEGER NOT NULL DEFAULT 0,
      can_create INTEGER NOT NULL DEFAULT 0,
      can_edit INTEGER NOT NULL DEFAULT 0,
      can_delete INTEGER NOT NULL DEFAULT 0,
      can_approve INTEGER NOT NULL DEFAULT 0,
      UNIQUE(role_id, module),
      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT,
      role_id INTEGER NOT NULL,
      branch_id INTEGER,
      is_super_admin INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (role_id) REFERENCES roles(id),
      FOREIGN KEY (branch_id) REFERENCES branches(id)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      category TEXT NOT NULL DEFAULT 'general',
      uploaded_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      branch_id INTEGER,
      module TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_id INTEGER,
      entity_ref TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      brand TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT 'Nos',
      hsn_code TEXT NOT NULL DEFAULT '',
      gst_rate REAL NOT NULL DEFAULT 5,
      purchase_rate REAL NOT NULL DEFAULT 0,
      wholesale_rate REAL NOT NULL DEFAULT 0,
      retail_rate REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 5,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS branch_stock (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      qty REAL NOT NULL DEFAULT 0,
      reserved_qty REAL NOT NULL DEFAULT 0,
      damaged_qty REAL NOT NULL DEFAULT 0,
      UNIQUE(branch_id, product_id),
      FOREIGN KEY (branch_id) REFERENCES branches(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER NOT NULL,
      target_branch_id INTEGER,
      product_id INTEGER NOT NULL,
      movement_type TEXT NOT NULL,
      qty REAL NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      ref_type TEXT NOT NULL DEFAULT 'manual',
      ref_id INTEGER,
      ref_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS combos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'On-grid',
      capacity_kw REAL NOT NULL DEFAULT 3,
      description TEXT NOT NULL DEFAULT '',
      selling_price REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 5,
      version INTEGER NOT NULL DEFAULT 1,
      default_items_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS combo_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      combo_id INTEGER NOT NULL,
      product_id INTEGER,
      item_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      brand TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      qty REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'Nos',
      rate REAL NOT NULL DEFAULT 0,
      discount_pct REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 5,
      is_optional INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (combo_id) REFERENCES combos(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS combo_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      combo_id INTEGER NOT NULL,
      version INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      selling_price REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 5,
      items_json TEXT NOT NULL DEFAULT '[]',
      changed_by_name TEXT NOT NULL DEFAULT 'System',
      change_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (combo_id) REFERENCES combos(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      company_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      alt_phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT 'Assam',
      state_code TEXT NOT NULL DEFAULT '18',
      gstin TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Retail',
      opening_balance REAL NOT NULL DEFAULT 0,
      credit_limit REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (branch_id) REFERENCES branches(id)
    );

    CREATE TABLE IF NOT EXISTS customer_followups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      branch_id INTEGER NOT NULL,
      quotation_id INTEGER,
      followup_date TEXT NOT NULL,
      followup_time TEXT NOT NULL DEFAULT '10:30',
      mode TEXT NOT NULL DEFAULT 'Call',
      summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      assigned_to TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      contact_person TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT 'Assam',
      state_code TEXT NOT NULL DEFAULT '18',
      gstin TEXT NOT NULL DEFAULT '',
      bank_name TEXT NOT NULL DEFAULT '',
      account_name TEXT NOT NULL DEFAULT '',
      account_no TEXT NOT NULL DEFAULT '',
      ifsc TEXT NOT NULL DEFAULT '',
      opening_balance REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (branch_id) REFERENCES branches(id)
    );

    CREATE TABLE IF NOT EXISTS bank_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER NOT NULL,
      bank_name TEXT NOT NULL,
      account_name TEXT NOT NULL,
      branch_name TEXT NOT NULL DEFAULT '',
      account_no TEXT NOT NULL,
      ifsc TEXT NOT NULL,
      upi_id TEXT NOT NULL DEFAULT '',
      opening_balance REAL NOT NULL DEFAULT 0,
      current_balance REAL NOT NULL DEFAULT 0,
      show_on_quote INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      FOREIGN KEY (branch_id) REFERENCES branches(id)
    );

    CREATE TABLE IF NOT EXISTS quotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quote_no TEXT NOT NULL UNIQUE,
      branch_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      quote_date TEXT NOT NULL,
      valid_until TEXT NOT NULL DEFAULT '',
      expected_delivery TEXT NOT NULL DEFAULT '',
      pricing_mode TEXT NOT NULL DEFAULT 'inclusive',
      tax_type TEXT NOT NULL DEFAULT 'cgst_sgst',
      status TEXT NOT NULL DEFAULT 'Draft',
      item_subtotal REAL NOT NULL DEFAULT 0,
      bundle_subtotal REAL NOT NULL DEFAULT 0,
      combo_subtotal REAL NOT NULL DEFAULT 0,
      line_discount_total REAL NOT NULL DEFAULT 0,
      overall_discount_type TEXT NOT NULL DEFAULT 'flat',
      overall_discount_value REAL NOT NULL DEFAULT 0,
      overall_discount_amount REAL NOT NULL DEFAULT 0,
      taxable_amount REAL NOT NULL DEFAULT 0,
      cgst_amount REAL NOT NULL DEFAULT 0,
      sgst_amount REAL NOT NULL DEFAULT 0,
      igst_amount REAL NOT NULL DEFAULT 0,
      transport_charge REAL NOT NULL DEFAULT 0,
      installation_charge REAL NOT NULL DEFAULT 0,
      other_charge REAL NOT NULL DEFAULT 0,
      manual_adjustment REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      advance_amount REAL NOT NULL DEFAULT 0,
      balance_payable REAL NOT NULL DEFAULT 0,
      terms_text TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      footer_note TEXT NOT NULL DEFAULT '',
      converted_invoice_id INTEGER,
      created_by INTEGER,
      created_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (branch_id) REFERENCES branches(id),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS quotation_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quotation_id INTEGER NOT NULL,
      line_type TEXT NOT NULL DEFAULT 'normal',
      product_id INTEGER,
      combo_id INTEGER,
      combo_version_snapshot INTEGER,
      is_combo_customized INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      brand TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      hsn_code TEXT NOT NULL DEFAULT '',
      qty REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'Nos',
      rate REAL NOT NULL DEFAULT 0,
      discount_pct REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 5,
      taxable_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      child_items_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      branch_id INTEGER NOT NULL,
      quotation_id INTEGER,
      customer_id INTEGER NOT NULL,
      invoice_date TEXT NOT NULL,
      due_date TEXT NOT NULL DEFAULT '',
      sale_type TEXT NOT NULL DEFAULT 'gst',
      pricing_mode TEXT NOT NULL DEFAULT 'inclusive',
      tax_type TEXT NOT NULL DEFAULT 'cgst_sgst',
      status TEXT NOT NULL DEFAULT 'Unpaid',
      item_subtotal REAL NOT NULL DEFAULT 0,
      bundle_subtotal REAL NOT NULL DEFAULT 0,
      combo_subtotal REAL NOT NULL DEFAULT 0,
      line_discount_total REAL NOT NULL DEFAULT 0,
      overall_discount_type TEXT NOT NULL DEFAULT 'flat',
      overall_discount_value REAL NOT NULL DEFAULT 0,
      overall_discount_amount REAL NOT NULL DEFAULT 0,
      taxable_amount REAL NOT NULL DEFAULT 0,
      cgst_amount REAL NOT NULL DEFAULT 0,
      sgst_amount REAL NOT NULL DEFAULT 0,
      igst_amount REAL NOT NULL DEFAULT 0,
      transport_charge REAL NOT NULL DEFAULT 0,
      installation_charge REAL NOT NULL DEFAULT 0,
      other_charge REAL NOT NULL DEFAULT 0,
      manual_adjustment REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance_amount REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      terms_text TEXT NOT NULL DEFAULT '',
      audit_history_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER,
      created_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (branch_id) REFERENCES branches(id),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      line_type TEXT NOT NULL DEFAULT 'normal',
      product_id INTEGER,
      combo_id INTEGER,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      brand TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      hsn_code TEXT NOT NULL DEFAULT '',
      qty REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'Nos',
      rate REAL NOT NULL DEFAULT 0,
      discount_pct REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 5,
      taxable_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      child_items_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS delivery_challans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challan_no TEXT NOT NULL UNIQUE,
      branch_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      invoice_id INTEGER,
      quotation_id INTEGER,
      challan_date TEXT NOT NULL,
      dispatch_date TEXT NOT NULL DEFAULT '',
      vehicle_no TEXT NOT NULL DEFAULT '',
      deliver_to_address TEXT NOT NULL DEFAULT '',
      driver_name TEXT NOT NULL DEFAULT '',
      transport_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Draft',
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (branch_id) REFERENCES branches(id),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS delivery_challan_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challan_id INTEGER NOT NULL,
      line_type TEXT NOT NULL DEFAULT 'normal',
      product_id INTEGER,
      combo_id INTEGER,
      title TEXT NOT NULL,
      hsn_code TEXT NOT NULL DEFAULT '',
      qty REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'Nos',
      child_items_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (challan_id) REFERENCES delivery_challans(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sales_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_no TEXT NOT NULL UNIQUE,
      invoice_id INTEGER NOT NULL,
      branch_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      return_date TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ref_no TEXT NOT NULL UNIQUE,
      doc_type TEXT NOT NULL DEFAULT 'invoice',
      branch_id INTEGER NOT NULL,
      supplier_id INTEGER NOT NULL,
      purchase_date TEXT NOT NULL,
      due_date TEXT NOT NULL DEFAULT '',
      supplier_invoice_no TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Received',
      taxable_amount REAL NOT NULL DEFAULT 0,
      cgst_amount REAL NOT NULL DEFAULT 0,
      sgst_amount REAL NOT NULL DEFAULT 0,
      igst_amount REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance_amount REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (branch_id) REFERENCES branches(id),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      product_id INTEGER,
      title TEXT NOT NULL,
      hsn_code TEXT NOT NULL DEFAULT '',
      qty REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'Nos',
      rate REAL NOT NULL DEFAULT 0,
      gst_rate REAL NOT NULL DEFAULT 5,
      taxable_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS purchase_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_no TEXT NOT NULL UNIQUE,
      purchase_id INTEGER NOT NULL,
      branch_id INTEGER NOT NULL,
      supplier_id INTEGER NOT NULL,
      return_date TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      branch_id INTEGER NOT NULL,
      direction TEXT NOT NULL DEFAULT 'in',
      party_type TEXT NOT NULL DEFAULT 'customer',
      party_id INTEGER,
      party_name TEXT NOT NULL DEFAULT '',
      invoice_id INTEGER,
      purchase_id INTEGER,
      ref_no TEXT NOT NULL DEFAULT '',
      payment_date TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      splits_json TEXT NOT NULL DEFAULT '[]',
      remarks TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS expense_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_default INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_no TEXT NOT NULL UNIQUE,
      branch_id INTEGER NOT NULL,
      expense_date TEXT NOT NULL,
      category TEXT NOT NULL,
      vendor_name TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      payment_mode TEXT NOT NULL DEFAULT 'Cash',
      bank_account_id INTEGER,
      reference_no TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Approved',
      receipt_upload_id TEXT,
      approved_by INTEGER,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS accounting_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_no TEXT NOT NULL,
      branch_id INTEGER NOT NULL,
      entry_date TEXT NOT NULL,
      voucher_type TEXT NOT NULL,
      debit_account TEXT NOT NULL,
      credit_account TEXT NOT NULL,
      party_type TEXT,
      party_id INTEGER,
      bank_account_id INTEGER,
      payment_mode TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      narration TEXT NOT NULL DEFAULT '',
      ref_type TEXT NOT NULL DEFAULT '',
      ref_id INTEGER,
      ref_no TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS solar_projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_code TEXT NOT NULL UNIQUE,
      branch_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      quotation_id INTEGER,
      capacity_kw REAL NOT NULL DEFAULT 3,
      system_type TEXT NOT NULL DEFAULT 'On-Grid',
      panel_brand TEXT NOT NULL DEFAULT '',
      inverter_brand TEXT NOT NULL DEFAULT '',
      battery_details TEXT NOT NULL DEFAULT '',
      survey_date TEXT NOT NULL DEFAULT '',
      survey_notes TEXT NOT NULL DEFAULT '',
      install_start_date TEXT NOT NULL DEFAULT '',
      install_completion_date TEXT NOT NULL DEFAULT '',
      team_lead TEXT NOT NULL DEFAULT '',
      team_members TEXT NOT NULL DEFAULT '',
      allocated_materials_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'Lead',
      contract_value REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      warranty_panel_yrs INTEGER NOT NULL DEFAULT 25,
      warranty_inverter_yrs INTEGER NOT NULL DEFAULT 5,
      warranty_end_date TEXT NOT NULL DEFAULT '',
      docs_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS pm_surya_ghar (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      project_id INTEGER,
      consumer_no TEXT NOT NULL,
      application_no TEXT NOT NULL UNIQUE,
      discom TEXT NOT NULL DEFAULT 'APDCL',
      vendor_name TEXT NOT NULL DEFAULT 'Hussain Enterprise',
      sanctioned_kw REAL NOT NULL DEFAULT 3,
      bank_name TEXT NOT NULL DEFAULT '',
      account_no TEXT NOT NULL DEFAULT '',
      ifsc TEXT NOT NULL DEFAULT '',
      loan_applied INTEGER NOT NULL DEFAULT 0,
      loan_bank TEXT NOT NULL DEFAULT '',
      loan_amount REAL NOT NULL DEFAULT 0,
      loan_status TEXT NOT NULL DEFAULT 'Not Applied',
      subsidy_amount REAL NOT NULL DEFAULT 78000,
      subsidy_status TEXT NOT NULL DEFAULT 'Pending',
      installation_status TEXT NOT NULL DEFAULT 'Pending',
      inspection_status TEXT NOT NULL DEFAULT 'Pending',
      payment_status TEXT NOT NULL DEFAULT 'Pending',
      docs_json TEXT NOT NULL DEFAULT '[]',
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      emp_code TEXT NOT NULL UNIQUE,
      branch_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT 'Sales',
      designation TEXT NOT NULL DEFAULT '',
      join_date TEXT NOT NULL DEFAULT '',
      basic_salary REAL NOT NULL DEFAULT 0,
      hra REAL NOT NULL DEFAULT 0,
      allowances REAL NOT NULL DEFAULT 0,
      bank_account TEXT NOT NULL DEFAULT '',
      ifsc TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      branch_id INTEGER NOT NULL,
      work_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Present',
      check_in TEXT NOT NULL DEFAULT '09:30',
      check_out TEXT NOT NULL DEFAULT '18:30',
      notes TEXT NOT NULL DEFAULT '',
      UNIQUE(employee_id, work_date)
    );

    CREATE TABLE IF NOT EXISTS leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      leave_type TEXT NOT NULL DEFAULT 'Casual',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      days REAL NOT NULL DEFAULT 1,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      approved_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS salary_advances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      branch_id INTEGER NOT NULL,
      advance_date TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      payment_mode TEXT NOT NULL DEFAULT 'Cash',
      bank_account_id INTEGER,
      reason TEXT NOT NULL DEFAULT '',
      deducted INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS salary_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      branch_id INTEGER NOT NULL,
      pay_month TEXT NOT NULL,
      pay_date TEXT NOT NULL,
      basic_salary REAL NOT NULL DEFAULT 0,
      allowances REAL NOT NULL DEFAULT 0,
      bonus REAL NOT NULL DEFAULT 0,
      advance_deduction REAL NOT NULL DEFAULT 0,
      other_deduction REAL NOT NULL DEFAULT 0,
      net_salary REAL NOT NULL DEFAULT 0,
      payment_mode TEXT NOT NULL DEFAULT 'Bank Transfer',
      bank_account_id INTEGER,
      remarks TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_quotations_branch_date ON quotations(branch_id, quote_date);
    CREATE INDEX IF NOT EXISTS idx_invoices_branch_date ON invoices(branch_id, invoice_date);
    CREATE INDEX IF NOT EXISTS idx_challans_branch_date ON delivery_challans(branch_id, challan_date);
    CREATE INDEX IF NOT EXISTS idx_purchases_branch_date ON purchases(branch_id, purchase_date);
    CREATE INDEX IF NOT EXISTS idx_entries_branch_date ON accounting_entries(branch_id, entry_date);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_prod ON stock_movements(product_id, created_at);
  `);
}
