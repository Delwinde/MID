import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { REPAIR_STATUSES } from "./constants";
import { NEXT_JOB, NEXT_RECEIPT } from "./numbers";

/**
 * Imports a backup file from the earlier Midtown Enterprise app (JSON with
 * settings, products, sales, repairs) into one branch. Safe to run twice:
 * the same file is refused, and products that already exist (same name) are skipped.
 */

type OldProduct = { id?: string; name?: string; brand?: string; category?: string; price?: number; cost?: number; stock?: number; track?: boolean; sku?: string };
type OldSale = {
  id?: string;
  no?: string;
  date?: string;
  items?: { pid?: string; name?: string; price?: number; cost?: number; qty?: number }[];
  subtotal?: number;
  discount?: number;
  tax?: number;
  total?: number;
  method?: string;
  paid?: number;
  customer?: string;
  phone?: string;
  void?: boolean;
};
type OldRepair = {
  id?: string;
  no?: string;
  date?: string;
  status?: string;
  payments?: { date?: string; amount?: number; method?: string }[];
  customer?: string;
  phone?: string;
  device?: string;
  brand?: string;
  serial?: string;
  issue?: string;
  notes?: string;
  charge?: number;
};
export type OldBackup = {
  settings?: { name?: string; phone?: string; address?: string; footer?: string; taxRate?: number; lowStock?: number; currency?: string };
  products?: OldProduct[];
  sales?: OldSale[];
  repairs?: OldRepair[];
};

export type ImportReport = {
  updatedProducts: number;
  stockChanged: number;
  skippedSales: number;
  skippedRepairs: number;
  products: number;
  services: number;
  skippedProducts: number;
  stockUnits: number;
  customers: number;
  sales: number;
  repairs: number;
  warnings: string[];
};

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const text = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const digits = (v: string) => v.replace(/\D/g, "");
const when = (v: unknown): Date => {
  const d = new Date(String(v ?? ""));
  return Number.isNaN(d.getTime()) ? new Date() : d;
};

function payment(method: unknown): string {
  const m = text(method, 40).toLowerCase();
  if (m.includes("mobile") || m.includes("momo")) return "Mobile payment";
  if (m.includes("bank") || m.includes("transfer")) return "Bank transfer";
  if (m.includes("card")) return "Card";
  return "Cash";
}

export function parseBackup(raw: string): { data: OldBackup; hash: string } {
  let data: OldBackup;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("That file isn't a valid backup. Choose the .json file exported from the old app.");
  }
  if (!data || typeof data !== "object" || !Array.isArray(data.products)) {
    throw new Error("That file doesn't look like a Midtown backup (no products found).");
  }
  if (data.products.length > 20_000 || (data.sales?.length ?? 0) > 100_000) throw new Error("That backup is larger than this importer accepts.");
  return { data, hash: createHash("sha256").update(raw).digest("hex").slice(0, 24) };
}

export async function importBackup(
  c: PoolClient,
  data: OldBackup,
  hash: string,
  opts: { branchId: number; userId: number | null; syncStock: boolean },
): Promise<ImportReport> {
  const { branchId, userId } = opts;
  const report: ImportReport = { updatedProducts: 0, stockChanged: 0, skippedSales: 0, skippedRepairs: 0, products: 0, services: 0, skippedProducts: 0, stockUnits: 0, customers: 0, sales: 0, repairs: 0, warnings: [] };

  const done = await c.query("SELECT 1 FROM settings WHERE key = $1", [`import:${hash}`]);
  if (done.rowCount) throw new Error("This backup was already imported. Importing it again would duplicate your sales.");

  // ── shop settings (first import only, so later syncs never undo changes made here) ──
  const first = !(await c.query("SELECT 1 FROM settings WHERE key LIKE 'import:%' LIMIT 1")).rowCount;
  const st = data.settings ?? {};
  const put = (k: string, v: string) =>
    c.query("INSERT INTO settings(key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [k, v]);
  if (first) {
    if (text(st.name)) await put("shop_name", text(st.name, 120));
    if (text(st.footer, 300)) await put("receipt_footer", text(st.footer, 300));
    await put("tax_rate", String(Math.min(100, Math.max(0, n(st.taxRate)))));
    const cur = text(st.currency, 10).toUpperCase();
    if (cur.includes("GH") || cur.includes("₵") || cur === "GHS") {
      await put("currency", "GHS");
      await put("timezone", "Africa/Accra");
    }
  }
  await c.query(
    `UPDATE branches SET address = CASE WHEN address = '' THEN $2 ELSE address END,
                         phone   = CASE WHEN phone   = '' THEN $3 ELSE phone   END WHERE id = $1`,
    [branchId, text(st.address), text(st.phone, 40)],
  );
  const reorder = Math.max(0, Math.trunc(n(st.lowStock)) || 3);

  // ── products ──
  const existing = await c.query("SELECT id, lower(name) AS k, brand, category, sku, cost, price, track_stock FROM products");
  const byName = new Map<string, any>(existing.rows.map((x: any) => [x.k as string, x]));
  const skuTaken = new Set<string>((await c.query("SELECT lower(sku) AS s FROM products WHERE sku <> ''")).rows.map((x: any) => x.s));
  const idMap = new Map<string, { id: number; category: string; track: boolean }>();
  const catOf = new Map<number, string>();
  const belowCost: string[] = [];
  let zeroCost = 0;
  const renamedSku: string[] = [];
  // Many small queries are slow on a hosted database, so new rows are collected and written in one go.
  const stockNow = new Map<number, number>(
    (await c.query("SELECT product_id, qty FROM stock WHERE branch_id = $1", [branchId])).rows.map((x: any) => [x.product_id as number, Number(x.qty)]),
  );
  type Fresh = { key: string; oldId?: string; name: string; brand: string; category: string; sku: string; cost: number; price: number; track: boolean; qty: number };
  const fresh: Fresh[] = [];
  const freshKeys = new Set<string>();

  for (const p of data.products ?? []) {
    const name = text(p.name);
    if (!name) continue;
    const key = name.toLowerCase();
    const track = p.track !== false;
    const category = text(p.category, 80) || "Other";
    const price = r2(Math.max(0, n(p.price)));
    const cost = r2(Math.max(0, n(p.cost)));
    const have = byName.get(key);
    if (have) {
      // Already in the shop: bring its details (and, if asked, its stock) in line with the file.
      if (p.id) idMap.set(p.id, { id: have.id, category, track });
      const brand0 = text(p.brand, 80) === "Other" ? "" : text(p.brand, 80);
      let sku0 = text(p.sku, 80);
      if (!sku0 || skuTaken.has(sku0.toLowerCase())) sku0 = have.sku;
      const changed =
        Number(have.price) !== price || Number(have.cost) !== cost || have.brand !== brand0 || have.category !== category || have.sku !== sku0 || have.track_stock !== track;
      if (changed) {
        await c.query("UPDATE products SET brand=$2, category=$3, sku=$4, cost=$5, price=$6, track_stock=$7 WHERE id=$1", [have.id, brand0, category, sku0, cost, price, track]);
        if (sku0) skuTaken.add(sku0.toLowerCase());
        report.updatedProducts++;
      } else report.skippedProducts++;
      if (track && opts.syncStock) {
        const want = Math.max(0, Math.trunc(n(p.stock)));
        const known = stockNow.has(have.id);
        const had = stockNow.get(have.id) ?? 0;
        if (!known) await c.query("INSERT INTO stock(product_id, branch_id, qty) VALUES ($1,$2,$3)", [have.id, branchId, want]);
        else if (had !== want) await c.query("UPDATE stock SET qty=$3 WHERE product_id=$1 AND branch_id=$2", [have.id, branchId, want]);
        if (had !== want) {
          report.stockChanged++;
          await c.query("INSERT INTO stock_moves(product_id, branch_id, delta, reason, user_id, note) VALUES ($1,$2,$3,'adjust',$4,'Synced from old app backup')", [have.id, branchId, want - had, userId]);
        }
      }
      continue;
    }
    if (freshKeys.has(key)) {
      report.skippedProducts++; // the same name twice in the file
      continue;
    }
    let sku = text(p.sku, 80);
    if (sku && skuTaken.has(sku.toLowerCase())) {
      let i = 2;
      while (skuTaken.has(`${sku}-${i}`.toLowerCase())) i++;
      renamedSku.push(`${sku} → ${sku}-${i}`);
      sku = `${sku}-${i}`;
    }
    if (sku) skuTaken.add(sku.toLowerCase());
    freshKeys.add(key);
    const brand = text(p.brand, 80) === "Other" ? "" : text(p.brand, 80);
    fresh.push({ key, oldId: p.id, name, brand, category, sku, cost, price, track, qty: Math.max(0, Math.trunc(n(p.stock))) });
    if (track) {
      report.products++;
      report.stockUnits += Math.max(0, Math.trunc(n(p.stock)));
      if (cost === 0) zeroCost++;
      else if (price < cost) belowCost.push(`${name} (cost ${cost}, price ${price})`);
    } else report.services++;
  }

  if (fresh.length) {
    const ins = await c.query(
      `INSERT INTO products(name, brand, category, sku, cost, price, reorder_level, track_stock)
       SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::numeric[], $6::numeric[], $7::int[], $8::boolean[])
       RETURNING id, lower(name) AS k`,
      [fresh.map((f) => f.name), fresh.map((f) => f.brand), fresh.map((f) => f.category), fresh.map((f) => f.sku), fresh.map((f) => f.cost), fresh.map((f) => f.price), fresh.map(() => reorder), fresh.map((f) => f.track)],
    );
    const idByKey = new Map<string, number>(ins.rows.map((x: any) => [x.k as string, x.id as number]));
    const tracked: { id: number; qty: number }[] = [];
    for (const f of fresh) {
      const pid = idByKey.get(f.key);
      if (!pid) throw new Error(`Couldn't save "${f.name}".`);
      byName.set(f.key, { id: pid, sku: f.sku, brand: f.brand, category: f.category, price: f.price, cost: f.cost, track_stock: f.track });
      catOf.set(pid, f.category);
      if (f.oldId) idMap.set(f.oldId, { id: pid, category: f.category, track: f.track });
      if (f.track) tracked.push({ id: pid, qty: f.qty });
    }
    if (tracked.length) {
      await c.query("INSERT INTO stock(product_id, branch_id, qty) SELECT unnest($1::int[]), $2, unnest($3::int[])", [tracked.map((t) => t.id), branchId, tracked.map((t) => t.qty)]);
      const withQty = tracked.filter((t) => t.qty > 0);
      if (withQty.length)
        await c.query(
          "INSERT INTO stock_moves(product_id, branch_id, delta, reason, user_id, note) SELECT unnest($1::int[]), $2, unnest($3::int[]), 'receive', $4, 'Imported from old app'",
          [withQty.map((t) => t.id), branchId, withQty.map((t) => t.qty), userId],
        );
    }
  }
  if (renamedSku.length) report.warnings.push(`${renamedSku.length} repeated SKU${renamedSku.length === 1 ? "" : "s"} got a "-2" suffix: ${renamedSku.join(", ")}.`);
  if (zeroCost) report.warnings.push(`${zeroCost} stocked products have a cost of 0, so reports will show their whole price as profit until you enter the cost.`);
  if (belowCost.length) report.warnings.push(`Selling below cost: ${belowCost.join("; ")}.`);

  // ── customers (from sales and repairs, matched by phone, then name) ──
  const custMap = new Map<string, number>();
  const customerFor = async (nameRaw: unknown, phoneRaw: unknown): Promise<{ id: number | null; name: string }> => {
    const name = text(nameRaw, 120);
    const phone = text(phoneRaw, 40);
    if (!name && !phone) return { id: null, name: "" };
    const key = digits(phone).length >= 7 ? `p:${digits(phone)}` : `n:${name.toLowerCase()}`;
    let id = custMap.get(key);
    if (!id) {
      const found = digits(phone).length >= 7 ? await c.query("SELECT id FROM customers WHERE regexp_replace(phone,'\\D','','g') = $1 LIMIT 1", [digits(phone)]) : null;
      if (found?.rowCount) id = found.rows[0].id as number;
      else {
        const ins = await c.query("INSERT INTO customers(name, phone) VALUES ($1,$2) RETURNING id", [name || phone, phone]);
        id = ins.rows[0].id as number;
        report.customers++;
      }
      custMap.set(key, id);
    }
    return { id, name: name || phone };
  };

  // ── sales ──
  const shortCash: string[] = [];
  const sales = [...(data.sales ?? [])].sort((a, b) => +when(a.date) - +when(b.date));
  for (const s of sales) {
    const items = (s.items ?? []).filter((i) => n(i.qty) > 0);
    if (!items.length) continue;
    const oldRef = text(s.id, 60) || null;
    const dup = await c.query("SELECT id FROM sales WHERE (old_ref = $1 AND $1 IS NOT NULL) OR note = $2 LIMIT 1", [oldRef, `Imported · old receipt ${text(s.no, 30)}`]);
    if (dup.rowCount) {
      if (oldRef) await c.query("UPDATE sales SET old_ref = coalesce(old_ref, $2) WHERE id = $1", [dup.rows[0].id, oldRef]);
      report.skippedSales++;
      continue;
    }
    const cust = await customerFor(s.customer, s.phone);
    const when_ = when(s.date);
    const wantNo = text(s.no, 30);
    const noTaken = wantNo ? (await c.query("SELECT 1 FROM sales WHERE receipt_no = $1", [wantNo])).rowCount : 1;
    const total = r2(n(s.total));
    const paid = r2(n(s.paid));
    const method = payment(s.method);
    if (method === "Cash" && paid + 1e-9 < total && !s.void) shortCash.push(`${s.no ?? s.id} (total ${total}, recorded ${paid})`);
    const sale = await c.query(
      `INSERT INTO sales(branch_id, user_id, customer_id, customer_name, payment_method, subtotal, discount, tax, total, tendered, note,
                         status, voided_at, voided_by, created_at, receipt_no, old_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, coalesce($16, ${NEXT_RECEIPT}), $17) RETURNING id`,
      [
        branchId, userId, cust.id, cust.name, method,
        r2(n(s.subtotal)), r2(n(s.discount)), r2(n(s.tax)), total, paid,
        `Imported · old receipt ${text(s.no, 30)}`,
        s.void ? "voided" : "completed", s.void ? when_ : null, s.void ? userId : null, when_,
        noTaken ? null : wantNo,
        oldRef,
      ],
    );
    for (const i of items) {
      const mapped = i.pid ? idMap.get(i.pid) : undefined;
      await c.query(
        "INSERT INTO sale_items(sale_id, product_id, name, category, qty, unit_price, unit_cost) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [sale.rows[0].id, mapped?.id ?? null, text(i.name) || "Item", mapped?.category ?? "", Math.trunc(n(i.qty)), r2(n(i.price)), r2(n(i.cost))],
      );
    }
    report.sales++;
  }
  if (shortCash.length) report.warnings.push(`Cash received is lower than the total on: ${shortCash.join("; ")}. Imported exactly as recorded, so check these.`);

  await c.query(
    `SELECT setval('sale_no_seq', m) FROM (SELECT max(substring(receipt_no from '\\d+$')::int) AS m FROM sales WHERE receipt_no ~ '\\d+$') x WHERE m > 0`,
  );

  // ── repairs ──
  for (const r of data.repairs ?? []) {
    const rRef = text(r.id, 60) || null;
    const rdup = await c.query("SELECT id FROM repairs WHERE (old_ref = $1 AND $1 IS NOT NULL) OR ($2 <> '' AND notes LIKE '%Old ref ' || $2) LIMIT 1", [rRef, text(r.no, 20)]);
    if (rdup.rowCount) {
      if (rRef) await c.query("UPDATE repairs SET old_ref = coalesce(old_ref, $2) WHERE id = $1", [rdup.rows[0].id, rRef]);
      report.skippedRepairs++;
      continue;
    }
    const cust = await customerFor(r.customer, r.phone);
    const wantJob = text(r.no, 20);
    const jobTaken = wantJob ? (await c.query("SELECT 1 FROM repairs WHERE job_no = $1", [wantJob])).rowCount : 1;
    const pays = (r.payments ?? []).filter((p) => n(p.amount) > 0);
    const paidTotal = r2(pays.reduce((a, p) => a + n(p.amount), 0));
    const charge = r2(n(r.charge) || paidTotal);
    const status = (REPAIR_STATUSES as readonly string[]).includes(text(r.status)) ? text(r.status) : text(r.status).toLowerCase().startsWith("complete") ? "Ready" : "Received";
    const serial = text(r.serial, 80);
    const modelInSerial = /\s/.test(serial) && /[a-z]/i.test(serial);
    const device = [text(r.device, 120), modelInSerial ? serial : ""].filter(Boolean).join(" ") || text(r.brand, 80) || "Device";
    const created = when(r.date);
    const lastPay = pays.length ? when(pays[pays.length - 1].date) : created;
    const notes = [text(r.notes, 300), pays.length ? `Payments: ${pays.map((p) => `${n(p.amount)} ${text(p.method, 20)}`).join(", ")}` : "", `Old ref ${text(r.no, 20)}`]
      .filter(Boolean)
      .join(" · ");
    let saleId: number | null = null;
    if (status === "Collected" && charge > 0) {
      const top = [...pays].sort((a, b) => n(b.amount) - n(a.amount))[0];
      const sale = await c.query(
        `INSERT INTO sales(branch_id, user_id, customer_id, customer_name, payment_method, subtotal, total, tendered, note, created_at, receipt_no)
         VALUES ($1,$2,$3,$4,$5,$6,$6,$6,$7,$8, ${NEXT_RECEIPT}) RETURNING id`,
        [branchId, userId, cust.id, cust.name, payment(top?.method), charge, `Imported · repair ${text(r.no, 20)}`, lastPay],
      );
      await c.query(
        "INSERT INTO sale_items(sale_id, product_id, name, category, qty, unit_price, unit_cost) VALUES ($1,NULL,$2,'Repair',1,$3,0)",
        [sale.rows[0].id, `Repair ${text(r.no, 20)} – ${device}`, charge],
      );
      saleId = sale.rows[0].id as number;
    }
    const rep = await c.query(
      `INSERT INTO repairs(branch_id, customer_id, customer_name, phone, device, serial, issue, status, estimate, deposit, final_cost, notes, sale_id, created_by, created_at, updated_at, job_no, old_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, coalesce($17, ${NEXT_JOB}), $18) RETURNING id`,
      [
        branchId, cust.id, cust.name, text(r.phone, 40), device, modelInSerial ? "" : serial, text(r.issue, 300), status,
        charge, paidTotal, charge, notes, saleId, userId, created, lastPay, jobTaken ? null : wantJob, rRef,
      ],
    );
    const rid = rep.rows[0].id as number;
    const ev = (kind: string, t: string, at: Date, amount = 0, method = "") =>
      c.query("INSERT INTO repair_events(repair_id, kind, text, amount, method, user_id, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [rid, kind, t, amount, method, userId, at]);
    await ev("created", "Device received (imported from old app)", created);
    for (const p of pays) await ev("payment", "Payment received", when(p.date), r2(n(p.amount)), payment(p.method));
    if (status === "Collected") await ev("collected", "Device collected", lastPay);
    report.repairs++;
  }
  await c.query(
    `SELECT setval('job_no_seq', m) FROM (SELECT max(substring(job_no from '\\d+$')::int) AS m FROM repairs WHERE job_no ~ '\\d+$') x WHERE m > 0`,
  );
  if ((data.repairs ?? []).some((r) => text(r.status) === "Collected"))
    report.warnings.push("Collected repairs were added as completed sales so their income shows in reports. Parts cost for them is 0, so edit it if you know it.");

  await put(`import:${hash}`, new Date().toISOString());
  return report;
}

export function describeReport(r: ImportReport): string {
  const lines = [
    `Added ${r.products} new stocked products (${r.stockUnits} units) and ${r.services} new services, ${r.sales} sales, ${r.repairs} repair${r.repairs === 1 ? "" : "s"} and ${r.customers} ${r.customers === 1 ? "customer" : "customers"}.`,
  ];
  if (r.updatedProducts || r.skippedProducts) lines.push(`${r.updatedProducts} existing products were updated to match the file and ${r.skippedProducts} were already up to date.`);
  if (r.stockChanged) lines.push(`Stock counts changed on ${r.stockChanged} products.`);
  if (r.skippedSales || r.skippedRepairs) lines.push(`Skipped ${r.skippedSales} sales and ${r.skippedRepairs} repairs that were already here.`);
  for (const w of r.warnings) lines.push(`• ${w}`);
  return lines.join("\n");
}
