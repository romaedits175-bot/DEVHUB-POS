import Database from "better-sqlite3";
import path from "path";
import { app } from "electron";

const dbPath = path.join(app.getPath("userData"), "devhub-pos.db");
const db = new Database(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    barcode TEXT,
    category TEXT,
    cost_price REAL,
    sale_price REAL,
    stock_qty INTEGER DEFAULT 0,
    low_stock_threshold INTEGER DEFAULT 5,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_number TEXT,
    subtotal REAL,
    discount REAL DEFAULT 0,
    tax REAL DEFAULT 0,
    total REAL,
    payment_method TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER,
    product_id INTEGER,
    product_name TEXT,
    quantity INTEGER,
    unit_price REAL,
    line_total REAL
  );

  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    phone TEXT,
    total_due REAL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS customer_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER,
    amount REAL,
    note TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    shop_name TEXT DEFAULT 'My Shop',
    shop_address TEXT DEFAULT '',
    shop_phone TEXT DEFAULT '',
    tax_percent REAL DEFAULT 0,
    logo_path TEXT DEFAULT '',
    receipt_footer TEXT DEFAULT 'Thank you for your business'
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    pin TEXT NOT NULL,
    role TEXT DEFAULT 'cashier',
    last_login TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

db.prepare("INSERT OR IGNORE INTO settings (id) VALUES (1)").run();
db.prepare(
  "INSERT OR IGNORE INTO users (id, name, pin, role) VALUES (1, 'Admin', '1234', 'admin')",
).run();

// Migration: sale_items created before product_name existed.
const saleItemColumns = db.prepare("PRAGMA table_info(sale_items)").all();
if (!saleItemColumns.some((col) => col.name === "product_name")) {
  db.exec("ALTER TABLE sale_items ADD COLUMN product_name TEXT");
}

// Migration: sales gained customer/credit columns after the table existed.
try {
  db.exec("ALTER TABLE sales ADD COLUMN customer_id INTEGER");
} catch {
  // Column already exists.
}
try {
  db.exec("ALTER TABLE sales ADD COLUMN paid_amount REAL");
} catch {
  // Column already exists.
}
try {
  db.exec("ALTER TABLE sales ADD COLUMN due_amount REAL DEFAULT 0");
} catch {
  // Column already exists.
}

// Migration: cloud sync settings columns.
try {
  db.exec("ALTER TABLE settings ADD COLUMN supabase_url TEXT DEFAULT ''");
} catch {
  // Column already exists.
}
try {
  db.exec("ALTER TABLE settings ADD COLUMN supabase_key TEXT DEFAULT ''");
} catch {
  // Column already exists.
}
try {
  db.exec("ALTER TABLE settings ADD COLUMN auto_sync INTEGER DEFAULT 0");
} catch {
  // Column already exists.
}
try {
  db.exec("ALTER TABLE settings ADD COLUMN last_sync TEXT DEFAULT ''");
} catch {
  // Column already exists.
}

export default db;
