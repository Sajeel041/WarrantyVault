import { ClipboardList, Wrench } from "lucide-react";
import { ZeroAddress } from "ethers";
import type { ReactNode } from "react";
import {
  ClaimStatus, CoverageStatus, claimLabels, coverageLabels, formatBlockDate, formatGrade, formatMockUsdc,
  type Passport, type PassportHistory,
} from "@/lib/passport";

export function RecordBadge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "positive" | "attention" }) {
  return <span className="record-badge" data-tone={tone}>{children}</span>;
}

export function CoverageBadges({ passport }: { passport: Passport }) {
  return (
    <div className="record-badges">
      <RecordBadge tone={passport.status === CoverageStatus.Active ? "positive" : "neutral"}>
        {coverageLabels[passport.status] ?? "Unknown"}
      </RecordBadge>
      {passport.device.pendingClaimId !== 0n && <RecordBadge tone="attention">Pending claim</RecordBadge>}
    </div>
  );
}

export function PassportFacts({ passport, remainingTime }: { passport: Passport; remainingTime?: string }) {
  const { device, owner, status } = passport;
  return (
    <>
      <dl className="record-facts">
        <div><dt>Remaining reserve</dt><dd>{formatMockUsdc(device.reserveRemaining)}</dd></div>
        <div><dt>Initial reserve</dt><dd>{formatMockUsdc(device.initialReserve)}</dd></div>
        <div><dt>Warranty start</dt><dd>{formatBlockDate(device.activatedAt)}</dd></div>
        <div><dt>Warranty expiry</dt><dd>{formatBlockDate(device.expiresAt)}</dd></div>
        <div><dt>Condition</dt><dd>Grade {formatGrade(device.grade)}</dd></div>
        {remainingTime && <div><dt>Remaining days</dt><dd>{remainingTime}</dd></div>}
      </dl>
      <dl className="record-wallets">
        <div><dt>Registered seller</dt><dd><code>{device.seller}</code></dd></div>
        <div><dt>Current passport holder</dt><dd>{owner === ZeroAddress ? "—" : <code>{owner}</code>}</dd></div>
      </dl>
      {status === CoverageStatus.Funded && <p className="record-hint">Coverage begins when the seller activates the warranty for the first buyer.</p>}
    </>
  );
}

export function PassportHistories({ claims, history }: PassportHistory) {
  return (
    <div className="record-histories">
      <section className="record-panel" aria-label="Claim history">
        <div className="record-section-heading"><ClipboardList size={20} aria-hidden="true" /><h3>Claim history</h3></div>
        {claims.length === 0 ? <p className="record-hint">No warranty claims recorded.</p> : (
          <ol className="record-timeline">
            {[...claims].reverse().map((claim) => {
              const status = Number(claim.status);
              const pending = status === ClaimStatus.Pending;
              return (
                <li key={claim.id.toString()}>
                  <div className="record-section-heading">
                    <strong>Claim #{claim.id.toString()}</strong>
                    <RecordBadge tone={pending ? "attention" : status === ClaimStatus.Approved ? "positive" : "neutral"}>
                      {claimLabels[status] ?? "Unknown"}
                    </RecordBadge>
                  </div>
                  <p className="record-hint">Filed {formatBlockDate(claim.filedAt)}</p>
                  {!pending && <dl className="record-amounts">
                    {status === ClaimStatus.Approved && claim.eligibleRepairCost !== undefined &&
                      <div><dt>Eligible repair cost</dt><dd>{formatMockUsdc(claim.eligibleRepairCost)}</dd></div>}
                    <div><dt>Paid</dt><dd>{formatMockUsdc(claim.approvedAmount)}</dd></div>
                  </dl>}
                  <details className="record-proofs">
                    <summary>Claim details</summary>
                    <dl>
                      <div><dt>Claimant</dt><dd><code>{claim.claimant}</code></dd></div>
                      <div><dt>Evidence hash</dt><dd><code>{claim.evidenceHash}</code></dd></div>
                      {claim.detailsHash && <div><dt>Claim details hash</dt><dd><code>{claim.detailsHash}</code></dd></div>}
                      {!pending && <>
                        <div><dt>Resolved</dt><dd>{formatBlockDate(claim.resolvedAt)}</dd></div>
                        <div><dt>Deciding arbiter</dt><dd><code>{claim.resolvedBy}</code></dd></div>
                        <div><dt>Decision hash</dt><dd><code>{claim.decisionHash}</code></dd></div>
                      </>}
                    </dl>
                  </details>
                </li>
              );
            })}
          </ol>
        )}
      </section>
      <section className="record-panel" aria-label="Repair history">
        <div className="record-section-heading"><Wrench size={20} aria-hidden="true" /><h3>Repair history</h3></div>
        {history.length === 0 ? <p className="record-hint">No repair records added.</p> : (
          <ol className="record-timeline">
            {[...history].reverse().map((record, index) => (
              <li key={history.length - index}>
                <strong>Repair record #{history.length - index}</strong>
                <p className="record-hint">Recorded {formatBlockDate(record.recordedAt)}</p>
                <details className="record-proofs">
                  <summary>Repair details</summary>
                  <dl>
                    <div><dt>Recording arbiter</dt><dd><code>{record.arbiter}</code></dd></div>
                    <div><dt>Service record hash</dt><dd><code>{record.recordHash}</code></dd></div>
                  </dl>
                </details>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
