import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isWorkspaceRole, workspaces } from "@/lib/workspaces";

type WorkspacePageProps = { params: Promise<{ role: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(workspaces).filter((role) => role !== "seller" && role !== "owner").map((role) => ({ role }));
}

export async function generateMetadata({ params }: WorkspacePageProps): Promise<Metadata> {
  const { role } = await params;
  if (!isWorkspaceRole(role)) notFound();
  return { title: workspaces[role].title };
}

export default async function WorkspacePage({ params }: WorkspacePageProps) {
  const { role } = await params;
  if (!isWorkspaceRole(role)) notFound();
  const { title, description } = workspaces[role];

  return (
    <main id="main-content" className="frame subpage flex-1">
      <div className="subpage-panel">
        <h1>{title}</h1>
        <p>{description}</p>
        <div className="status-panel">
          <strong>Dashboard setup</strong>
          <p>Tools for this role will be available after wallet integration.</p>
        </div>
        <Link className="button button-solid" href="/verify">Open passport lookup</Link>
      </div>
    </main>
  );
}
