import type { Metadata } from "next";
import { SellerDashboard } from "@/components/seller/dashboard";
import "./seller.css";

export const metadata: Metadata = { title: "Seller dashboard" };

export default function SellerPage() {
  return <SellerDashboard />;
}
