"use client";

import { importBackupAction } from "@/lib/actions/import";
import { ActionForm, Field, SubmitButton } from "@/components/form-kit";

export function ImportForm({ branches }: { branches: { id: number; name: string }[] }) {
  return (
    <ActionForm action={importBackupAction} className="panel max-w-3xl space-y-4 p-5 md:p-6">
      <div>
        <h2 className="font-display text-lg font-semibold">Import from the old app</h2>
        <p className="text-sm text-muted">
          Brings in your products, stock, services, sales, repairs and customers from a backup file. Products that already exist are updated to match the file, and sales and repairs already here are skipped, so you can import a newer backup at any time. The same file can only be imported once.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Backup file" hint="The .json file exported from the old app.">
          <input className="input" type="file" name="file" accept=".json,application/json" required />
        </Field>
        <Field label="Put the stock in" hint="Sales and repairs also go to this branch.">
          <select className="select" name="branch_id" defaultValue={branches[0]?.id}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="sync_stock" defaultChecked className="mt-1 size-4 accent-[var(--primary)]" />
        <span className="text-sm">
          <b>Set stock counts to match the file</b>
          <span className="block text-muted">Untick this if you have sold or received items in this app since the backup was made.</span>
        </span>
      </label>
      <SubmitButton className="btn btn-primary" pendingText="Importing…">
        Import backup
      </SubmitButton>
    </ActionForm>
  );
}
