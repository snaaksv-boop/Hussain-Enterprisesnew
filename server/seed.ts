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
      quote_seq: '1',
      invoice_prefix: 'HE-INV',
      invoice_seq: '1',
      challan_prefix: 'HE-DC',
      challan_seq: '1',
      purchase_prefix: 'HE-PUR',
      po_prefix: 'HE-PO',
      purchase_seq: '1',
      receipt_prefix: 'HE-RCP',
      payment_seq: '1',
      expense_prefix: 'HE-EXP',
      expense_seq: '1',
      voucher_seq: '1',
      project_seq: '1',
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
       VALUES ('NGN', 'Nagaon Head Office', 'Rangagorah Huz, PO: Haibargaon', 'Nagaon', 'Assam', '18', '782002', '+91 9365647772', 'info@hussainenterprise.cloud', '18ADBPH0771R2Z6', 1, 0)`,
    ).lastInsertRowid;
    const jalukbariId = run(
      `INSERT INTO branches (code, name, address, city, state, state_code, pin, phone, email, gstin, is_head_office, cash_opening_balance)
       VALUES ('JLB', 'Jalukbari Branch', 'AT Road, Near Jalukbari Flyover', 'Guwahati', 'Assam', '18', '781014', '+91 9365647772', 'jalukbari@hussainenterprise.cloud', '18ADBPH0771R2Z6', 0, 0)`,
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

    // Bank Accounts (opening balance starts at 0 for clean launch)
    const hdfcMain = run(
      `INSERT INTO bank_accounts (branch_id, bank_name, account_name, branch_name, account_no, ifsc, upi_id, opening_balance, current_balance, show_on_quote)
       VALUES (?, 'HDFC Bank', 'HUSSAIN ENTERPRISE', 'Nagaon', '99999365647772', 'HDFC0002036', 'hussainenterprise8463@sbi', 0, 0, 1)`,
      nagaonId,
    ).lastInsertRowid;
    const sbiMain = run(
      `INSERT INTO bank_accounts (branch_id, bank_name, account_name, branch_name, account_no, ifsc, upi_id, opening_balance, current_balance, show_on_quote)
       VALUES (?, 'State Bank of India', 'HUSSAIN ENTERPRISE', 'Haibargaon', '44466228203', 'SBIN0000146', 'hussainenterprise8463@sbi', 0, 0, 1)`,
      nagaonId,
    ).lastInsertRowid;
    const hdfcJlb = run(
      `INSERT INTO bank_accounts (branch_id, bank_name, account_name, branch_name, account_no, ifsc, upi_id, opening_balance, current_balance, show_on_quote)
       VALUES (?, 'HDFC Bank', 'HUSSAIN ENTERPRISE JLB', 'Jalukbari', '50200088441290', 'HDFC0002036', '', 0, 0, 0)`,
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
      // Launch mode: start every product at 0 stock in every branch
      run('INSERT INTO branch_stock (branch_id, product_id, qty) VALUES (?, ?, 0)', nagaonId, pid);
      run('INSERT INTO branch_stock (branch_id, product_id, qty) VALUES (?, ?, 0)', jalukbariId, pid);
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

    insertCombo('CMB-ADA-3KW', 'ADANI 3KW FULL KIT', 'On-grid', 3, 105300, 'Complete 3KW On-Grid Adani Bifacial Kit with Visiontek Inverter & full accessories', adaniItems);
    insertCombo('CMB-EAS-3KW', 'EASTMAN 3KW FULL KIT', 'On-grid', 3, 104500, 'Complete 3KW On-Grid Eastman 550Wp Bifacial Kit with 3.6KW 1Ph Inverter & full accessories', eastmanItems);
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

    // Clean launch: 0 demo customers, 0 demo suppliers, 0 demo transactions.
    // Users create real customers, suppliers, purchases, quotations, and invoices directly.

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
