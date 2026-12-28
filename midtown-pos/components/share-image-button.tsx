"use client";

import { useEffect, useRef, useState } from "react";
import { toBlob } from "html-to-image";
import { Loader2, MessageCircle } from "lucide-react";
import { waLink } from "@/lib/format";

/**
 * Sends the receipt (or job card, or invoice) as a picture.
 * On a phone this opens the share sheet with the image, so WhatsApp gets a real receipt, not text.
 * On a computer it saves the picture and opens WhatsApp so it can be attached.
 */
export function ShareImageButton({
  filename,
  title,
  text,
  phone = "",
  selector = ".print-area",
  label = "Send on WhatsApp",
}: {
  filename: string;
  title: string;
  text: string;
  phone?: string;
  selector?: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const cache = useRef<{ key: string; blob: Blob } | null>(null);

  async function render(): Promise<Blob> {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) throw new Error("Nothing to capture");
    try {
      await document.fonts?.ready;
    } catch {
      /* fonts API unavailable */
    }
    const blob = await toBlob(el, {
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      cacheBust: true,
      style: { filter: "none", boxShadow: "none", margin: "0" },
    });
    if (!blob) throw new Error("Couldn't draw the picture");
    cache.current = { key: text, blob };
    return blob;
  }

  // Draw it ahead of time so the share sheet opens the moment the button is pressed.
  useEffect(() => {
    cache.current = null;
    const t = setTimeout(() => void render().catch(() => {}), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  async function go() {
    setBusy(true);
    setNote("");
    try {
      const blob = cache.current?.key === text ? cache.current.blob : await render();
      const file = new File([blob], `${filename}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${filename}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        window.open(waLink(phone, title), "_blank", "noopener");
        setNote("Picture saved. Attach it in the WhatsApp chat.");
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        window.open(waLink(phone, text), "_blank", "noopener");
        setNote("Couldn't make the picture, so it was sent as text.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" className="btn btn-quiet" onClick={go} disabled={busy}>
        {busy ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />} {label}
      </button>
      {note ? <span role="status" className="text-xs text-muted">{note}</span> : null}
    </span>
  );
}
