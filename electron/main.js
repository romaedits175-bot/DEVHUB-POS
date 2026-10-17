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

  ipcMain.handle("add-product", (_event, product) => {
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

      const saleResult = db
        .prepare(
          `INSERT INTO sales (invoice_number, subtotal, discount, tax, total, payment_method)
           VALUES (@invoice_number, @subtotal, @discount, @tax, @total, @payment_method)`,
        )
        .run({
          invoice_number: invoiceNumber,
          subtotal,
          discount: safeDiscount,
          tax: safeTax,
          total,
          payment_method: method,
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

      return {
        id: saleId,
        invoice_number: invoiceNumber,
        subtotal,
        discount: safeDiscount,
        tax: safeTax,
        total,
        payment_method: method,
        created_at: new Date().toISOString(),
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
        `SELECT id, invoice_number, subtotal, discount, tax, total, payment_method, created_at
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

    return {
      sale: { ...sale, created_at: toIsoTimestamp(sale.created_at) },
      items,
    };
  });

  ipcMain.handle("delete-sale", (_event, saleId) => {
    const remove = db.transaction(() => {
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

    return {
      today_total: todayTotal,
      today_transactions: todayTransactions,
      today_profit: todayProfit,
      low_stock_products: lowStock,
      top_selling_today: topSelling,
      last_7_days_sales: last7Days,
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
  } catch (err) {
    console.error("[electron] Database init failed:", err);
  }
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
