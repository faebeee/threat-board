import { useState, type FormEvent } from "react";
import { api, useSnapshot, type RepoInfo } from "@/shared/api";
import { ago, plural } from "@/shared/lib/format";
import { useBusyAction } from "@/shared/ui";
import { filterRepos, looksLikeRepo, MAX_LISTED } from "../model/repos";

export interface RepoPickerProps {
  /** Called with the id of the project that was added. */
  onAdded: (id: string) => void;
}

/** Adds a GitHub repository to monitor: typed as owner/name or a link, or chosen from the signed-in account's list. */
export function RepoPicker({ onAdded }: RepoPickerProps) {
  const { folders, github } = useSnapshot();
  const { busy, error, run } = useBusyAction<"add" | "list">();
  const [input, setInput] = useState("");
  const [branch, setBranch] = useState("");
  const [repos, setRepos] = useState<RepoInfo[] | null>(null);
  const signedIn = Boolean(github.login && !github.error);

  const add = (repo: string) =>
    run("add", async () => {
      const id = await api.addRepo(repo, branch.trim() || null);
      setInput("");
      setBranch("");
      onAdded(id);
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void add(input);
  };
  const shown = repos ? filterRepos(repos, input, folders) : [];

  return (
    <div className="stack tight">
      <form className="inline-form" onSubmit={submit}>
        <input aria-label="GitHub repository" placeholder="owner/name or a GitHub link" value={input} onChange={(e) => setInput(e.target.value)} />
        <input className="branch-input" aria-label="Branch" placeholder="Default branch" value={branch} onChange={(e) => setBranch(e.target.value)} />
        <button className="btn tall" disabled={busy !== null || !looksLikeRepo(input)}>
          {busy === "add" ? "Adding…" : "Monitor"}
        </button>
      </form>
      {error && (
        <p className="error-text" role="alert">
          {error.text}
        </p>
      )}
      {signedIn && !repos && (
        <div>
          <button
            className="btn small"
            disabled={busy !== null}
            onClick={() =>
              void run("list", async () => {
                setRepos(await api.githubRepos());
              })
            }
          >
            {busy === "list" ? "Loading…" : "Choose from your repositories"}
          </button>
        </div>
      )}
      {repos && (
        <>
          <ul className="list-box repo-list" aria-label="Your repositories">
            {shown.slice(0, MAX_LISTED).map((r) => (
              <li key={r.repo}>
                <span className="grow">
                  <strong className="clip">{r.repo}</strong>
                  <span className="hint clip">
                    {[r.private ? "Private" : "Public", r.defaultBranch, r.pushed && `pushed ${ago(r.pushed)}`, r.description].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <button className="btn small" disabled={busy !== null} onClick={() => void add(r.repo)} aria-label={`Monitor ${r.repo}`}>
                  Monitor
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="hint">{input.trim() ? "No repository matches." : "Every repository is monitored already."}</li>}
          </ul>
          {shown.length > MAX_LISTED && (
            <p className="hint">
              Showing {MAX_LISTED} of {plural(shown.length, "repository", "repositories")}. Type to narrow the list.
            </p>
          )}
        </>
      )}
    </div>
  );
}
