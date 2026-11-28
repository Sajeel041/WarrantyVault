import type { Metadata } from "next";
import { ScanLine } from "lucide-react";
import { isPassportId, PassportLookup } from "@/components/passport-lookup";

export const metadata: Metadata = { title: "Verify a passport" };

type VerificationPageProps = {
  searchParams: Promise<{ passport?: string | string[] }>;
};

export default async function VerificationPage({ searchParams }: VerificationPageProps) {
  const { passport } = await searchParams;
  const input = typeof passport === "string" ? passport.trim() : "";
  const valid = isPassportId(input);
  const invalid = passport !== undefined && !valid;

  return (
    <main id="main-content" className="frame subpage flex-1">
      <div className="subpage-panel">
        <span className="verify-icon"><ScanLine size={26} aria-hidden="true" /></span>
        <h1>Verify a device passport</h1>
        <p>Enter the passport ID supplied by the seller.</p>
        <PassportLookup value={input.slice(0, 78)} invalid={invalid} />
        {invalid && <p className="form-error" id="passport-error" role="alert">Enter a valid positive passport ID.</p>}
        <div className="status-panel">
          <strong>{valid ? `Passport #${input}` : "Live passport lookup"}</strong>
          <p>On-chain lookup will be available once public verification is connected.</p>
        </div>
      </div>
    </main>
  );
}
