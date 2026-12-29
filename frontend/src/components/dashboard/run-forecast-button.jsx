"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { runForecast } from "@/app/dashboard/medicine-impact/forecasts/actions";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Generates a new forecast run. Admins only; earlier runs are kept.
export function RunForecastButton({ canRun }) {
  const router = useRouter();
  const [message, setMessage] = useState(null);
  const [pending, startTransition] = useTransition();

  const start = () =>
    startTransition(async () => {
      setMessage(null);
      const result = await runForecast();
      if (!result.ok) {
        setMessage({ problem: true, text: result.error });
        return;
      }
      const { run } = result;
      setMessage({
        problem: false,
        text: run.unchanged
          ? `No new forecast: sales, events and model are the same as in the latest run (sales up to ${run.historyEnd}).`
          : `Forecast generated: ${run.series} medicine series from sales up to ${run.historyEnd}.`,
      });
      router.refresh();
    });

  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <Button type="button" onClick={start} disabled={!canRun || pending}>
        <RefreshCwIcon size={16} aria-hidden="true" className={cn(pending && "animate-spin")} />
        {pending ? "Generating…" : "Generate forecast"}
      </Button>
      <div className="max-w-sm text-xs sm:text-right" role="status" aria-live="polite">
        {!canRun && <p className="text-muted-foreground">Admin access required.</p>}
        {message && <p className={message.problem ? "text-destructive" : "text-muted-foreground"}>{message.text}</p>}
      </div>
    </div>
  );
}
