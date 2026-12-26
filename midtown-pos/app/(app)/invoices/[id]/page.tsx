import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { q, q1 } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { fmtDate, moneyFormatter, todayIn } from "@/lib/format";
import { receiptNo } from "@/lib/numbers";
import { Led, PageHeader } from "@/components/ui";
import { InvoiceActions } from "./invoice-actions";
import { invoiceLabel, invoiceTone } from "@/lib/invoice-ui";

export const metadata = { title: "Invoice" };
export const dynamic = "force-dynamic";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!Number.isInteger(Number(id))) notFound();
  const inv = await q1<any>(
    `SELECT i.*, b.name AS branch_name, b.address AS branch_address, b.phone AS branch_phone, u.name AS made_by
     FROM invoices i JOIN branches b ON b.id = i.branch_id LEFT JOIN users u ON u.id = i.created_by WHERE i.id=$1`,
    [Number(id)],
  );
  if (!inv || (user.role !== "admin" && inv.branch_id !== user.branch_id)) notFound();
  const [items, s, sale] = await Promise.all([
    q<{ name: string; qty: number; unit_price: number }>("SELECT name, qty, unit_price FROM invoice_items WHERE invoice_id=$1 ORDER BY id", [inv.id]),
    getSettings(),
    inv.sale_id ? q1<{ id: number; receipt_no: string | null }>("SELECT id, receipt_no FROM sales WHERE id=$1", [inv.sale_id]) : Promise.resolve(undefined),
  ]);
  const money = moneyFormatter(s.currency);
  const overdue = inv.status === "pending" && !!inv.due_date && inv.due_date < todayIn(s.timezone);
  const d = (v: string) => fmtDate(new Date(v), "UTC");
  const billTo = [inv.organization, inv.customer_name].filter(Boolean);

  const text = [
    `${s.shopName}${inv.branch_address ? ` · ${inv.branch_address}` : ""}`,
    `INVOICE ${inv.invoice_no}`,
    `Date: ${d(inv.issue_date)}${inv.due_date ? ` · Valid until ${d(inv.due_date)}` : ""}`,
    `To: ${billTo.join(", ")}`,
    "",
    ...items.map((i) => `${i.qty} × ${i.name} = ${money(i.qty * i.unit_price)}`),
    "",
    inv.discount > 0 ? `Discount: −${money(inv.discount)}` : "",
    inv.tax > 0 ? `Tax: ${money(inv.tax)}` : "",
    `TOTAL: ${money(inv.total)}`,
    s.invoiceTerms,
  ]
    .filter((x, i, a) => x !== "" || (a[i - 1] !== "" && i > 0))
    .join("\n")
    .trim();

  return (
    <>
      <div className="no-print">
        <PageHeader
          title={`Invoice ${inv.invoice_no}`}
          subtitle={`${inv.branch_name} · made by ${inv.made_by ?? "—"}`}
          actions={
            <>
              <Led tone={invoiceTone(inv.status, overdue)}>{invoiceLabel(inv.status, overdue)}</Led>
              <Link href="/invoices" className="btn btn-quiet">
                All invoices
              </Link>
            </>
          }
        />
        {inv.status === "paid" && sale ? (
          <div className="mb-4 flex items-center gap-3 rounded-2xl border border-mint/30 bg-mint-soft px-4 py-3 text-mint">
            <CheckCircle2 size={20} />
            <p className="text-sm">
              Paid. See receipt{" "}
              <Link href={`/sales/${sale.id}`} className="font-semibold underline">
                {receiptNo(sale)}
              </Link>
              .
            </p>
          </div>
        ) : null}
        <InvoiceActions id={inv.id} status={inv.status} text={text} phone={inv.phone} canConvert={user.role !== "cashier"} canDelete={user.role === "admin"} />
      </div>

      <article className="paper print-area mx-auto mt-5 max-w-3xl p-6 md:p-10">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-display text-2xl font-semibold">{s.shopName}</p>
            {inv.branch_address ? <p className="text-sm">{inv.branch_address}</p> : null}
            {inv.branch_phone ? <p className="text-sm">Tel: {inv.branch_phone}</p> : null}
          </div>
          <div className="text-right">
            <p className="font-display text-3xl font-semibold tracking-wide">INVOICE</p>
            <p className="tnum text-sm font-semibold">{inv.invoice_no}</p>
            {inv.status === "paid" ? <p className="mt-1 inline-block rounded border-2 border-[#1a8f63] px-2 text-sm font-bold text-[#1a8f63]">PAID</p> : null}
            {inv.status === "cancelled" ? <p className="mt-1 inline-block rounded border-2 border-[#c0392b] px-2 text-sm font-bold text-[#c0392b]">CANCELLED</p> : null}
          </div>
        </header>
        <div className="mt-8 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="paper-muted text-xs font-semibold">Bill to</p>
            {billTo.map((l, i) => (
              <p key={i} className={i === 0 ? "font-semibold" : ""}>
                {l}
              </p>
            ))}
            {inv.address ? <p className="text-sm">{inv.address}</p> : null}
            {inv.phone ? <p className="text-sm">{inv.phone}</p> : null}
            {inv.email ? <p className="text-sm">{inv.email}</p> : null}
          </div>
          <div className="tnum text-sm sm:text-right">
            <p>
              <span className="paper-muted">Invoice date </span>
              {d(inv.issue_date)}
            </p>
            {inv.due_date ? (
              <p>
                <span className="paper-muted">Valid until </span>
                {d(inv.due_date)}
              </p>
            ) : null}
          </div>
        </div>
        <table className="paper-table mt-8 w-full text-sm">
          <thead>
            <tr>
              <th className="text-left">Description</th>
              <th className="text-right">Qty</th>
              <th className="text-right">Unit price</th>
              <th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {items.map((i, k) => (
              <tr key={k}>
                <td>{i.name}</td>
                <td className="text-right">{i.qty}</td>
                <td className="text-right">{money(i.unit_price)}</td>
                <td className="text-right">{money(i.qty * i.unit_price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="tnum ml-auto mt-4 w-full max-w-xs space-y-1 text-sm">
          {inv.discount > 0 || inv.tax > 0 ? (
            <div className="flex justify-between">
              <dt className="paper-muted">Subtotal</dt>
              <dd>{money(inv.subtotal)}</dd>
            </div>
          ) : null}
          {inv.discount > 0 ? (
            <div className="flex justify-between">
              <dt className="paper-muted">Discount</dt>
              <dd>− {money(inv.discount)}</dd>
            </div>
          ) : null}
          {inv.tax > 0 ? (
            <div className="flex justify-between">
              <dt className="paper-muted">Tax</dt>
              <dd>{money(inv.tax)}</dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between border-t-2 border-[#0d1730] pt-2 font-display text-2xl font-semibold">
            <dt>Total</dt>
            <dd>{money(inv.total)}</dd>
          </div>
        </dl>
        {inv.notes || s.invoiceTerms ? (
          <footer className="mt-8 space-y-2 border-t border-[#d9deeb] pt-4 text-sm">
            {inv.notes ? <p className="whitespace-pre-line">{inv.notes}</p> : null}
            {s.invoiceTerms ? <p className="paper-muted whitespace-pre-line">{s.invoiceTerms}</p> : null}
          </footer>
        ) : null}
      </article>
    </>
  );
}
