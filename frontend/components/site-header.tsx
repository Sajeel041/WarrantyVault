"use client";

import { ChevronDown, Menu, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useRef, type MouseEvent } from "react";
import { Brand } from "@/components/brand";
import { workspaces } from "@/lib/workspaces";

const overviewLinks = [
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
  const walletDialog = useRef<HTMLDialogElement>(null);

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
          <button className="button button-outline wallet-button" type="button" aria-label="Connect wallet"
            onClick={() => walletDialog.current?.showModal()}>
            <Wallet size={17} aria-hidden="true" />
            <span className="wallet-label">Connect wallet</span>
          </button>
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
      <dialog ref={walletDialog} className="wallet-dialog" aria-labelledby="wallet-title">
        <div className="dialog-header">
          <Wallet size={24} aria-hidden="true" />
          <form method="dialog">
            <button className="icon-button" type="submit" aria-label="Close wallet dialog">
              <X size={20} aria-hidden="true" />
            </button>
          </form>
        </div>
        <h2 id="wallet-title">Connect wallet</h2>
        <p>Wallet connection will be available when the app is linked to the local blockchain.</p>
        <Link className="button button-primary" href="/verify" onClick={() => walletDialog.current?.close()}>
          Open passport lookup
        </Link>
      </dialog>
    </header>
  );
}
