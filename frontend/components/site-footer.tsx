import Link from "next/link";
import { Brand } from "@/components/brand";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="frame footer-inner">
        <div className="footer-brand">
          <Brand />
          <p>Don&apos;t trust promises. Verify protection.</p>
        </div>
        <nav aria-label="Footer navigation">
          <Link href="/verify">Verify a passport</Link>
          <Link href="/seller">Seller dashboard</Link>
          <Link href="/owner">Owner dashboard</Link>
        </nav>
      </div>
    </footer>
  );
}
