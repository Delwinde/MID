import Link from "next/link";
import { Download } from "lucide-react";
import { q, q1 } from "@/lib/db";
import { getScope, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { fmtDateTime, moneyFormatter, todayIn } from "@/lib/format";
import { resolveRange } from "@/lib/queries";
import { Empty, Led, PageHeader, Pager } from "@/components/ui";
import { RangeBar } from "@/components/range-bar";
import { receiptSql } from "@/lib/numbers";
import { SaleRowActions } from "./row-actions";

export const metadata = { title: "Sales" };
export const dynamic = "force-dynamic";
const PAGE = 25;

export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const [scope, s] = await Promise.all([getScope(), getSettings()]);
  const money = moneyFormatter(s.currency);
  const range =
    sp.range === "all"
      ? { key: "all" as const, from: "2000-01-01", to: todayIn(s.timezone) }
      : resolveRange(sp.range ?? "today", s.timezone, sp.from, sp.to);
  const page = Math.max(1, Number(sp.page) || 1);
  const term = (sp.q ?? "").trim().slice(0, 60);

  const params: unknown[] = [range.from, range.to, s.timezone];
  let where = `s.created_at >= (($1::date)::timestamp AT TIME ZONE $3) AND s.created_at < ((($2::date + 1))::timestamp AT TIME ZONE $3)`;
  if (scope.branchId != null) {
    params.push(scope.branchId);
    where += ` AND s.branch_id = $${params.length}`;
  }
  if (term) {
    params.push(`%${term.replace(/[%_\\]/g, (m) => "\\" + m)}%`);
    params.push(term.replace(/\D/g, "") || "-1");
    where += ` AND (s.customer_name ILIKE $${params.length - 1} OR ${receiptSql()} ILIKE $${params.length - 1} OR s.id::text = $${params.length}
      OR EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id = s.id AND si.name ILIKE $${params.length - 1}))`;
  }
  const count = (await q1<{ n: number }>(`SELECT count(*)::int AS n FROM sales s WHERE ${where}`, params))?.n ?? 0;
  const sum = (await q1<{ t: number }>(`SELECT coalesce(sum(s.total) FILTER (WHERE s.status='completed'),0) AS t FROM sales s WHERE ${where}`, params))?.t ?? 0;
  const rows = await q<{
    id: number;
    receipt_no: string;
    items_text: string;
    total: number;
    status: string;
    payment_method: string;
    customer_name: string;
    created_at: Date;
    branch: string;
    cashier: string | null;
    items: number;
  }>(
    `SELECT s.id, ${receiptSql()} AS receipt_no, s.total, s.status, s.payment_method, s.customer_name, s.created_at, b.name AS branch, u.name AS cashier,
            (SELECT coalesce(sum(qty),0)::int FROM sale_items WHERE sale_id = s.id) AS items,
            (SELECT string_agg(qty || '× ' || name, ', ' ORDER BY id) FROM sale_items WHERE sale_id = s.id) AS items_text
     FROM sales s JOIN branches b ON b.id = s.branch_id LEFT JOIN users u ON u.id = s.user_id
     WHERE ${where} ORDER BY s.created_at DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`,
    params,
  );

  const keep = { q: term || undefined, ...(range.key === "custom" ? { from: range.from, to: range.to } : {}) };
  const hrefFor = (p: number) => {
    const u = new URLSearchParams();
    u.set("range", range.key);
    if (term) u.set("q", term);
    if (range.key === "custom") {
      u.set("from", range.from);
      u.set("to", range.to);
    }
    u.set("page", String(p));
    return `/sales?${u.toString()}`;
  };
  const exportHref = `/api/export/sales?from=${range.from}&to=${range.to}`;

  return (
    <>
      <PageHeader
        title="Sales"
        subtitle={`${scope.branch ? scope.branch.name : "All branches"} · ${count} ${count === 1 ? "sale" : "sales"} · ${money(sum)}`}
        actions={
          user.role !== "cashier" ? (
            <a href={exportHref} className="btn btn-quiet">
              <Download size={16} /> Export CSV
            </a>
          ) : null
        }
      />
      <RangeBar basePath="/sales" current={range.key} from={range.from} to={range.to} extra={{ q: keep.q }} withAll />
      <form action="/sales" className="mb-4 flex gap-2">
        <input type="hidden" name="range" value={range.key} />
        {range.key === "custom" ? (
          <>
            <input type="hidden" name="from" value={range.from} />
            <input type="hidden" name="to" value={range.to} />
          </>
        ) : null}
        <input className="input max-w-sm" name="q" defaultValue={term} placeholder="Receipt number, customer or item" aria-label="Search sales" />
        <button className="btn btn-quiet">Search</button>
      </form>

      <div className="panel overflow-hidden">
        {rows.length === 0 ? (
          <Empty title="No sales in this period" body="Try a wider date range, or make a sale." action={{ href: "/pos", label: "New sale" }} />
        ) : (
          <>
            <div className="table-wrap hidden md:block">
              <table className="table">
                <thead>
                  <tr>
                    <th>Receipt</th>
                    <th>Date</th>
                    <th>Items</th>
                    <th>Method</th>
                    <th className="num">Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link href={`/sales/${r.id}`} className="font-semibold text-primary">
                          {r.receipt_no}
                        </Link>{" "}
                        {r.status === "voided" ? <Led tone="rose">Voided</Led> : null}
                        <p className="text-xs text-muted">
                          {r.customer_name || "Walk-in"}
                          {scope.branchId == null ? ` · ${r.branch}` : ""}
                        </p>
                      </td>
                      <td className="whitespace-nowrap text-muted">{fmtDateTime(r.created_at, s.timezone)}</td>
                      <td className="max-w-[22rem]">
                        <span className="line-clamp-2 text-sm">{r.items_text}</span>
                      </td>
                      <td>{r.payment_method}</td>
                      <td className={`num whitespace-nowrap font-semibold ${r.status === "voided" ? "text-muted line-through" : ""}`}>{money(r.total)}</td>
                      <td className="text-right">
                        <SaleRowActions id={r.id} label={r.receipt_no} status={r.status} canVoid={user.role !== "cashier"} canDelete={user.role === "admin"} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line md:hidden">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link href={`/sales/${r.id}`} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        {r.receipt_no} · {r.customer_name || "Walk-in"} {r.status === "voided" ? <Led tone="rose">Voided</Led> : null}
                      </p>
                      <p className="truncate text-xs">{r.items_text}</p>
                      <p className="truncate text-xs text-muted">
                        {fmtDateTime(r.created_at, s.timezone)} · {r.payment_method}
                        {scope.branchId == null ? ` · ${r.branch}` : ""}
                      </p>
                    </div>
                    <span className={`tnum text-sm font-semibold ${r.status === "voided" ? "text-muted line-through" : ""}`}>{money(r.total)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Pager page={page} pages={Math.ceil(count / PAGE)} hrefFor={hrefFor} />
          </>
        )}
      </div>
    </>
  );
}
