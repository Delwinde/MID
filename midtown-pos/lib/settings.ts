import { cache } from "react";
import { q } from "./db";
import { defaults } from "./env";

export const DEFAULT_SLIP = "Please bring this slip to collect your device. Devices not collected within 3 days are at the owner's risk.";

export type Settings = {
  shopName: string;
  currency: string;
  timezone: string;
  taxRate: number;
  pricesIncludeTax: boolean;
  receiptFooter: string;
  maxCashierDiscount: number;
  warrantyNote: string;
  repairSlipNote: string;
  invoiceTerms: string;
};

export const getSettings = cache(async (): Promise<Settings> => {
  const rows = await q<{ key: string; value: string }>("SELECT key, value FROM settings");
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    shopName: m.shop_name || defaults.shopName,
    currency: (m.currency || defaults.currency).toUpperCase(),
    timezone: m.timezone || defaults.timezone,
    taxRate: Number(m.tax_rate ?? defaults.taxRate) || 0,
    pricesIncludeTax: m.prices_include_tax === "true",
    receiptFooter: m.receipt_footer ?? "",
    maxCashierDiscount: Number(m.max_cashier_discount ?? 10) || 0,
    warrantyNote: m.warranty_note ?? "",
    repairSlipNote: m.repair_slip_note ?? DEFAULT_SLIP,
    invoiceTerms: m.invoice_terms ?? "",
  };
});
