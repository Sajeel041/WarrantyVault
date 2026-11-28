export const passportIdPattern = "[1-9][0-9]{0,77}";
const maxPassportId = (1n << 256n) - 1n;

export function isPassportId(value: string) {
  return new RegExp(`^${passportIdPattern}$`).test(value) && BigInt(value) <= maxPassportId;
}
