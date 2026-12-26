"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Search, Trash2 } from "lucide-react";
import { createInvoice } from "@/lib/actions/invoices";
import { Field } from "@/components/form-kit";
import { useMoney } from "@/components/settings-context";

export type InvoiceProduct = { id: number; name: string; brand: string; sku: string; price: number };
type Line = { key: string; productId: number | null; name: string; qty: string; price: string };

export function InvoiceForm({
  products,
  today,
  canPrice,
  taxRate,
  pricesIncludeTax,
  defaultNotes,
}: {
  products: InvoiceProduct[];
  today: string;
  canPrice: boolean;
  taxRate: number;
  pricesIncludeTax: boolean;
  defaultNotes: string;
}) {
  const router = useRouter();
  const money = useMoney();
  const [lines, setLines] = useState<Line[]>([]);
  const [find, setFind] = useState("");
  const [discount, setDiscount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const matches = useMemo(() => {
    const t = find.trim().toLowerCase();
    if (!t) return [];
    return products.filter((p) => p.name.toLowerCase().includes(t) || p.brand.toLowerCase().includes(t) || p.sku.toLowerCase().includes(t)).slice(0, 8);
  }, [find, products]);

  function add(p: InvoiceProduct) {
    setLines((c) => {
      const i = c.findIndex((l) => l.productId === p.id);
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, qty: String((parseInt(l.qty, 10) || 0) + 1) } : l));
      return [...c, { key: `p${p.id}`, productId: p.id, name: p.name, qty: "1", price: String(p.price) }];
    });
    setFind("");
  }
  const upd = (key: string, patch: Partial<Line>) => setLines((c) => c.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const subtotal = lines.reduce((s, l) => s + (Number(l.price) || 0) * (parseInt(l.qty, 10) || 0), 0);
  const disc = Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const taxable = subtotal - disc;
  const tax = pricesIncludeTax ? taxable - taxable / (1 + taxRate / 100) : taxable * (taxRate / 100);
  const total = pricesIncludeTax ? taxable : taxable + tax;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const res = await createInvoice({
      customerName: String(fd.get("customer_name") ?? ""),
      organization: String(fd.get("organization") ?? ""),
      phone: String(fd.get("phone") ?? ""),
      email: String(fd.get("email") ?? ""),
      address: String(fd.get("address") ?? ""),
      issueDate: String(fd.get("issue_date") ?? ""),
      dueDate: String(fd.get("due_date") ?? ""),
      discount: disc,
      notes: String(fd.get("notes") ?? ""),
      items: lines.map((l) => ({ productId: l.productId, name: l.name, qty: parseInt(l.qty, 10) || 0, unitPrice: Number(l.price) || 0 })),
    });
    setBusy(false);
    if (res.ok && res.id) router.push(`/invoices/${res.id}`);
    else setError(res.error ?? "Couldn't save the invoice.");
  }

  return (
    <form onSubmit={submit} className="grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-5">
        <section className="panel space-y-4 p-5">
          <h2 className="font-display text-lg font-semibold">Bill to</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Organization" hint="Leave blank for an individual.">
              <input className="input" name="organization" autoFocus />
            </Field>
            <Field label="Contact person">
              <input className="input" name="customer_name" />
            </Field>
            <Field label="Phone" hint="Used to send the invoice on WhatsApp.">
              <input className="input" name="phone" inputMode="tel" />
            </Field>
            <Field label="Email">
              <input className="input" name="email" type="email" />
            </Field>
          </div>
          <Field label="Address">
            <input className="input" name="address" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Invoice date">
              <input className="input" type="date" name="issue_date" defaultValue={today} required />
            </Field>
            <Field label="Valid until" hint="Optional. The date the prices expire or payment is due.">
              <input className="input" type="date" name="due_date" />
            </Field>
          </div>
        </section>

        <section className="panel space-y-3 p-5">
          <h2 className="font-display text-lg font-semibold">Items</h2>
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input !pl-9" placeholder="Search a product to add" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search products" />
            {matches.length ? (
              <ul className="floating panel absolute z-20 mt-1 max-h-72 w-full overflow-auto p-1">
                {matches.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface2" onClick={() => add(p)}>
                      <span className="truncate">{p.name}</span>
                      <span className="tnum shrink-0 font-semibold">{money(p.price)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setLines((c) => [...c, { key: `c${Date.now()}`, productId: null, name: "", qty: "1", price: "" }])}>
            <Plus size={14} /> Custom line
          </button>
          {lines.length === 0 ? <p className="py-6 text-center text-sm text-muted">No items yet. Search above to add products.</p> : null}
          <ul className="space-y-2">
            {lines.map((l) => (
              <li key={l.key} className="grid grid-cols-[1fr_4.5rem_6.5rem_2.25rem] items-center gap-2">
                {l.productId ? (
                  <span className="text-sm font-semibold leading-snug">{l.name}</span>
                ) : (
                  <input className="input" placeholder="Description" value={l.name} onChange={(e) => upd(l.key, { name: e.target.value })} aria-label="Description" />
                )}
                <input className="input tnum" inputMode="numeric" value={l.qty} onChange={(e) => upd(l.key, { qty: e.target.value })} aria-label="Quantity" />
                <input className="input tnum" inputMode="decimal" value={l.price} readOnly={!!l.productId && !canPrice} onChange={(e) => upd(l.key, { price: e.target.value })} aria-label="Unit price" />
                <button type="button" className="btn btn-quiet btn-icon btn-sm" onClick={() => setLines((c) => c.filter((x) => x.key !== l.key))} aria-label="Remove line">
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel p-5">
          <Field label="Notes" hint="Shown on the invoice, like delivery time or warranty.">
            <textarea className="textarea" name="notes" defaultValue={defaultNotes} />
          </Field>
        </section>
      </div>

      <aside className="panel sticky top-6 space-y-3 p-5">
        <h2 className="font-display text-lg font-semibold">Summary</h2>
        <dl className="tnum space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Subtotal</dt>
            <dd>{money(subtotal)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">Discount</dt>
            <dd>
              <input className="input tnum !w-28 text-right" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} aria-label="Discount amount" />
            </dd>
          </div>
          {tax > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted">Tax</dt>
              <dd>{money(tax)}</dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between border-t border-line pt-2 font-display text-2xl font-semibold">
            <dt>Total</dt>
            <dd>{money(total)}</dd>
          </div>
        </dl>
        {error ? <p role="alert" className="rounded-xl border border-rose/30 bg-rose-soft px-3 py-2 text-sm text-rose">{error}</p> : null}
        <button className="btn btn-primary btn-lg w-full" disabled={busy || lines.length === 0}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : null} Create invoice
        </button>
        <p className="text-xs text-muted">Stock isn&apos;t reserved. It comes off when the invoice is paid.</p>
      </aside>
    </form>
  );
}
