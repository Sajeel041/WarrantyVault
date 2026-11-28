import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/manrope";
import "./globals.css";
import "./passport.css";
import "./workspace.css";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { WalletProvider } from "@/components/wallet-provider";

export const metadata: Metadata = {
  title: { default: "WarrantyVault | A warranty you can verify", template: "%s | WarrantyVault" },
  description: "Digital device passports and funded repair coverage for refurbished phones.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col antialiased">
        <a className="skip-link" href="#main-content">Skip to content</a>
        <WalletProvider>
          <SiteHeader />
          {children}
          <SiteFooter />
        </WalletProvider>
      </body>
    </html>
  );
}
