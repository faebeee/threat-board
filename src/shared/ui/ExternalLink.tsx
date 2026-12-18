import type { ReactNode } from "react";
import { openExternal } from "@/shared/api";

export interface ExternalLinkProps {
  href: string;
  children: ReactNode;
  className?: string;
}

/** A link that opens in the default browser. Without an address it renders its content as plain text. */
export function ExternalLink({ href, children, className }: ExternalLinkProps) {
  if (!href) return <>{children}</>;
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        void openExternal(href);
      }}
    >
      {children}
    </a>
  );
}
