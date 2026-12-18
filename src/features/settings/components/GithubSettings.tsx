import { useState, type FormEvent } from "react";
import { api, openExternal, useSnapshot } from "@/shared/api";
import { ExternalLink, StatusDot, useCopy } from "@/shared/ui";
import { signInMethod } from "../model/github";
import { useBusyAction } from "../hooks/useBusyAction";

/** Signs in to GitHub, so private repositories can be monitored: through GitHub's device sign-in, the gh tool or a token. */
export function GithubSettings() {
  const { github, githubDevice } = useSnapshot();
  const copy = useCopy();
  const { busy, error, run } = useBusyAction<"device" | "gh" | "token" | "out">();
  const [token, setToken] = useState("");
  const [typing, setTyping] = useState(false);

  const saveToken = (e: FormEvent) => {
    e.preventDefault();
    void run("token", async () => {
      await api.githubSetToken(token);
      setToken("");
      setTyping(false);
    });
  };
  const failure = error && (
    <p className="error-text" role="alert">
      {error.text}
    </p>
  );

  if (github.login && !github.error) {
    return (
      <div className="stack tight">
        <h3>GitHub</h3>
        <span className="inline-form centered">
          <span className="status-text grow-1">
            <StatusDot /> Signed in as <strong>{github.login}</strong> {signInMethod(github.method)}. The token is in your keychain.
          </span>
          <button className="btn" disabled={busy === "out"} onClick={() => void run("out", api.githubDisconnect)}>
            Disconnect
          </button>
        </span>
        {failure}
      </div>
    );
  }

  if (githubDevice) {
    return (
      <div className="stack tight">
        <h3>GitHub</h3>
        {githubDevice.error ? (
          <p className="error-text" role="alert">
            {githubDevice.error}
          </p>
        ) : (
          <>
            <p>Enter this code on GitHub to let Situation Board read your repositories:</p>
            <span className="inline-form centered">
              <code className="device-code" aria-label="Sign-in code">
                {githubDevice.userCode}
              </code>
              <button className="btn small" onClick={() => void copy(githubDevice.userCode)}>
                Copy code
              </button>
              <button className="btn small primary" onClick={() => void openExternal(githubDevice.uri)}>
                Open GitHub
              </button>
            </span>
            <p className="hint">The code expires after 15 minutes. This updates by itself once you approve.</p>
          </>
        )}
        <div>
          <button className="btn small" onClick={() => void run("device", api.githubCancelDevice)}>
            {githubDevice.error ? "Close" : "Cancel"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="stack tight">
      <h3>GitHub</h3>
      {github.error ? (
        <p className="error-text" role="alert">
          {github.error}. Connect again to keep monitoring private repositories.
        </p>
      ) : (
        <p className="hint">Connect GitHub to monitor private repositories and pick from your list. Public repositories work without it.</p>
      )}
      <span className="inline-form">
        {github.deviceFlow && (
          <button className="btn primary" disabled={busy !== null} onClick={() => void run("device", api.githubDevice)}>
            {busy === "device" ? "Starting…" : "Sign in with GitHub"}
          </button>
        )}
        <button className="btn" disabled={busy !== null} onClick={() => void run("gh", api.githubUseGh)}>
          {busy === "gh" ? "Checking…" : "Use my gh login"}
        </button>
        {!typing && (
          <button className="btn ghost" onClick={() => setTyping(true)}>
            Paste a token instead
          </button>
        )}
      </span>
      {typing && (
        <form className="inline-form" onSubmit={saveToken}>
          <input
            type="password"
            aria-label="GitHub token"
            placeholder="github_pat_…"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            autoComplete="off"
            required
          />
          <button className="btn tall" disabled={busy === "token"}>
            {busy === "token" ? "Checking…" : "Save token"}
          </button>
        </form>
      )}
      {failure}
      {typing && (
        <p className="hint">
          Create a <ExternalLink href="https://github.com/settings/personal-access-tokens/new">fine-grained token</ExternalLink> with read-only access to
          Contents and Metadata of the repositories to monitor.
        </p>
      )}
    </div>
  );
}
