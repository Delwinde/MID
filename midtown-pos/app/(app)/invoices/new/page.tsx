import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { todayIn } from "@/lib/format";
import { PageHeader } from "@/components/ui";
import { InvoiceForm, type InvoiceProduct } from "@/components/invoice-form";

export const metadata = { title: "New invoice" };
export const dynamic = "force-dynamic";

export default async function NewInvoicePage() {
  const user = await requireUser();
  const s = await getSettings();
  const products = await q<InvoiceProduct>("SELECT id, name, brand, sku, price FROM products WHERE active ORDER BY name");
  return (
    <>
      <PageHeader title="New invoice" subtitle="For customers and organizations who want a price in writing before they buy." />
      <InvoiceForm
        products={products}
        today={todayIn(s.timezone)}
        canPrice={user.role !== "cashier"}
        taxRate={s.taxRate}
        pricesIncludeTax={s.pricesIncludeTax}
        defaultNotes={""}
      />
    </>
  );
}
