"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { q, q1, tx } from "../db";
import { assertBranchAccess, requireUser, workBranch } from "../auth";
import { getSettings } from "../settings";
import { PAYMENT_METHODS } from "../constants";
import { fail, guard, round2 } from "../validate";
import { NEXT_INVOICE } from "../numbers";
import { audit } from "../audit";
import { createSale } from "./sales";

export type InvoiceInput = {
  customerName: string;
  organization: string;
  phone: string;
  email: string;
  address: string;
  issueDate: string;
  dueDate: string;
  discount: number;
  notes: string;
  items: { productId: number | null; name: string; qty: number; unitPrice: number }[];
};

const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export async function createInvoice(input: InvoiceInput): Promise<{ ok: boolean; id?: number; error?: string }> {
  return (await guard(async () => {
    const user = await requireUser();
    const settings = await getSettings();
    const branch = await workBranch();
    if (!(await assertBranchAccess(user, branch.id))) fail("You can't create invoices for that branch.");

    const customerName = clean(input.customerName, 120);
    const organization = clean(input.organization, 160);
    if (!customerName && !organization) fail("Enter the customer or organization this invoice is for.");
    if (!Array.isArray(input.items) || input.items.length === 0) fail("Add at least one item.");
    if (input.items.length > 100) fail("An invoice can have at most 100 lines.");
    const issueDate = isDate(input.issueDate) ? input.issueDate : new Date().toISOString().slice(0, 10);
    const dueDate = input.dueDate && isDate(input.dueDate) ? input.dueDate : null;
    if (dueDate && dueDate < issueDate) fail("The due date can't be before the invoice date.");

    const ids = input.items.filter((i) => i.productId).map((i) => Math.trunc(Number(i.productId)));
    const prods = ids.length ? await q<{ id: number; name: string; price: number; active: boolean }>("SELECT id, name, price, active FROM products WHERE id = ANY($1::int[])", [ids]) : [];
    const byId = new Map(prods.map((p) => [p.id, p]));
    const canPrice = user.role !== "cashier";

    const lines: { productId: number | null; name: string; qty: number; price: number }[] = [];
    for (const it of input.items) {
      const qty = Math.trunc(Number(it.qty));
      if (!Number.isFinite(qty) || qty < 1 || qty > 9999) fail("Quantities must be whole numbers from 1 to 9999.");
      if (it.productId) {
        const p = byId.get(Math.trunc(Number(it.productId)));
        if (!p) fail(`"${clean(it.name, 80) || "A product"}" no longer exists.`);
        const price = canPrice && Number.isFinite(Number(it.unitPrice)) && Number(it.unitPrice) >= 0 ? Number(it.unitPrice) : p.price;
        lines.push({ productId: p.id, name: p.name, qty, price: round2(price) });
      } else {
        const name = clean(it.name, 200);
        const price = Number(it.unitPrice);
        if (!name) fail("Give each custom item a description.");
        if (!Number.isFinite(price) || price <= 0 || price > 100_000_000) fail(`Enter a valid price for "${name}".`);
        lines.push({ productId: null, name, qty, price: round2(price) });
      }
    }
    const subtotal = round2(lines.reduce((s, l) => s + l.price * l.qty, 0));
    const discount = round2(Math.min(Math.max(Number(input.discount) || 0, 0), subtotal));
    if (user.role === "cashier" && subtotal > 0 && (discount / subtotal) * 100 > settings.maxCashierDiscount + 1e-9) {
      fail(`Cashiers can give up to ${settings.maxCashierDiscount}% off. Ask a manager for a bigger discount.`);
    }
    const taxable = round2(subtotal - discount);
    const rate = settings.taxRate / 100;
    const tax = settings.pricesIncludeTax ? round2(taxable - taxable / (1 + rate)) : round2(taxable * rate);
    const total = settings.pricesIncludeTax ? taxable : round2(taxable + tax);
    const phone = clean(input.phone, 40);

    const id = await tx(async (c) => {
      let customerId: number | null = null;
      if (phone) {
        const ex = await c.query("SELECT id FROM customers WHERE phone=$1 LIMIT 1", [phone]);
        customerId = ex.rows[0]?.id ?? (await c.query("INSERT INTO customers(name, phone) VALUES ($1,$2) RETURNING id", [customerName || organization, phone])).rows[0].id;
      }
      const inv = await c.query(
        `INSERT INTO invoices(invoice_no, branch_id, customer_id, customer_name, organization, phone, email, address, issue_date, due_date,
                              subtotal, discount, tax, total, notes, created_by)
         VALUES (${NEXT_INVOICE},$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [branch.id, customerId, customerName, organization, phone, clean(input.email, 160), clean(input.address, 300), issueDate, dueDate, subtotal, discount, tax, total, clean(input.notes, 600), user.id],
      );
      const invId = inv.rows[0].id as number;
      for (const l of lines) {
        await c.query("INSERT INTO invoice_items(invoice_id, product_id, name, qty, unit_price) VALUES ($1,$2,$3,$4,$5)", [invId, l.productId, l.name, l.qty, l.price]);
      }
      return invId;
    });
    revalidatePath("/invoices");
    return { ok: true, id } as const;
  })) as { ok: boolean; id?: number; error?: string };
}

export async function setInvoiceStatus(id: number, status: "pending" | "cancelled"): Promise<{ ok: boolean; error?: string }> {
  return (await guard(async () => {
    const user = await requireUser();
    const inv = await q1<{ branch_id: number; status: string }>("SELECT branch_id, status FROM invoices WHERE id=$1", [id]);
    if (!inv) fail("Invoice not found.");
    if (!(await assertBranchAccess(user, inv.branch_id))) fail("That invoice belongs to another branch.");
    if (inv.status === "paid") fail("A paid invoice can't be changed.");
    await q("UPDATE invoices SET status=$2 WHERE id=$1", [id, status]);
    revalidatePath("/invoices", "layout");
    return { ok: true } as const;
  })) as { ok: boolean; error?: string };
}

/** Turns an invoice into a sale: stock is taken off, a receipt is issued and the invoice is marked paid. */
export async function convertInvoice(id: number, method: string): Promise<{ ok: boolean; error?: string; saleId?: number }> {
  return (await guard(async () => {
    const user = await requireUser("admin", "manager");
    if (!PAYMENT_METHODS.find((m) => m === method)) fail("Choose a payment method.");
    const inv = await q1<any>("SELECT * FROM invoices WHERE id=$1", [id]);
    if (!inv) fail("Invoice not found.");
    if (!(await assertBranchAccess(user, inv.branch_id))) fail("That invoice belongs to another branch.");
    if (inv.status !== "pending") fail(inv.status === "paid" ? "This invoice is already paid." : "A cancelled invoice can't be paid. Reopen it first.");
    const items = await q<{ product_id: number | null; name: string; qty: number; unit_price: number }>("SELECT product_id, name, qty, unit_price FROM invoice_items WHERE invoice_id=$1 ORDER BY id", [id]);
    const res = await createSale({
      branchId: inv.branch_id,
      items: items.map((i) => ({ productId: i.product_id, name: i.name, qty: i.qty, unitPrice: i.unit_price })),
      discount: inv.discount,
      paymentMethod: method,
      tendered: 0,
      customerId: inv.customer_id,
      customerName: inv.organization || inv.customer_name,
      note: `Invoice ${inv.invoice_no}`,
    });
    if (!res.ok) fail(res.error);
    await q("UPDATE invoices SET status='paid', sale_id=$2 WHERE id=$1", [id, res.saleId]);
    revalidatePath("/", "layout");
    return { ok: true, saleId: res.saleId } as const;
  })) as { ok: boolean; error?: string; saleId?: number };
}

export async function deleteInvoice(id: number): Promise<{ ok: boolean; error?: string }> {
  return (await guard(async () => {
    const user = await requireUser("admin");
    const inv = await q1<{ invoice_no: string; total: number; status: string }>("SELECT invoice_no, total, status FROM invoices WHERE id=$1", [id]);
    if (!inv) fail("Invoice not found.");
    await q("DELETE FROM invoices WHERE id=$1", [id]);
    await audit(user, "Deleted invoice", `${inv.invoice_no} · total ${inv.total} · ${inv.status}`);
    revalidatePath("/invoices", "layout");
    return { ok: true } as const;
  })) as { ok: boolean; error?: string };
}
