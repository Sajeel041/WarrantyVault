import type { Metadata } from "next";
import { ArbiterDashboard } from "@/components/arbiter-dashboard";

export const metadata: Metadata = { title: "Arbiter dashboard" };

export default function ArbiterPage() {
  return <ArbiterDashboard />;
}
