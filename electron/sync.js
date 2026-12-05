import { createClient } from "@supabase/supabase-js";

let supabase = null;
let syncInterval = null;
let syncing = false;

async function getDb() {
  const mod = await import("./database.js");
  return mod.default;
}

// Accepts the bare project URL even if the user pasted the REST endpoint
// (e.g. "...supabase.co/rest/v1/") — createClient appends "/rest/v1" itself.
function normalizeUrl(url) {
  return String(url)
    .trim()
    .replace(/\/rest\/v1\/?$/, "")
    .replace(/\/+$/, "");
}

export function initSync(url, key, autoSync) {
  if (!url || !key) {
    stopSync();
    supabase = null;
    return;
  }
  supabase = createClient(normalizeUrl(url), String(key).trim());
  if (autoSync) startAutoSync();
  else stopSync();
}

export function stopSync() {
  if (syncInterval) {
    clearInterval(syncInterval);
    syncInterval = null;
  }
}

function startAutoSync() {
  stopSync();
  syncInterval = setInterval(() => {
    void syncAll();
  }, 5 * 60 * 1000);
}

// Fire-and-forget entry point used after each local write. No-op when
// credentials aren't configured; safe to call repeatedly.
export async function syncNow() {
  if (!supabase) return { success: false, error: "Not configured" };
  return syncToCloud();
}

function toSqlTimestamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "1970-01-01 00:00:00";
  return d.toISOString().slice(0, 19).replace("T", " ");
}

// supabase-js resolves with { data, error } instead of rejecting, so every
// request must have its `error` field inspected or failures pass silently.
function checkError(result, table) {
  if (result?.error) {
    throw new Error(
      `${table}: ${result.error.message || JSON.stringify(result.error)}`,
    );
  }
}

export async function syncToCloud() {
  if (!supabase) return { success: false, error: "Not configured" };
  if (syncing) return { success: false, error: "Sync already in progress" };

  const db = await getDb();
  syncing = true;

  try {
    const settings = db.prepare("SELECT * FROM settings WHERE id = 1").get();
    const lastSync = toSqlTimestamp(settings.last_sync);

    checkError(
      await supabase.from("shops").upsert({
        id: 1,
        shop_name: settings.shop_name,
        shop_address: settings.shop_address,
        shop_phone: settings.shop_phone,
      }),
      "shops",
    );

    const products = db.prepare("SELECT * FROM products").all();
    if (products.length > 0) {
      checkError(await supabase.from("products").upsert(products), "products");
    }

    const categories = db.prepare("SELECT * FROM categories").all();
    if (categories.length > 0) {
      checkError(
        await supabase.from("categories").upsert(categories),
        "categories",
      );
    }

    const sales = db
      .prepare("SELECT * FROM sales WHERE created_at > ?")
      .all(lastSync);

    if (sales.length > 0) {
      checkError(await supabase.from("sales").upsert(sales), "sales");
      const saleIds = sales.map((s) => s.id);
      const placeholders = saleIds.map(() => "?").join(",");
      const items = db
        .prepare(
          `SELECT * FROM sale_items WHERE sale_id IN (${placeholders})`,
        )
        .all(...saleIds);
      if (items.length > 0) {
        checkError(
          await supabase.from("sale_items").upsert(items),
          "sale_items",
        );
      }
    }

    const customers = db.prepare("SELECT * FROM customers").all();
    if (customers.length > 0) {
      checkError(
        await supabase.from("customers").upsert(customers),
        "customers",
      );
    }

    const payments = db
      .prepare("SELECT * FROM customer_payments WHERE created_at > ?")
      .all(lastSync);
    if (payments.length > 0) {
      checkError(
        await supabase.from("customer_payments").upsert(payments),
        "customer_payments",
      );
    }

    const now = new Date().toISOString();
    db.prepare("UPDATE settings SET last_sync = ? WHERE id = 1").run(now);

    return { success: true, synced: sales.length, timestamp: now };
  } catch (err) {
    return { success: false, error: err.message };
  } finally {
    syncing = false;
  }
}

// ---------- PULL ----------

// Run a transaction that INSERT-OR-REPLACEs rows coming from the cloud.
// Unknown columns are dropped before the statement runs so a Supabase schema
// that has extra columns doesn't crash better-sqlite3.
function replaceRows(db, table, allowed, rows) {
  if (!rows || rows.length === 0) return 0;
  const cols = allowed.filter((c) =>
    rows.some((r) => Object.prototype.hasOwnProperty.call(r, c)),
  );
  if (cols.length === 0) return 0;
  const placeholders = cols.map((c) => `@${c}`).join(", ");
  const stmt = db.prepare(
    `INSERT OR REPLACE INTO ${table} (${cols.join(", ")}) VALUES (${placeholders})`,
  );
  const run = db.transaction(() => {
    for (const row of rows) {
      const clean = {};
      for (const c of cols) clean[c] = row[c] ?? null;
      stmt.run(clean);
    }
  });
  run();
  return rows.length;
}

async function fetchAll(table) {
  const { data, error } = await supabase.from(table).select("*");
  if (error) {
    throw new Error(`${table}: ${error.message || JSON.stringify(error)}`);
  }
  return data ?? [];
}

export async function syncFromCloud() {
  if (!supabase) return { success: false, error: "Not configured" };
  if (syncing) return { success: false, error: "Sync already in progress" };

  const db = await getDb();
  syncing = true;

  try {
    const counts = {};

    // Shop/settings — update the single settings row (no replace, so we keep
    // local-only columns like the Supabase credentials).
    try {
      const shops = await fetchAll("shops");
      const shop = shops.find((s) => Number(s.id) === 1) ?? shops[0];
      if (shop) {
        db.prepare(
          `UPDATE settings SET shop_name = COALESCE(?, shop_name),
                                shop_address = COALESCE(?, shop_address),
                                shop_phone = COALESCE(?, shop_phone)
           WHERE id = 1`,
        ).run(
          shop.shop_name ?? null,
          shop.shop_address ?? null,
          shop.shop_phone ?? null,
        );
        counts.shops = 1;
      }
    } catch {
      // Shops table is optional; ignore.
    }

    const categories = await fetchAll("categories");
    counts.categories = replaceRows(db, "categories", ["id", "name"], categories);

    const products = await fetchAll("products");
    counts.products = replaceRows(
      db,
      "products",
      [
        "id",
        "name",
        "barcode",
        "category",
        "cost_price",
        "sale_price",
        "stock_qty",
        "low_stock_threshold",
        "created_at",
      ],
      products,
    );

    const customers = await fetchAll("customers");
    counts.customers = replaceRows(
      db,
      "customers",
      ["id", "name", "phone", "total_due"],
      customers,
    );

    const sales = await fetchAll("sales");
    counts.sales = replaceRows(
      db,
      "sales",
      [
        "id",
        "invoice_number",
        "subtotal",
        "discount",
        "tax",
        "total",
        "payment_method",
        "created_at",
        "customer_id",
        "paid_amount",
        "due_amount",
      ],
      sales,
    );

    const saleItems = await fetchAll("sale_items");
    counts.sale_items = replaceRows(
      db,
      "sale_items",
      [
        "id",
        "sale_id",
        "product_id",
        "product_name",
        "quantity",
        "unit_price",
        "line_total",
      ],
      saleItems,
    );

    const payments = await fetchAll("customer_payments");
    counts.customer_payments = replaceRows(
      db,
      "customer_payments",
      ["id", "customer_id", "amount", "note", "created_at"],
      payments,
    );

    return { success: true, pulled: counts, timestamp: new Date().toISOString() };
  } catch (err) {
    return { success: false, error: err.message };
  } finally {
    syncing = false;
  }
}

// Push then pull. Returns the combined result; a failure in one step is
// reported but does not abort the other.
export async function syncAll() {
  const push = await syncToCloud();
  const pull = await syncFromCloud();
  const success = push.success !== false && pull.success !== false;
  const errors = [push.error, pull.error].filter(Boolean);
  return {
    success,
    pushed: push.synced ?? 0,
    pulled: pull.pulled ?? {},
    timestamp: pull.timestamp ?? push.timestamp ?? new Date().toISOString(),
    error: errors.length ? errors.join("; ") : undefined,
  };
}
