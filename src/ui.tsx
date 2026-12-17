import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useRef, type ReactNode } from "react";
import type { Severity } from "./api";

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** Accepts unix seconds or an ISO date. */
export function ago(when: number | string): string {
  const seconds = typeof when === "number" ? when : Date.parse(when) / 1000;
  if (!seconds) return "never";
  const diff = seconds - Date.now() / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return "just now";
  if (abs < 3600) return relative.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return relative.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 45) return relative.format(Math.round(diff / 86400), "day");
  return new Date(seconds * 1000).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" });
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

export const SEVERITY: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  moderate: "Moderate",
  low: "Low",
  unknown: "Not rated",
};

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  if (!href) return <>{children}</>;
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        void openUrl(href);
      }}
    >
      {children}
    </a>
  );
}

export function Choice<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={props.label}>
      {props.options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === props.value} onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Search({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} />
  );
}

/** Asks before something that cannot be undone. */
export function Confirm(props: { title: string; body: string; action: string; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onClose={(e) => {
        if (e.currentTarget.returnValue === "yes") props.onConfirm();
        props.onClose();
      }}
    >
      <h1 id="confirm-title">{props.title}</h1>
      <p>{props.body}</p>
      <form method="dialog">
        <button value="" autoFocus>
          Cancel
        </button>
        <button value="yes" className="primary">
          {props.action}
        </button>
      </form>
    </dialog>
  );
}
