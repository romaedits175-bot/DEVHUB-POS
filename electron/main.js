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
  } catch (err) {
    console.error("[electron] Database init failed:", err);
  }
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
