export type PageKey =
  | 'dashboard'
  | 'quotations'
  | 'quotation_builder'
  | 'combos'
  | 'sales'
  | 'delivery_challans'
  | 'purchases'
  | 'inventory'
  | 'customers'
  | 'suppliers'
  | 'payments'
  | 'expenses'
  | 'accounting'
  | 'solar_projects'
  | 'pm_surya_ghar'
  | 'hr'
  | 'reports'
  | 'settings';

export type ActionName = 'view' | 'create' | 'edit' | 'delete' | 'approve';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  phone: string;
  role_id: number;
  role_name: string;
  branch_id: number | null;
  branch_name: string | null;
  is_head_office: boolean;
  is_super_admin: boolean;
  permissions: Record<string, Record<ActionName, boolean>>;
}

export interface Branch {
  id: number;
  code: string;
  name: string;
  address: string;
  city: string;
  state: string;
  state_code: string;
  pin: string;
  phone: string;
  email: string;
  gstin: string;
  is_head_office: number;
  cash_opening_balance: number;
  active: number;
}

export interface BankAccount {
  id: number;
  branch_id: number;
  branch_label?: string;
  bank_name: string;
  account_name: string;
  branch_name: string;
  account_no: string;
  ifsc: string;
  upi_id: string;
  opening_balance: number;
  current_balance: number;
  show_on_quote: number;
  active: number;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  description: string;
  category: string;
  brand: string;
  model: string;
  unit: string;
  hsn_code: string;
  gst_rate: number;
  purchase_rate: number;
  wholesale_rate: number;
  retail_rate: number;
  min_stock: number;
  stock_qty?: number;
  qty?: number;
  reserved_qty?: number;
  damaged_qty?: number;
}

export interface ChildLineItem {
  product_id?: number | null;
  item_name: string;
  description?: string;
  brand?: string;
  model?: string;
  hsn_code?: string;
  qty: number;
  unit: string;
  rate: number;
  discount_pct?: number;
  gst_rate?: number;
  is_optional?: boolean | number;
}

export interface ComboTemplate {
  id: number;
  code: string;
  name: string;
  category: string;
  capacity_kw: number;
  description: string;
  selling_price: number;
  gst_rate: number;
  version: number;
  default_items_json?: string;
  items: ChildLineItem[];
  updated_at?: string;
}

export interface DocLineItem {
  id?: number;
  line_type: 'normal' | 'bundle' | 'combo';
  product_id?: number | null;
  combo_id?: number | null;
  combo_version_snapshot?: number | null;
  is_combo_customized?: boolean | number;
  title: string;
  description: string;
  brand: string;
  model: string;
  hsn_code: string;
  qty: number;
  unit: string;
  rate: number;
  discount_pct: number;
  discount_amount?: number;
  gst_rate: number;
  taxable_amount?: number;
  tax_amount?: number;
  line_total?: number;
  child_items: ChildLineItem[];
}

export interface Customer {
  id: number;
  branch_id: number;
  branch_name?: string;
  name: string;
  company_name: string;
  phone: string;
  alt_phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  state_code: string;
  gstin: string;
  category: string;
  opening_balance: number;
  credit_limit: number;
  notes: string;
  total_billed?: number;
  outstanding?: number;
  quote_count?: number;
  pending_followups?: number;
}

export interface Supplier {
  id: number;
  branch_id: number;
  branch_name?: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  state: string;
  state_code: string;
  gstin: string;
  bank_name: string;
  account_name: string;
  account_no: string;
  ifsc: string;
  opening_balance: number;
  notes: string;
  total_purchased?: number;
  outstanding?: number;
}

export interface Quotation {
  id: number;
  quote_no: string;
  branch_id: number;
  branch_name?: string;
  branch_code?: string;
  customer_id: number;
  customer_name?: string;
  customer_phone?: string;
  customer_address?: string;
  customer_email?: string;
  customer_gstin?: string;
  quote_date: string;
  valid_until: string;
  expected_delivery: string;
  pricing_mode: 'inclusive' | 'exclusive';
  tax_type: 'cgst_sgst' | 'igst';
  status: string;
  item_subtotal: number;
  bundle_subtotal: number;
  combo_subtotal: number;
  line_discount_total: number;
  overall_discount_type: 'flat' | 'percent';
  overall_discount_value: number;
  overall_discount_amount: number;
  taxable_amount: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  transport_charge: number;
  installation_charge: number;
  other_charge: number;
  manual_adjustment: number;
  grand_total: number;
  advance_amount: number;
  balance_payable: number;
  terms_text: string;
  notes: string;
  footer_note: string;
  converted_invoice_id?: number | null;
  created_by_name?: string;
  items?: DocLineItem[];
}

export interface Invoice {
  id: number;
  invoice_no: string;
  branch_id: number;
  branch_name?: string;
  branch_code?: string;
  quotation_id?: number | null;
  quote_no?: string;
  challan_id?: number | null;
  challan_no?: string | null;
  customer_id: number;
  customer_name?: string;
  customer_phone?: string;
  customer_address?: string;
  customer_email?: string;
  customer_gstin?: string;
  invoice_date: string;
  due_date: string;
  sale_type: string;
  pricing_mode: 'inclusive' | 'exclusive';
  tax_type: 'cgst_sgst' | 'igst';
  status: string;
  item_subtotal: number;
  bundle_subtotal: number;
  combo_subtotal: number;
  line_discount_total: number;
  overall_discount_type: 'flat' | 'percent';
  overall_discount_value: number;
  overall_discount_amount: number;
  taxable_amount: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  transport_charge: number;
  installation_charge: number;
  other_charge: number;
  manual_adjustment: number;
  grand_total: number;
  paid_amount: number;
  balance_amount: number;
  notes: string;
  terms_text: string;
  created_by_name?: string;
  items?: DocLineItem[];
  payments?: Array<{
    id: number;
    receipt_no: string;
    payment_date: string;
    total_amount: number;
    remarks: string;
    splits: Array<{ mode: string; amount: number; transaction_id?: string }>;
  }>;
}

export interface DeliveryChallanChild {
  product_id?: number | null;
  item_name: string;
  hsn_code: string;
  qty: number;
  unit?: string;
}

export interface DeliveryChallanLine {
  id?: number;
  line_type: 'normal' | 'bundle' | 'combo';
  product_id?: number | null;
  combo_id?: number | null;
  title: string;
  hsn_code: string;
  qty: number;
  unit: string;
  child_items: DeliveryChallanChild[];
}

export interface DeliveryChallan {
  id: number;
  challan_no: string;
  branch_id: number;
  branch_name?: string;
  branch_code?: string;
  branch_address?: string;
  branch_phone?: string;
  branch_email?: string;
  branch_gstin?: string;
  customer_id: number;
  customer_name?: string;
  customer_address?: string;
  customer_phone?: string;
  customer_gstin?: string;
  invoice_id?: number | null;
  invoice_no?: string | null;
  quotation_id?: number | null;
  quote_no?: string | null;
  challan_date: string;
  dispatch_date: string;
  vehicle_no: string;
  deliver_to_address: string;
  driver_name: string;
  transport_name: string;
  status: 'Draft' | 'Dispatched' | 'Delivered' | 'Cancelled';
  notes: string;
  created_by_name?: string;
  item_count?: number;
  items?: DeliveryChallanLine[];
}

export interface PurchaseItem {
  id?: number;
  purchase_id?: number;
  product_id?: number | null;
  title: string;
  hsn_code: string;
  qty: number;
  unit: string;
  rate: number;
  gst_rate: number;
  taxable_amount: number;
  tax_amount: number;
  line_total: number;
}

export interface Purchase {
  id: number;
  ref_no: string;
  doc_type: 'po' | 'invoice';
  branch_id: number;
  branch_name?: string;
  branch_code?: string;
  supplier_id: number;
  supplier_name: string;
  supplier_phone?: string;
  supplier_address?: string;
  supplier_email?: string;
  supplier_gstin?: string;
  purchase_date: string;
  supplier_invoice_no: string;
  status: string;
  taxable_amount: number;
  cgst_amount: number;
  sgst_amount: number;
  grand_total: number;
  paid_amount: number;
  balance_amount: number;
  notes?: string;
  item_count?: number;
  items_summary?: string;
  created_by_name?: string;
  items?: PurchaseItem[];
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}
