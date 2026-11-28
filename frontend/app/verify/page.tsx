import type { Metadata } from "next";
import { ScanLine } from "lucide-react";
import { PassportLookup } from "@/components/passport-lookup";
import { PublicPassport } from "@/components/public-passport";
import { isPassportId } from "@/lib/passport-id";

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
    <main id="main-content" className="frame verification-page flex-1">
      <div className="verification-search">
        <div className="verify-intro">
          <span className="verify-icon"><ScanLine size={26} aria-hidden="true" /></span>
          <div><h1>Verify a device passport</h1><p>Enter a passport ID to check its warranty on-chain.</p></div>
        </div>
        <div>
          <PassportLookup value={input.slice(0, 78)} invalid={invalid} />
          {invalid && <p className="form-error" id="passport-error" role="alert">Enter a valid positive passport ID.</p>}
        </div>
      </div>
      {valid && <PublicPassport key={input} id={input} />}
    </main>
  );
}
