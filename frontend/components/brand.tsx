import { ShieldCheck } from "lucide-react";
import Link from "next/link";

export function Brand() {
  return (
    <Link className="brand" href="/">
      <span className="brand-mark"><ShieldCheck size={21} strokeWidth={2.2} aria-hidden="true" /></span>
      <span>WarrantyVault</span>
    </Link>
  );
}
