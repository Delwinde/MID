"use client";

import { Printer } from "lucide-react";
import { ShareImageButton } from "@/components/share-image-button";

export function CardActions({ text, phone, label }: { text: string; phone: string; label: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button className="btn btn-primary" onClick={() => window.print()}>
        <Printer size={16} /> Print job card
      </button>
      <ShareImageButton filename={`job-${label}`} title={`Repair job card ${label}`} text={text} phone={phone} label="WhatsApp customer" />
    </div>
  );
}
