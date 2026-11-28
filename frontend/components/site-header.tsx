"use client";

import { ChevronDown, Menu } from "lucide-react";
import Link from "next/link";
import type { MouseEvent } from "react";
import { Brand } from "@/components/brand";
import { WalletMenu } from "@/components/wallet-menu";
import { workspaces } from "@/lib/workspaces";

const overviewLinks = [
  { href: "/verify", label: "Verify a passport" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#buyers", label: "For buyers" },
  { href: "/#sellers", label: "For sellers" },
];

function closeMenu(event: MouseEvent<HTMLAnchorElement>) {
  event.currentTarget.closest("details")?.removeAttribute("open");
}

function OverviewLinks() {
  return overviewLinks.map(({ href, label }) => (
    <Link key={href} href={href} onClick={closeMenu}>{label}</Link>
  ));
}

function WorkspaceLinks() {
  return Object.entries(workspaces).map(([role, workspace]) => (
    <Link key={role} href={`/${role}`} onClick={closeMenu}>{workspace.title}</Link>
  ));
}

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="frame header-inner">
        <Brand />
        <nav className="desktop-nav" aria-label="Main navigation">
          <OverviewLinks />
          <details className="nav-menu">
            <summary>Dashboards <ChevronDown size={15} aria-hidden="true" /></summary>
            <div className="menu-panel"><WorkspaceLinks /></div>
          </details>
        </nav>
        <div className="header-actions">
          <WalletMenu />
          <details className="nav-menu mobile-menu">
            <summary aria-label="Menu"><Menu size={21} aria-hidden="true" /></summary>
            <nav className="menu-panel" aria-label="Mobile navigation">
              <OverviewLinks />
              <hr />
              <WorkspaceLinks />
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
