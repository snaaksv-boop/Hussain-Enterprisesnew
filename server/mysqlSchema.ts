export const MYSQL_SCHEMA_SQL = `-- Hussain Enterprise ERP — MySQL 8.0+ Reference Schema
-- Generated for migration / cPanel / dedicated deployment
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS settings (
  \`key\` VARCHAR(120) PRIMARY KEY,
  \`value\` TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS branches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  address TEXT,
  city VARCHAR(80),
  state VARCHAR(80) DEFAULT 'Assam',
  state_code VARCHAR(5) DEFAULT '18',
  pin VARCHAR(12),
  phone VARCHAR(30),
  email VARCHAR(160),
  gstin VARCHAR(20),
  is_head_office TINYINT(1) DEFAULT 0,
  cash_opening_balance DECIMAL(14,2) DEFAULT 0,
  active TINYINT(1) DEFAULT 1,
  deleted_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  description VARCHAR(255)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS role_permissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role_id INT NOT NULL,
  module VARCHAR(60) NOT NULL,
  can_view TINYINT(1) DEFAULT 0,
  can_create TINYINT(1) DEFAULT 0,
  can_edit TINYINT(1) DEFAULT 0,
  can_delete TINYINT(1) DEFAULT 0,
  can_approve TINYINT(1) DEFAULT 0,
  UNIQUE KEY uq_role_mod (role_id, module),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  phone VARCHAR(30),
  password_hash VARCHAR(255),
  role_id INT NOT NULL,
  branch_id INT NULL,
  is_super_admin TINYINT(1) DEFAULT 0,
  active TINYINT(1) DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  FOREIGN KEY (role_id) REFERENCES roles(id),
  FOREIGN KEY (branch_id) REFERENCES branches(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sku VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  category VARCHAR(80) NOT NULL,
  brand VARCHAR(80),
  model VARCHAR(80),
  unit VARCHAR(30) DEFAULT 'Nos',
  hsn_code VARCHAR(20),
  gst_rate DECIMAL(5,2) DEFAULT 5.00,
  purchase_rate DECIMAL(14,2) DEFAULT 0,
  wholesale_rate DECIMAL(14,2) DEFAULT 0,
  retail_rate DECIMAL(14,2) DEFAULT 0,
  min_stock DECIMAL(12,2) DEFAULT 5,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS branch_stock (
  id INT AUTO_INCREMENT PRIMARY KEY,
  branch_id INT NOT NULL,
  product_id INT NOT NULL,
  qty DECIMAL(12,2) DEFAULT 0,
  reserved_qty DECIMAL(12,2) DEFAULT 0,
  damaged_qty DECIMAL(12,2) DEFAULT 0,
  UNIQUE KEY uq_branch_prod (branch_id, product_id),
  FOREIGN KEY (branch_id) REFERENCES branches(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS combos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  category VARCHAR(40) DEFAULT 'On-grid',
  capacity_kw DECIMAL(8,2) DEFAULT 3,
  description TEXT,
  selling_price DECIMAL(14,2) DEFAULT 0,
  gst_rate DECIMAL(5,2) DEFAULT 5.00,
  version INT DEFAULT 1,
  default_items_json LONGTEXT,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS combo_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  combo_id INT NOT NULL,
  product_id INT NULL,
  item_name VARCHAR(200) NOT NULL,
  qty DECIMAL(12,2) DEFAULT 1,
  unit VARCHAR(30) DEFAULT 'Nos',
  rate DECIMAL(14,2) DEFAULT 0,
  discount_pct DECIMAL(5,2) DEFAULT 0,
  gst_rate DECIMAL(5,2) DEFAULT 5.00,
  is_optional TINYINT(1) DEFAULT 0,
  sort_order INT DEFAULT 0,
  FOREIGN KEY (combo_id) REFERENCES combos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  branch_id INT NOT NULL,
  name VARCHAR(160) NOT NULL,
  company_name VARCHAR(160),
  phone VARCHAR(30),
  email VARCHAR(160),
  address TEXT,
  city VARCHAR(80),
  state VARCHAR(80) DEFAULT 'Assam',
  state_code VARCHAR(5) DEFAULT '18',
  gstin VARCHAR(20),
  category VARCHAR(40) DEFAULT 'Retail',
  opening_balance DECIMAL(14,2) DEFAULT 0,
  credit_limit DECIMAL(14,2) DEFAULT 0,
  notes TEXT,
  deleted_at DATETIME NULL,
  FOREIGN KEY (branch_id) REFERENCES branches(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS quotations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  quote_no VARCHAR(60) NOT NULL UNIQUE,
  branch_id INT NOT NULL,
  customer_id INT NOT NULL,
  quote_date DATE NOT NULL,
  valid_until DATE NULL,
  pricing_mode VARCHAR(20) DEFAULT 'inclusive',
  tax_type VARCHAR(20) DEFAULT 'cgst_sgst',
  status VARCHAR(30) DEFAULT 'Draft',
  taxable_amount DECIMAL(14,2) DEFAULT 0,
  cgst_amount DECIMAL(14,2) DEFAULT 0,
  sgst_amount DECIMAL(14,2) DEFAULT 0,
  igst_amount DECIMAL(14,2) DEFAULT 0,
  grand_total DECIMAL(14,2) DEFAULT 0,
  terms_text TEXT,
  deleted_at DATETIME NULL,
  FOREIGN KEY (branch_id) REFERENCES branches(id),
  FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS invoices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  invoice_no VARCHAR(60) NOT NULL UNIQUE,
  branch_id INT NOT NULL,
  quotation_id INT NULL,
  customer_id INT NOT NULL,
  invoice_date DATE NOT NULL,
  due_date DATE NULL,
  sale_type VARCHAR(20) DEFAULT 'gst',
  status VARCHAR(30) DEFAULT 'Unpaid',
  taxable_amount DECIMAL(14,2) DEFAULT 0,
  cgst_amount DECIMAL(14,2) DEFAULT 0,
  sgst_amount DECIMAL(14,2) DEFAULT 0,
  igst_amount DECIMAL(14,2) DEFAULT 0,
  grand_total DECIMAL(14,2) DEFAULT 0,
  paid_amount DECIMAL(14,2) DEFAULT 0,
  balance_amount DECIMAL(14,2) DEFAULT 0,
  deleted_at DATETIME NULL,
  FOREIGN KEY (branch_id) REFERENCES branches(id),
  FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS delivery_challans (
  id INT AUTO_INCREMENT PRIMARY KEY,
  challan_no VARCHAR(60) NOT NULL UNIQUE,
  branch_id INT NOT NULL,
  customer_id INT NOT NULL,
  invoice_id INT NULL,
  quotation_id INT NULL,
  challan_date DATE NOT NULL,
  dispatch_date DATE NULL,
  vehicle_no VARCHAR(60),
  deliver_to_address TEXT,
  driver_name VARCHAR(120),
  transport_name VARCHAR(160),
  status VARCHAR(30) DEFAULT 'Draft',
  notes TEXT,
  created_by_name VARCHAR(120),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  FOREIGN KEY (branch_id) REFERENCES branches(id),
  FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS delivery_challan_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  challan_id INT NOT NULL,
  line_type VARCHAR(20) DEFAULT 'normal',
  product_id INT NULL,
  combo_id INT NULL,
  title VARCHAR(200) NOT NULL,
  hsn_code VARCHAR(30),
  qty DECIMAL(12,2) DEFAULT 1,
  unit VARCHAR(30) DEFAULT 'Nos',
  child_items_json LONGTEXT,
  sort_order INT DEFAULT 0,
  FOREIGN KEY (challan_id) REFERENCES delivery_challans(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS accounting_entries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  entry_no VARCHAR(60) NOT NULL,
  branch_id INT NOT NULL,
  entry_date DATE NOT NULL,
  voucher_type VARCHAR(40) NOT NULL,
  debit_account VARCHAR(160) NOT NULL,
  credit_account VARCHAR(160) NOT NULL,
  amount DECIMAL(14,2) DEFAULT 0,
  narration TEXT,
  ref_no VARCHAR(80),
  deleted_at DATETIME NULL,
  FOREIGN KEY (branch_id) REFERENCES branches(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;
`;
