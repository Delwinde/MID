"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Ban, Eye, Loader2, Trash2 } from "lucide-react";
import { deleteSale, voidSale } from "@/lib/actions/sales";

/** View / Void / Delete for one sale. Void is for managers and admins, Delete for admins. */
export function SaleRowActions({ id, label, status, canVoid, canDelete, after }: { id: number; label: string; status: string; canVoid: boolean; canDelete: boolean; after?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function doVoid() {
    if (!window.confirm(`Void ${label}? The items go back into stock and it stops counting in reports.`)) return;
    setBusy(true);
    const r = await voidSale(id);
    setBusy(false);
    if (r.ok) router.refresh();
    else setErr(r.error ?? "Couldn't void.");
  }
  async function doDelete() {
    if (!window.confirm(`Delete ${label} from your history for good? This can't be undone.`)) return;
    const back = status === "completed" ? window.confirm("Also put its items back in stock?\n\nOK = return the items to stock\nCancel = leave stock as it is") : false;
    setBusy(true);
    const r = await deleteSale(id, back);
    setBusy(false);
    if (r.ok) {
      if (after) router.push(after);
      else router.refresh();
    } else setErr(r.error ?? "Couldn't delete.");
  }

  return (
    <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
      {err ? <span role="alert" className="text-xs text-rose">{err}</span> : null}
      {busy ? <Loader2 size={15} className="animate-spin text-muted" /> : null}
      <Link href={`/sales/${id}`} className="btn btn-quiet btn-sm">
        <Eye size={14} /> View
      </Link>
      {canVoid && status === "completed" ? (
        <button className="btn btn-quiet btn-sm" onClick={doVoid} disabled={busy}>
          <Ban size={14} /> Void
        </button>
      ) : null}
      {canDelete ? (
        <button className="btn btn-danger btn-sm" onClick={doDelete} disabled={busy} aria-label={`Delete ${label}`}>
          <Trash2 size={14} />
        </button>
      ) : null}
    </span>
  );
}
