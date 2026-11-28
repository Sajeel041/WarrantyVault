import { EventLog, type Log } from "ethers";

export type ApprovalRole = "seller" | "arbiter";
export type RoleApproval = { address: string; enabled: boolean };

export function currentApprovals(events: readonly Log[], role: ApprovalRole): RoleApproval[] {
  const approvals = new Map<string, boolean>();
  for (const event of events) {
    if (event instanceof EventLog) approvals.set(event.args[role], event.args.approved);
  }
  return [...approvals].map(([address, enabled]) => ({ address, enabled }));
}
