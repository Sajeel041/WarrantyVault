import { LoaderCircle } from "lucide-react";
import type { PropsWithChildren } from "react";

export function LoadingStatus({ children, className }: PropsWithChildren<{ className?: string }>) {
  return (
    <div className={className ? `loading-status ${className}` : "loading-status"} role="status">
      <LoaderCircle className="status-spinner" size={18} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
