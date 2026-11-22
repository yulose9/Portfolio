"use client";

import { useSyncExternalStore } from "react";

const noChange = () => () => {};
const startOfToday = () => Math.floor(Date.now() / 86_400_000) * 86_400_000;

/**
 * Today, on the visitor's clock, or null during the server render. The site is
 * static, so a certificate can lapse after the last build; this lets the page
 * drop it anyway, without a hydration mismatch.
 */
export function useToday() {
  return useSyncExternalStore(noChange, startOfToday, () => null);
}
