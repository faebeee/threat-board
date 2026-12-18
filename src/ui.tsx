import { openUrl } from "@tauri-apps/plugin-opener";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { PackageRow, Severity } from "./api";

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

/** Compact age for dense lists: "3m", "2h", "4d". */
export function short(when: number | string): string {
  const seconds = typeof when === "number" ? when : Date.parse(when) / 1000;
  if (!seconds) return "";
  const d = Math.max(0, Date.now() / 1000 - seconds);
  if (d < 60) return "now";
  if (d < 3600) return `${Math.round(d / 60)}m`;
  if (d < 86400) return `${Math.round(d / 3600)}h`;
  return `${Math.round(d / 86400)}d`;
}

export const toSeconds = (when: number | string) => (typeof when === "number" ? when : Date.parse(when) / 1000 || 0);

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

export const SEVERITY: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  moderate: "Medium",
  low: "Low",
  unknown: "Not rated",
};

export const SEV_SHORT: Record<Severity, string> = { critical: "CRIT", high: "HIGH", moderate: "MED", low: "LOW", unknown: "N/R" };

export function monogram(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  const w = words[0] ?? "?";
  return w[0].toUpperCase() + (w[1] ?? "").toLowerCase();
}

export const isMac = navigator.userAgent.includes("Mac");

/** A malicious package has to go, but a compromised action has clean versions to move to. */
export const mustRemove = (row: PackageRow) => row.malware && (row.ecosystem !== "GitHub Actions" || !row.fix);

/** The package-manager command that applies a fix, when one makes sense to copy. */
export function fixCommand(row: PackageRow): string | null {
  if (!row.fix || row.malware || !row.direct) return null;
  const lock = row.installs[0]?.lockfile ?? "";
  const file = lock.split("/").pop() ?? "";
  const dir = lock.includes("/") ? lock.slice(0, lock.lastIndexOf("/")) : "";
  const at = dir ? `cd ${dir} && ` : "";
  const v = row.fix;
  switch (row.ecosystem) {
    case "npm":
      if (file === "pnpm-lock.yaml") return `${at}pnpm add ${row.name}@${v}`;
      if (file === "yarn.lock") return `${at}yarn add ${row.name}@${v}`;
      if (file === "bun.lock") return `${at}bun add ${row.name}@${v}`;
      return `${at}npm install ${row.name}@${v}`;
    case "PyPI":
      if (file === "uv.lock") return `${at}uv add "${row.name}>=${v}"`;
      if (file === "poetry.lock") return `${at}poetry add "${row.name}>=${v}"`;
      return `${at}pip install "${row.name}>=${v}"`;
    case "crates.io":
      return `${at}cargo update -p ${row.name} --precise ${v}`;
    case "Go":
      return `${at}go get ${row.name}@${v.startsWith("v") ? v : `v${v}`}`;
    case "RubyGems":
      return `${at}bundle update ${row.name}`;
    case "Packagist":
      return `${at}composer update ${row.name}`;
    default:
      return null;
  }
}

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  if (!href) return <>{children}</>;
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        void openUrl(href);
      }}
    >
      {children}
    </a>
  );
}

export function Search({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} />
  );
}

/** A native <dialog> opened as modal on mount. Esc and the backdrop close it. */
export function Dialog(props: { className: string; label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={props.className}
      aria-label={props.label}
      onClose={props.onClose}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      {props.children}
    </dialog>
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
      className="confirm"
      aria-labelledby="confirm-title"
      onClose={(e) => {
        if (e.currentTarget.returnValue === "yes") props.onConfirm();
        props.onClose();
      }}
    >
      <div className="modal-box">
        <h1 id="confirm-title">{props.title}</h1>
        <p className="muted">{props.body}</p>
        <form method="dialog">
          <button value="" className="btn big" autoFocus>
            Cancel
          </button>
          <button value="yes" className="btn big primary">
            {props.action}
          </button>
        </form>
      </div>
    </dialog>
  );
}

const ToastContext = createContext<(text: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastHost({ children }: { children: ReactNode }) {
  const [text, setText] = useState("");
  const timer = useRef<number>(undefined);
  const show = useCallback((t: string) => {
    setText(t);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setText(""), 1500);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {text && (
        <div className="toast" role="status">
          {text}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useCopy() {
  const toast = useToast();
  return (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast("Copied"),
      () => toast("Could not copy"),
    );
}

type IconName = "logo" | "refresh" | "gear" | "close" | "external" | "chevron" | "check" | "alert" | "x" | "folder" | "plus";
const PATHS: Record<IconName, ReactNode> = {
  logo: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v4M21 12h-4" />
    </>
  ),
  refresh: (
    <>
      <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
      <path d="M21 3v5h-5" />
    </>
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  close: <path d="M18 6 6 18M6 6l12 12" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  external: <path d="M14 3h7v7M21 3l-9 9M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  check: <path d="m5 12 5 5L20 7" />,
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5M12 17h.01" />
    </>
  ),
  folder: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M12 10v6M9 13h6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
};

export function Icon({ name, size = 16, color = "currentColor", width = 2 }: { name: IconName; size?: number; color?: string; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
