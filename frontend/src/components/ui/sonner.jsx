"use client";

import { useTheme } from "next-themes";
import { Toaster as Sonner } from "sonner";

// Toast container, styled with the theme tokens. Rendered once in the root
// layout; call toast() from "sonner" anywhere in client code.
function Toaster(props) {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme}
      position="bottom-right"
      closeButton
      className="toaster group"
      style={{
        "--normal-bg": "var(--popover)",
        "--normal-text": "var(--popover-foreground)",
        "--normal-border": "var(--border)",
        "--border-radius": "var(--radius)",
        "--success-bg": "var(--popover)",
        "--success-text": "var(--success)",
        "--success-border": "var(--border)",
        "--error-bg": "var(--popover)",
        "--error-text": "var(--destructive)",
        "--error-border": "var(--border)",
      }}
      toastOptions={{ classNames: { toast: "font-sans text-sm", description: "text-muted-foreground" } }}
      {...props}
    />
  );
}

export { Toaster };
