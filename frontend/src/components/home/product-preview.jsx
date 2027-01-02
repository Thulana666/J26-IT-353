import { ThermometerIcon } from "lucide-react";

// A simplified picture of the pharmacy inventory screen for the home page.
// Sample data, decorative only.
const ROWS = [
  { name: "Paracetamol 500 mg", batch: "PCM-2411", qty: 1240, expiry: "Aug 2027", status: ["In stock", "success"] },
  { name: "Amoxicillin 250 mg", batch: "AMX-2409", qty: 86, expiry: "Feb 2026", status: ["Expiring soon", "warning"] },
  { name: "Salbutamol inhaler", batch: "SAL-2407", qty: 12, expiry: "Mar 2027", status: ["Low stock", "destructive"] },
  { name: "Insulin (soluble)", batch: "INS-2407", qty: 40, expiry: "Jun 2027", status: ["In stock", "success"] },
  { name: "ORS sachets", batch: "ORS-2410", qty: 310, expiry: "Jan 2028", status: ["In stock", "success"] },
];

const TONES = {
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  destructive: "bg-destructive/10 text-destructive",
};

export function ProductPreview() {
  return (
    <div aria-hidden="true" className="relative">
      <div className="overflow-hidden rounded-xl border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-3">
          <div>
            <p className="text-sm font-semibold">Inventory</p>
            <p className="text-xs text-muted-foreground">Kandy Pharmacy</p>
          </div>
          <div className="flex gap-4 text-right">
            <div>
              <p className="text-xs text-muted-foreground">Products</p>
              <p className="text-sm font-semibold tabular-nums">248</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Low stock</p>
              <p className="text-sm font-semibold tabular-nums text-destructive">7</p>
            </div>
          </div>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-5 py-2 font-medium">Medicine</th>
              <th className="hidden px-3 py-2 font-medium sm:table-cell">Expiry</th>
              <th className="px-3 py-2 text-right font-medium">Qty</th>
              <th className="px-5 py-2 text-right font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {ROWS.map((row) => (
              <tr key={row.batch}>
                <td className="px-5 py-2.5">
                  <p className="font-medium">{row.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">{row.batch}</p>
                </td>
                <td className="hidden px-3 py-2.5 text-muted-foreground sm:table-cell">{row.expiry}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{row.qty.toLocaleString("en-LK")}</td>
                <td className="px-5 py-2.5 text-right">
                  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONES[row.status[1]]}`}>
                    {row.status[0]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="absolute -bottom-6 -left-4 hidden w-60 rounded-xl border bg-card p-4 shadow-lg sm:block">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ThermometerIcon className="size-4" />
          </span>
          <div>
            <p className="text-xs text-muted-foreground">Delivery to Kandy</p>
            <p className="text-sm font-semibold">5.1 °C · On time</p>
          </div>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full w-2/3 rounded-full bg-primary" />
        </div>
      </div>
    </div>
  );
}
