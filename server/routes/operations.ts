import { Router } from 'express';
import { all, get, nextSequence, run, transaction } from '../db.ts';
import { bankAccountLabel, postAccountingEntry, round2 } from '../calc.ts';
import { isValidId, logAudit, requireAuth, requirePermission, resolveBranchScope, resolveWriteBranch } from '../security.ts';

export const operationsRouter = Router();
operationsRouter.use(requireAuth);

// --- SOLAR PROJECTS ---
operationsRouter.get('/solar-projects', requirePermission('solar_projects', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const status = String(req.query.status || '').trim();
  const where = ['sp.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (scope) {
    where.push('sp.branch_id = ?');
    params.push(scope);
  }
  if (status && status !== 'all') {
    where.push('sp.status = ?');
    params.push(status);
  }
  const rows = all<Record<string, unknown>>(
    `SELECT sp.*, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address, b.name AS branch_name
     FROM solar_projects sp
     JOIN customers c ON c.id = sp.customer_id
     JOIN branches b ON b.id = sp.branch_id
     WHERE ${where.join(' AND ')}
     ORDER BY sp.id DESC`,
    ...params,
  );
  res.json({
    projects: rows.map((r) => ({
      ...r,
      allocated_materials: (() => { try { return JSON.parse(String(r.allocated_materials_json || '[]')); } catch { return []; } })(),
      docs: (() => { try { return JSON.parse(String(r.docs_json || '[]')); } catch { return []; } })(),
    })),
  });
});

operationsRouter.post('/solar-projects', requirePermission('solar_projects', 'create'), (req, res) => {
  const b = req.body || {};
  const customerId = isValidId(b.customer_id);
  if (!customerId) {
    res.status(400).json({ error: 'Customer is required.' });
    return;
  }
  const branchId = resolveWriteBranch(req);
  const code = nextSequence('project_seq', 'SOL-', 4);
  const result = run(
    `INSERT INTO solar_projects (project_code, branch_id, customer_id, quotation_id, capacity_kw, system_type, panel_brand, inverter_brand, battery_details, survey_date, survey_notes, install_start_date, install_completion_date, team_lead, team_members, allocated_materials_json, status, contract_value, paid_amount, warranty_panel_yrs, warranty_inverter_yrs, warranty_end_date, docs_json, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    code,
    branchId,
    customerId,
    b.quotation_id ? Number(b.quotation_id) : null,
    Number(b.capacity_kw) || 3,
    String(b.system_type || 'On-Grid'),
    String(b.panel_brand || '').trim(),
    String(b.inverter_brand || '').trim(),
    String(b.battery_details || '').trim(),
    String(b.survey_date || ''),
    String(b.survey_notes || '').trim(),
    String(b.install_start_date || ''),
    String(b.install_completion_date || ''),
    String(b.team_lead || '').trim(),
    String(b.team_members || '').trim(),
    JSON.stringify(Array.isArray(b.allocated_materials) ? b.allocated_materials : []),
    String(b.status || 'Lead'),
    round2(Number(b.contract_value) || 0),
    round2(Number(b.paid_amount) || 0),
    Number(b.warranty_panel_yrs) || 25,
    Number(b.warranty_inverter_yrs) || 5,
    String(b.warranty_end_date || ''),
    JSON.stringify(Array.isArray(b.docs) ? b.docs : []),
    String(b.notes || '').trim(),
  );
  logAudit({ user: req.user, branchId, module: 'solar_projects', action: 'create', entityId: result.lastInsertRowid, entityRef: code, summary: `Created solar project ${code}` });
  res.status(201).json({ project: get('SELECT * FROM solar_projects WHERE id = ?', result.lastInsertRowid) });
});

operationsRouter.put('/solar-projects/:id', requirePermission('solar_projects', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  const b = req.body || {};
  run(
    `UPDATE solar_projects
     SET capacity_kw = ?, system_type = ?, panel_brand = ?, inverter_brand = ?, battery_details = ?,
         survey_date = ?, survey_notes = ?, install_start_date = ?, install_completion_date = ?,
         team_lead = ?, team_members = ?, allocated_materials_json = ?, status = ?, contract_value = ?,
         paid_amount = ?, warranty_panel_yrs = ?, warranty_inverter_yrs = ?, warranty_end_date = ?,
         docs_json = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ? AND deleted_at IS NULL`,
    Number(b.capacity_kw) || 3,
    String(b.system_type || 'On-Grid'),
    String(b.panel_brand || '').trim(),
    String(b.inverter_brand || '').trim(),
    String(b.battery_details || '').trim(),
    String(b.survey_date || ''),
    String(b.survey_notes || '').trim(),
    String(b.install_start_date || ''),
    String(b.install_completion_date || ''),
    String(b.team_lead || '').trim(),
    String(b.team_members || '').trim(),
    JSON.stringify(Array.isArray(b.allocated_materials) ? b.allocated_materials : []),
    String(b.status || 'Lead'),
    round2(Number(b.contract_value) || 0),
    round2(Number(b.paid_amount) || 0),
    Number(b.warranty_panel_yrs) || 25,
    Number(b.warranty_inverter_yrs) || 5,
    String(b.warranty_end_date || ''),
    JSON.stringify(Array.isArray(b.docs) ? b.docs : []),
    String(b.notes || '').trim(),
    id,
  );
  res.json({ project: get('SELECT * FROM solar_projects WHERE id = ?', id) });
});

operationsRouter.delete('/solar-projects/:id', requirePermission('solar_projects', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  run(`UPDATE solar_projects SET deleted_at = datetime('now') WHERE id = ?`, id);
  res.json({ ok: true });
});

// --- PM SURYA GHAR ---
operationsRouter.get('/pm-surya-ghar', requirePermission('pm_surya_ghar', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const where = ['ps.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (scope) {
    where.push('ps.branch_id = ?');
    params.push(scope);
  }
  const rows = all<Record<string, unknown>>(
    `SELECT ps.*, c.name AS customer_name, c.phone AS customer_phone, b.name AS branch_name
     FROM pm_surya_ghar ps
     JOIN customers c ON c.id = ps.customer_id
     JOIN branches b ON b.id = ps.branch_id
     WHERE ${where.join(' AND ')}
     ORDER BY ps.id DESC`,
    ...params,
  );
  res.json({
    applications: rows.map((r) => ({
      ...r,
      docs: (() => { try { return JSON.parse(String(r.docs_json || '[]')); } catch { return []; } })(),
    })),
  });
});

operationsRouter.post('/pm-surya-ghar', requirePermission('pm_surya_ghar', 'create'), (req, res) => {
  const b = req.body || {};
  const customerId = isValidId(b.customer_id);
  const consumerNo = String(b.consumer_no || '').trim();
  const appNo = String(b.application_no || '').trim();
  if (!customerId || !consumerNo || !appNo) {
    res.status(400).json({ error: 'Customer, consumer number, and application number are required.' });
    return;
  }
  const branchId = resolveWriteBranch(req);
  const result = run(
    `INSERT INTO pm_surya_ghar (branch_id, customer_id, project_id, consumer_no, application_no, discom, vendor_name, sanctioned_kw, bank_name, account_no, ifsc, loan_applied, loan_bank, loan_amount, loan_status, subsidy_amount, subsidy_status, installation_status, inspection_status, payment_status, docs_json, remarks)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    branchId,
    customerId,
    b.project_id ? Number(b.project_id) : null,
    consumerNo,
    appNo,
    String(b.discom || 'APDCL').trim(),
    String(b.vendor_name || 'Hussain Enterprise').trim(),
    Number(b.sanctioned_kw) || 3,
    String(b.bank_name || '').trim(),
    String(b.account_no || '').trim(),
    String(b.ifsc || '').trim().toUpperCase(),
    b.loan_applied ? 1 : 0,
    String(b.loan_bank || '').trim(),
    round2(Number(b.loan_amount) || 0),
    String(b.loan_status || 'Not Applied'),
    round2(Number(b.subsidy_amount) || 78000),
    String(b.subsidy_status || 'Pending'),
    String(b.installation_status || 'Pending'),
    String(b.inspection_status || 'Pending'),
    String(b.payment_status || 'Pending'),
    JSON.stringify(Array.isArray(b.docs) ? b.docs : []),
    String(b.remarks || '').trim(),
  );
  logAudit({ user: req.user, branchId, module: 'pm_surya_ghar', action: 'create', entityId: result.lastInsertRowid, entityRef: appNo, summary: `Added PM Surya Ghar app ${appNo}` });
  res.status(201).json({ application: get('SELECT * FROM pm_surya_ghar WHERE id = ?', result.lastInsertRowid) });
});

operationsRouter.put('/pm-surya-ghar/:id', requirePermission('pm_surya_ghar', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid application ID.' });
    return;
  }
  const b = req.body || {};
  run(
    `UPDATE pm_surya_ghar
     SET consumer_no = ?, discom = ?, sanctioned_kw = ?, bank_name = ?, account_no = ?, ifsc = ?,
         loan_applied = ?, loan_bank = ?, loan_amount = ?, loan_status = ?, subsidy_amount = ?,
         subsidy_status = ?, installation_status = ?, inspection_status = ?, payment_status = ?,
         docs_json = ?, remarks = ?, updated_at = datetime('now')
     WHERE id = ? AND deleted_at IS NULL`,
    String(b.consumer_no || '').trim(),
    String(b.discom || 'APDCL').trim(),
    Number(b.sanctioned_kw) || 3,
    String(b.bank_name || '').trim(),
    String(b.account_no || '').trim(),
    String(b.ifsc || '').trim().toUpperCase(),
    b.loan_applied ? 1 : 0,
    String(b.loan_bank || '').trim(),
    round2(Number(b.loan_amount) || 0),
    String(b.loan_status || 'Not Applied'),
    round2(Number(b.subsidy_amount) || 78000),
    String(b.subsidy_status || 'Pending'),
    String(b.installation_status || 'Pending'),
    String(b.inspection_status || 'Pending'),
    String(b.payment_status || 'Pending'),
    JSON.stringify(Array.isArray(b.docs) ? b.docs : []),
    String(b.remarks || '').trim(),
    id,
  );
  res.json({ application: get('SELECT * FROM pm_surya_ghar WHERE id = ?', id) });
});

operationsRouter.delete('/pm-surya-ghar/:id', requirePermission('pm_surya_ghar', 'delete'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid application ID.' });
    return;
  }
  run(`UPDATE pm_surya_ghar SET deleted_at = datetime('now') WHERE id = ?`, id);
  res.json({ ok: true });
});

// --- HR & STAFF ---
operationsRouter.get('/hr/employees', requirePermission('hr', 'view'), (req, res) => {
  const scope = resolveBranchScope(req);
  const where = ['e.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (scope) {
    where.push('e.branch_id = ?');
    params.push(scope);
  }
  const employees = all(
    `SELECT e.*, b.name AS branch_name,
            COALESCE((SELECT SUM(a.amount) FROM salary_advances a WHERE a.employee_id = e.id AND a.deducted = 0), 0) AS pending_advance
     FROM employees e
     JOIN branches b ON b.id = e.branch_id
     WHERE ${where.join(' AND ')}
     ORDER BY e.name ASC`,
    ...params,
  );
  res.json({ employees });
});

operationsRouter.post('/hr/employees', requirePermission('hr', 'create'), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Employee name is required.' });
    return;
  }
  const branchId = resolveWriteBranch(req);
  const code = nextSequence('emp_seq', 'EMP-', 3);
  const result = run(
    `INSERT INTO employees (emp_code, branch_id, name, phone, email, department, designation, join_date, basic_salary, hra, allowances, bank_account, ifsc, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
    code,
    branchId,
    name,
    String(b.phone || '').trim(),
    String(b.email || '').trim(),
    String(b.department || 'Sales').trim(),
    String(b.designation || '').trim(),
    String(b.join_date || new Date().toISOString().slice(0, 10)),
    round2(Number(b.basic_salary) || 0),
    round2(Number(b.hra) || 0),
    round2(Number(b.allowances) || 0),
    String(b.bank_account || '').trim(),
    String(b.ifsc || '').trim().toUpperCase(),
  );
  res.status(201).json({ employee: get('SELECT * FROM employees WHERE id = ?', result.lastInsertRowid) });
});

operationsRouter.put('/hr/employees/:id', requirePermission('hr', 'edit'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid employee ID.' });
    return;
  }
  const b = req.body || {};
  run(
    `UPDATE employees
     SET branch_id = ?, name = ?, phone = ?, email = ?, department = ?, designation = ?, join_date = ?, basic_salary = ?, hra = ?, allowances = ?, bank_account = ?, ifsc = ?, status = ?
     WHERE id = ? AND deleted_at IS NULL`,
    Number(b.branch_id) || resolveWriteBranch(req),
    String(b.name || '').trim(),
    String(b.phone || '').trim(),
    String(b.email || '').trim(),
    String(b.department || 'Sales').trim(),
    String(b.designation || '').trim(),
    String(b.join_date || ''),
    round2(Number(b.basic_salary) || 0),
    round2(Number(b.hra) || 0),
    round2(Number(b.allowances) || 0),
    String(b.bank_account || '').trim(),
    String(b.ifsc || '').trim().toUpperCase(),
    String(b.status || 'Active'),
    id,
  );
  res.json({ employee: get('SELECT * FROM employees WHERE id = ?', id) });
});

operationsRouter.get('/hr/attendance', requirePermission('hr', 'view'), (req, res) => {
  const date = String(req.query.date || new Date().toISOString().slice(0, 10));
  const scope = resolveBranchScope(req);
  const where = ['e.deleted_at IS NULL', `e.status = 'Active'`];
  const params: unknown[] = [date];
  if (scope) {
    where.push('e.branch_id = ?');
    params.push(scope);
  }
  const rows = all(
    `SELECT e.id AS employee_id, e.emp_code, e.name, e.department, e.branch_id, b.name AS branch_name,
            COALESCE(a.status, 'Present') AS status, COALESCE(a.check_in, '09:30') AS check_in,
            COALESCE(a.check_out, '18:30') AS check_out, COALESCE(a.notes, '') AS notes, a.id AS attendance_id
     FROM employees e
     JOIN branches b ON b.id = e.branch_id
     LEFT JOIN attendance a ON a.employee_id = e.id AND a.work_date = ?
     WHERE ${where.join(' AND ')}
     ORDER BY e.name ASC`,
    ...params,
  );
  res.json({ date, records: rows });
});

operationsRouter.post('/hr/attendance', requirePermission('hr', 'create'), (req, res) => {
  const date = String(req.body?.date || new Date().toISOString().slice(0, 10));
  const records = Array.isArray(req.body?.records) ? req.body.records : [];
  transaction(() => {
    for (const r of records) {
      const empId = isValidId(r.employee_id);
      if (!empId) continue;
      const emp = get<{ branch_id: number }>('SELECT branch_id FROM employees WHERE id = ?', empId);
      if (!emp) continue;
      run(
        `INSERT INTO attendance (employee_id, branch_id, work_date, status, check_in, check_out, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(employee_id, work_date) DO UPDATE SET
           status = excluded.status, check_in = excluded.check_in, check_out = excluded.check_out, notes = excluded.notes`,
        empId,
        emp.branch_id,
        date,
        String(r.status || 'Present'),
        String(r.check_in || '09:30'),
        String(r.check_out || '18:30'),
        String(r.notes || ''),
      );
    }
  });
  res.json({ ok: true });
});

operationsRouter.get('/hr/leaves', requirePermission('hr', 'view'), (_req, res) => {
  const leaves = all(
    `SELECT l.*, e.name AS employee_name, e.emp_code
     FROM leaves l
     JOIN employees e ON e.id = l.employee_id
     ORDER BY l.id DESC`,
  );
  res.json({ leaves });
});

operationsRouter.post('/hr/leaves', requirePermission('hr', 'create'), (req, res) => {
  const b = req.body || {};
  const empId = isValidId(b.employee_id);
  if (!empId) {
    res.status(400).json({ error: 'Employee is required.' });
    return;
  }
  const result = run(
    `INSERT INTO leaves (employee_id, leave_type, start_date, end_date, days, reason, status)
     VALUES (?, ?, ?, ?, ?, ?, 'Pending')`,
    empId,
    String(b.leave_type || 'Casual'),
    String(b.start_date || ''),
    String(b.end_date || ''),
    Math.max(0.5, Number(b.days) || 1),
    String(b.reason || '').trim(),
  );
  res.status(201).json({ leave: get('SELECT * FROM leaves WHERE id = ?', result.lastInsertRowid) });
});

operationsRouter.patch('/hr/leaves/:id', requirePermission('hr', 'approve'), (req, res) => {
  const id = isValidId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid leave ID.' });
    return;
  }
  const status = String(req.body?.status || 'Approved');
  run('UPDATE leaves SET status = ?, approved_by = ? WHERE id = ?', status, req.user?.id ?? null, id);
  res.json({ ok: true });
});

operationsRouter.get('/hr/payroll', requirePermission('hr', 'view'), (_req, res) => {
  const advances = all(
    `SELECT a.*, e.name AS employee_name, e.emp_code
     FROM salary_advances a JOIN employees e ON e.id = a.employee_id ORDER BY a.advance_date DESC, a.id DESC`,
  );
  const payments = all(
    `SELECT sp.*, e.name AS employee_name, e.emp_code, e.designation, b.name AS branch_name
     FROM salary_payments sp
     JOIN employees e ON e.id = sp.employee_id
     JOIN branches b ON b.id = sp.branch_id
     ORDER BY sp.pay_date DESC, sp.id DESC`,
  );
  res.json({ advances, payments });
});

operationsRouter.post('/hr/advances', requirePermission('hr', 'create'), (req, res) => {
  const b = req.body || {};
  const empId = isValidId(b.employee_id);
  const amount = round2(Number(b.amount) || 0);
  if (!empId || amount <= 0) {
    res.status(400).json({ error: 'Employee and positive amount required.' });
    return;
  }
  const emp = get<{ branch_id: number; name: string }>('SELECT branch_id, name FROM employees WHERE id = ?', empId);
  if (!emp) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  const payDate = String(b.advance_date || new Date().toISOString().slice(0, 10));
  const mode = String(b.payment_mode || 'Cash');
  const bankId = b.bank_account_id ? Number(b.bank_account_id) : null;
  transaction(() => {
    const result = run(
      `INSERT INTO salary_advances (employee_id, branch_id, advance_date, amount, payment_mode, bank_account_id, reason, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      empId, emp.branch_id, payDate, amount, mode, bankId, String(b.reason || '').trim(), req.user?.id ?? null,
    );
    let creditAcc = 'Cash in Hand';
    if (mode !== 'Cash' && bankId) {
      const bank = get<{ id: number; bank_name: string }>('SELECT id, bank_name FROM bank_accounts WHERE id = ?', bankId);
      if (bank) creditAcc = bankAccountLabel(bank.id, bank.bank_name);
    }
    postAccountingEntry({
      entryNo: `ADV-${result.lastInsertRowid}`,
      branchId: emp.branch_id,
      entryDate: payDate,
      voucherType: 'Payment',
      debitAccount: `Staff Advance - ${emp.name}`,
      creditAccount: creditAcc,
      bankAccountId: mode !== 'Cash' ? bankId : null,
      paymentMode: mode,
      amount,
      narration: String(b.reason || `Salary advance to ${emp.name}`),
      refType: 'salary_advance',
      refId: result.lastInsertRowid,
      userId: req.user?.id ?? null,
    });
  });
  res.status(201).json({ ok: true });
});

operationsRouter.post('/hr/salary-payments', requirePermission('hr', 'create'), (req, res) => {
  const b = req.body || {};
  const empId = isValidId(b.employee_id);
  if (!empId) {
    res.status(400).json({ error: 'Employee is required.' });
    return;
  }
  const emp = get<{ id: number; branch_id: number; name: string; basic_salary: number; hra: number; allowances: number }>('SELECT * FROM employees WHERE id = ?', empId);
  if (!emp) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  const basic = round2(Number(b.basic_salary ?? emp.basic_salary) || 0);
  const allowances = round2(Number(b.allowances ?? (emp.hra + emp.allowances)) || 0);
  const bonus = round2(Number(b.bonus) || 0);
  const advDeduct = round2(Number(b.advance_deduction) || 0);
  const otherDeduct = round2(Number(b.other_deduction) || 0);
  const net = round2(Math.max(0, basic + allowances + bonus - advDeduct - otherDeduct));
  const payDate = String(b.pay_date || new Date().toISOString().slice(0, 10));
  const mode = String(b.payment_mode || 'Bank Transfer');
  const bankId = b.bank_account_id ? Number(b.bank_account_id) : null;

  const row = transaction(() => {
    const result = run(
      `INSERT INTO salary_payments (employee_id, branch_id, pay_month, pay_date, basic_salary, allowances, bonus, advance_deduction, other_deduction, net_salary, payment_mode, bank_account_id, remarks, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      empId, emp.branch_id, String(b.pay_month || payDate.slice(0, 7)), payDate, basic, allowances, bonus, advDeduct, otherDeduct, net, mode, bankId, String(b.remarks || '').trim(), req.user?.id ?? null,
    );
    if (advDeduct > 0) {
      run('UPDATE salary_advances SET deducted = 1 WHERE employee_id = ? AND deducted = 0', empId);
    }
    let creditAcc = 'Cash in Hand';
    if (mode !== 'Cash' && bankId) {
      const bank = get<{ id: number; bank_name: string }>('SELECT id, bank_name FROM bank_accounts WHERE id = ?', bankId);
      if (bank) creditAcc = bankAccountLabel(bank.id, bank.bank_name);
    }
    postAccountingEntry({
      entryNo: `SAL-${result.lastInsertRowid}`,
      branchId: emp.branch_id,
      entryDate: payDate,
      voucherType: 'Expense',
      debitAccount: 'Expense - Salary',
      creditAccount: creditAcc,
      bankAccountId: mode !== 'Cash' ? bankId : null,
      paymentMode: mode,
      amount: net,
      narration: `Salary paid to ${emp.name} for ${b.pay_month || payDate.slice(0, 7)}`,
      refType: 'salary',
      refId: result.lastInsertRowid,
      userId: req.user?.id ?? null,
    });
    return get('SELECT * FROM salary_payments WHERE id = ?', result.lastInsertRowid);
  });
  res.status(201).json({ payment: row });
});
