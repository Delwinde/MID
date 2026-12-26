/** Document numbers. Receipts, job cards and invoices each count up on their own. */
export const NEXT_RECEIPT = "'MT-' || lpad(nextval('sale_no_seq')::text, 6, '0')";
export const NEXT_JOB = "'RP-' || lpad(nextval('job_no_seq')::text, 4, '0')";
export const NEXT_INVOICE = "'INV-' || lpad(nextval('invoice_no_seq')::text, 6, '0')";

/** Older rows have no stored number, so fall back to one built from the id. */
export const receiptNo = (r: { id: number; receipt_no?: string | null }) => r.receipt_no || `MT-${String(r.id).padStart(6, "0")}`;
export const jobNo = (r: { id: number; job_no?: string | null }) => r.job_no || `RP-${String(r.id).padStart(4, "0")}`;
/** SQL for the same fallback, for list queries. */
export const receiptSql = (alias = "s") => `coalesce(${alias}.receipt_no, 'MT-' || lpad(${alias}.id::text, 6, '0'))`;
