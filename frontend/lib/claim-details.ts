export const faultCategories = {
  power: "Power or charging",
  battery: "Battery",
  display: "Display or touch",
  audio: "Audio or microphone",
  camera: "Camera",
  connectivity: "Connectivity",
  performance: "Performance or stability",
  other: "Other",
} as const;

type FaultCategory = keyof typeof faultCategories;
export type ClaimDetails = { category: FaultCategory; description: string };
export const maxClaimDescriptionLength = 2_000;

export function isFaultCategory(value: unknown): value is FaultCategory {
  return typeof value === "string" && Object.hasOwn(faultCategories, value);
}
