import Link from "next/link";
import { Plus } from "lucide-react";
import { q } from "@/lib/db";
import { getScope, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { fmtDate, moneyFormatter, todayIn } from "@/lib/format";
import { Empty, Led, PageHeader } from "@/components/ui";
import { invoiceLabel, invoiceTone } from "@/lib/invoice-ui";

export const metadata = { title: "Invoices" };
export const dynamic = "force-dynamic";

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const [scope, s] = await Promise.all([getScope(), getSettings()]);
  const money = moneyFormatter(s.currency);
  const today = todayIn(s.timezone);
  const term = (sp.q ?? "").trim().slice(0, 60);
  const status = ["pending", "paid", "cancelled"].includes(sp.status ?? "") ? sp.status! : "all";

  const params: unknown[] = [];
  let base = "true";
  if (scope.branchId != null) {
    params.push(scope.branchId);
    base += ` AND i.branch_id = $${params.length}`;
  }
  const counts = await q<{ status: string; n: number; t: number }>(`SELECT i.status, count(*)::int AS n, sum(i.total) AS t FROM invoices i WHERE ${base} GROUP BY 1`, params);
  const n = (st: string) => counts.find((c) => c.status === st)?.n ?? 0;
  const outstanding = counts.find((c) => c.status === "pending")?.t ?? 0;

  let where = base;
  if (status !== "all") {
    params.push(status);
    where += ` AND i.status = $${params.length}`;
  }
  if (term) {
    params.push(`%${term.replace(/[%_\\]/g, (m) => "\\" + m)}%`);
    where += ` AND (i.invoice_no ILIKE $${params.length} OR i.customer_name ILIKE $${params.length} OR i.organization ILIKE $${params.length} OR i.phone ILIKE $${params.length})`;
  }
  const rows = await q<any>(
    `SELECT i.*, b.name AS branch_name FROM invoices i JOIN branches b ON b.id = i.branch_id WHERE ${where} ORDER BY i.created_at DESC LIMIT 200`,
    params,
  );
  const tab = (key: string, label: string, count: number) => (
    <Link key={key} href={`/invoices?status=${key}${term ? `&q=${encodeURIComponent(term)}` : ""}`} className="chip" data-active={status === key}>
      {label} <span className="tnum opacity-60">{count}</span>
    </Link>
  );

  return (
    <>
      <PageHeader
        title="Invoices"
        subtitle={`${scope.branch ? scope.branch.name : "All branches"} · ${money(outstanding)} waiting to be paid`}
        actions={
          <Link href="/invoices/new" className="btn btn-primary">
            <Plus size={16} /> New invoice
          </Link>
        }
      />
      <div className="scroll-hide -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
        {tab("all", "All", counts.reduce((a, c) => a + c.n, 0))}
        {tab("pending", "Pending", n("pending"))}
        {tab("paid", "Paid", n("paid"))}
        {tab("cancelled", "Cancelled", n("cancelled"))}
      </div>
      <form action="/invoices" className="mb-4 flex gap-2">
        <input type="hidden" name="status" value={status} />
        <input className="input max-w-sm" name="q" defaultValue={term} placeholder="Invoice number, customer or organization" aria-label="Search invoices" />
        <button className="btn btn-quiet">Search</button>
      </form>
      <div className="panel overflow-hidden">
        {rows.length === 0 ? (
          <Empty title="No invoices here" body="Create an invoice when a customer or company wants a price in writing before they buy." action={{ href: "/invoices/new", label: "New invoice" }} />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r: any) => {
              const overdue = r.status === "pending" && !!r.due_date && r.due_date < today;
              return (
                <li key={r.id}>
                  <Link href={`/invoices/${r.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        {r.invoice_no} · {r.organization || r.customer_name}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {fmtDate(new Date(r.issue_date), "UTC")}
                        {r.organization && r.customer_name ? ` · ${r.customer_name}` : ""}
                        {r.due_date ? ` · valid until ${fmtDate(new Date(r.due_date), "UTC")}` : ""}
                        {scope.branchId == null ? ` · ${r.branch_name}` : ""}
                      </p>
                    </div>
                    <Led tone={invoiceTone(r.status, overdue)}>{invoiceLabel(r.status, overdue)}</Led>
                    <span className={`tnum text-sm font-semibold ${r.status === "cancelled" ? "text-muted line-through" : ""}`}>{money(r.total)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
