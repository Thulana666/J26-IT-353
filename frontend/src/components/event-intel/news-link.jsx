"use client";

import { ExternalLinkIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { day, focusRing, isWebAddress } from "./shared";

// A link to one news report, opened at its source.
export function NewsLink({ report, label = `News, ${day(report.publishedAt)}` }) {
  if (!isWebAddress(report.url)) return <span className="shrink-0 text-muted-foreground" title={report.title}>{label.replace(/^News, /, "")}</span>;
  return (
    <a
      href={report.url}
      target="_blank"
      rel="noopener noreferrer"
      title={report.title}
      aria-label={`Open news: ${report.title}`}
      className={cn("shrink-0 rounded-sm whitespace-nowrap underline underline-offset-4 hover:no-underline", focusRing)}
    >
      {label}
      <ExternalLinkIcon aria-hidden="true" className="ml-1 inline size-3.5 align-[-2px] text-muted-foreground" />
    </a>
  );
}
