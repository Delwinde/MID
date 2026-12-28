import Link from "next/link";
import { Plus } from "lucide-react";
import { q } from "@/lib/db";
import { listBranches, requireUser, workBranch } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { InventoryTable, type StockRow } from "./inventory-table";

export const metadata = { title: "Stock" };
export const dynamic = "force-dynamic";

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ q?: string; low?: string; branch?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const all = (await listBranches()).filter((b) => b.active);
  let branch = await workBranch();
  // Administrators pick any branch right here, whatever the top-bar branch is set to.
  if (user.role === "admin" && sp.branch) {
    const pick = all.find((b) => b.id === Number(sp.branch));
    if (pick) branch = pick;
  }
  const rows = await q<StockRow>(
    `SELECT p.id, p.name, p.brand, p.category, p.sku, p.reorder_level,
            coalesce(st.qty,0) AS qty,
            coalesce((SELECT sum(qty) FROM stock WHERE product_id = p.id AND branch_id <> $1),0)::int AS elsewhere
     FROM products p LEFT JOIN stock st ON st.product_id = p.id AND st.branch_id = $1
     WHERE p.active AND p.track_stock ORDER BY p.name`,
    [branch.id],
  );
  const others = all.filter((b) => b.id !== branch.id).map((b) => ({ id: b.id, name: b.name }));
  const isAdmin = user.role === "admin";
  return (
    <>
      <PageHeader
        title="Stock"
        subtitle={`${branch.name} · ${rows.length} products`}
        actions={
          isAdmin ? (
            <Link href={isAdmin ? `/products/new?branch=${branch.id}` : "/products/new"} className="btn btn-primary">
              <Plus size={16} /> Add product
            </Link>
          ) : null
        }
      />
      {isAdmin && all.length > 1 ? (
        <div className="scroll-hide -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
          {all.map((b) => (
            <Link key={b.id} href={`/inventory?branch=${b.id}`} className="chip" data-active={b.id === branch.id}>
              {b.name}
            </Link>
          ))}
        </div>
      ) : null}
      <InventoryTable
        key={branch.id}
        rows={rows}
        branch={{ id: branch.id, name: branch.name }}
        otherBranches={others}
        canEdit={isAdmin}
        canTransfer={user.role !== "cashier"}
        canDelete={isAdmin}
        initialLow={!!sp.low}
        initialQuery={sp.q ?? ""}
      />
    </>
  );
}
