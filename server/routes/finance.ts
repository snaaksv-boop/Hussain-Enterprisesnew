import { Router } from 'express';
import { all, get, nextSequence, run, transaction } from '../db.ts';
import { bankAccountLabel, postAccountingEntry, recalcBankBalance, round2 } from '../calc.ts';
import { hasPermission, isValidId, logAudit, requireAuth, requirePermission, resolveBranchScope, resolveWriteBranch, saveBase64Upload } from '../security.ts';

export const financeRouter = Router();
financeRouter.use(requireAuth);

// --- BANK ACCOUNTS ---
financeRouter.get('/banks', (req, res) => {
  const allForQuote = req.query.all_for_quote === '1';
  if (!allForQuote && !hasPermission(req.user, 'accounting', 'view') && !hasPermission(req.user, 'payments', 'view') && !hasPermission(req.user, 'settings', 'view')) {
    res.status(403).json({ error: 'Permission denied.' });
    return;
  }
  const banks = all(
    `SELECT ba.*, b.name AS branch_label
     FROM bank_accounts ba
     JOIN branches b ON b.id = ba.branch_id
     WHERE ba.deleted_at IS NULL
     ORDER BY ba.show_on_quote DESC, ba.id ASC`,
  );
  res.json({ banks });
});

financeRouter.post('/banks', requirePermission('accounting', 'create'), (req, res) => {
  const b = req.body || {};
  const bankName = String(b.bank_name || '').trim();
  const accountNo = String(b.account_no || '').trim();
  if (!bankName || !accountNo) {
    res.status(400).json({ error: 'Bank name and account number are required.' });
    return;
  }
  const branchId = resolveWriteBranch(req);
  const opening = round2(Number(b.opening_balance) || 0);
  const result = run(
    `INSERT INTO bank_accounts (branch_id, bank_name, account_name, branch_name, account_no, ifsc, upi_id, opening_balance, current_balance, show_on_quote, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    branchId,
    bankName,
    String(b.account_name || 'Hussain Enterprise').trim(),
    String(b.branch_name || '').trim(),
    accountNo,
    String(b.ifsc || '').trim().toUpperCase(),
    String(b.upi_id || '').trim(),
    opening,
    opening,
    b.show_on_quote ? 1 : 0,
  );
  logAudit({ user: req.user, branchId, module: 'accounting', action: 'create', entityId: result.lastInsertRowid, entityRef: bankName, summary: `Added bank account ${bankName} (${accountNo})` });
  res.status(201).json({ bank: get('SELECT * FROM bank_accounts WHERE id = ?', result.lastInsertRowid) });
});

financeRouter.put('/banks/:id', requirePermission('accounting', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid bank ID.' });
    return;
  }
  const b = req.body || {};
  run(
    `UPDATE bank_accounts
     SET bank_name = ?, account_name = ?, branch_name = ?, account_no = ?, ifsc = ?, upi_id = ?, opening_balance = ?, show_on_quote = ?, active = ?
     WHERE id = ? AND deleted_at IS NULL`,
    String(b.bank_name || '').trim(),
    String(b.account_name || '').trim(),
    String(b.branch_name || '').trim(),
    String(b.account_no || '').trim(),
    String(b.ifsc || '').trim().toUpperCase(),
    String(b.upi_id || '').trim(),
    round2(Number(b.opening_balance) || 0),
    b.show_on_quote ? 1 : 0,
    b.active === false || b.active === 0 ? 0 : 1,
    id,
  );
  recalcBankBalance(id);
  res.json({ bank: get('SELECT * FROM bank_accounts WHERE id = ?', id) });
});

financeRouter.delete('/banks/:id', requirePermission('accounting', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid bank ID.' });
    return;
  }
  run(`UPDATE bank_accounts SET deleted_at = datetime('now') WHERE id = ?`, id);
  res.json({ ok: true });
});

// --- EXPENSE CATEGORIES & EXPENSES ---
financeRouter.get('/expense-categories', requirePermission('expenses', 'view'), (_req, res) => {
  res.json({ categories: all('SELECT * FROM expense_categories ORDER BY name ASC') });
});

financeRouter.post('/expense-categories', requirePermission('expenses', 'create'), (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Category name is required.' });
    return;
  }
  run('INSERT OR IGNORE INTO expense_categories (name, is_default) VALUES (?, 0)', name);
  res.status(201).json({ categories: all('SELECT * FROM expense_categories ORDER BY name ASC') });
});

financeRouter.get('/expenses', requirePermission('expenses', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const category = String(req.query.category || '').trim();
  const status = String(req.query.status || '').trim();
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  const where = ['e.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (scope) {
    where.push('e.branch_id = ?');
    params.push(scope);
  }
  if (category && category !== 'all') {
    where.push('e.category = ?');
    params.push(category);
  }
  if (status && status !== 'all') {
    where.push('e.status = ?');
    params.push(status);
  }
  if (from) {
    where.push('e.expense_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('e.expense_date <= ?');
    params.push(to);
  }
  const expenses = all(
    `SELECT e.*, b.name AS branch_name, ba.bank_name
     FROM expenses e
     JOIN branches b ON b.id = e.branch_id
     LEFT JOIN bank_accounts ba ON ba.id = e.bank_account_id
     WHERE ${where.join(' AND ')}
     ORDER BY e.expense_date DESC, e.id DESC`,
    ...params,
  );
  res.json({ expenses });
});

financeRouter.post('/expenses', requirePermission('expenses', 'create'), (req, res) => {
  const b = req.body || {};
  const amount = round2(Number(b.amount) || 0);
  const category = String(b.category || 'Miscellaneous').trim();
  if (amount <= 0) {
    res.status(400).json({ error: 'Amount must be greater than zero.' });
    return;
  }
  const branchId = resolveWriteBranch(req);
  const expenseDate = String(b.expense_date || new Date().toISOString().slice(0, 10));
  const paymentMode = String(b.payment_mode || 'Cash');
  const bankId = b.bank_account_id ? Number(b.bank_account_id) : null;
  const status = hasPermission(req.user, 'expenses', 'approve') && b.auto_approve !== false ? 'Approved' : 'Pending';

  let receiptUploadId: string | null = b.receipt_upload_id ? String(b.receipt_upload_id) : null;
  if (b.receipt_data_url && typeof b.receipt_data_url === 'string') {
    try {
      const saved = saveBase64Upload({
        dataUrl: b.receipt_data_url,
        originalName: String(b.receipt_name || 'receipt.jpg'),
        category: 'expense_receipt',
        userId: req.user?.id ?? null,
      });
      receiptUploadId = saved.id;
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }
  }

  const out = transaction(() => {
    run('INSERT OR IGNORE INTO expense_categories (name, is_default) VALUES (?, 0)', category);
    const voucherNo = nextSequence('expense_seq', 'EXP-', 4);
    const result = run(
      `INSERT INTO expenses (voucher_no, branch_id, expense_date, category, vendor_name, amount, payment_mode, bank_account_id, reference_no, description, status, receipt_upload_id, approved_by, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      voucherNo,
      branchId,
      expenseDate,
      category,
      String(b.vendor_name || '').trim(),
      amount,
      paymentMode,
      bankId,
      String(b.reference_no || '').trim(),
      String(b.description || '').trim(),
      status,
      receiptUploadId,
      status === 'Approved' ? req.user?.id ?? null : null,
      req.user?.id ?? null,
    );
    if (status === 'Approved') {
      let creditAcc = 'Cash in Hand';
      if (paymentMode !== 'Cash' && bankId) {
        const bank = get<{ id: number; bank_name: string }>('SELECT id, bank_name FROM bank_accounts WHERE id = ?', bankId);
        if (bank) creditAcc = bankAccountLabel(bank.id, bank.bank_name);
      }
      postAccountingEntry({
        entryNo: voucherNo,
        branchId,
        entryDate: expenseDate,
        voucherType: 'Expense',
        debitAccount: `Expense - ${category}`,
        creditAccount: creditAcc,
        bankAccountId: paymentMode !== 'Cash' ? bankId : null,
        paymentMode,
        amount,
        narration: String(b.description || `${category} expense`),
        refType: 'expense',
        refId: result.lastInsertRowid,
        refNo: voucherNo,
        userId: req.user?.id ?? null,
      });
    }
    logAudit({ user: req.user, branchId, module: 'expenses', action: 'create', entityId: result.lastInsertRowid, entityRef: voucherNo, summary: `Recorded expense ${voucherNo} (${category}) ₹${amount}` });
    return get('SELECT * FROM expenses WHERE id = ?', result.lastInsertRowid);
  });
  res.status(201).json({ expense: out });
});

financeRouter.patch('/expenses/:id/approval', requirePermission('expenses', 'approve'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid expense ID.' });
    return;
  }
  const decision = String(req.body?.status || 'Approved');
  if (!['Approved', 'Rejected'].includes(decision)) {
    res.status(400).json({ error: 'Status must be Approved or Rejected.' });
    return;
  }
  const exp = get<{ id: number; voucher_no: string; branch_id: number; expense_date: string; category: string; amount: number; payment_mode: string; bank_account_id: number | null; description: string; status: string }>(
    'SELECT * FROM expenses WHERE id = ? AND deleted_at IS NULL',
    id,
  );
  if (!exp) {
    res.status(404).json({ error: 'Expense not found.' });
    return;
  }
  transaction(() => {
    run('UPDATE expenses SET status = ?, approved_by = ? WHERE id = ?', decision, req.user?.id ?? null, id);
    if (decision === 'Approved' && exp.status !== 'Approved') {
      let creditAcc = 'Cash in Hand';
      if (exp.payment_mode !== 'Cash' && exp.bank_account_id) {
        const bank = get<{ id: number; bank_name: string }>('SELECT id, bank_name FROM bank_accounts WHERE id = ?', exp.bank_account_id);
        if (bank) creditAcc = bankAccountLabel(bank.id, bank.bank_name);
      }
      postAccountingEntry({
        entryNo: exp.voucher_no,
        branchId: exp.branch_id,
        entryDate: exp.expense_date,
        voucherType: 'Expense',
        debitAccount: `Expense - ${exp.category}`,
        creditAccount: creditAcc,
        bankAccountId: exp.payment_mode !== 'Cash' ? exp.bank_account_id : null,
        paymentMode: exp.payment_mode,
        amount: exp.amount,
        narration: exp.description || `${exp.category} expense`,
        refType: 'expense',
        refId: exp.id,
        refNo: exp.voucher_no,
        userId: req.user?.id ?? null,
      });
    }
  });
  logAudit({ user: req.user, module: 'expenses', action: 'approve', entityId: id, entityRef: exp.voucher_no, summary: `${decision} expense ${exp.voucher_no}` });
  res.json({ expense: get('SELECT * FROM expenses WHERE id = ?', id) });
});

financeRouter.delete('/expenses/:id', requirePermission('expenses', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid expense ID.' });
    return;
  }
  run(`UPDATE expenses SET deleted_at = datetime('now') WHERE id = ?`, id);
  run(`UPDATE accounting_entries SET deleted_at = datetime('now') WHERE ref_type = 'expense' AND ref_id = ?`, id);
  const exp = get<{ bank_account_id: number | null }>('SELECT bank_account_id FROM expenses WHERE id = ?', id);
  if (exp?.bank_account_id) recalcBankBalance(exp.bank_account_id);
  res.json({ ok: true });
});

// --- ACCOUNTING BOOKS, VOUCHERS & STATEMENTS ---
financeRouter.get('/accounting/entries', requirePermission('accounting', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const voucherType = String(req.query.voucher_type || '').trim();
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  const account = String(req.query.account || '').trim();
  const where = ['ae.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (scope) {
    where.push('ae.branch_id = ?');
    params.push(scope);
  }
  if (voucherType && voucherType !== 'all') {
    where.push('ae.voucher_type = ?');
    params.push(voucherType);
  }
  if (from) {
    where.push('ae.entry_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('ae.entry_date <= ?');
    params.push(to);
  }
  if (account) {
    where.push('(ae.debit_account LIKE ? OR ae.credit_account LIKE ?)');
    params.push(`%${account}%`, `%${account}%`);
  }
  const entries = all(
    `SELECT ae.*, b.name AS branch_name
     FROM accounting_entries ae
     JOIN branches b ON b.id = ae.branch_id
     WHERE ${where.join(' AND ')}
     ORDER BY ae.entry_date DESC, ae.id DESC
     LIMIT 500`,
    ...params,
  );
  res.json({ entries });
});

financeRouter.get('/accounting/cash-book', requirePermission('accounting', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const bWhere = scope ? 'AND id = ?' : '';
  const bParams = scope ? [scope] : [];
  const opening = get<{ total: number }>(`SELECT COALESCE(SUM(cash_opening_balance), 0) AS total FROM branches WHERE deleted_at IS NULL ${bWhere}`, ...bParams)?.total || 0;
  const where = ['deleted_at IS NULL', `(debit_account = 'Cash in Hand' OR credit_account = 'Cash in Hand')`];
  const params: unknown[] = [];
  if (scope) {
    where.push('branch_id = ?');
    params.push(scope);
  }
  const rows = all<{ id: number; entry_no: string; entry_date: string; voucher_type: string; debit_account: string; credit_account: string; amount: number; narration: string }>(
    `SELECT id, entry_no, entry_date, voucher_type, debit_account, credit_account, amount, narration
     FROM accounting_entries WHERE ${where.join(' AND ')} ORDER BY entry_date ASC, id ASC`,
    ...params,
  );
  let bal = opening;
  const lines = rows.map((r) => {
    const cashIn = r.debit_account === 'Cash in Hand' ? r.amount : 0;
    const cashOut = r.credit_account === 'Cash in Hand' ? r.amount : 0;
    bal = round2(bal + cashIn - cashOut);
    return { ...r, cash_in: cashIn, cash_out: cashOut, balance: bal };
  });
  res.json({ opening_balance: opening, closing_balance: bal, lines });
});

financeRouter.get('/accounting/bank-book', requirePermission('accounting', 'view'), (req, res) => {
  const bankId = isValidId(req.query.bank_id);
  const banks = all<{ id: number; bank_name: string; account_no: string; opening_balance: number; current_balance: number }>(
    'SELECT id, bank_name, account_no, opening_balance, current_balance FROM bank_accounts WHERE deleted_at IS NULL ORDER BY id ASC',
  );
  const target = bankId ? banks.find((x) => x.id === bankId) : banks[0];
  if (!target) {
    res.json({ banks, selected_bank: null, opening_balance: 0, closing_balance: 0, lines: [] });
    return;
  }
  const label = bankAccountLabel(target.id, target.bank_name);
  const rows = all<{ id: number; entry_no: string; entry_date: string; voucher_type: string; debit_account: string; credit_account: string; amount: number; narration: string }>(
    `SELECT id, entry_no, entry_date, voucher_type, debit_account, credit_account, amount, narration
     FROM accounting_entries
     WHERE deleted_at IS NULL AND (debit_account = ? OR credit_account = ? OR bank_account_id = ?)
     ORDER BY entry_date ASC, id ASC`,
    label,
    label,
    target.id,
  );
  let bal = target.opening_balance;
  const lines = rows.map((r) => {
    const isDebit = r.debit_account === label || (r.debit_account.startsWith('Bank') && ['Receipt', 'Income'].includes(r.voucher_type));
    const amtIn = isDebit ? r.amount : 0;
    const amtOut = isDebit ? 0 : r.amount;
    bal = round2(bal + amtIn - amtOut);
    return { ...r, deposit: amtIn, withdrawal: amtOut, balance: bal };
  });
  res.json({ banks, selected_bank: target, opening_balance: target.opening_balance, closing_balance: bal, lines });
});

financeRouter.post('/accounting/vouchers', requirePermission('accounting', 'create'), (req, res) => {
  const b = req.body || {};
  const amount = round2(Number(b.amount) || 0);
  const voucherType = String(b.voucher_type || 'Journal');
  const debitAccount = String(b.debit_account || '').trim();
  const creditAccount = String(b.credit_account || '').trim();
  if (amount <= 0 || !debitAccount || !creditAccount) {
    res.status(400).json({ error: 'Debit account, credit account, and positive amount are required.' });
    return;
  }
  const branchId = resolveWriteBranch(req);
  const entryNo = nextSequence('voucher_seq', 'VCH-', 4);
  const entryId = postAccountingEntry({
    entryNo,
    branchId,
    entryDate: String(b.entry_date || new Date().toISOString().slice(0, 10)),
    voucherType,
    debitAccount,
    creditAccount,
    bankAccountId: b.bank_account_id ? Number(b.bank_account_id) : null,
    paymentMode: String(b.payment_mode || ''),
    amount,
    narration: String(b.narration || '').trim(),
    refType: 'voucher',
    refNo: entryNo,
    userId: req.user?.id ?? null,
  });
  logAudit({ user: req.user, branchId, module: 'accounting', action: 'create', entityId: entryId, entityRef: entryNo, summary: `${voucherType} voucher ${entryNo} ₹${amount}` });
  res.status(201).json({ entry: get('SELECT * FROM accounting_entries WHERE id = ?', entryId) });
});

financeRouter.get('/accounting/statements', requirePermission('accounting', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  const where = ['deleted_at IS NULL'];
  const params: unknown[] = [];
  if (scope) {
    where.push('branch_id = ?');
    params.push(scope);
  }
  if (from) {
    where.push('entry_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('entry_date <= ?');
    params.push(to);
  }
  const entries = all<{ debit_account: string; credit_account: string; amount: number }>(
    `SELECT debit_account, credit_account, amount FROM accounting_entries WHERE ${where.join(' AND ')}`,
    ...params,
  );
  const map = new Map<string, { account: string; debit: number; credit: number }>();
  for (const e of entries) {
    const d = map.get(e.debit_account) || { account: e.debit_account, debit: 0, credit: 0 };
    d.debit = round2(d.debit + e.amount);
    map.set(e.debit_account, d);
    const c = map.get(e.credit_account) || { account: e.credit_account, debit: 0, credit: 0 };
    c.credit = round2(c.credit + e.amount);
    map.set(e.credit_account, c);
  }
  const trial_balance = Array.from(map.values())
    .sort((a, b) => a.account.localeCompare(b.account))
    .map((r) => ({ ...r, net_debit: r.debit > r.credit ? round2(r.debit - r.credit) : 0, net_credit: r.credit > r.debit ? round2(r.credit - r.debit) : 0 }));

  const totalDebit = round2(trial_balance.reduce((s, r) => s + r.debit, 0));
  const totalCredit = round2(trial_balance.reduce((s, r) => s + r.credit, 0));

  const salesRow = get<{ total: number }>(`SELECT COALESCE(SUM(taxable_amount), 0) AS total FROM invoices WHERE deleted_at IS NULL AND status != 'Cancelled' ${scope ? 'AND branch_id = ?' : ''} ${from ? 'AND invoice_date >= ?' : ''} ${to ? 'AND invoice_date <= ?' : ''}`, ...params);
  const purchaseRow = get<{ total: number }>(`SELECT COALESCE(SUM(taxable_amount), 0) AS total FROM purchases WHERE doc_type = 'invoice' AND deleted_at IS NULL ${scope ? 'AND branch_id = ?' : ''} ${from ? 'AND purchase_date >= ?' : ''} ${to ? 'AND purchase_date <= ?' : ''}`, ...params);
  const expenseRow = get<{ total: number }>(`SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE status = 'Approved' AND deleted_at IS NULL ${scope ? 'AND branch_id = ?' : ''} ${from ? 'AND expense_date >= ?' : ''} ${to ? 'AND expense_date <= ?' : ''}`, ...params);
  const otherIncRow = get<{ total: number }>(`SELECT COALESCE(SUM(amount), 0) AS total FROM accounting_entries WHERE deleted_at IS NULL AND voucher_type = 'Income' ${scope ? 'AND branch_id = ?' : ''} ${from ? 'AND entry_date >= ?' : ''} ${to ? 'AND entry_date <= ?' : ''}`, ...params);

  const revenue = round2((salesRow?.total || 0) + (otherIncRow?.total || 0));
  const cogs = round2(purchaseRow?.total || 0);
  const grossProfit = round2(revenue - cogs);
  const operatingExpenses = round2(expenseRow?.total || 0);
  const netProfit = round2(grossProfit - operatingExpenses);

  const bankBal = get<{ total: number }>('SELECT COALESCE(SUM(current_balance), 0) AS total FROM bank_accounts WHERE deleted_at IS NULL AND active = 1')?.total || 0;
  const cashOpening = get<{ total: number }>(`SELECT COALESCE(SUM(cash_opening_balance), 0) AS total FROM branches WHERE deleted_at IS NULL ${scope ? 'AND id = ?' : ''}`, ...(scope ? [scope] : []))?.total || 0;
  const cashIn = get<{ total: number }>(`SELECT COALESCE(SUM(amount), 0) AS total FROM accounting_entries WHERE deleted_at IS NULL AND debit_account = 'Cash in Hand' ${scope ? 'AND branch_id = ?' : ''}`, ...(scope ? [scope] : []))?.total || 0;
  const cashOut = get<{ total: number }>(`SELECT COALESCE(SUM(amount), 0) AS total FROM accounting_entries WHERE deleted_at IS NULL AND credit_account = 'Cash in Hand' ${scope ? 'AND branch_id = ?' : ''}`, ...(scope ? [scope] : []))?.total || 0;
  const cashBal = round2(cashOpening + cashIn - cashOut);
  const receivables = round2(get<{ total: number }>(`SELECT COALESCE(SUM(balance_amount), 0) AS total FROM invoices WHERE deleted_at IS NULL AND status != 'Cancelled' ${scope ? 'AND branch_id = ?' : ''}`, ...(scope ? [scope] : []))?.total || 0);
  const payables = round2(get<{ total: number }>(`SELECT COALESCE(SUM(balance_amount), 0) AS total FROM purchases WHERE doc_type = 'invoice' AND deleted_at IS NULL ${scope ? 'AND branch_id = ?' : ''}`, ...(scope ? [scope] : []))?.total || 0);
  const stockValue = round2(get<{ total: number }>(`SELECT COALESCE(SUM(bs.qty * p.purchase_rate), 0) AS total FROM branch_stock bs JOIN products p ON p.id = bs.product_id WHERE p.deleted_at IS NULL ${scope ? 'AND bs.branch_id = ?' : ''}`, ...(scope ? [scope] : []))?.total || 0);
  const assets = round2(cashBal + bankBal + receivables + stockValue);
  const liabilities = payables;
  const equity = round2(assets - liabilities);

  res.json({
    trial_balance,
    trial_totals: { debit: totalDebit, credit: totalCredit, balanced: Math.abs(totalDebit - totalCredit) < 0.01 },
    pnl: {
      sales: round2(salesRow?.total || 0),
      other_income: round2(otherIncRow?.total || 0),
      revenue,
      purchases: cogs,
      gross_profit: grossProfit,
      expenses: operatingExpenses,
      net_profit: netProfit,
    },
    balance_sheet: {
      assets: { cash: cashBal, bank: round2(bankBal), receivables, inventory: stockValue, total: assets },
      liabilities: { payables, total: liabilities },
      equity: { owner_equity_and_retained: equity, total: equity },
    },
  });
});
