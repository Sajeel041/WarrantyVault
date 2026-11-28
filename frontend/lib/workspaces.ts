export const workspaces = {
  seller: {
    title: "Seller dashboard",
    description: "Register devices, fund their repair reserves, and activate warranties at the first sale.",
  },
  owner: {
    title: "Owner dashboard",
    description: "Review your device passports, file eligible claims, and transfer a passport when you resell a phone.",
  },
  arbiter: {
    title: "Arbiter dashboard",
    description: "Review assigned claims, record decisions, and add repair history to device passports.",
  },
  admin: {
    title: "Admin dashboard",
    description: "Manage seller and arbiter approvals and set the registration fee.",
  },
} as const;

export type WorkspaceRole = keyof typeof workspaces;

export function isWorkspaceRole(role: string): role is WorkspaceRole {
  return Object.hasOwn(workspaces, role);
}
