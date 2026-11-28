import { ArrowDown, ArrowRight, Landmark, Repeat2, ScanLine, ShieldCheck, Store, Wrench } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { PassportLookup } from "@/components/passport-lookup";
import fujiDemo from "@/contracts/43113.json";
import { deploymentError, vaultChain } from "@/lib/blockchain";

const steps = [
  {
    icon: Landmark,
    title: "The seller funds a reserve",
    description: "The seller sets aside repair funds, issues the passport, and starts the warranty when the phone is sold.",
  },
  {
    icon: Wrench,
    title: "A human reviews each claim",
    description: "An assigned arbiter checks coverage and records the eligible repair cost. The contract pays up to the remaining reserve.",
  },
  {
    icon: Repeat2,
    title: "Coverage follows the phone",
    description: "The next owner inherits the remaining reserve, the original expiry, and the device’s service history.",
  },
];

export default function HomePage() {
  const featuredPassportId = vaultChain.id === BigInt(fujiDemo.chainId) && !deploymentError &&
    "featuredPassportId" in fujiDemo && typeof fujiDemo.featuredPassportId === "string" ? fujiDemo.featuredPassportId : null;

  return (
    <main id="main-content" className="flex-1">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-photo">
          <Image src="/images/refurbished-phone.webp" alt="Graphite smartphone resting against textured stone"
            fill preload sizes="(max-width: 760px) 100vw, 82vw" />
        </div>
        <div className="frame hero-inner">
          <div className="hero-copy">
            <h1 id="hero-title">A warranty <span>you can verify.</span></h1>
            <p className="hero-description">
              See a refurbished phone’s funded repair reserve, warranty dates, and service history in one device passport.
            </p>
            <div className="hero-lookup" id="verify">
              <PassportLookup />
              <p><ScanLine size={15} aria-hidden="true" /> Use the passport ID supplied by the seller.</p>
            </div>
            <a className="hero-guide" href="#how-it-works">How it works <ArrowDown size={16} aria-hidden="true" /></a>
          </div>
          {featuredPassportId && (
            <Link href={`/verify?passport=${featuredPassportId}`} className="hero-feature">
              <span className="hero-feature-icon"><ShieldCheck size={22} aria-hidden="true" /></span>
              <span><span className="hero-feature-network">Avalanche Fuji testnet</span><strong>View Passport #{featuredPassportId}</strong></span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          )}
        </div>
      </section>

      <section className="frame process-section" id="how-it-works" aria-labelledby="process-title">
        <div className="section-heading">
          <p className="section-label">How it works</p>
          <h2 id="process-title">From first sale<br className="process-break" /> to next owner.</h2>
        </div>
        <ol className="process-list">
          {steps.map(({ icon: Icon, title, description }) => (
            <li key={title}>
              <span className="step-icon"><Icon size={24} strokeWidth={1.7} aria-hidden="true" /></span>
              <div><h3>{title}</h3><p>{description}</p></div>
            </li>
          ))}
        </ol>
      </section>

      <section className="frame audience-section" aria-label="Benefits for buyers and sellers">
        <article className="audience-card audience-buyer" id="buyers">
          <div className="audience-label"><ShieldCheck size={18} aria-hidden="true" /> For buyers</div>
          <h2>Check coverage before you buy.</h2>
          <Link className="audience-link" href="/verify">Verify a passport <ArrowRight size={18} aria-hidden="true" /></Link>
        </article>
        <article className="audience-card audience-seller" id="sellers">
          <div className="audience-label"><Store size={17} aria-hidden="true" /> For sellers</div>
          <h2>Give every warranty a clear reserve.</h2>
          <Link className="audience-link" href="/seller">Seller dashboard <ArrowRight size={18} aria-hidden="true" /></Link>
        </article>
      </section>
    </main>
  );
}
