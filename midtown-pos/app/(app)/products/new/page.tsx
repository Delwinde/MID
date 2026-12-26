import { listBranches, requireUser, workBranch } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/ui";
import { ProductForm } from "@/components/product-form";

export const metadata = { title: "Add product" };
export const dynamic = "force-dynamic";

export default async function NewProduct({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const user = await requireUser("admin", "manager");
  const sp = await searchParams;
  const s = await getSettings();
  let b = await workBranch();
  // Administrators can add stock to any branch.
  if (user.role === "admin" && sp.branch) {
    const pick = (await listBranches()).find((x) => x.id === Number(sp.branch) && x.active);
    if (pick) b = pick;
  }
  return (
    <>
      <PageHeader title="Add product" />
      <ProductForm branchName={b.name} branchId={user.role === "admin" ? b.id : undefined} currency={s.currency} />
    </>
  );
}
