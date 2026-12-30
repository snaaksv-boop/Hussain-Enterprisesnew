import { all, get, run, setSetting, transaction } from './db.ts';
import { bankAccountLabel, calculateDocument, ensureBranchStockRow, postAccountingEntry, recalcBankBalance } from './calc.ts';
import { MODULES } from './security.ts';

const DEFAULT_TERMS = [
  '1. Validity: This quotation is valid for 10 days from the date of issue. Prices may change without prior notice thereafter.',
  '2. Taxes: All prices are inclusive of applicable GST unless explicitly mentioned otherwise.',
  '3. Payment Terms: 70% advance along with confirmed purchase order and balance 30% prior to dispatch/material handover.',
  '4. Delivery: Material delivery within 7-10 working days from receipt of advance payment. Unloading & site storage is customer scope.',
  '5. Warranty: Solar panels carry manufacturer linear performance warranty (25 years). Inverters & accessories carry standard OEM warranty.',
  '6. Exclusions: Civil work, roof waterproofing, net-metering/DISCOM statutory fees, and extra cable length beyond standard kit are extra.',
  '7. Goods once sold will not be taken back or exchanged except under approved warranty replacement.',
  '8. Jurisdiction: Subject to Nagaon / Guwahati, Assam Jurisdiction only.',
].join('\n');

export const EASTMAN_3KW_CHALLAN_ITEMS = [
  { item_name: 'Eastman 550Wp Bifacial Solar Panel', hsn_code: '85414300', qty: 6, unit: 'Nos' },
  { item_name: 'ACDB 1PH', hsn_code: '8538', qty: 1, unit: 'Pcs' },
  { item_name: 'DCDB SWIFT 1IN 1OUT 1-3KW 1PH', hsn_code: '8538', qty: 1, unit: 'Pcs' },
  { item_name: 'Earthing Electrode GI', hsn_code: '85359000', qty: 3, unit: 'Nos' },
  { item_name: 'Pit Cover', hsn_code: '8538', qty: 3, unit: 'Pcs' },
  { item_name: 'LIGHTNING ARRESTOR C/B', hsn_code: '8538', qty: 1, unit: 'Pcs' },
  { item_name: 'EARTHING Chemical 15KG', hsn_code: '85414300', qty: 2, unit: 'Pcs' },
  { item_name: 'EARTHING Nut 1" + BOLT + WASHER', hsn_code: '85414300', qty: 3, unit: 'Set' },
  { item_name: 'MC4 Solar Connectors (Male & Female)', hsn_code: '85369090', qty: 3, unit: 'Pair' },
  { item_name: '5-30 HPL Meter Without Box', hsn_code: '90283010', qty: 1, unit: 'Pcs' },
  { item_name: 'Cable Tray 45x45', hsn_code: '73269099', qty: 1, unit: 'Pcs' },
  { item_name: 'Welkm Pipe 25MM', hsn_code: '39172390', qty: 8, unit: 'Pcs' },
  { item_name: 'Welkm Band', hsn_code: '73269099', qty: 4, unit: 'Pcs' },
  { item_name: 'Richa Tee 1 Inch Ivory', hsn_code: '39174000', qty: 5, unit: 'Pcs' },
  { item_name: 'PVC Flexible Pipe 25MM 15m Roll', hsn_code: '39172390', qty: 1, unit: 'Roll' },
  { item_name: '25MM Pin Saddle', hsn_code: '73269099', qty: 30, unit: 'Pcs' },
  { item_name: 'Cable Tie 250MM', hsn_code: '39269090', qty: 20, unit: 'Pcs' },
  { item_name: 'Mono Rail 300M', hsn_code: '73089090', qty: 14, unit: 'Pcs' },
  { item_name: '16MM Aluminium Flat Lugs', hsn_code: '85369090', qty: 3, unit: 'Pcs' },
  { item_name: '6MM Pin Lugs', hsn_code: '85369090', qty: 12, unit: 'Pcs' },
  { item_name: 'GW Black Tab', hsn_code: '39199090', qty: 2, unit: 'Pcs' },
  { item_name: 'Wooden Screw (25)+ Gutka Set (25)', hsn_code: '73181500', qty: 50, unit: 'Set' },
  { item_name: 'SD Screw', hsn_code: '73181400', qty: 35, unit: 'Pcs' },
  { item_name: 'L & Key Bolt', hsn_code: '73181500', qty: 14, unit: 'Pcs' },
  { item_name: 'L & Key Nut', hsn_code: '73181600', qty: 14, unit: 'Pcs' },
  { item_name: 'Mid Clamp (U)', hsn_code: '76169990', qty: 10, unit: 'Pcs' },
  { item_name: 'End Clamp (Z)', hsn_code: '76169990', qty: 4, unit: 'Pcs' },
  { item_name: 'Eastman Grid Tie Inverter 3.6KW 1Ph', hsn_code: '85044090', qty: 1, unit: 'Pcs' },
];

export function seedIfEmpty(): void {
  const existing = get<{ c: number }>('SELECT COUNT(*) AS c FROM branches');
  if (existing && existing.c > 0) return;

  transaction(() => {
    const defaults: Record<string, string> = {
      company_name: 'Hussain Enterprise',
      company_legal_name: 'Hussain Enterprise',
      company_tagline: 'BRIGHT THE WORLD',
      company_address: 'Rangagorah Huz, PO: Haibargaon, Nagaon, Assam, India, PIN: 782002',
      company_phone: '+91 9365647772',
      company_email: 'info@hussainenterprise.cloud',
      company_website: 'erp.hussainenterprise.cloud',
      company_gstin: '18ADBPH0771R2Z6',
      company_state: 'Assam',
      company_state_code: '18',
      upi_id: 'hussainenterprise8463@sbi',
      upi_payee_name: 'Hussain Enterprise',
      quote_prefix: 'HE-Q',
      quote_seq: '4093',
      invoice_prefix: 'HE-INV',
      invoice_seq: '107',
      challan_prefix: 'HE-DC',
      challan_seq: '3098',
      purchase_prefix: 'HE-PUR',
      po_prefix: 'HE-PO',
      purchase_seq: '205',
      receipt_prefix: 'HE-RCP',
      payment_seq: '510',
      expense_prefix: 'HE-EXP',
      expense_seq: '306',
      voucher_seq: '850',
      project_seq: '4',
      emp_seq: '6',
      default_gst_rate: '5',
      currency_symbol: '₹',
      currency_code: 'INR',
      pdf_template: 'classic_blue',
      default_footer_note: 'All above items Including GST',
      default_terms: DEFAULT_TERMS,
      allow_manual_adjustment_roles: 'Super Admin,Admin,Branch Manager,Accountant',
      auto_backup_enabled: '1',
      auto_backup_frequency: 'daily',
    };
    for (const [k, v] of Object.entries(defaults)) setSetting(k, v);

    // Branches
    const nagaonId = run(
      `INSERT INTO branches (code, name, address, city, state, state_code, pin, phone, email, gstin, is_head_office, cash_opening_balance)
       VALUES ('NGN', 'Nagaon Head Office', 'Rangagorah Huz, PO: Haibargaon', 'Nagaon', 'Assam', '18', '782002', '+91 9365647772', 'info@hussainenterprise.cloud', '18ADBPH0771R2Z6', 1, 250000)`,
    ).lastInsertRowid;
    const jalukbariId = run(
      `INSERT INTO branches (code, name, address, city, state, state_code, pin, phone, email, gstin, is_head_office, cash_opening_balance)
       VALUES ('JLB', 'Jalukbari Branch', 'AT Road, Near Jalukbari Flyover', 'Guwahati', 'Assam', '18', '781014', '+91 9365647772', 'jalukbari@hussainenterprise.cloud', '18ADBPH0771R2Z6', 0, 120000)`,
    ).lastInsertRowid;

    // Roles
    const roleDefs = [
      ['Super Admin', 'Full access to all branches, settings, permissions, and backups'],
      ['Admin', 'Full operational access across branches'],
      ['Branch Manager', 'Manages branch operations, approvals, and staff'],
      ['Accountant', 'Accounting, banking, payments, GST, and financial reports'],
      ['Sales Executive', 'Quotations, invoices, customers, and follow-ups'],
      ['Purchase Officer', 'Suppliers, POs, purchase invoices, and returns'],
      ['Store Keeper', 'Inventory, stock transfers, and delivery challans'],
      ['Project Engineer', 'Solar projects, site surveys, and PM Surya Ghar'],
      ['HR Manager', 'Employees, attendance, leaves, and payroll'],
      ['Viewer', 'Read-only access across permitted modules'],
    ];
    const roleIds: Record<string, number> = {};
    for (const [name, desc] of roleDefs) {
      roleIds[name] = run('INSERT INTO roles (name, description) VALUES (?, ?)', name, desc).lastInsertRowid;
    }

    const grant = (roleName: string, mod: string, v: number, c: number, e: number, d: number, a: number) => {
      run(
        `INSERT INTO role_permissions (role_id, module, can_view, can_create, can_edit, can_delete, can_approve)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        roleIds[roleName], mod, v, c, e, d, a,
      );
    };
    for (const mod of MODULES) {
      grant('Super Admin', mod, 1, 1, 1, 1, 1);
      grant('Admin', mod, 1, 1, 1, mod === 'settings' ? 0 : 1, 1);
      grant('Branch Manager', mod, 1, mod !== 'users' && mod !== 'settings' ? 1 : 0, mod !== 'users' && mod !== 'settings' ? 1 : 0, 0, mod === 'expenses' || mod === 'hr' ? 1 : 0);
      grant('Viewer', mod, mod === 'users' || mod === 'settings' ? 0 : 1, 0, 0, 0, 0);
      const isAcc = ['dashboard', 'sales', 'purchases', 'customers', 'suppliers', 'payments', 'expenses', 'accounting', 'reports', 'quotations'].includes(mod);
      grant('Accountant', mod, isAcc ? 1 : 0, ['payments', 'expenses', 'accounting'].includes(mod) ? 1 : 0, ['payments', 'expenses', 'accounting'].includes(mod) ? 1 : 0, 0, mod === 'expenses' ? 1 : 0);
      const isSales = ['dashboard', 'quotations', 'combos', 'sales', 'customers', 'inventory', 'payments', 'solar_projects'].includes(mod);
      grant('Sales Executive', mod, isSales ? 1 : 0, ['quotations', 'sales', 'customers', 'payments'].includes(mod) ? 1 : 0, ['quotations', 'customers'].includes(mod) ? 1 : 0, 0, 0);
      const isPur = ['dashboard', 'purchases', 'suppliers', 'inventory', 'payments', 'reports'].includes(mod);
      grant('Purchase Officer', mod, isPur ? 1 : 0, ['purchases', 'suppliers'].includes(mod) ? 1 : 0, ['purchases', 'suppliers'].includes(mod) ? 1 : 0, 0, 0);
      const isStore = ['dashboard', 'inventory', 'purchases', 'sales', 'combos'].includes(mod);
      grant('Store Keeper', mod, isStore ? 1 : 0, mod === 'inventory' ? 1 : 0, mod === 'inventory' ? 1 : 0, 0, 0);
      const isEng = ['dashboard', 'solar_projects', 'pm_surya_ghar', 'customers', 'inventory', 'quotations'].includes(mod);
      grant('Project Engineer', mod, isEng ? 1 : 0, ['solar_projects', 'pm_surya_ghar'].includes(mod) ? 1 : 0, ['solar_projects', 'pm_surya_ghar'].includes(mod) ? 1 : 0, 0, 0);
      const isHr = ['dashboard', 'hr', 'reports'].includes(mod);
      grant('HR Manager', mod, isHr ? 1 : 0, mod === 'hr' ? 1 : 0, mod === 'hr' ? 1 : 0, 0, mod === 'hr' ? 1 : 0);
    }

    // Users — no hardcoded passwords! Admin claims password on first load.
    run(
      `INSERT INTO users (name, email, phone, password_hash, role_id, branch_id, is_super_admin)
       VALUES ('Parbej Musharof', 'info@hussainenterprise.cloud', '+91 9365647772', NULL, ?, NULL, 1)`,
      roleIds['Super Admin'],
    );
    run(
      `INSERT INTO users (name, email, phone, password_hash, role_id, branch_id, is_super_admin)
       VALUES ('Imran Hussain', 'jalukbari@hussainenterprise.cloud', '+91 9864011223', NULL, ?, ?, 0)`,
      roleIds['Branch Manager'], jalukbariId,
    );
    run(
      `INSERT INTO users (name, email, phone, password_hash, role_id, branch_id, is_super_admin)
       VALUES ('Farhana Begum', 'accounts@hussainenterprise.cloud', '+91 9435022334', NULL, ?, NULL, 0)`,
      roleIds['Accountant'],
    );
    run(
      `INSERT INTO users (name, email, phone, password_hash, role_id, branch_id, is_super_admin)
       VALUES ('Raju Das', 'sales@hussainenterprise.cloud', '+91 9101044556', NULL, ?, ?, 0)`,
      roleIds['Sales Executive'], jalukbariId,
    );
    run(
      `INSERT INTO users (name, email, phone, password_hash, role_id, branch_id, is_super_admin)
       VALUES ('Bikash Kalita', 'engineer@hussainenterprise.cloud', '+91 8876033445', NULL, ?, ?, 0)`,
      roleIds['Project Engineer'], nagaonId,
    );

    // Expense Categories
    const expCats = [
      'Office Rent', 'Salary', 'Electricity', 'Transportation', 'Loading',
      'Unloading', 'Fuel', 'Installation', 'Maintenance', 'Marketing',
      'Internet', 'Food', 'Miscellaneous',
    ];
    for (const c of expCats) run('INSERT INTO expense_categories (name, is_default) VALUES (?, 1)', c);

    // Bank Accounts
    const hdfcMain = run(
      `INSERT INTO bank_accounts (branch_id, bank_name, account_name, branch_name, account_no, ifsc, upi_id, opening_balance, current_balance, show_on_quote)
       VALUES (?, 'HDFC Bank', 'HUSSAIN ENTERPRISE', 'Nagaon', '99999365647772', 'HDFC0002036', 'hussainenterprise8463@sbi', 420000, 420000, 1)`,
      nagaonId,
    ).lastInsertRowid;
    const sbiMain = run(
      `INSERT INTO bank_accounts (branch_id, bank_name, account_name, branch_name, account_no, ifsc, upi_id, opening_balance, current_balance, show_on_quote)
       VALUES (?, 'State Bank of India', 'HUSSAIN ENTERPRISE', 'Haibargaon', '44466228203', 'SBIN0000146', 'hussainenterprise8463@sbi', 360000, 360000, 1)`,
      nagaonId,
    ).lastInsertRowid;
    const hdfcJlb = run(
      `INSERT INTO bank_accounts (branch_id, bank_name, account_name, branch_name, account_no, ifsc, upi_id, opening_balance, current_balance, show_on_quote)
       VALUES (?, 'HDFC Bank', 'HUSSAIN ENTERPRISE JLB', 'Jalukbari', '50200088441290', 'HDFC0002036', '', 195000, 195000, 0)`,
      jalukbariId,
    ).lastInsertRowid;

    // Products catalog (includes Adani + Eastman kit items with exact HSN codes)
    const prodDefs: Array<[string, string, string, string, string, string, string, number, number, number, number, number]> = [
      ['SP-ADA-545', 'Adani 545Wp Bifacial Solar Panel', 'Solar Panels', 'Adani', 'Shine 545', 'Nos', '85414300', 5, 11200, 12200, 13400, 12],
      ['SP-EAS-550', 'Eastman 550Wp Bifacial Solar Panel', 'Solar Panels', 'Eastman', 'ESM-550BF', 'Nos', '85414300', 5, 10800, 11900, 13000, 12],
      ['SP-WAA-550', 'Waaree 550Wp Mono PERC Panel', 'Solar Panels', 'Waaree', 'Bi-55-550', 'Nos', '85414300', 5, 11000, 12000, 13200, 10],
      ['IN-VIS-33', 'VISIONTEK 3.3KW 1PHASE Solar Inverter', 'Solar Inverters', 'Visiontek', 'GTI-3.3K-1PH', 'Pcs', '85044090', 5, 19500, 21500, 23800, 4],
      ['IN-EAS-36', 'Eastman Grid Tie Inverter 3.6KW 1Ph', 'Solar Inverters', 'Eastman', 'GTI-3.6K-1PH', 'Pcs', '85044090', 5, 20200, 22400, 24500, 4],
      ['IN-SOL-5K', 'Solis 5KW 1Phase On-Grid Inverter', 'Solar Inverters', 'Solis', 'S6-GR1P5K', 'Pcs', '85044090', 5, 31500, 34500, 38000, 3],
      ['IN-DEY-5H', 'Deye 5KW Hybrid Inverter', 'Solar Inverters', 'Deye', 'SUN-5K-SG04', 'Pcs', '85044090', 12, 68000, 74000, 79500, 2],
      ['BT-LUM-150', 'Luminous 150Ah Tall Tubular Battery', 'Batteries', 'Luminous', 'LPTT-12150H', 'Nos', '85072000', 28, 11800, 13200, 14500, 6],
      ['ACDB-1PH', 'ACDB 1PH', 'ACDB', 'Swift', '1-5KW 1PH', 'Pcs', '8538', 18, 950, 1150, 1450, 10],
      ['DCDB-SWIFT', 'DCDB SWIFT 1IN 1OUT 1-3KW 1PH', 'DCDB', 'Swift', '1IN-1OUT', 'Pcs', '8538', 18, 1150, 1350, 1650, 10],
      ['ERT-GI-ROD', 'Earthing Electrode GI', 'Earthing Materials', 'Standard', '1M GI', 'Nos', '85359000', 18, 420, 520, 650, 20],
      ['ERT-PIT-CVR', 'Pit Cover', 'Earthing Materials', 'Standard', 'Heavy Duty', 'Pcs', '8538', 18, 220, 280, 360, 20],
      ['ERT-LA-CB', 'LIGHTNING ARRESTOR C/B', 'Earthing Materials', 'Standard', 'Copper Bonded', 'Pcs', '8538', 18, 650, 820, 1050, 10],
      ['ERT-CHEM-15', 'EARTHING Chemical 15KG', 'Earthing Materials', 'Standard', '15KG Bag', 'Pcs', '85414300', 18, 380, 460, 580, 15],
      ['ERT-NUT-BLT', 'EARTHING Nut 1" + BOLT + WASHER', 'Earthing Materials', 'Standard', '1 Inch GI', 'Set', '85414300', 18, 65, 85, 120, 30],
      ['ACC-MC4', 'MC4 Solar Connectors (Male & Female)', 'Installation Accessories', 'Standard', '1000V DC', 'Pair', '85369090', 18, 85, 110, 145, 40],
      ['EL-HPL-MTR', '5-30 HPL Meter Without Box', 'Electrical Products', 'HPL', '5-30A 1Ph', 'Pcs', '90283010', 18, 820, 980, 1200, 10],
      ['ACC-CTRAY', 'Cable Tray 45x45', 'Installation Accessories', 'Standard', '45x45mm', 'Pcs', '73269099', 18, 260, 320, 410, 10],
      ['ACC-WPIPE', 'Welkm Pipe 25MM', 'Installation Accessories', 'Welkm', '25MM PVC', 'Pcs', '39172390', 18, 88, 110, 140, 40],
      ['ACC-WBAND', 'Welkm Band', 'Installation Accessories', 'Welkm', '25MM', 'Pcs', '73269099', 18, 16, 22, 30, 50],
      ['ACC-RTEE', 'Richa Tee 1 Inch Ivory', 'Installation Accessories', 'Richa', '1 Inch', 'Pcs', '39174000', 18, 18, 24, 32, 50],
      ['ACC-FLEX', 'PVC Flexible Pipe 25MM 15m Roll', 'Installation Accessories', 'Standard', '15m Roll', 'Roll', '39172390', 18, 210, 260, 340, 12],
      ['ACC-PSAD', '25MM Pin Saddle', 'Installation Accessories', 'Standard', '25MM', 'Pcs', '73269099', 18, 4, 6, 9, 100],
      ['ACC-CTIE', 'Cable Tie 250MM', 'Installation Accessories', 'Standard', '250MM', 'Pcs', '39269090', 18, 3, 5, 7, 150],
      ['STR-MONO300', 'Mono Rail 300M', 'Solar Structures', 'Standard', '300MM Alu', 'Pcs', '73089090', 18, 185, 225, 275, 40],
      ['EL-LUG16', '16MM Aluminium Flat Lugs', 'Electrical Products', 'Standard', '16MM', 'Pcs', '85369090', 18, 14, 20, 28, 60],
      ['EL-LUG6', '6MM Pin Lugs', 'Electrical Products', 'Standard', '6MM', 'Pcs', '85369090', 18, 6, 9, 14, 100],
      ['ACC-GWTAB', 'GW Black Tab', 'Installation Accessories', 'Standard', 'Black', 'Pcs', '39199090', 18, 35, 48, 65, 30],
      ['ACC-WSCR', 'Wooden Screw (25)+ Gutka Set (25)', 'Installation Accessories', 'Standard', '25 Set', 'Set', '73181500', 18, 4, 6, 10, 150],
      ['ACC-SDS', 'SD Screw', 'Installation Accessories', 'Standard', 'Self Drilling', 'Pcs', '73181400', 18, 4, 6, 10, 150],
      ['ACC-LKBOLT', 'L & Key Bolt', 'Installation Accessories', 'Standard', 'SS M8', 'Pcs', '73181500', 18, 12, 16, 22, 100],
      ['ACC-LKNUT', 'L & Key Nut', 'Installation Accessories', 'Standard', 'SS M8', 'Pcs', '73181600', 18, 8, 12, 16, 100],
      ['STR-MIDU', 'Mid Clamp (U)', 'Solar Structures', 'Standard', 'Alu U', 'Pcs', '76169990', 18, 28, 36, 48, 60],
      ['STR-ENDZ', 'End Clamp (Z)', 'Solar Structures', 'Standard', 'Alu Z', 'Pcs', '76169990', 18, 26, 34, 46, 40],
      ['CAB-DC-4', 'Polycab 4 sqmm DC Solar Cable', 'Solar Cables', 'Polycab', 'Red/Black', 'Mtr', '85446090', 18, 42, 52, 65, 200],
      ['CAB-AC-4', 'Polycab 4 sqmm 2-Core AC Cable', 'Solar Cables', 'Polycab', 'PVC', 'Mtr', '85444999', 18, 56, 68, 82, 100],
    ];
    const prodIdByName: Record<string, number> = {};
    for (const [sku, name, cat, brand, model, unit, hsn, gst, pr, wr, rr, min] of prodDefs) {
      const pid = run(
        `INSERT INTO products (sku, name, category, brand, model, unit, hsn_code, gst_rate, purchase_rate, wholesale_rate, retail_rate, min_stock)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        sku, name, cat, brand, model, unit, hsn, gst, pr, wr, rr, min,
      ).lastInsertRowid;
      prodIdByName[name.toLowerCase()] = pid;
      // Seed realistic branch stock (with a couple intentionally low for alerts)
      const isLow = sku === 'IN-VIS-33' || sku === 'IN-EAS-36' || sku === 'IN-DEY-5H';
      const nQty = isLow ? 2 : Math.max(min * 3, 25);
      const jQty = isLow ? 1 : Math.max(min * 2, 15);
      run('INSERT INTO branch_stock (branch_id, product_id, qty) VALUES (?, ?, ?)', nagaonId, pid, nQty);
      run('INSERT INTO branch_stock (branch_id, product_id, qty) VALUES (?, ?, ?)', jalukbariId, pid, jQty);
    }

    const pid = (name: string) => prodIdByName[name.toLowerCase()] || null;

    // Combos (reusable master templates including ADANI 3KW FULL KIT & EASTMAN 3KW FULL KIT)
    const eastmanItems = EASTMAN_3KW_CHALLAN_ITEMS.map((c) => ({
      product_id: pid(c.item_name),
      item_name: c.item_name,
      hsn_code: c.hsn_code,
      qty: c.qty,
      unit: c.unit,
      rate: 0,
      discount_pct: 0,
      gst_rate: 5,
      is_optional: false,
    }));
    const adaniItems = eastmanItems.map((c) => {
      if (c.item_name.startsWith('Eastman 550Wp')) return { ...c, product_id: pid('Adani 545Wp Bifacial Solar Panel'), item_name: 'Adani 545Wp Bifacial Solar Panel' };
      if (c.item_name.startsWith('Eastman Grid Tie')) return { ...c, product_id: pid('VISIONTEK 3.3KW 1PHASE Solar Inverter'), item_name: 'VISIONTEK 3.3KW 1PHASE Solar Inverter' };
      return c;
    });

    const insertCombo = (code: string, name: string, cat: string, kw: number, price: number, desc: string, items: typeof adaniItems) => {
      const cid = run(
        `INSERT INTO combos (code, name, category, capacity_kw, description, selling_price, gst_rate, version, default_items_json)
         VALUES (?, ?, ?, ?, ?, ?, 5, 1, ?)`,
        code, name, cat, kw, desc, price, JSON.stringify(items),
      ).lastInsertRowid;
      items.forEach((it, idx) => {
        run(
          `INSERT INTO combo_items (combo_id, product_id, item_name, qty, unit, rate, discount_pct, gst_rate, is_optional, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          cid, it.product_id, it.item_name, it.qty, it.unit, it.rate, it.discount_pct, it.gst_rate, it.is_optional ? 1 : 0, idx,
        );
      });
      run(
        `INSERT INTO combo_versions (combo_id, version, name, description, selling_price, gst_rate, items_json, changed_by_name, change_note)
         VALUES (?, 1, ?, ?, ?, 5, ?, 'System', 'Initial master template')`,
        cid, name, desc, price, JSON.stringify(items),
      );
      return cid;
    };

    const adani3kwComboId = insertCombo('CMB-ADA-3KW', 'ADANI 3KW FULL KIT', 'On-grid', 3, 105300, 'Complete 3KW On-Grid Adani Bifacial Kit with Visiontek Inverter & full accessories', adaniItems);
    const eastman3kwComboId = insertCombo('CMB-EAS-3KW', 'EASTMAN 3KW FULL KIT', 'On-grid', 3, 104500, 'Complete 3KW On-Grid Eastman 550Wp Bifacial Kit with 3.6KW 1Ph Inverter & full accessories', eastmanItems);
    insertCombo('CMB-1KW-OG', '1KW Solar On-Grid Combo', 'On-grid', 1, 52000, 'Starter 1KW rooftop solar package', [
      { product_id: pid('Adani 545Wp Bifacial Solar Panel'), item_name: 'Adani 545Wp Bifacial Solar Panel', hsn_code: '85414300', qty: 2, unit: 'Nos', rate: 12200, discount_pct: 0, gst_rate: 5, is_optional: false },
      { product_id: pid('ACDB 1PH'), item_name: 'ACDB 1PH', hsn_code: '8538', qty: 1, unit: 'Pcs', rate: 1150, discount_pct: 0, gst_rate: 5, is_optional: false },
      { product_id: pid('DCDB SWIFT 1IN 1OUT 1-3KW 1PH'), item_name: 'DCDB SWIFT 1IN 1OUT 1-3KW 1PH', hsn_code: '8538', qty: 1, unit: 'Pcs', rate: 1350, discount_pct: 0, gst_rate: 5, is_optional: false },
    ]);
    insertCombo('CMB-2KW-OG', '2KW Solar On-Grid Combo', 'On-grid', 2, 82000, 'Compact 2KW home solar package', adaniItems.slice(0, 10));
    insertCombo('CMB-5KW-OG', '5KW Solar On-Grid Combo', 'On-grid', 5, 198000, '5KW commercial / large home kit with Solis inverter', [
      { product_id: pid('Adani 545Wp Bifacial Solar Panel'), item_name: 'Adani 545Wp Bifacial Solar Panel', hsn_code: '85414300', qty: 10, unit: 'Nos', rate: 12200, discount_pct: 0, gst_rate: 5, is_optional: false },
      { product_id: pid('Solis 5KW 1Phase On-Grid Inverter'), item_name: 'Solis 5KW 1Phase On-Grid Inverter', hsn_code: '85044090', qty: 1, unit: 'Pcs', rate: 34500, discount_pct: 0, gst_rate: 5, is_optional: false },
      { product_id: pid('ACDB 1PH'), item_name: 'ACDB 1PH', hsn_code: '8538', qty: 1, unit: 'Pcs', rate: 1150, discount_pct: 0, gst_rate: 5, is_optional: false },
    ]);
    insertCombo('CMB-10KW-OG', '10KW Solar On-Grid Combo', 'On-grid', 10, 385000, '10KW commercial rooftop system', [
      { product_id: pid('Adani 545Wp Bifacial Solar Panel'), item_name: 'Adani 545Wp Bifacial Solar Panel', hsn_code: '85414300', qty: 18, unit: 'Nos', rate: 12000, discount_pct: 0, gst_rate: 5, is_optional: false },
      { product_id: pid('Solis 5KW 1Phase On-Grid Inverter'), item_name: 'Solis 5KW 1Phase On-Grid Inverter', hsn_code: '85044090', qty: 2, unit: 'Pcs', rate: 34000, discount_pct: 0, gst_rate: 5, is_optional: false },
    ]);
    insertCombo('CMB-3KW-OFF', '3KW Off-Grid Solar Combo', 'Off-grid', 3, 165000, '3KW battery backup solar system', [
      { product_id: pid('Waaree 550Wp Mono PERC Panel'), item_name: 'Waaree 550Wp Mono PERC Panel', hsn_code: '85414300', qty: 6, unit: 'Nos', rate: 12000, discount_pct: 0, gst_rate: 5, is_optional: false },
      { product_id: pid('Luminous 150Ah Tall Tubular Battery'), item_name: 'Luminous 150Ah Tall Tubular Battery', hsn_code: '85072000', qty: 4, unit: 'Nos', rate: 13200, discount_pct: 0, gst_rate: 5, is_optional: false },
    ]);
    insertCombo('CMB-5KW-HYB', '5KW Hybrid Solar Combo', 'Hybrid', 5, 295000, '5KW Deye Hybrid inverter + panels + battery bank', [
      { product_id: pid('Adani 545Wp Bifacial Solar Panel'), item_name: 'Adani 545Wp Bifacial Solar Panel', hsn_code: '85414300', qty: 10, unit: 'Nos', rate: 12000, discount_pct: 0, gst_rate: 5, is_optional: false },
      { product_id: pid('Deye 5KW Hybrid Inverter'), item_name: 'Deye 5KW Hybrid Inverter', hsn_code: '85044090', qty: 1, unit: 'Pcs', rate: 74000, discount_pct: 0, gst_rate: 5, is_optional: false },
      { product_id: pid('Luminous 150Ah Tall Tubular Battery'), item_name: 'Luminous 150Ah Tall Tubular Battery', hsn_code: '85072000', qty: 4, unit: 'Nos', rate: 13200, discount_pct: 0, gst_rate: 5, is_optional: false },
    ]);

    // Customers (includes A R ENTERPRISE and PAPU ENTERPRISE from user PDFs)
    const arEntId = run(
      `INSERT INTO customers (branch_id, name, company_name, phone, email, address, city, state, state_code, gstin, category, notes)
       VALUES (?, 'A R ENTERPRISE', 'A R ENTERPRISE', '9435011223', 'ar.enterprise@example.com', 'Begenaati, Nagaon', 'Nagaon', 'Assam', '18', '', 'Dealer', 'Repeat solar kit buyer')`,
      nagaonId,
    ).lastInsertRowid;
    const papuEntId = run(
      `INSERT INTO customers (branch_id, name, company_name, phone, email, address, city, state, state_code, gstin, category, notes)
       VALUES (?, 'PAPU ENTERPRISE', 'PAPU ENTERPRISE', '9864077889', '', 'Nagaon, Assam', 'Nagaon', 'Assam', '18', '', 'Dealer', 'Eastman 3KW Full Kit delivery challan customer')`,
      nagaonId,
    ).lastInsertRowid;
    const kamrupHomeId = run(
      `INSERT INTO customers (branch_id, name, company_name, phone, email, address, city, state, state_code, gstin, category)
       VALUES (?, 'Dipak Sarma', '', '9706022334', 'dipak.sarma@example.com', 'Jalukbari, Near Gauhati University', 'Guwahati', 'Assam', '18', '', 'PM Surya Ghar')`,
      jalukbariId,
    ).lastInsertRowid;
    const bharaliId = run(
      `INSERT INTO customers (branch_id, name, company_name, phone, email, address, city, state, state_code, gstin, category)
       VALUES (?, 'Bharali Hardware & Electricals', 'Bharali Hardware', '9854033445', '', 'Maligaon Chariali', 'Guwahati', 'Assam', '18', '18AABFB1234K1Z2', 'Wholesale')`,
      jalukbariId,
    ).lastInsertRowid;

    // Suppliers
    const adaniSupId = run(
      `INSERT INTO suppliers (branch_id, name, contact_person, phone, email, address, state, state_code, gstin, bank_name, account_name, account_no, ifsc)
       VALUES (?, 'Northeast Solar Distributors', 'Sandeep Agarwal', '9435099881', 'orders@nesolar.example.com', 'Beltola, Guwahati, Assam', 'Assam', '18', '18AAECN4455M1Z8', 'ICICI Bank', 'Northeast Solar Distributors', '004205009876', 'ICIC0000042')`,
      jalukbariId,
    ).lastInsertRowid;
    const eastmanSupId = run(
      `INSERT INTO suppliers (branch_id, name, contact_person, phone, email, address, state, state_code, gstin, bank_name, account_name, account_no, ifsc)
       VALUES (?, 'Eastman Auto & Power Ltd', 'Vikram Mehta', '9811044332', 'dispatch@eastman.example.com', 'Gurugram, Haryana', 'Haryana', '06', '06AAACE2341F1Z5', 'HDFC Bank', 'Eastman Auto & Power Ltd', '00112233445566', 'HDFC0000011')`,
      nagaonId,
    ).lastInsertRowid;

    // Sample Quotation HE-Q/2026-27/12/4090 (₹1,05,300)
    const qCalc = calculateDocument({
      items: [{
        line_type: 'bundle',
        combo_id: adani3kwComboId,
        title: 'ADANI 3KW FULL KIT',
        hsn_code: '85414300',
        qty: 1,
        unit: 'Kit',
        rate: 105300,
        gst_rate: 5,
        child_items: adaniItems,
      }],
      pricing_mode: 'inclusive',
      tax_type: 'cgst_sgst',
    });
    const q1Id = run(
      `INSERT INTO quotations (quote_no, branch_id, customer_id, quote_date, valid_until, expected_delivery, pricing_mode, tax_type, status,
        item_subtotal, bundle_subtotal, combo_subtotal, line_discount_total, overall_discount_type, overall_discount_value, overall_discount_amount,
        taxable_amount, cgst_amount, sgst_amount, igst_amount, grand_total, advance_amount, balance_payable, terms_text, footer_note, created_by_name)
       VALUES ('HE-Q/2026-27/12/4090', ?, ?, '2026-12-20', '2026-12-30', '2026-12-29', 'inclusive', 'cgst_sgst', 'Sent',
        ?, ?, ?, ?, 'flat', 0, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'All above items Including GST', 'Parbej Musharof')`,
      nagaonId, arEntId, qCalc.item_subtotal, qCalc.bundle_subtotal, qCalc.combo_subtotal, qCalc.line_discount_total,
      qCalc.overall_discount_amount, qCalc.taxable_amount, qCalc.cgst_amount, qCalc.sgst_amount, qCalc.igst_amount,
      qCalc.grand_total, qCalc.balance_payable, DEFAULT_TERMS,
    ).lastInsertRowid;
    const ql1 = qCalc.lines[0];
    run(
      `INSERT INTO quotation_items (quotation_id, line_type, combo_id, title, hsn_code, qty, unit, rate, discount_pct, discount_amount, gst_rate, taxable_amount, tax_amount, line_total, child_items_json, sort_order)
       VALUES (?, 'bundle', ?, ?, '85414300', 1, 'Kit', ?, 0, 0, 5, ?, ?, ?, ?, 0)`,
      q1Id, adani3kwComboId, ql1.title, ql1.rate, ql1.taxable_amount, ql1.tax_amount, ql1.line_total, JSON.stringify(ql1.child_items),
    );

    // Second Quotation
    const q2Calc = calculateDocument({
      items: [{ line_type: 'combo', combo_id: eastman3kwComboId, title: 'EASTMAN 3KW FULL KIT', hsn_code: '85414300', qty: 2, unit: 'Kit', rate: 104500, gst_rate: 5, child_items: eastmanItems }],
      pricing_mode: 'inclusive',
      tax_type: 'cgst_sgst',
    });
    const q2Id = run(
      `INSERT INTO quotations (quote_no, branch_id, customer_id, quote_date, valid_until, pricing_mode, tax_type, status,
        item_subtotal, bundle_subtotal, combo_subtotal, taxable_amount, cgst_amount, sgst_amount, igst_amount, grand_total, balance_payable, terms_text, footer_note, created_by_name)
       VALUES ('HE-Q/2026-27/12/4091', ?, ?, '2026-12-26', '2027-01-05', 'inclusive', 'cgst_sgst', 'Draft',
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'All above items Including GST', 'Raju Das')`,
      jalukbariId, bharaliId, q2Calc.item_subtotal, q2Calc.bundle_subtotal, q2Calc.combo_subtotal, q2Calc.taxable_amount,
      q2Calc.cgst_amount, q2Calc.sgst_amount, q2Calc.igst_amount, q2Calc.grand_total, q2Calc.grand_total, DEFAULT_TERMS,
    ).lastInsertRowid;
    run(
      `INSERT INTO quotation_items (quotation_id, line_type, combo_id, title, hsn_code, qty, unit, rate, gst_rate, taxable_amount, tax_amount, line_total, child_items_json, sort_order)
       VALUES (?, 'combo', ?, 'EASTMAN 3KW FULL KIT', '85414300', 2, 'Kit', 104500, 5, ?, ?, ?, ?, 0)`,
      q2Id, eastman3kwComboId, q2Calc.taxable_amount, q2Calc.cgst_amount + q2Calc.sgst_amount, q2Calc.grand_total, JSON.stringify(eastmanItems),
    );

    // Sample Delivery Challan matching user's exact PDF HE-DC/2026-27/12/3097
    const dcId = run(
      `INSERT INTO delivery_challans (challan_no, branch_id, customer_id, challan_date, dispatch_date, vehicle_no, deliver_to_address, driver_name, transport_name, status, notes, created_by_name)
       VALUES ('HE-DC/2026-27/12/3097', ?, ?, '2026-12-30', '', '', '', '', '', 'Draft', 'Eastman 3KW Full Kit dispatch challan', 'Admin User')`,
      nagaonId, papuEntId,
    ).lastInsertRowid;
    run(
      `INSERT INTO delivery_challan_items (challan_id, line_type, combo_id, title, hsn_code, qty, unit, child_items_json, sort_order)
       VALUES (?, 'bundle', ?, 'EASTMAN 3KW FULL KIT', '85414300', 1, 'Kit', ?, 0)`,
      dcId, eastman3kwComboId, JSON.stringify(EASTMAN_3KW_CHALLAN_ITEMS),
    );

    // Sample Sales Invoices + Ledger Entries
    const seedInv = (no: string, brId: number, custId: number, date: string, title: string, qty: number, rate: number, paid: number, bankId: number, children: typeof eastmanItems = []) => {
      const calc = calculateDocument({
        items: [{ line_type: children.length ? 'bundle' : 'normal', title, hsn_code: '85414300', qty, unit: children.length ? 'Kit' : 'Nos', rate, gst_rate: 5, child_items: children }],
        pricing_mode: 'inclusive',
        tax_type: 'cgst_sgst',
      });
      const bal = Math.max(0, calc.grand_total - paid);
      const status = bal <= 0.01 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
      const invId = run(
        `INSERT INTO invoices (invoice_no, branch_id, customer_id, invoice_date, due_date, sale_type, pricing_mode, tax_type, status,
          item_subtotal, bundle_subtotal, combo_subtotal, taxable_amount, cgst_amount, sgst_amount, igst_amount, grand_total, paid_amount, balance_amount, terms_text, created_by_name)
         VALUES (?, ?, ?, ?, ?, 'gst', 'inclusive', 'cgst_sgst', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Parbej Musharof')`,
        no, brId, custId, date, date, status, calc.item_subtotal, calc.bundle_subtotal, calc.combo_subtotal,
        calc.taxable_amount, calc.cgst_amount, calc.sgst_amount, calc.igst_amount, calc.grand_total, paid, bal, DEFAULT_TERMS,
      ).lastInsertRowid;
      run(
        `INSERT INTO invoice_items (invoice_id, line_type, title, hsn_code, qty, unit, rate, gst_rate, taxable_amount, tax_amount, line_total, child_items_json, sort_order)
         VALUES (?, ?, ?, '85414300', ?, ?, ?, 5, ?, ?, ?, ?, 0)`,
        invId, children.length ? 'bundle' : 'normal', title, qty, children.length ? 'Kit' : 'Nos', rate, calc.taxable_amount, calc.cgst_amount + calc.sgst_amount, calc.grand_total, JSON.stringify(children),
      );
      const cust = get<{ name: string }>('SELECT name FROM customers WHERE id=?', custId)!;
      postAccountingEntry({
        entryNo: `HE-VCH-${invId}A`, branchId: brId, entryDate: date, voucherType: 'Sale',
        debitAccount: `Customer - ${cust.name}`, creditAccount: 'Sales Revenue',
        partyType: 'customer', partyId: custId, amount: calc.grand_total, narration: `Tax Invoice ${no}`, refType: 'invoice', refId: invId, refNo: no,
      });
      if (paid > 0) {
        const b = get<{ bank_name: string }>('SELECT bank_name FROM bank_accounts WHERE id=?', bankId)!;
        run(
          `INSERT INTO payments (receipt_no, branch_id, direction, party_type, party_id, party_name, invoice_id, ref_no, payment_date, total_amount, splits_json, remarks)
           VALUES (?, ?, 'in', 'customer', ?, ?, ?, ?, ?, ?, ?, 'Against invoice')`,
          `HE-RCP-${no.slice(-3)}`, brId, custId, cust.name, invId, no, date, paid, JSON.stringify([{ mode: 'Bank Transfer', amount: paid, bank_account_id: bankId }]),
        );
        postAccountingEntry({
          entryNo: `HE-VCH-${invId}B`, branchId: brId, entryDate: date, voucherType: 'Receipt',
          debitAccount: bankAccountLabel(bankId, b.bank_name), creditAccount: `Customer - ${cust.name}`,
          partyType: 'customer', partyId: custId, bankAccountId: bankId, paymentMode: 'Bank Transfer', amount: paid, narration: `Payment received for ${no}`, refType: 'invoice', refId: invId, refNo: no,
        });
      }
      return invId;
    };

    seedInv('HE-INV/2026-27/101', nagaonId, arEntId, '2026-09-18', 'ADANI 3KW FULL KIT', 2, 105300, 210600, hdfcMain, adaniItems);
    seedInv('HE-INV/2026-27/102', jalukbariId, kamrupHomeId, '2026-10-12', 'EASTMAN 3KW FULL KIT', 1, 104500, 75000, hdfcJlb, eastmanItems);
    seedInv('HE-INV/2026-27/103', jalukbariId, bharaliId, '2026-11-21', '5KW Solar On-Grid Combo', 1, 198000, 198000, hdfcJlb);
    seedInv('HE-INV/2026-27/104', nagaonId, papuEntId, '2026-12-10', 'EASTMAN 3KW FULL KIT', 1, 104500, 50000, sbiMain, eastmanItems);
    seedInv('HE-INV/2026-27/105', jalukbariId, bharaliId, '2026-12-22', 'Adani 545Wp Bifacial Solar Panel', 10, 13400, 134000, hdfcJlb);

    // Purchases + PO
    const pur1 = run(
      `INSERT INTO purchases (ref_no, doc_type, branch_id, supplier_id, purchase_date, supplier_invoice_no, status, taxable_amount, cgst_amount, sgst_amount, grand_total, paid_amount, balance_amount)
       VALUES ('HE-PUR-201', 'invoice', ?, ?, '2026-11-15', 'NES-8841', 'Received', 300000, 7500, 7500, 315000, 200000, 115000)`,
      jalukbariId, adaniSupId,
    ).lastInsertRowid;
    postAccountingEntry({
      entryNo: 'HE-VCH-P1', branchId: jalukbariId, entryDate: '2026-11-15', voucherType: 'Purchase',
      debitAccount: 'Purchase / Inventory', creditAccount: 'Supplier - Northeast Solar Distributors',
      partyType: 'supplier', partyId: adaniSupId, amount: 315000, narration: 'Purchase HE-PUR-201', refType: 'purchase', refId: pur1, refNo: 'HE-PUR-201',
    });
    run(
      `INSERT INTO purchases (ref_no, doc_type, branch_id, supplier_id, purchase_date, status, taxable_amount, cgst_amount, sgst_amount, grand_total, paid_amount, balance_amount)
       VALUES ('HE-PO-202', 'po', ?, ?, '2026-12-27', 'Ordered', 180000, 4500, 4500, 189000, 0, 189000)`,
      nagaonId, eastmanSupId,
    );

    // Expenses
    const expSeed: Array<[string, number, string, string, string, number, string, number | null]> = [
      ['HE-EXP-301', nagaonId, '2026-12-02', 'Office Rent', 'Haibargaon Complex', 18000, 'Bank Transfer', hdfcMain],
      ['HE-EXP-302', jalukbariId, '2026-12-05', 'Office Rent', 'AT Road Landlord', 22000, 'Bank Transfer', hdfcJlb],
      ['HE-EXP-303', jalukbariId, '2026-12-14', 'Transportation', 'Assam Cargo', 6400, 'Cash', null],
      ['HE-EXP-304', nagaonId, '2026-12-18', 'Loading', 'Daily Labour', 2200, 'Cash', null],
    ];
    for (const [vno, bId, dt, cat, vend, amt, mode, bankId] of expSeed) {
      const eid = run(
        `INSERT INTO expenses (voucher_no, branch_id, expense_date, category, vendor_name, amount, payment_mode, bank_account_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Approved')`,
        vno, bId, dt, cat, vend, amt, mode, bankId,
      ).lastInsertRowid;
      const b = bankId ? get<{ bank_name: string }>('SELECT bank_name FROM bank_accounts WHERE id=?', bankId) : undefined;
      postAccountingEntry({
        entryNo: `HE-VCH-${vno}`, branchId: bId, entryDate: dt, voucherType: 'Expense',
        debitAccount: `Expense - ${cat}`, creditAccount: b ? bankAccountLabel(bankId!, b.bank_name) : 'Cash in Hand',
        bankAccountId: bankId, paymentMode: mode, amount: amt, narration: `${vno}: ${cat} (${vend})`, refType: 'expense', refId: eid, refNo: vno,
      });
    }

    // Follow-up
    run(
      `INSERT INTO customer_followups (customer_id, branch_id, quotation_id, followup_date, followup_time, mode, summary, status, assigned_to)
       VALUES (?, ?, ?, ?, '11:30', 'Call', 'Confirm dispatch date for HE-Q/2026-27/12/4090', 'Pending', 'Parbej Musharof')`,
      arEntId, nagaonId, q1Id, new Date().toISOString().slice(0, 10),
    );

    // Solar Project & PM Surya Ghar
    run(
      `INSERT INTO solar_projects (project_code, branch_id, customer_id, capacity_kw, system_type, panel_brand, inverter_brand, survey_date, install_start_date, team_lead, status, contract_value, paid_amount, warranty_panel_yrs, warranty_inverter_yrs)
       VALUES ('PRJ-2026-001', ?, ?, 3, 'On-Grid', 'Eastman', 'Eastman', '2026-10-05', '2026-10-15', 'Bikash Kalita', 'Installation In Progress', 104500, 75000, 25, 5)`,
      jalukbariId, kamrupHomeId,
    );
    run(
      `INSERT INTO pm_surya_ghar (branch_id, customer_id, consumer_no, application_no, discom, vendor_name, sanctioned_kw, loan_applied, loan_bank, loan_amount, loan_status, subsidy_amount, subsidy_status, installation_status, inspection_status, payment_status)
       VALUES (?, ?, '051000012345', 'PMSG-AS-2026-00412', 'APDCL', 'Hussain Enterprise', 3, 1, 'SBI', 120000, 'Sanctioned', 78000, 'Eligible', 'Scheduled', 'Pending', 'Partial')`,
      jalukbariId, kamrupHomeId,
    );

    // Employees
    const emps: Array<[string, number, string, string, string, string, number, number]> = [
      ['EMP-001', nagaonId, 'Parbej Musharof', '9365647772', 'Management', 'Proprietor', 45000, 5000],
      ['EMP-002', jalukbariId, 'Imran Hussain', '9864011223', 'Management', 'Branch Manager', 28000, 4000],
      ['EMP-003', nagaonId, 'Farhana Begum', '9435022334', 'Accounts', 'Senior Accountant', 24000, 3000],
      ['EMP-004', jalukbariId, 'Raju Das', '9101044556', 'Sales', 'Sales Executive', 18000, 3000],
      ['EMP-005', nagaonId, 'Bikash Kalita', '8876033445', 'Installation', 'Solar Engineer', 22000, 3000],
    ];
    for (const [code, bId, name, phone, dept, desig, basic, hra] of emps) {
      run(
        `INSERT INTO employees (emp_code, branch_id, name, phone, department, designation, join_date, basic_salary, hra, status)
         VALUES (?, ?, ?, ?, ?, ?, '2025-04-01', ?, ?, 'Active')`,
        code, bId, name, phone, dept, desig, basic, hra,
      );
    }

    recalcBankBalance(hdfcMain);
    recalcBankBalance(sbiMain);
    recalcBankBalance(hdfcJlb);

    // Ensure every product has a stock row in every branch
    const branches = all<{ id: number }>('SELECT id FROM branches');
    const prods = all<{ id: number }>('SELECT id FROM products');
    for (const b of branches) for (const p of prods) ensureBranchStockRow(b.id, p.id);
  });
}
