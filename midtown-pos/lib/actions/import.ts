"use server";

import { revalidatePath } from "next/cache";
import { q1, tx } from "../db";
import { requireUser } from "../auth";
import { describeReport, importBackup, parseBackup } from "../import-backup";
import { fail, guard, int, type ActionState } from "../validate";

export async function importBackupAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return (await guard(async () => {
    const user = await requireUser("admin");
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) fail("Choose the backup file first.");
    if (file.size > 4_500_000) fail("That file is too large (4 MB limit).");
    const branchId = int(fd, "branch_id");
    const branch = await q1<{ id: number }>("SELECT id FROM branches WHERE id=$1 AND active", [branchId]);
    if (!branch) fail("Choose the branch that should receive the stock.");

    let parsed;
    try {
      parsed = parseBackup(await file.text());
    } catch (e: any) {
      fail(e.message);
    }
    let message: string;
    try {
      const report = await tx((c) => importBackup(c, parsed.data, parsed.hash, { branchId: branch.id, userId: user.id, syncStock: fd.get("sync_stock") === "on" }));
      message = describeReport(report);
    } catch (e: any) {
      console.error("[import]", e);
      fail(`The import stopped and nothing was saved: ${e?.message ?? "unknown error"}`);
    }
    revalidatePath("/", "layout");
    return { ok: true, message } as const;
  })) as ActionState;
}
