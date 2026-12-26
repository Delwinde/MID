/** Formatting helpers safe for both server and client components. */

export function moneyFormatter(currency: string) {
  let f: Intl.NumberFormat;
  try {
    f = new Intl.NumberFormat("en", { style: "currency", currency });
  } catch {
    f = new Intl.NumberFormat("en", { style: "currency", currency: "USD" });
  }
  // Symbols longer than one character (GH₵, KSh) read better with a space: GH₵ 120.00
  return (n: number) =>
    f
      .format(Number.isFinite(n) ? n : 0)
      .replace(/\u00a0/g, " ")
      .replace(/^(-?)GHS\s?/, "$1GH₵") // some runtimes print the code instead of the cedi sign
      .replace(/^(-?)([^\d\s-]{2,})\s?(\d)/, "$1$2 $3");
}

function safeTz(tz: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

export function fmtDateTime(d: Date | string, tz: string) {
  return new Intl.DateTimeFormat("en", {
    timeZone: safeTz(tz),
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(d));
}

export function fmtDate(d: Date | string, tz: string) {
  return new Intl.DateTimeFormat("en", {
    timeZone: safeTz(tz),
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(d));
}

export function fmtTime(d: Date | string, tz: string) {
  return new Intl.DateTimeFormat("en", { timeZone: safeTz(tz), hour: "2-digit", minute: "2-digit" }).format(new Date(d));
}

/** YYYY-MM-DD for "today" in a timezone. */
export function todayIn(tz: string, offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: safeTz(tz), year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** WhatsApp link. Phone numbers starting with 0 are treated as Ghana (+233). */
export function waLink(phone: string | null | undefined, text: string) {
  let d = (phone ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "233" + d.slice(1);
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
