"use client";

import { Hexagon, PackagePlus } from "lucide-react";
import { hexlify, randomBytes } from "ethers";
import { useState, type FormEvent, type ReactNode } from "react";
import { evidenceFileAccept } from "@/lib/evidence";
import { parseReserve } from "@/lib/seller-registration";
import { formatMockUsdc } from "@/lib/passport";

type RegistrationFormProps = {
  fee: bigint | null;
  balance: bigint | null;
  arbiters: string[];
  ready: boolean;
  busy: boolean;
  onRegister: (form: FormData) => Promise<boolean>;
  children: ReactNode;
};

export function RegistrationForm({ fee, balance, arbiters, ready, busy, onRegister, children }: RegistrationFormProps) {
  const [commitment, setCommitment] = useState("");
  const [useCommitment, setUseCommitment] = useState(false);
  const [reserveInput, setReserveInput] = useState("20");
  const reserve = parseReserve(reserveInput);
  const total = fee !== null && reserve !== null ? fee + reserve : null;
  const shortfall = total !== null && balance !== null && balance < total;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await onRegister(new FormData(form))) {
      form.reset();
      setCommitment("");
      setUseCommitment(false);
      setReserveInput("20");
    }
  }

  return (
    <section className="seller-panel" aria-labelledby="register-title">
      <div className="seller-panel-header">
        <span className="step-icon"><PackagePlus size={22} aria-hidden="true" /></span>
        <div><h2 id="register-title">Register a device</h2><p>Set the repair reserve and issue a funded passport.</p></div>
      </div>
      <form method="post" onSubmit={(event) => void submit(event)}>
        <fieldset className="seller-fields" disabled={!ready || busy}>
          <div className="seller-field-grid">
            <label>Device model<input name="model" placeholder="e.g. iPhone 13" required /></label>
            <label>Condition grade
              <select name="grade" defaultValue="" required>
                <option value="" disabled>Select a grade</option>
                <option value="1">A</option><option value="2">B</option><option value="3">C</option>
              </select>
            </label>
          </div>
          <div>
            <label htmlFor={useCommitment ? "device-commitment" : "device-imei"}>{useCommitment ? "Device commitment" : "Device IMEI"}</label>
            <div className="seller-commitment">
              {useCommitment ? <input id="device-commitment" name="commitment" placeholder="0x…" value={commitment} required
                onChange={(event) => setCommitment(event.target.value)} aria-describedby="commitment-help" /> :
                <input id="device-imei" name="imei" inputMode="numeric" autoComplete="off" placeholder="15-digit IMEI"
                  maxLength={40} required aria-describedby="commitment-help" />}
              <button className="button seller-secondary" type="button" onClick={() => { setUseCommitment(true); setCommitment(hexlify(randomBytes(32))); }}>
                <Hexagon size={15} aria-hidden="true" /> Generate demo
              </button>
            </div>
            <p id="commitment-help" className="seller-hint">{useCommitment ? "Use a precomputed commitment or generate a random demo value."
              : "The server derives a private commitment from the IMEI. The transaction contains only the commitment."}</p>
            <button className="workspace-link" type="button" onClick={() => setUseCommitment(!useCommitment)}>
              {useCommitment ? "Use an IMEI" : "Use a precomputed commitment"}
            </button>
          </div>
          <label>Inspection document<input name="inspection" type="file" accept={evidenceFileAccept} required /></label>
          <label>Warranty terms<textarea name="terms" rows={3} placeholder="Describe covered faults, exclusions, and claim terms." required /></label>
          <p className="seller-hint">The app stores private copies and writes only their SHA-256 hashes to the blockchain. Files can be up to 5 MiB.</p>
          <div className="seller-field-grid">
            <div>
              <label htmlFor="repair-reserve">Repair reserve (mUSDC)</label>
              <input id="repair-reserve" name="reserve" inputMode="decimal" value={reserveInput}
                onChange={(event) => setReserveInput(event.target.value)} required
                aria-invalid={reserveInput !== "" && reserve === null}
                aria-describedby={reserveInput && reserve === null ? "reserve-error" : undefined} />
              {reserveInput && reserve === null && <p id="reserve-error" className="seller-hint">
                Enter a supported positive amount with up to six decimal places.
              </p>}
            </div>
            <label>Warranty duration (days)<input name="duration" type="number" min="1" step="1" defaultValue="90" required /></label>
          </div>
          <div className="seller-field-grid">
            <ArbiterSelect name="primary" label="Primary arbiter" addresses={arbiters} />
            <ArbiterSelect name="fallback" label="Fallback arbiter" addresses={arbiters} />
          </div>
        </fieldset>
        <dl className="seller-quote">
          <div><dt>Repair reserve</dt><dd>{reserve === null ? "—" : formatMockUsdc(reserve)}</dd></div>
          <div><dt>Registration fee</dt><dd>{fee === null ? "—" : formatMockUsdc(fee)}</dd></div>
          <div><dt>Total funding</dt><dd>{total === null ? "—" : formatMockUsdc(total)}</dd></div>
        </dl>
        {shortfall && <p className="seller-hint">Mint test mUSDC from the wallet menu to cover the registration total.</p>}
        {ready && arbiters.length < 2 && <p className="seller-hint">Registration requires two approved arbiters.</p>}
        <div className="seller-form-actions">
          <button className="button button-solid" type="submit"
            disabled={!ready || busy || total === null || shortfall || arbiters.length < 2}>Register device</button>
          <p className="seller-hint">Sign in for private evidence when prompted, then confirm funding and registration in your wallet.</p>
        </div>
      </form>
      {children}
    </section>
  );
}

function ArbiterSelect({ name, label, addresses }: { name: string; label: string; addresses: string[] }) {
  return (
    <label>{label}
      <select name={name} defaultValue="" required>
        <option value="" disabled>Choose an approved arbiter</option>
        {addresses.map((address) => <option key={address} value={address}>{address}</option>)}
      </select>
    </label>
  );
}
