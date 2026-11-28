import { CircleCheck, LockKeyhole, Repeat2, ScanLine, ShieldCheck, Store } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { PassportLookup } from "@/components/passport-lookup";

const steps = [
  {
    icon: LockKeyhole,
    title: "Fund the warranty",
    description: "A seller sets aside a repair reserve and issues a passport. Approved claims are paid from that reserve.",
  },
  {
    icon: ScanLine,
    title: "Check before you buy",
    description: "Look up the device passport to see the warranty dates, available coverage, and recorded repair activity.",
  },
  {
    icon: Repeat2,
    title: "Carry coverage forward",
    description: "When a phone changes hands, its passport carries the remaining reserve and original expiry to the next owner.",
  },
];

export default function HomePage() {
  return (
    <main id="main-content" className="flex-1">
      <section className="hero" aria-labelledby="hero-title">
        <div className="frame hero-inner">
          <div className="hero-copy">
            <p className="kicker"><span /> Refurbished phone warranties</p>
            <h1 id="hero-title">A warranty<br /><span>you can verify.</span></h1>
            <p className="hero-description">
              One device passport for funded repair coverage, warranty dates, and a history that follows the phone.
            </p>
            <div className="hero-actions">
              <a className="button button-primary" href="#verify">Verify a passport</a>
              <a className="button button-outline" href="#how-it-works">See how it works</a>
            </div>
          </div>
          <figure className="hero-figure">
            <div className="hero-photo">
              <Image src="/images/refurbished-phone.webp" alt="Graphite smartphone resting against textured stone"
                fill preload sizes="(max-width: 760px) 100vw, (max-width: 1200px) 52vw, 650px" />
            </div>
            <figcaption className="passport-card">
              <div className="passport-card-heading">
                <span className="passport-icon"><ShieldCheck size={22} aria-hidden="true" /></span>
                <div><p className="passport-label">Example passport</p><p className="passport-title">iPhone 13</p></div>
              </div>
              <div className="passport-detail"><span>Warranty term</span><strong>90 days</strong></div>
              <div className="passport-detail"><span>Repair reserve</span><strong>20 mUSDC</strong></div>
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="verify-band" id="verify" aria-labelledby="verify-title">
        <div className="frame verify-inner">
          <div className="verify-intro">
            <span className="verify-icon"><ScanLine size={26} aria-hidden="true" /></span>
            <div><h2 id="verify-title">Check a device passport</h2><p>Use the passport ID supplied by the seller.</p></div>
          </div>
          <PassportLookup />
        </div>
      </section>

      <section className="frame process-section" id="how-it-works" aria-labelledby="process-title">
        <div className="section-heading">
          <h2 id="process-title">How WarrantyVault works</h2>
          <p>Follow a funded warranty from the first sale to the next owner.</p>
        </div>
        <div className="process-grid">
          {steps.map(({ icon: Icon, title, description }) => (
            <article className="process-card" key={title}>
              <span className="step-icon"><Icon size={23} strokeWidth={1.8} aria-hidden="true" /></span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="frame audience-section" aria-label="Benefits for buyers and sellers">
        <article className="audience-card audience-buyer" id="buyers">
          <div className="audience-label"><CircleCheck size={17} aria-hidden="true" /> For buyers</div>
          <h2>Buy with the warranty in view.</h2>
          <p>See what’s funded and when coverage ends. If you resell, pass the warranty and repair history to the next owner.</p>
          <a className="button button-outline" href="#verify">Check a passport</a>
        </article>
        <article className="audience-card audience-seller" id="sellers">
          <div className="audience-label"><Store size={17} aria-hidden="true" /> For sellers</div>
          <h2>Show customers what you’ll cover.</h2>
          <p>Give each refurbished phone a passport with a clear repair reserve and a warranty that starts at the sale.</p>
          <Link className="button button-solid" href="/seller">Seller dashboard</Link>
        </article>
      </section>
    </main>
  );
}
