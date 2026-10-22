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
    void syncToCloud();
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
