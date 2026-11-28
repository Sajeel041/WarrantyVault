import { Search } from "lucide-react";

const passportIdPattern = "[1-9][0-9]{0,77}";
const maxPassportId = (1n << 256n) - 1n;

export function isPassportId(value: string): boolean {
  return new RegExp(`^${passportIdPattern}$`).test(value) && BigInt(value) <= maxPassportId;
}

export function PassportLookup({ value, invalid = false }: { value?: string; invalid?: boolean }) {
  return (
    <form className="lookup-form" action="/verify" method="get">
      <label className="sr-only" htmlFor="passport-id">Passport ID</label>
      <div className="lookup-field">
        <Search size={19} aria-hidden="true" />
        <input id="passport-id" name="passport" type="text" inputMode="numeric" autoComplete="off"
          placeholder="Enter passport ID" defaultValue={value} maxLength={78} pattern={passportIdPattern}
          aria-invalid={invalid || undefined} aria-describedby={invalid ? "passport-error" : undefined}
          title="Enter a positive whole-number passport ID" required />
      </div>
      <button className="button button-primary" type="submit">Check passport</button>
    </form>
  );
}
