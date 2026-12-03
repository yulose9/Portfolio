import type { ReactNode } from "react";
import { Inter } from "next/font/google";

const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });
export default function DemoLayout({ children }: { children: ReactNode }) {
  return <html lang="en" className={inter.variable}><body>{children}</body></html>;
}
