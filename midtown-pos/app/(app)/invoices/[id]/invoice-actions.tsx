"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Banknote, Loader2, MessageCircle, Printer, RotateCcw, Trash2 } from "lucide-react";
import { convertInvoice, deleteInvoice, setInvoiceStatus } from "@/lib/actions/invoices";
import { PAYMENT_METHODS } from "@/lib/constants";
import { waLink } from "@/lib/format";

export function InvoiceActions({ id, status, text, phone, canConvert, canDelete }: { id: number; status: string; text: string; phone: string; canConvert: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [method, setMethod] = useState<string>("Cash");
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(fn: () => Promise<{ ok: boolean; error?: string; saleId?: number }>, after?: (r: { saleId?: number }) => void) {
    setBusy(true);
    setError("");
    const r = await fn();
    setBusy(false);
    if (r.ok) (after ?? (() => router.refresh()))(r);
    else setError(r.error ?? "Something went wrong.");
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" onClick={() => window.print()}>
          <Printer size={16} /> Print / save PDF
        </button>
        <a className="btn btn-quiet" href={waLink(phone, text)} target="_blank" rel="noreferrer">
          <MessageCircle size={16} /> WhatsApp
        </a>
        {status === "pending" && canConvert ? (
          <button className="btn btn-quiet" onClick={() => setPaying((v) => !v)}>
            <Banknote size={16} /> Customer paid
          </button>
        ) : null}
        {status === "pending" ? (
          <button className="btn btn-quiet" disabled={busy} onClick={() => window.confirm("Cancel this invoice?") && run(() => setInvoiceStatus(id, "cancelled"))}>
            <Ban size={16} /> Cancel invoice
          </button>
        ) : null}
        {status === "cancelled" ? (
          <button className="btn btn-quiet" disabled={busy} onClick={() => run(() => setInvoiceStatus(id, "pending"))}>
            <RotateCcw size={16} /> Reopen
          </button>
        ) : null}
        {canDelete ? (
          <button className="btn btn-danger" disabled={busy} onClick={() => window.confirm("Delete this invoice for good?") && run(() => deleteInvoice(id), () => router.push("/invoices"))}>
            <Trash2 size={16} /> Delete
          </button>
        ) : null}
      </div>
      {paying ? (
        <div className="panel max-w-md p-4">
          <p className="text-sm font-semibold">Record payment</p>
          <p className="mb-3 text-sm text-muted">This makes a sale, takes the items out of stock and marks the invoice paid.</p>
          <div className="flex flex-wrap gap-1.5">
            {PAYMENT_METHODS.map((m) => (
              <button key={m} className="chip" aria-pressed={method === m} onClick={() => setMethod(m)}>
                {m}
              </button>
            ))}
          </div>
          <button className="btn btn-primary mt-3" disabled={busy} onClick={() => run(() => convertInvoice(id, method), (r) => router.push(`/sales/${r.saleId}?new=1`))}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : null} Confirm payment
          </button>
        </div>
      ) : null}
      {error ? <p role="alert" className="text-sm text-rose">{error}</p> : null}
    </div>
  );
}
