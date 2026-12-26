"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { addRepairPayment, collectRepair } from "@/lib/actions/repairs";
import { PAYMENT_METHODS } from "@/lib/constants";
import { useMoney } from "@/components/settings-context";

export function CollectPanel({ id, charge, deposit }: { id: number; charge: number; deposit: number }) {
  const router = useRouter();
  const money = useMoney();
  const [method, setMethod] = useState<string>("Cash");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<"" | "pay" | "collect">("");
  const [error, setError] = useState("");
  const balance = Math.max(0, charge - deposit);

  async function collect() {
    setBusy("collect");
    setError("");
    const res = await collectRepair(id, method);
    if (res.ok && res.saleId) router.push(`/sales/${res.saleId}?new=1`);
    else {
      setBusy("");
      setError(res.error ?? "Couldn't record the payment.");
    }
  }
  async function pay() {
    setBusy("pay");
    setError("");
    const res = await addRepairPayment(id, Number(amount), method);
    setBusy("");
    if (res.ok) {
      setAmount("");
      router.refresh();
    } else setError(res.error ?? "Couldn't record the payment.");
  }

  return (
    <section className="panel mb-5 max-w-3xl p-5">
      <h2 className="font-display text-xl font-semibold">Payment and pickup</h2>
      {charge > 0 ? (
        <dl className="tnum mt-3 grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
          <dt className="text-muted">Charge</dt>
          <dd className="text-right">{money(charge)}</dd>
          <dt className="text-muted">Paid so far</dt>
          <dd className="text-right">{money(deposit)}</dd>
          <dt className="pt-1 font-semibold">Balance</dt>
          <dd className="pt-1 text-right font-display text-xl font-semibold">{money(balance)}</dd>
        </dl>
      ) : (
        <p className="mt-2 text-sm text-muted">Save an estimate or final cost first. Then you can take payments and hand the device back here.</p>
      )}
      <div className="mt-4 flex flex-wrap gap-1.5">
        {PAYMENT_METHODS.map((m) => (
          <button key={m} type="button" className="chip" aria-pressed={method === m} onClick={() => setMethod(m)}>
            {m}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input className="input tnum !w-36" inputMode="decimal" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Payment amount" />
        <button type="button" className="btn btn-quiet" onClick={pay} disabled={!!busy || !Number(amount)}>
          {busy === "pay" ? <Loader2 size={16} className="animate-spin" /> : null} Add payment
        </button>
        {balance > 0 ? (
          <button type="button" className="btn btn-quiet" onClick={() => setAmount(String(balance))}>
            Fill balance
          </button>
        ) : null}
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-rose">{error}</p> : null}
      {charge > 0 ? (
        <button type="button" className="btn btn-primary btn-lg mt-4" onClick={collect} disabled={!!busy}>
          {busy === "collect" ? <Loader2 size={16} className="animate-spin" /> : null}
          {balance > 0 ? `Collect ${money(balance)} and hand over device` : "Hand over device"}
        </button>
      ) : null}
    </section>
  );
}
