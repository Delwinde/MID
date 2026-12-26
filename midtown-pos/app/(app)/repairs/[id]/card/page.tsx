import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { q, q1 } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { fmtDateTime, moneyFormatter } from "@/lib/format";
import { jobNo } from "@/lib/numbers";
import { PageHeader } from "@/components/ui";
import { CardActions } from "./card-actions";

export const metadata = { title: "Repair job card" };
export const dynamic = "force-dynamic";

export default async function JobCardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!Number.isInteger(Number(id))) notFound();
  const r = await q1<any>(
    `SELECT r.*, b.name AS branch_name, b.address AS branch_address, b.phone AS branch_phone
     FROM repairs r JOIN branches b ON b.id = r.branch_id WHERE r.id = $1`,
    [Number(id)],
  );
  if (!r || (user.role !== "admin" && r.branch_id !== user.branch_id)) notFound();
  const [s, pays] = await Promise.all([
    getSettings(),
    q<{ amount: number; method: string; created_at: Date }>("SELECT amount, method, created_at FROM repair_events WHERE repair_id=$1 AND kind='payment' ORDER BY created_at", [r.id]),
  ]);
  const money = moneyFormatter(s.currency);
  const no = jobNo(r);
  const when = fmtDateTime(r.created_at, s.timezone);
  const charge = r.final_cost > 0 ? r.final_cost : r.estimate;
  const paid = r.deposit;
  const balance = Math.max(0, charge - paid);
  const collected = r.status === "Collected";
  const m = (n: number) => money(n).replace(/\s/g, " ");

  const text = [
    s.shopName,
    r.branch_address,
    r.branch_phone ? `Tel: ${r.branch_phone}` : "",
    "REPAIR JOB CARD",
    `Job: ${no}`,
    when,
    `Customer: ${r.customer_name}`,
    `Phone: ${r.phone}`,
    `Device: ${r.device}`,
    `Problem: ${r.issue}`,
    `Charge: ${m(charge)}`,
    `Paid: ${m(paid)}`,
    `Balance: ${m(balance)}`,
    s.repairSlipNote,
  ]
    .filter((x) => x !== "")
    .join("\n");

  return (
    <>
      <div className="no-print">
        <PageHeader
          title={`Job card ${no}`}
          subtitle={`${r.branch_name} · ${r.status}`}
          actions={
            <Link href={`/repairs/${r.id}`} className="btn btn-quiet">
              Open job
            </Link>
          }
        />
        {sp.new ? (
          <div className="mb-5 flex items-center gap-3 rounded-2xl border border-mint/30 bg-mint-soft px-4 py-3 text-mint">
            <CheckCircle2 size={22} />
            <div>
              <p className="font-display text-lg font-semibold leading-tight">Job {no} saved</p>
              <p className="text-sm">Print the card and give it to the customer.</p>
            </div>
          </div>
        ) : null}
      </div>
      <div className="grid items-start gap-6 md:grid-cols-[22rem_1fr]">
        <article className="tape print-area px-6 pb-12 pt-10 text-[0.9rem] drop-shadow-[0_10px_24px_rgba(13,23,48,0.18)]">
          <div className="text-center">
            <p className="font-display text-xl font-semibold">{s.shopName}</p>
            {r.branch_address ? <p className="text-sm">{r.branch_address}</p> : null}
            {r.branch_phone ? <p className="text-sm">Tel: {r.branch_phone}</p> : null}
          </div>
          <div className="tape-rule my-3" />
          <p className="text-center font-display text-lg font-semibold tracking-wide">REPAIR JOB CARD</p>
          <div className="tape-rule my-3" />
          <div className="space-y-0.5">
            <p>
              <b>Job:</b> {no}
              {collected ? <b className="ml-2 text-xs">COLLECTED</b> : null}
            </p>
            <p className="tnum">{when}</p>
            <p>
              <b>Customer:</b> {r.customer_name}
            </p>
            <p>
              <b>Phone:</b> {r.phone}
            </p>
            <p>
              <b>Device:</b> {r.device}
            </p>
            {r.serial ? (
              <p>
                <b>Serial:</b> {r.serial}
              </p>
            ) : null}
            <p>
              <b>Problem:</b> {r.issue}
            </p>
          </div>
          <div className="tape-rule my-3" />
          <div className="tnum space-y-0.5">
            <Row label="Charge" value={money(charge)} />
            <Row label="Paid" value={money(paid)} />
            <Row label="Balance" value={money(balance)} bold />
          </div>
          {pays.length > 1 ? (
            <ul className="tnum tape-muted mt-2 space-y-0.5 text-xs">
              {pays.map((p, i) => (
                <li key={i} className="flex justify-between">
                  <span>
                    {fmtDateTime(p.created_at, s.timezone)} · {p.method}
                  </span>
                  <span>{money(p.amount)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {s.repairSlipNote ? (
            <>
              <div className="tape-rule my-3" />
              <p className="text-center text-xs">{s.repairSlipNote}</p>
            </>
          ) : null}
        </article>
        <div className="no-print">
          <CardActions text={text} phone={r.phone} label={no} />
        </div>
      </div>
    </>
  );
}

function Row({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-display text-lg font-semibold" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
