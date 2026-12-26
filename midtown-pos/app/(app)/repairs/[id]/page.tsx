import Link from "next/link";
import { notFound } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { jobNo } from "@/lib/numbers";
import { Printer } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { fmtDateTime, moneyFormatter } from "@/lib/format";
import { deleteRepair } from "@/lib/actions/repairs";
import { Led, PageHeader, repairTone } from "@/components/ui";
import { RepairForm } from "@/components/repair-form";
import { CollectPanel } from "./collect-panel";

export const metadata = { title: "Repair job" };
export const dynamic = "force-dynamic";

export default async function RepairPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!Number.isInteger(Number(id))) notFound();
  const r = await q1<any>("SELECT r.*, b.name AS branch_name FROM repairs r JOIN branches b ON b.id = r.branch_id WHERE r.id = $1", [Number(id)]);
  if (!r || (user.role !== "admin" && r.branch_id !== user.branch_id)) notFound();
  const [s, events] = await Promise.all([
    getSettings(),
    q<{ kind: string; text: string; amount: number; method: string; created_at: Date; user_name: string | null }>(
      "SELECT e.kind, e.text, e.amount, e.method, e.created_at, u.name AS user_name FROM repair_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.repair_id=$1 ORDER BY e.created_at DESC, e.id DESC",
      [r.id],
    ),
  ]);
  const money = moneyFormatter(s.currency);
  const collected = r.status === "Collected";
  const charge = r.final_cost > 0 ? r.final_cost : r.estimate;

  return (
    <>
      <PageHeader
        title={`Repair ${jobNo(r)}`}
        subtitle={
          <>
            {r.branch_name} · received {fmtDateTime(r.created_at, s.timezone)}
          </>
        }
        actions={
          <>
            <Led tone={repairTone(r.status)}>{r.status}</Led>
            <Link href={`/repairs/${r.id}/card`} className="btn btn-quiet">
              <Printer size={16} /> Job card
            </Link>
            {collected && r.sale_id ? (
              <Link href={`/sales/${r.sale_id}`} className="btn btn-quiet">
                View receipt
              </Link>
            ) : null}
            {user.role !== "cashier" && (!collected || user.role === "admin") ? (
              <form action={deleteRepair}>
                <input type="hidden" name="id" value={r.id} />
                <button className="btn btn-danger">Delete job</button>
              </form>
            ) : null}
          </>
        }
      />
      {!collected ? <CollectPanel id={r.id} charge={charge} deposit={r.deposit} /> : null}
      {collected ? <p className="mb-4 text-sm text-muted">This job was collected and paid, so it can no longer be edited. Its history stays here.</p> : null}
      <RepairForm v={r} currency={s.currency} readOnly={collected} />
      <section className="panel mt-5 max-w-3xl p-5 md:p-6">
        <h2 className="font-display text-xl font-semibold">History</h2>
        <ol className="mt-4 space-y-4 border-l border-line pl-5">
          {events.length === 0 ? <li className="text-sm text-muted">No history recorded yet.</li> : null}
          {events.map((e, i) => (
            <li key={i} className="relative">
              <span className={`led absolute -left-[1.62rem] top-1.5 ${e.kind === "payment" ? "led-mint" : e.kind === "collected" ? "led-blue" : e.kind === "created" ? "led-grey" : "led-amber"}`} />
              <p className="text-sm font-semibold">
                {e.text}
                {e.amount > 0 && e.kind === "payment" ? <span className="tnum"> · {money(e.amount)}{e.method ? ` by ${e.method}` : ""}</span> : null}
              </p>
              <p className="text-xs text-muted">
                {fmtDateTime(e.created_at, s.timezone)}
                {e.user_name ? ` · ${e.user_name}` : ""}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
