import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import ExcelJS from "exceljs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;
const preloadPath = path.join(__dirname, "preload.cjs");
const DEV_SERVER_URL = "http://127.0.0.1:5173";

let db;
let mainWindow = null;

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  console.error("[electron] Another instance is already running. Quitting.");
  app.quit();
}

async function initDatabase() {
  const mod = await import("./database.js");
  db = mod.default;
}

let syncTimer = null;

// Debounce rapid local writes into a single cloud sync shortly after they land.
// No-op when sync isn't configured; never lets a failure crash the app.
function syncAfterChange() {
  if (syncTimer) return;
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void import("./sync.js")
      .then((mod) => mod.syncNow())
      .catch(() => {});
  }, 500);
}

function registerProductHandlers() {
  ipcMain.handle("get-products", () => {
    return db
      .prepare(
        `SELECT id, name, barcode, category, cost_price, sale_price, stock_qty, low_stock_threshold
         FROM products ORDER BY name COLLATE NOCASE`,
      )
      .all();
  });

  function assertBarcodeUnique(barcode, excludeId) {
    if (!barcode) return;
    const row = db
      .prepare(
        "SELECT id FROM products WHERE LOWER(barcode) = LOWER(?) AND id != ?",
      )
      .get(barcode, excludeId ?? -1);
    if (row) {
      throw new Error(`A product with barcode "${barcode}" already exists.`);
    }
  }

  ipcMain.handle("add-product", (_event, product) => {
    assertBarcodeUnique(product.barcode, null);
    const stmt = db.prepare(`
      INSERT INTO products (name, barcode, category, cost_price, sale_price, stock_qty)
      VALUES (@name, @barcode, @category, @cost_price, @sale_price, @stock_qty)
    `);
    const result = stmt.run({
      name: product.name,
      barcode: product.barcode ?? null,
      category: product.category ?? null,
      cost_price: Number(product.cost_price) || 0,
      sale_price: Number(product.sale_price) || 0,
      stock_qty: Number(product.stock_qty) || 0,
    });
    syncAfterChange();
    return { id: Number(result.lastInsertRowid), ...product };
  });

  ipcMain.handle("update-product", (_event, id, product) => {
    assertBarcodeUnique(product.barcode, id);
    db.prepare(`
      UPDATE products SET
        name = @name,
        barcode = @barcode,
        category = @category,
        cost_price = @cost_price,
        sale_price = @sale_price,
        stock_qty = @stock_qty
      WHERE id = @id
    `).run({
      id,
      name: product.name,
      barcode: product.barcode ?? null,
      category: product.category ?? null,
      cost_price: Number(product.cost_price) || 0,
      sale_price: Number(product.sale_price) || 0,
      stock_qty: Number(product.stock_qty) || 0,
    });
    syncAfterChange();
    return { id, ...product };
  });

  ipcMain.handle("delete-product", (_event, id) => {
    db.prepare("DELETE FROM products WHERE id = ?").run(id);
    syncAfterChange();
    return { ok: true };
  });
}

function registerCategoryHandlers() {
  ipcMain.handle("get-categories", () => {
    return db
      .prepare("SELECT id, name FROM categories ORDER BY name COLLATE NOCASE")
      .all();
  });

  ipcMain.handle("add-category", (_event, name) => {
    const result = db
      .prepare("INSERT INTO categories (name) VALUES (?)")
      .run(name);
    syncAfterChange();
    return { id: Number(result.lastInsertRowid), name };
  });

  ipcMain.handle("delete-category", (_event, id) => {
    db.prepare("DELETE FROM categories WHERE id = ?").run(id);
    syncAfterChange();
    return { ok: true };
  });
}

function registerSaleHandlers() {
  ipcMain.handle("complete-sale", (_event, saleData) => {
    const { items, discount, tax, payment_method } = saleData;

    const complete = db.transaction(() => {
      const subtotal = items.reduce(
        (sum, item) => sum + Number(item.quantity) * Number(item.unit_price),
        0,
      );
      const safeDiscount = Math.min(Number(discount) || 0, subtotal);
      const safeTax = Number(tax) || 0;
      const total = subtotal - safeDiscount + safeTax;

      const nextNum = db
        .prepare("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM sales")
        .get().n;
      const invoiceNumber = `INV-${String(nextNum).padStart(5, "0")}`;
      const method = payment_method ?? "Cash";
      const isUdhaar = method === "Udhaar";
      const customerId =
        saleData.customer_id != null ? Number(saleData.customer_id) : null;

      if (isUdhaar && !customerId) {
        throw new Error("Customer is required for Udhaar sales.");
      }

      const paidAmount = isUdhaar
        ? Math.max(0, Math.min(Number(saleData.paid_amount) || 0, total))
        : total;
      const dueAmount = isUdhaar ? total - paidAmount : 0;

      const saleResult = db
        .prepare(
          `INSERT INTO sales (invoice_number, subtotal, discount, tax, total, payment_method, customer_id, paid_amount, due_amount)
           VALUES (@invoice_number, @subtotal, @discount, @tax, @total, @payment_method, @customer_id, @paid_amount, @due_amount)`,
        )
        .run({
          invoice_number: invoiceNumber,
          subtotal,
          discount: safeDiscount,
          tax: safeTax,
          total,
          payment_method: method,
          customer_id: isUdhaar ? customerId : null,
          paid_amount: paidAmount,
          due_amount: dueAmount,
        });

      const saleId = Number(saleResult.lastInsertRowid);

      const insertItem = db.prepare(
        `INSERT INTO sale_items (sale_id, product_id, product_name, quantity, unit_price, line_total)
         VALUES (@sale_id, @product_id, @product_name, @quantity, @unit_price, @line_total)`,
      );
      const reduceStock = db.prepare(
        "UPDATE products SET stock_qty = stock_qty - @quantity WHERE id = @product_id",
      );

      for (const item of items) {
        const quantity = Number(item.quantity);
        const unitPrice = Number(item.unit_price);
        insertItem.run({
          sale_id: saleId,
          product_id: item.product_id,
          product_name: item.product_name ?? null,
          quantity,
          unit_price: unitPrice,
          line_total: quantity * unitPrice,
        });
        reduceStock.run({ quantity, product_id: item.product_id });
      }

      let customerName = null;
      let customerTotalDue = null;
      if (isUdhaar) {
        customerName =
          db
            .prepare("SELECT name FROM customers WHERE id = ?")
            .get(customerId)?.name ?? null;
        db.prepare(
          "UPDATE customers SET total_due = total_due + @due WHERE id = @id",
        ).run({ due: dueAmount, id: customerId });
        customerTotalDue =
          db
            .prepare("SELECT total_due FROM customers WHERE id = ?")
            .get(customerId)?.total_due ?? dueAmount;
      }

      return {
        id: saleId,
        invoice_number: invoiceNumber,
        subtotal,
        discount: safeDiscount,
        tax: safeTax,
        total,
        payment_method: method,
        created_at: new Date().toISOString(),
        customer_id: isUdhaar ? customerId : null,
        paid_amount: paidAmount,
        due_amount: dueAmount,
        customer_name: customerName,
        customer_total_due: customerTotalDue,
      };
    });

    const result = complete();
    syncAfterChange();
    return result;
  });
}

// SQLite CURRENT_TIMESTAMP is UTC ("YYYY-MM-DD HH:MM:SS"). Normalize to an
// ISO string so the renderer parses it as an absolute instant, not local time.
function toIsoTimestamp(value) {
  if (!value) return value;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return `${value.replace(" ", "T")}Z`;
  }
  return value;
}

function registerSaleHistoryHandlers() {
  ipcMain.handle("get-sales", () => {
    return db
      .prepare(
        `SELECT id, invoice_number, total, payment_method, created_at
         FROM sales ORDER BY id DESC`,
      )
      .all()
      .map((row) => ({ ...row, created_at: toIsoTimestamp(row.created_at) }));
  });

  ipcMain.handle("get-sale-details", (_event, saleId) => {
    const sale = db
      .prepare(
        `SELECT s.id, s.invoice_number, s.subtotal, s.discount, s.tax, s.total, s.payment_method, s.created_at,
                s.customer_id, s.paid_amount, s.due_amount,
                c.name AS customer_name, c.total_due AS customer_total_due
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         WHERE s.id = ?`,
      )
      .get(saleId);
    if (!sale) return null;

    const items = db
      .prepare(
        `SELECT id, sale_id, product_id, product_name, quantity, unit_price, line_total
         FROM sale_items WHERE sale_id = ? ORDER BY id`,
      )
      .all(saleId);

    return {
      sale: { ...sale, created_at: toIsoTimestamp(sale.created_at) },
      items,
    };
  });

  ipcMain.handle("delete-sale", (_event, saleId) => {
    const remove = db.transaction(() => {
      const sale = db
        .prepare("SELECT customer_id, due_amount FROM sales WHERE id = ?")
        .get(saleId);
      if (sale && sale.customer_id != null && Number(sale.due_amount) > 0) {
        db.prepare(
          "UPDATE customers SET total_due = MAX(0, total_due - @due) WHERE id = @id",
        ).run({ due: sale.due_amount, id: sale.customer_id });
      }

      const items = db
        .prepare("SELECT product_id, quantity FROM sale_items WHERE sale_id = ?")
        .all(saleId);
      const restore = db.prepare(
        "UPDATE products SET stock_qty = stock_qty + @quantity WHERE id = @product_id",
      );
      for (const item of items) {
        if (item.product_id != null) {
          restore.run({ quantity: item.quantity, product_id: item.product_id });
        }
      }
      db.prepare("DELETE FROM sale_items WHERE sale_id = ?").run(saleId);
      db.prepare("DELETE FROM sales WHERE id = ?").run(saleId);
    });
    remove();
    syncAfterChange();
    return { ok: true };
  });
}

// Local (machine timezone) date string matching SQLite's date(..., 'localtime').
function localDateString(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function registerDashboardHandlers() {
  ipcMain.handle("get-dashboard-stats", () => {
    const todayClause = "date(created_at, 'localtime') = date('now', 'localtime')";

    const todayTotal = db
      .prepare(`SELECT COALESCE(SUM(total), 0) AS total FROM sales WHERE ${todayClause}`)
      .get().total;

    const todayTransactions = db
      .prepare(`SELECT COUNT(*) AS count FROM sales WHERE ${todayClause}`)
      .get().count;

    const todayProfit = db
      .prepare(
        `SELECT COALESCE(SUM((si.unit_price - COALESCE(p.cost_price, 0)) * si.quantity), 0) AS profit
         FROM sale_items si
         JOIN products p ON p.id = si.product_id
         JOIN sales s ON s.id = si.sale_id
         WHERE date(s.created_at, 'localtime') = date('now', 'localtime')`,
      )
      .get().profit;

    const lowStock = db
      .prepare(
        `SELECT id, name, stock_qty, low_stock_threshold
         FROM products
         WHERE stock_qty <= COALESCE(low_stock_threshold, 5)
         ORDER BY stock_qty ASC`,
      )
      .all();

    const topSelling = db
      .prepare(
        `SELECT si.product_name AS product_name, SUM(si.quantity) AS qty
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE date(s.created_at, 'localtime') = date('now', 'localtime')
         GROUP BY si.product_id, si.product_name
         ORDER BY qty DESC
         LIMIT 5`,
      )
      .all();

    const last7 = db
      .prepare(
        `SELECT date(created_at, 'localtime') AS day, SUM(total) AS total
         FROM sales
         WHERE date(created_at, 'localtime') >= date('now', 'localtime', '-6 days')
         GROUP BY day`,
      )
      .all();

    const totalsByDay = new Map(last7.map((row) => [row.day, row.total]));
    const last7Days = [];
    for (let i = 6; i >= 0; i--) {
      const key = localDateString(-i);
      last7Days.push({ date: key, total: totalsByDay.get(key) ?? 0 });
    }

    const totalUdhaar = db
      .prepare("SELECT COALESCE(SUM(total_due), 0) AS total FROM customers")
      .get().total;

    return {
      today_total: todayTotal,
      today_transactions: todayTransactions,
      today_profit: todayProfit,
      low_stock_products: lowStock,
      top_selling_today: topSelling,
      last_7_days_sales: last7Days,
      total_udhaar: totalUdhaar,
    };
  });
}

function registerSettingsHandlers() {
  ipcMain.handle("get-settings", () => {
    return db.prepare("SELECT * FROM settings WHERE id = 1").get();
  });

  ipcMain.handle("update-settings", (_event, settings) => {
    db.prepare(
      `UPDATE settings SET
         shop_name = @shop_name,
         shop_address = @shop_address,
         shop_phone = @shop_phone,
         tax_percent = @tax_percent,
         logo_path = @logo_path,
         receipt_footer = @receipt_footer,
         supabase_url = @supabase_url,
         supabase_key = @supabase_key,
         auto_sync = @auto_sync
       WHERE id = 1`,
    ).run({
      shop_name: settings.shop_name ?? "",
      shop_address: settings.shop_address ?? "",
      shop_phone: settings.shop_phone ?? "",
      tax_percent: Number(settings.tax_percent) || 0,
      logo_path: settings.logo_path ?? "",
      receipt_footer: settings.receipt_footer ?? "",
      supabase_url: settings.supabase_url ?? "",
      supabase_key: settings.supabase_key ?? "",
      auto_sync: settings.auto_sync ? 1 : 0,
    });
    const row = db.prepare("SELECT * FROM settings WHERE id = 1").get();
    void import("./sync.js")
      .then((mod) =>
        mod.initSync(
          row.supabase_url,
          row.supabase_key,
          Number(row.auto_sync) === 1,
        ),
      )
      .catch(() => {});
    syncAfterChange();
    return row;
  });
}

function registerCustomerHandlers() {
  ipcMain.handle("get-customers", () => {
    return db
      .prepare(
        "SELECT id, name, phone, total_due FROM customers ORDER BY name COLLATE NOCASE",
      )
      .all();
  });

  ipcMain.handle("add-customer", (_event, customer) => {
    const result = db
      .prepare("INSERT INTO customers (name, phone) VALUES (@name, @phone)")
      .run({ name: customer.name, phone: customer.phone ?? null });
    syncAfterChange();
    return {
      id: Number(result.lastInsertRowid),
      name: customer.name,
      phone: customer.phone ?? null,
      total_due: 0,
    };
  });

  ipcMain.handle("update-customer", (_event, id, customer) => {
    db.prepare(
      "UPDATE customers SET name = @name, phone = @phone WHERE id = @id",
    ).run({ id, name: customer.name, phone: customer.phone ?? null });
    syncAfterChange();
    return db
      .prepare("SELECT id, name, phone, total_due FROM customers WHERE id = ?")
      .get(id);
  });

  ipcMain.handle("delete-customer", (_event, id) => {
    const customer = db
      .prepare("SELECT total_due FROM customers WHERE id = ?")
      .get(id);
    if (!customer) return { ok: true };
    if (Number(customer.total_due) > 0) {
      throw new Error("Cannot delete a customer with an outstanding balance.");
    }
    db.prepare("DELETE FROM customers WHERE id = ?").run(id);
    syncAfterChange();
    return { ok: true };
  });

  ipcMain.handle("get-customer-ledger", (_event, customerId) => {
    const sales = db
      .prepare(
        `SELECT id, invoice_number, total, paid_amount, due_amount, created_at
         FROM sales WHERE customer_id = ? AND due_amount > 0`,
      )
      .all(customerId)
      .map((s) => ({
        id: s.id,
        type: "sale",
        invoice_number: s.invoice_number,
        total: s.total,
        paid: s.paid_amount,
        due: s.due_amount,
        created_at: toIsoTimestamp(s.created_at),
      }));

    const payments = db
      .prepare(
        `SELECT id, customer_id, amount, note, created_at
         FROM customer_payments WHERE customer_id = ?`,
      )
      .all(customerId)
      .map((p) => ({
        id: p.id,
        type: "payment",
        amount: p.amount,
        note: p.note,
        created_at: toIsoTimestamp(p.created_at),
      }));

    return [...sales, ...payments].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
  });

  ipcMain.handle("receive-payment", (_event, payment) => {
    const { customer_id, amount, note } = payment;
    const safeAmount = Number(amount) || 0;
    if (safeAmount <= 0) {
      throw new Error("Payment amount must be greater than zero.");
    }

    const pay = db.transaction(() => {
      const customer = db
        .prepare("SELECT total_due FROM customers WHERE id = ?")
        .get(customer_id);
      if (!customer) throw new Error("Customer not found.");
      const due = Number(customer.total_due) || 0;
      if (safeAmount > due) {
        throw new Error("Payment exceeds the outstanding balance.");
      }
      db.prepare(
        "INSERT INTO customer_payments (customer_id, amount, note) VALUES (?, ?, ?)",
      ).run(customer_id, safeAmount, note ?? null);
      db.prepare(
        "UPDATE customers SET total_due = total_due - ? WHERE id = ?",
      ).run(safeAmount, customer_id);
    });
    pay();
    syncAfterChange();

    return db
      .prepare("SELECT id, name, phone, total_due FROM customers WHERE id = ?")
      .get(customer_id);
  });
}

function registerUserHandlers() {
  ipcMain.handle("verify-pin", (_event, payload) => {
    const pin = String(payload?.pin ?? "").trim();
    if (!pin) return { success: false };
    const user = db
      .prepare("SELECT id, name, role FROM users WHERE pin = ?")
      .get(pin);
    if (!user) return { success: false };
    db.prepare("UPDATE users SET last_login = ? WHERE id = ?").run(
      new Date().toISOString(),
      user.id,
    );
    return {
      success: true,
      user: { id: user.id, name: user.name, role: user.role },
    };
  });

  ipcMain.handle("get-users", () => {
    return db
      .prepare(
        "SELECT id, name, pin, role, last_login, created_at FROM users ORDER BY id",
      )
      .all();
  });

  ipcMain.handle("add-user", (_event, payload) => {
    const name = String(payload?.name ?? "").trim();
    const pin = String(payload?.pin ?? "").trim();
    const role = payload?.role === "admin" ? "admin" : "cashier";
    if (!name) throw new Error("Name is required.");
    if (!pin) throw new Error("PIN is required.");
    if (!/^\d{4}$/.test(pin)) throw new Error("PIN must be 4 digits.");
    const result = db
      .prepare("INSERT INTO users (name, pin, role) VALUES (?, ?, ?)")
      .run(name, pin, role);
    return { id: Number(result.lastInsertRowid), name, role };
  });

  ipcMain.handle("update-user", (_event, payload) => {
    const id = Number(payload?.id);
    const name = String(payload?.name ?? "").trim();
    const role = payload?.role === "admin" ? "admin" : "cashier";
    if (!name) throw new Error("Name is required.");
    const target = db.prepare("SELECT role FROM users WHERE id = ?").get(id);
    if (!target) throw new Error("User not found.");
    if (target.role === "admin" && role !== "admin") {
      const adminCount = db
        .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'")
        .get().n;
      if (adminCount <= 1) {
        throw new Error("Cannot change the role of the last admin.");
      }
    }
    db.prepare("UPDATE users SET name = ?, role = ? WHERE id = ?").run(
      name,
      role,
      id,
    );
    return { id, name, role };
  });

  ipcMain.handle("change-pin", (_event, payload) => {
    const id = Number(payload?.id);
    const oldPin = String(payload?.oldPin ?? "");
    const newPin = String(payload?.newPin ?? "").trim();
    if (!newPin) throw new Error("New PIN is required.");
    if (!/^\d{4}$/.test(newPin)) throw new Error("New PIN must be 4 digits.");
    const user = db.prepare("SELECT pin FROM users WHERE id = ?").get(id);
    if (!user) throw new Error("User not found.");
    if (user.pin !== oldPin) throw new Error("Current PIN is incorrect.");
    db.prepare("UPDATE users SET pin = ? WHERE id = ?").run(newPin, id);
    return { ok: true };
  });

  ipcMain.handle("delete-user", (_event, id) => {
    const target = db.prepare("SELECT role FROM users WHERE id = ?").get(id);
    if (!target) return { ok: true };
    if (target.role === "admin") {
      const adminCount = db
        .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'")
        .get().n;
      if (adminCount <= 1) throw new Error("Cannot delete the last admin.");
    }
    db.prepare("DELETE FROM users WHERE id = ?").run(id);
    return { ok: true };
  });

  ipcMain.handle("reset-pin", (_event, payload) => {
    const id = Number(payload?.id);
    const newPin = String(payload?.newPin ?? "").trim();
    if (!newPin) throw new Error("New PIN is required.");
    if (!/^\d{4}$/.test(newPin)) throw new Error("New PIN must be 4 digits.");
    const exists = db.prepare("SELECT id FROM users WHERE id = ?").get(id);
    if (!exists) throw new Error("User not found.");
    db.prepare("UPDATE users SET pin = ? WHERE id = ?").run(newPin, id);
    return { ok: true };
  });
}

async function loadConfiguredSync() {
  const settings = db
    .prepare(
      "SELECT supabase_url, supabase_key, auto_sync FROM settings WHERE id = 1",
    )
    .get();
  if (!settings?.supabase_url || !settings?.supabase_key) return null;
  const mod = await import("./sync.js");
  mod.initSync(
    settings.supabase_url,
    settings.supabase_key,
    Number(settings.auto_sync) === 1,
  );
  return mod;
}

function registerSyncHandlers() {
  // Legacy name — kept for the existing UI; now does push + pull.
  ipcMain.handle("trigger-sync", async () => {
    const mod = await loadConfiguredSync();
    if (!mod) return { success: false, error: "Not configured" };
    return mod.syncAll();
  });

  ipcMain.handle("pull-sync", async () => {
    const mod = await loadConfiguredSync();
    if (!mod) return { success: false, error: "Not configured" };
    return mod.syncFromCloud();
  });

  ipcMain.handle("push-sync", async () => {
    const mod = await loadConfiguredSync();
    if (!mod) return { success: false, error: "Not configured" };
    return mod.syncToCloud();
  });

  ipcMain.handle("get-sync-status", () => {
    const settings = db
      .prepare(
        "SELECT supabase_url, supabase_key, auto_sync, last_sync FROM settings WHERE id = 1",
      )
      .get();
    return {
      last_sync: settings?.last_sync || null,
      auto_sync: Number(settings?.auto_sync) === 1,
      configured: Boolean(settings?.supabase_url && settings?.supabase_key),
    };
  });
}

function registerReceiptHandlers() {
  ipcMain.handle("get-receipt-detail", (_event, payload) => {
    const saleId = Number(payload?.saleId);
    const sale = db
      .prepare(
        `SELECT id, invoice_number, subtotal, discount, tax, total,
                payment_method, created_at, customer_id, paid_amount, due_amount
         FROM sales WHERE id = ?`,
      )
      .get(saleId);
    if (!sale) return null;

    const items = db
      .prepare(
        `SELECT id, sale_id, product_id, product_name, quantity, unit_price, line_total
         FROM sale_items WHERE sale_id = ? ORDER BY id`,
      )
      .all(saleId);

    const customer =
      sale.customer_id != null
        ? (db
            .prepare("SELECT name, phone, total_due FROM customers WHERE id = ?")
            .get(sale.customer_id) ?? null)
        : null;

    const shop = db
      .prepare(
        "SELECT shop_name, shop_address, shop_phone FROM settings WHERE id = 1",
      )
      .get();

    return {
      sale: { ...sale, created_at: toIsoTimestamp(sale.created_at) },
      items,
      customer,
      shop,
    };
  });

  ipcMain.handle("open-external", (_event, url) => {
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
      return { ok: false };
    }
    return shell.openExternal(url);
  });
}

async function initSync() {
  const settings = db
    .prepare(
      "SELECT supabase_url, supabase_key, auto_sync FROM settings WHERE id = 1",
    )
    .get();
  if (!settings?.supabase_url || !settings?.supabase_key) return;
  const mod = await import("./sync.js");
  mod.initSync(
    settings.supabase_url,
    settings.supabase_key,
    Number(settings.auto_sync) === 1,
  );
}

// ---------- Excel export / import ----------

function focusedWindow() {
  return (
    BrowserWindow.getFocusedWindow() ??
    BrowserWindow.getAllWindows()[0] ??
    undefined
  );
}

function showSaveDialog(win, options) {
  return win
    ? dialog.showSaveDialog(win, options)
    : dialog.showSaveDialog(options);
}

function showOpenDialog(win, options) {
  return win
    ? dialog.showOpenDialog(win, options)
    : dialog.showOpenDialog(options);
}

function todayStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function formatLocalDateTime(value) {
  const d = new Date(toIsoTimestamp(value));
  if (Number.isNaN(d.getTime())) return value ?? "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function saveWorkbook(workbook, defaultName) {
  const result = await showSaveDialog(focusedWindow(), {
    title: "Save Excel file",
    defaultPath: defaultName,
    filters: [{ name: "Excel Workbook", extensions: ["xlsx"] }],
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  const buffer = await workbook.xlsx.writeBuffer();
  fs.writeFileSync(result.filePath, buffer);
  return { ok: true, canceled: false, path: result.filePath };
}

// columns: [{ header, key, numFmt?, text? }]
function buildSheet(worksheet, columns, rows) {
  worksheet.addRow(columns.map((c) => c.header));
  for (const row of rows) {
    worksheet.addRow(columns.map((c) => row[c.key]));
  }
  columns.forEach((c, i) => {
    const col = worksheet.getColumn(i + 1);
    if (c.numFmt) col.numFmt = c.numFmt;
    if (c.text) col.numFmt = "@";
  });
  const header = worksheet.getRow(1);
  header.font = { bold: true };
  worksheet.views = [{ state: "frozen", ySplit: 1 }];
  for (let c = 1; c <= worksheet.columnCount; c++) {
    const col = worksheet.getColumn(c);
    let max = 0;
    col.eachCell({ includeEmpty: false }, (cell) => {
      if (cell.value == null) return;
      const len = String(cell.value).length;
      if (len > max) max = len;
    });
    col.width = Math.max(10, Math.min(max + 2, 42));
  }
}

function cellString(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("");
    }
    if (value.result != null) return cellString(value.result);
    if (value.text != null) return String(value.text);
    return String(value);
  }
  return String(value);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length && rows[0].length && rows[0][0].charCodeAt(0) === 0xfeff) {
    rows[0][0] = rows[0][0].slice(1);
  }
  const headers = rows[0] ?? [];
  return { headers, rows: rows.slice(1) };
}

async function readSpreadsheet(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".csv") {
    return parseCsv(fs.readFileSync(filePath, "utf8"));
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) return { headers: [], rows: [] };
  const maxCol = worksheet.columnCount || 1;
  const grid = [];
  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const values = [];
    for (let c = 1; c <= maxCol; c++) {
      const v = row.getCell(c).value;
      values.push(v == null ? "" : cellString(v));
    }
    grid.push(values);
  });
  const headers = grid[0] ?? [];
  return { headers, rows: grid.slice(1) };
}

function normHeader(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

const PRODUCT_HEADER_KEYS = {
  name: "name",
  barcode: "barcode",
  category: "category",
  "cost price": "cost_price",
  "sale price": "sale_price",
  "stock qty": "stock_qty",
  "low stock threshold": "low_stock_threshold",
};

function parseNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  let text = cellString(value).trim();
  text = text.replace(/^rs\.?\s*/i, "");
  text = text.replace(/,/g, "");
  if (text === "") return NaN;
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
}

function parseWholeNumber(value) {
  const n = parseNumber(value);
  return Number.isInteger(n) ? n : NaN;
}

function validateImportRows(headers, rows) {
  const colIndex = {};
  headers.forEach((h, i) => {
    const key = PRODUCT_HEADER_KEYS[normHeader(h)];
    if (key && colIndex[key] == null) colIndex[key] = i;
  });

  if (colIndex.name == null) {
    return {
      validRows: [],
      errors: [{ row: 0, reason: 'Missing required column "Name"' }],
    };
  }

  const validRows = [];
  const errors = [];
  const seenBarcodes = new Map();

  rows.forEach((rowVals, i) => {
    const rowNum = i + 2;
    const get = (idx) =>
      idx != null && idx >= 0 && idx < rowVals.length ? rowVals[idx] : "";

    const name = get(colIndex.name).trim();
    if (!name) {
      errors.push({ row: rowNum, reason: "Name is required" });
      return;
    }

    const barcode = get(colIndex.barcode).trim() || undefined;

    const costRaw = get(colIndex.cost_price);
    const cost = parseNumber(costRaw);
    if (costRaw.trim() === "" || !Number.isFinite(cost)) {
      errors.push({ row: rowNum, reason: "Cost Price must be a number" });
      return;
    }
    if (cost < 0) {
      errors.push({ row: rowNum, reason: "Cost Price must be >= 0" });
      return;
    }

    const saleRaw = get(colIndex.sale_price);
    const sale = parseNumber(saleRaw);
    if (saleRaw.trim() === "" || !Number.isFinite(sale)) {
      errors.push({ row: rowNum, reason: "Sale Price must be a number" });
      return;
    }
    if (sale < 0) {
      errors.push({ row: rowNum, reason: "Sale Price must be >= 0" });
      return;
    }

    let stock = 0;
    const stockRaw = get(colIndex.stock_qty);
    if (stockRaw.trim() !== "") {
      const n = parseWholeNumber(stockRaw);
      if (!Number.isFinite(n) || n < 0) {
        errors.push({
          row: rowNum,
          reason: "Stock Qty must be a whole number >= 0",
        });
        return;
      }
      stock = n;
    }

    let threshold = 5;
    const thresholdRaw = get(colIndex.low_stock_threshold);
    if (thresholdRaw.trim() !== "") {
      const n = parseWholeNumber(thresholdRaw);
      if (!Number.isFinite(n) || n < 0) {
        errors.push({
          row: rowNum,
          reason: "Low Stock Threshold must be a whole number >= 0",
        });
        return;
      }
      threshold = n;
    }

    const category = get(colIndex.category).trim() || undefined;

    if (barcode) {
      const norm = barcode.toLowerCase();
      if (seenBarcodes.has(norm)) {
        errors.push({
          row: rowNum,
          reason: `Duplicate barcode "${barcode}" (also in row ${seenBarcodes.get(norm)})`,
        });
        return;
      }
      seenBarcodes.set(norm, rowNum);
    }

    validRows.push({
      name,
      barcode,
      category,
      cost_price: cost,
      sale_price: sale,
      stock_qty: stock,
      low_stock_threshold: threshold,
    });
  });

  return { validRows, errors };
}

function registerExcelHandlers() {
  ipcMain.handle("export-products", async () => {
    const products = db
      .prepare(
        `SELECT name, barcode, category, cost_price, sale_price, stock_qty, low_stock_threshold
         FROM products ORDER BY name COLLATE NOCASE`,
      )
      .all();
    const workbook = new ExcelJS.Workbook();
    buildSheet(
      workbook.addWorksheet("Products"),
      [
        { header: "Name", key: "name" },
        { header: "Barcode", key: "barcode", text: true },
        { header: "Category", key: "category" },
        { header: "Cost Price", key: "cost_price", numFmt: "#,##0.00" },
        { header: "Sale Price", key: "sale_price", numFmt: "#,##0.00" },
        { header: "Stock Qty", key: "stock_qty", numFmt: "#,##0" },
        {
          header: "Low Stock Threshold",
          key: "low_stock_threshold",
          numFmt: "#,##0",
        },
      ],
      products.map((p) => ({
        name: p.name,
        barcode: p.barcode ?? "",
        category: p.category ?? "",
        cost_price: p.cost_price,
        sale_price: p.sale_price,
        stock_qty: p.stock_qty,
        low_stock_threshold: p.low_stock_threshold ?? 5,
      })),
    );
    return saveWorkbook(workbook, `products-${todayStamp()}.xlsx`);
  });

  ipcMain.handle("export-sales", async (_event, range) => {
    const from = typeof range?.from === "string" ? range.from : "";
    const to = typeof range?.to === "string" ? range.to : "";
    const search = typeof range?.search === "string" ? range.search.trim() : "";

    const clauses = [];
    const args = [];
    if (from) {
      clauses.push("date(s.created_at, 'localtime') >= ?");
      args.push(from);
    }
    if (to) {
      clauses.push("date(s.created_at, 'localtime') <= ?");
      args.push(to);
    }
    if (search) {
      clauses.push("s.invoice_number LIKE ?");
      args.push(`%${search}%`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

    const sales = db
      .prepare(
        `SELECT s.invoice_number, s.created_at, c.name AS customer, s.payment_method,
                s.subtotal, s.discount, s.tax, s.total, s.paid_amount, s.due_amount
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         ${where}
         ORDER BY s.id DESC`,
      )
      .all(...args);

    const items = db
      .prepare(
        `SELECT s.invoice_number, si.product_name, si.quantity, si.unit_price, si.line_total
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         ${where}
         ORDER BY s.id DESC, si.id`,
      )
      .all(...args);

    const workbook = new ExcelJS.Workbook();
    buildSheet(
      workbook.addWorksheet("Sales"),
      [
        { header: "Invoice", key: "invoice_number" },
        { header: "Date", key: "date" },
        { header: "Customer", key: "customer" },
        { header: "Payment Method", key: "payment_method" },
        { header: "Subtotal", key: "subtotal", numFmt: "#,##0.00" },
        { header: "Discount", key: "discount", numFmt: "#,##0.00" },
        { header: "Tax", key: "tax", numFmt: "#,##0.00" },
        { header: "Total", key: "total", numFmt: "#,##0.00" },
        { header: "Paid", key: "paid", numFmt: "#,##0.00" },
        { header: "Due", key: "due", numFmt: "#,##0.00" },
      ],
      sales.map((s) => ({
        invoice_number: s.invoice_number ?? "",
        date: formatLocalDateTime(s.created_at),
        customer: s.customer ?? "",
        payment_method: s.payment_method ?? "",
        subtotal: s.subtotal,
        discount: s.discount,
        tax: s.tax,
        total: s.total,
        paid: s.paid_amount,
        due: s.due_amount,
      })),
    );
    buildSheet(
      workbook.addWorksheet("Items"),
      [
        { header: "Invoice", key: "invoice_number" },
        { header: "Product", key: "product" },
        { header: "Qty", key: "qty", numFmt: "#,##0" },
        { header: "Unit Price", key: "unit_price", numFmt: "#,##0.00" },
        { header: "Line Total", key: "line_total", numFmt: "#,##0.00" },
      ],
      items.map((i) => ({
        invoice_number: i.invoice_number ?? "",
        product: i.product_name ?? "",
        qty: i.quantity,
        unit_price: i.unit_price,
        line_total: i.line_total,
      })),
    );
    return saveWorkbook(workbook, `sales-${todayStamp()}.xlsx`);
  });

  ipcMain.handle("export-customers", async () => {
    const customers = db
      .prepare(
        "SELECT name, phone, total_due FROM customers ORDER BY name COLLATE NOCASE",
      )
      .all();
    const workbook = new ExcelJS.Workbook();
    buildSheet(
      workbook.addWorksheet("Customers"),
      [
        { header: "Name", key: "name" },
        { header: "Phone", key: "phone", text: true },
        { header: "Total Due", key: "total_due", numFmt: "#,##0.00" },
      ],
      customers.map((c) => ({
        name: c.name ?? "",
        phone: c.phone ?? "",
        total_due: c.total_due,
      })),
    );
    return saveWorkbook(workbook, `customers-${todayStamp()}.xlsx`);
  });

  ipcMain.handle("download-product-template", async () => {
    const workbook = new ExcelJS.Workbook();
    buildSheet(
      workbook.addWorksheet("Products"),
      [
        { header: "Name", key: "name" },
        { header: "Barcode", key: "barcode", text: true },
        { header: "Category", key: "category" },
        { header: "Cost Price", key: "cost_price", numFmt: "#,##0.00" },
        { header: "Sale Price", key: "sale_price", numFmt: "#,##0.00" },
        { header: "Stock Qty", key: "stock_qty", numFmt: "#,##0" },
        {
          header: "Low Stock Threshold",
          key: "low_stock_threshold",
          numFmt: "#,##0",
        },
      ],
      [
        {
          name: "Sample Rice 1kg",
          barcode: "8964001234567",
          category: "Groceries",
          cost_price: 120,
          sale_price: 150,
          stock_qty: 20,
          low_stock_threshold: 5,
        },
        {
          name: "Sample Cooking Oil 1L",
          barcode: "8964007654321",
          category: "Groceries",
          cost_price: 450,
          sale_price: 520,
          stock_qty: 10,
          low_stock_threshold: 5,
        },
      ],
    );
    return saveWorkbook(workbook, `product-template-${todayStamp()}.xlsx`);
  });

  ipcMain.handle("import-products-preview", async () => {
    const result = await showOpenDialog(focusedWindow(), {
      title: "Import Products",
      properties: ["openFile"],
      filters: [{ name: "Spreadsheets", extensions: ["xlsx", "xls", "csv"] }],
    });
    if (result.canceled || !result.filePaths.length) return null;
    const { headers, rows } = await readSpreadsheet(result.filePaths[0]);
    return validateImportRows(headers, rows);
  });

  ipcMain.handle("import-products-confirm", (_event, payload) => {
    const rows = Array.isArray(payload?.rows) ? payload.rows : [];
    const mode = payload?.mode === "update" ? "update" : "skip";
    if (rows.length === 0) return { inserted: 0, updated: 0, skipped: 0 };

    const run = db.transaction(() => {
      let inserted = 0;
      let updated = 0;
      let skipped = 0;

      const ensureCategory = db.prepare(
        "INSERT OR IGNORE INTO categories (name) VALUES (?)",
      );
      const findByBarcode = db.prepare(
        "SELECT id FROM products WHERE LOWER(barcode) = LOWER(?)",
      );
      const insertProduct = db.prepare(
        `INSERT INTO products (name, barcode, category, cost_price, sale_price, stock_qty, low_stock_threshold)
         VALUES (@name, @barcode, @category, @cost_price, @sale_price, @stock_qty, @low_stock_threshold)`,
      );
      const updateProduct = db.prepare(
        `UPDATE products SET
           category = @category,
           cost_price = @cost_price,
           sale_price = @sale_price,
           stock_qty = @stock_qty,
           low_stock_threshold = @low_stock_threshold
         WHERE id = @id`,
      );

      for (const row of rows) {
        const barcode = String(row.barcode ?? "").trim() || null;
        const category = String(row.category ?? "").trim() || null;
        if (category) ensureCategory.run(category);

        if (barcode) {
          const existing = findByBarcode.get(barcode);
          if (existing) {
            if (mode === "update") {
              updateProduct.run({
                id: existing.id,
                category,
                cost_price: Number(row.cost_price ?? 0),
                sale_price: Number(row.sale_price ?? 0),
                stock_qty: Number(row.stock_qty ?? 0),
                low_stock_threshold: Number(row.low_stock_threshold ?? 5),
              });
              updated++;
            } else {
              skipped++;
            }
            continue;
          }
        }

        insertProduct.run({
          name: String(row.name).trim(),
          barcode,
          category,
          cost_price: Number(row.cost_price ?? 0),
          sale_price: Number(row.sale_price ?? 0),
          stock_qty: Number(row.stock_qty ?? 0),
          low_stock_threshold: Number(row.low_stock_threshold ?? 5),
        });
        inserted++;
      }

      return { inserted, updated, skipped };
    });

    const result = run();
    syncAfterChange();
    return result;
  });
}

function createWindow() {
  if (!fs.existsSync(preloadPath)) {
    console.error("[electron] Preload script missing:", preloadPath);
  }

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: "Devhub POS",
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.maximize();

  win.webContents.on("preload-error", (_event, scriptPath, error) => {
    console.error("[electron] Preload failed:", scriptPath, error);
  });

  let devLoadAttempts = 0;

  const loadDevUrl = () => {
    win.loadURL(DEV_SERVER_URL).catch((err) => {
      console.error("[electron] loadURL failed:", err);
    });
  };

  win.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isDev || !isMainFrame || !validatedURL.startsWith(DEV_SERVER_URL)) {
        return;
      }
      console.error(
        "[electron] Page failed to load:",
        errorCode,
        errorDescription,
        validatedURL,
      );
      if (devLoadAttempts < 30) {
        devLoadAttempts += 1;
        setTimeout(loadDevUrl, 500);
      }
    },
  );

  if (isDev) {
    loadDevUrl();
  } else {
    win.loadFile(path.join(__dirname, "../dist/index.html"));
  }

  return win;
}

if (gotTheLock) {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  if (app.isPackaged) {
    Menu.setApplicationMenu(null);
  }

  app.whenReady().then(async () => {
    try {
      await initDatabase();
      registerProductHandlers();
      registerCategoryHandlers();
      registerSaleHandlers();
      registerSaleHistoryHandlers();
      registerDashboardHandlers();
      registerSettingsHandlers();
      registerCustomerHandlers();
      registerUserHandlers();
      registerSyncHandlers();
      registerReceiptHandlers();
      registerExcelHandlers();
    } catch (err) {
      console.error("[electron] Database init failed:", err);
    }
    try {
      await initSync();
    } catch (err) {
      console.error("[electron] Sync init failed:", err);
    }
    mainWindow = createWindow();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
