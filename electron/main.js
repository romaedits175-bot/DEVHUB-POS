import { app, BrowserWindow, ipcMain } from "electron";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;
const preloadPath = path.join(__dirname, "preload.cjs");
const DEV_SERVER_URL = "http://127.0.0.1:5173";

let db;

async function initDatabase() {
  const mod = await import("./database.js");
  db = mod.default;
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
    return { id, ...product };
  });

  ipcMain.handle("delete-product", (_event, id) => {
    db.prepare("DELETE FROM products WHERE id = ?").run(id);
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
    return { id: Number(result.lastInsertRowid), name };
  });

  ipcMain.handle("delete-category", (_event, id) => {
    db.prepare("DELETE FROM categories WHERE id = ?").run(id);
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

    return complete();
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
         receipt_footer = @receipt_footer
       WHERE id = 1`,
    ).run({
      shop_name: settings.shop_name ?? "",
      shop_address: settings.shop_address ?? "",
      shop_phone: settings.shop_phone ?? "",
      tax_percent: Number(settings.tax_percent) || 0,
      logo_path: settings.logo_path ?? "",
      receipt_footer: settings.receipt_footer ?? "",
    });
    return db.prepare("SELECT * FROM settings WHERE id = 1").get();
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

    return db
      .prepare("SELECT id, name, phone, total_due FROM customers WHERE id = ?")
      .get(customer_id);
  });
}

function createWindow() {
  if (!fs.existsSync(preloadPath)) {
    console.error("[electron] Preload script missing:", preloadPath);
  }

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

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
  } catch (err) {
    console.error("[electron] Database init failed:", err);
  }
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
