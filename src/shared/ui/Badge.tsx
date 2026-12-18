import type { ReactNode } from "react";
import type { Band } from "@/shared/lib/urgency";

/** An urgency badge such as ACT NOW; without a band it is outlined. */
export function Badge({ band, children }: { band?: Band; children: ReactNode }) {
  return (
    <span className="badge" data-band={band}>
      {children}
    </span>
  );
}

/** Marks something that appeared since the user last marked the board as seen. */
export function NewBadge() {
  return <span className="badge is-new">New</span>;
}
