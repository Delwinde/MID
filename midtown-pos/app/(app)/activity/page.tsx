import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { fmtDateTime } from "@/lib/format";
import { Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  await requireUser("admin");
  const s = await getSettings();
  const rows = await q<{ id: number; user_name: string; action: string; detail: string; created_at: Date }>("SELECT id, user_name, action, detail, created_at FROM audit_log ORDER BY created_at DESC, id DESC LIMIT 200");
  return (
    <>
      <PageHeader title="Activity" subtitle="Deletions and other sensitive changes, newest first." />
      <div className="panel overflow-hidden">
        {rows.length === 0 ? (
          <Empty title="Nothing recorded yet" body="Deleted sales, invoices, repairs and products will be listed here, with who did it." />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="px-5 py-3">
                <p className="text-sm font-semibold">
                  {r.action} <span className="font-normal text-muted">by {r.user_name || "unknown"}</span>
                </p>
                <p className="text-sm">{r.detail}</p>
                <p className="text-xs text-muted">{fmtDateTime(r.created_at, s.timezone)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
