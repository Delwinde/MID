import type { PoolClient } from "pg";
import { q } from "./db";
import type { User } from "./auth";

/** Records who did something sensitive, like deleting a sale. Never throws. */
export async function audit(user: Pick<User, "id" | "name">, action: string, detail: string, c?: PoolClient) {
  try {
    const sql = "INSERT INTO audit_log(user_id, user_name, action, detail) VALUES ($1,$2,$3,$4)";
    const params = [user.id, user.name, action, detail.slice(0, 500)];
    if (c) await c.query(sql, params);
    else await q(sql, params);
  } catch (e) {
    console.error("[audit]", e);
  }
}
