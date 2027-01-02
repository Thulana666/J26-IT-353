"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

// Light / dark / system theme. The choice is kept in localStorage and applied
// to <html> by an inline script before paint, so there is no flash.
export function ThemeProvider({ children, ...props }) {
  return <NextThemesProvider {...props}>{children}</NextThemesProvider>;
}
