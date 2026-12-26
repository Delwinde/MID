"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Check, Loader2, MessageCircle, Printer, Share2, Trash2 } from "lucide-react";
import { deleteSale, voidSale } from "@/lib/actions/sales";
import { waLink } from "@/lib/format";

export function ReceiptActions({ saleId, label, text, canVoid, canDelete, status }: { saleId: number; label: string; text: string; canVoid: boolean; canDelete: boolean; status: string }) {
  const router = useRouter();
  const [shared, setShared] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: `Receipt ${label}`, text });
      else {
        await navigator.clipboard.writeText(text);
        setShared(true);
        setTimeout(() => setShared(false), 2000);
      }
    } catch {
      /* the share sheet was dismissed */
    }
  }

  async function doVoid() {
    setBusy(true);
    setError("");
    const res = await voidSale(saleId);
    setBusy(false);
    if (res.ok) {
      setConfirming(false);
      router.refresh();
    } else setError(res.error ?? "Couldn't void this sale.");
  }

  async function doDelete() {
    if (!window.confirm(`Delete ${label} from your history for good? This can't be undone.`)) return;
    const back = status === "completed" ? window.confirm("Also put its items back in stock?\n\nOK = return the items to stock\nCancel = leave stock as it is") : false;
    setBusy(true);
    const res = await deleteSale(saleId, back);
    setBusy(false);
    if (res.ok) router.push("/sales");
    else setError(res.error ?? "Couldn't delete this sale.");
  }

  return (
    <>
      {error && !confirming ? <p role="alert" className="mb-2 text-sm text-rose">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" onClick={() => window.print()}>
          <Printer size={16} /> Print
        </button>
        <button className="btn btn-quiet" onClick={share}>
          {shared ? <Check size={16} /> : <Share2 size={16} />} {shared ? "Copied" : "Share"}
        </button>
        <a className="btn btn-quiet" href={waLink("", text)} target="_blank" rel="noreferrer">
          <MessageCircle size={16} /> WhatsApp
        </a>
        {canDelete ? (
          <button className="btn btn-quiet" onClick={doDelete} disabled={busy}>
            <Trash2 size={16} /> Delete
          </button>
        ) : null}
        {canVoid ? (
          <button className="btn btn-danger" onClick={() => setConfirming(true)}>
            <Ban size={16} /> Void sale
          </button>
        ) : null}
      </div>

      {confirming ? (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-[rgb(7_13_29/0.55)] p-4" role="alertdialog" aria-modal="true" aria-label="Void sale">
          <div className="pop-in panel floating w-full max-w-sm p-5">
            <h3 className="font-display text-xl font-semibold">Void sale {label}?</h3>
            <p className="mt-1.5 text-sm text-muted">The items go back into stock and the sale stops counting in reports. This can&apos;t be undone.</p>
            {error ? <p role="alert" className="mt-3 text-sm text-rose">{error}</p> : null}
            <div className="mt-5 flex gap-2">
              <button className="btn btn-quiet flex-1" onClick={() => setConfirming(false)}>
                Keep sale
              </button>
              <button className="btn btn-danger flex-1" disabled={busy} onClick={doVoid}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : null} Void sale
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
