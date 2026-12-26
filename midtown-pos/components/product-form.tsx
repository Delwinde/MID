"use client";

import { saveProduct } from "@/lib/actions/catalog";
import { BRANDS, CATEGORIES } from "@/lib/constants";
import { ActionForm, Field, SubmitButton } from "@/components/form-kit";

export type ProductValues = {
  id?: number;
  name?: string;
  brand?: string;
  category?: string;
  sku?: string;
  barcode?: string;
  cost?: number;
  price?: number;
  reorder_level?: number;
  track_stock?: boolean;
};

export function ProductForm({ v = {}, branchName, branchId, currency }: { v?: ProductValues; branchName?: string; branchId?: number; currency: string }) {
  return (
    <ActionForm action={saveProduct} className="panel max-w-3xl space-y-5 p-5 md:p-6">
      {v.id ? <input type="hidden" name="id" value={v.id} /> : null}
      {branchId ? <input type="hidden" name="branch_id" value={branchId} /> : null}
      <Field label="Name" hint="Include the key specs so staff can pick the right one, like “HP 15s Core i5 8GB / 512GB”.">
        <input className="input" name="name" defaultValue={v.name} required autoFocus={!v.id} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Brand">
          <input className="input" name="brand" list="brands" defaultValue={v.brand} />
        </Field>
        <Field label="Category">
          <input className="input" name="category" list="categories" defaultValue={v.category ?? "Laptops"} />
        </Field>
      </div>
      <datalist id="brands">
        {BRANDS.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      <datalist id="categories">
        {CATEGORIES.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Cost (${currency})`} hint="What you pay. Used for profit reports.">
          <input className="input tnum" name="cost" inputMode="decimal" defaultValue={v.cost ?? ""} />
        </Field>
        <Field label={`Selling price (${currency})`}>
          <input className="input tnum" name="price" inputMode="decimal" defaultValue={v.price ?? ""} required />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="SKU / model code" hint="Optional. Must be unique.">
          <input className="input" name="sku" defaultValue={v.sku} />
        </Field>
        <Field label="Barcode" hint="Optional. Scan it here, then scan at the till to sell.">
          <input className="input" name="barcode" defaultValue={v.barcode} inputMode="numeric" />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Low-stock alert at" hint="Warn when a branch has this many or fewer.">
          <input className="input tnum" name="reorder_level" inputMode="numeric" defaultValue={v.reorder_level ?? 3} />
        </Field>
        {!v.id ? (
          <Field label={`Opening stock at ${branchName ?? "this branch"}`} hint="Other branches start at 0. Use Stock to receive or transfer.">
            <input className="input tnum" name="opening_stock" inputMode="numeric" defaultValue={0} />
          </Field>
        ) : null}
      </div>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="track_stock" defaultChecked={v.track_stock ?? true} className="mt-1 size-4 accent-[var(--primary)]" />
        <span className="text-sm">
          <b>Count stock for this item</b>
          <span className="block text-muted">Turn this off for services like repairs or Windows installs, which you can sell without stock.</span>
        </span>
      </label>
      <SubmitButton className="btn btn-primary btn-lg" pendingText="Saving…">
        {v.id ? "Save changes" : "Add product"}
      </SubmitButton>
    </ActionForm>
  );
}
