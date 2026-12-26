"use client";

import { useState } from "react";
import { Check, MessageCircle, Printer, Share2 } from "lucide-react";
import { waLink } from "@/lib/format";

export function CardActions({ text, phone, label }: { text: string; phone: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: `Job ${label}`, text });
      else {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* dismissed */
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      <button className="btn btn-primary" onClick={() => window.print()}>
        <Printer size={16} /> Print job card
      </button>
      <a className="btn btn-quiet" href={waLink(phone, text)} target="_blank" rel="noreferrer">
        <MessageCircle size={16} /> WhatsApp customer
      </a>
      <button className="btn btn-quiet" onClick={share}>
        {copied ? <Check size={16} /> : <Share2 size={16} />} {copied ? "Copied" : "Share"}
      </button>
    </div>
  );
}
