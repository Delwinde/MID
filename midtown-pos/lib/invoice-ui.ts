export function invoiceTone(status: string, overdue: boolean): "mint" | "amber" | "rose" | "grey" {
  if (status === "paid") return "mint";
  if (status === "cancelled") return "grey";
  return overdue ? "rose" : "amber";
}
export const invoiceLabel = (status: string, overdue: boolean) => (status === "pending" && overdue ? "Overdue" : status[0].toUpperCase() + status.slice(1));
