"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { q1, tx } from "../db";
import { assertBranchAccess, requireUser, workBranch } from "../auth";
import { PAYMENT_METHODS, REPAIR_STATUSES } from "../constants";
import { fail, guard, int, num, round2, str, type ActionState } from "../validate";
import { NEXT_JOB, NEXT_RECEIPT } from "../numbers";
import { audit } from "../audit";

export async function saveRepair(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const result = await guard(async () => {
    const user = await requireUser();
    const id = int(fd, "id");
    const customer = str(fd, "customer_name", 120);
    const device = str(fd, "device", 160);
    if (!customer) fail("Enter the customer's name.");
    if (!device) fail("Enter the device (brand and model).");
    const status = str(fd, "status", 30);
    if (!REPAIR_STATUSES.includes(status as never) || status === "Collected") fail("Choose a valid status.");
    const phone = str(fd, "phone", 40);
    const method = PAYMENT_METHODS.find((m) => m === str(fd, "deposit_method", 30)) ?? "Cash";
    const vals = {
      serial: str(fd, "serial", 80),
      issue: str(fd, "issue", 1000),
      estimate: round2(Math.max(0, num(fd, "estimate"))),
      deposit: round2(Math.max(0, num(fd, "deposit"))),
      final_cost: round2(Math.max(0, num(fd, "final_cost"))),
      parts_cost: round2(Math.max(0, num(fd, "parts_cost"))),
      notes: str(fd, "notes", 1000),
    };

    const savedId = await tx(async (c) => {
      let customerId: number | null = null;
      if (phone) {
        const ex = await c.query("SELECT id FROM customers WHERE phone=$1 LIMIT 1", [phone]);
        customerId = ex.rows[0]?.id ?? (await c.query("INSERT INTO customers(name, phone) VALUES ($1,$2) RETURNING id", [customer, phone])).rows[0].id;
      }
      const event = (repairId: number, kind: string, text: string, amount = 0, m = "") =>
        c.query("INSERT INTO repair_events(repair_id, kind, text, amount, method, user_id) VALUES ($1,$2,$3,$4,$5,$6)", [repairId, kind, text, amount, m, user.id]);

      if (id) {
        const cur = (await c.query("SELECT branch_id, status, estimate, final_cost FROM repairs WHERE id=$1 FOR UPDATE", [id])).rows[0];
        if (!cur) fail("That repair job no longer exists.");
        if (cur.status === "Collected") fail("This job was already collected and can't be edited.");
        if (!(await assertBranchAccess(user, cur.branch_id))) fail("That job belongs to another branch.");
        // Payments are recorded with "Add payment", so the paid total is never overwritten here.
        await c.query(
          `UPDATE repairs SET customer_id=$1, customer_name=$2, phone=$3, device=$4, serial=$5, issue=$6, status=$7,
             estimate=$8, final_cost=$9, parts_cost=$10, notes=$11, updated_at=now() WHERE id=$12`,
          [customerId, customer, phone, device, vals.serial, vals.issue, status, vals.estimate, vals.final_cost, vals.parts_cost, vals.notes, id],
        );
        if (cur.status !== status) await event(id, "status", `Status changed from ${cur.status} to ${status}`);
        if (Number(cur.final_cost) !== vals.final_cost && vals.final_cost > 0) await event(id, "charge", `Final cost set to ${vals.final_cost.toFixed(2)}`, vals.final_cost);
        else if (Number(cur.estimate) !== vals.estimate && vals.estimate > 0) await event(id, "charge", `Estimate set to ${vals.estimate.toFixed(2)}`, vals.estimate);
        return id;
      }
      const branch = await workBranch();
      if (!(await assertBranchAccess(user, branch.id))) fail("You can't create jobs for that branch.");
      const ins = await c.query(
        `INSERT INTO repairs(branch_id, customer_id, customer_name, phone, device, serial, issue, status,
           estimate, deposit, final_cost, parts_cost, notes, created_by, job_no)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, ${NEXT_JOB}) RETURNING id`,
        [branch.id, customerId, customer, phone, device, vals.serial, vals.issue, status, vals.estimate, vals.deposit, vals.final_cost, vals.parts_cost, vals.notes, user.id],
      );
      const newId = ins.rows[0].id as number;
      await event(newId, "created", "Device received");
      if (vals.deposit > 0) await event(newId, "payment", "Deposit taken", vals.deposit, method);
      return newId;
    });
    return { ok: true, id: savedId, created: !id } as const;
  });
  if (result && "ok" in result && result.ok) {
    revalidatePath("/repairs");
    revalidatePath("/");
    const r = result as { id: number; created: boolean };
    redirect(r.created ? `/repairs/${r.id}/card?new=1` : `/repairs/${r.id}`);
  }
  return result as ActionState;
}

/** Takes a part-payment on a job that hasn't been collected yet. */
export async function addRepairPayment(repairId: number, amount: number, method: string): Promise<{ ok: boolean; error?: string }> {
  return (await guard(async () => {
    const user = await requireUser();
    const m = PAYMENT_METHODS.find((x) => x === method);
    if (!m) fail("Choose a payment method.");
    const amt = round2(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) fail("Enter the amount received.");
    await tx(async (c) => {
      const r = (await c.query("SELECT * FROM repairs WHERE id=$1 FOR UPDATE", [repairId])).rows[0];
      if (!r) fail("Repair job not found.");
      if (r.status === "Collected") fail("This job was already collected.");
      if (!(await assertBranchAccess(user, r.branch_id))) fail("That job belongs to another branch.");
      const charge = Number(r.final_cost) > 0 ? Number(r.final_cost) : Number(r.estimate);
      if (charge > 0 && Number(r.deposit) + amt > charge + 1e-9) fail(`That's more than the balance of ${(charge - Number(r.deposit)).toFixed(2)}.`);
      await c.query("UPDATE repairs SET deposit = deposit + $2, updated_at=now() WHERE id=$1", [repairId, amt]);
      await c.query("INSERT INTO repair_events(repair_id, kind, text, amount, method, user_id) VALUES ($1,'payment','Payment received',$2,$3,$4)", [repairId, amt, m, user.id]);
    });
    revalidatePath("/repairs", "layout");
    return { ok: true } as const;
  })) as { ok: boolean; error?: string };
}

export async function collectRepair(repairId: number, method: string): Promise<{ ok: boolean; error?: string; saleId?: number }> {
  return (await guard(async () => {
    const user = await requireUser();
    const m = PAYMENT_METHODS.find((x) => x === method);
    if (!m) fail("Choose a payment method.");
    const saleId = await tx(async (c) => {
      const r = (await c.query("SELECT * FROM repairs WHERE id=$1 FOR UPDATE", [repairId])).rows[0];
      if (!r) fail("Repair job not found.");
      if (r.status === "Collected") fail("This job was already collected.");
      if (!(await assertBranchAccess(user, r.branch_id))) fail("That job belongs to another branch.");
      const charge = Number(r.final_cost) > 0 ? Number(r.final_cost) : Number(r.estimate);
      if (charge <= 0) fail("Enter the final cost before collecting payment.");
      const deposit = Number(r.deposit);
      const balance = round2(Math.max(0, charge - deposit));
      const no = r.job_no ?? `RP-${String(r.id).padStart(4, "0")}`;
      const note = `Repair ${no}${deposit > 0 ? ` · ${deposit.toFixed(2)} paid earlier, balance ${balance.toFixed(2)} collected` : ""}`;
      const s = await c.query(
        `INSERT INTO sales(branch_id, user_id, customer_id, customer_name, payment_method, subtotal, discount, tax, total, tendered, note, receipt_no)
         VALUES ($1,$2,$3,$4,$5,$6,0,0,$6,$6,$7, ${NEXT_RECEIPT}) RETURNING id`,
        [r.branch_id, user.id, r.customer_id, r.customer_name, m, charge, note],
      );
      const id = s.rows[0].id as number;
      await c.query(
        "INSERT INTO sale_items(sale_id, product_id, name, category, qty, unit_price, unit_cost) VALUES ($1,NULL,$2,'Repair',1,$3,$4)",
        [id, `Repair ${no} – ${r.device}`, charge, r.parts_cost],
      );
      if (balance > 0) await c.query("INSERT INTO repair_events(repair_id, kind, text, amount, method, user_id) VALUES ($1,'payment','Balance paid on collection',$2,$3,$4)", [repairId, balance, m, user.id]);
      await c.query("INSERT INTO repair_events(repair_id, kind, text, user_id) VALUES ($1,'collected','Device collected',$2)", [repairId, user.id]);
      await c.query("UPDATE repairs SET status='Collected', deposit=$3, sale_id=$2, updated_at=now() WHERE id=$1", [repairId, id, charge]);
      return id;
    });
    revalidatePath("/", "layout");
    return { ok: true, saleId } as const;
  })) as { ok: boolean; error?: string; saleId?: number };
}

export async function deleteRepair(fd: FormData) {
  const user = await requireUser("admin", "manager");
  const id = int(fd, "id");
  const r = await q1<{ branch_id: number; status: string; job_no: string | null; customer_name: string; device: string }>(
    "SELECT branch_id, status, job_no, customer_name, device FROM repairs WHERE id=$1",
    [id],
  );
  if (!r || (r.status === "Collected" && user.role !== "admin")) return;
  if (!(await assertBranchAccess(user, r.branch_id))) return;
  await q1("DELETE FROM repairs WHERE id=$1", [id]);
  await audit(user, "Deleted repair job", `${r.job_no ?? `#${id}`} · ${r.customer_name} · ${r.device} · ${r.status}`);
  revalidatePath("/repairs");
  redirect("/repairs");
}
