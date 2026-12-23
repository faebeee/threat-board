import { useId, useState, type FormEvent } from "react";
import { api } from "@/shared/api";
import { errorText } from "@/shared/lib/format";

export interface EndpointFormProps {
  /** The project the address belongs to. */
  folderId: string;
}

/** Adds one of your own web addresses to a project: what a good answer looks like, and that it is yours to check. */
export function EndpointForm({ folderId }: EndpointFormProps) {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  const [text, setText] = useState("");
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const helpId = useId();

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.addEndpoint({ url, folderId, name: "", expectStatus: Number(status) || 0, expectText: text, own });
      setUrl("");
      setStatus("");
      setText("");
      setOwn(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void add();
  };

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        <span>Address</span>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://shop.example.com/health"
          aria-describedby={helpId}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          required
        />
      </label>
      <div className="two-col">
        <label className="field">
          <span>Expected status (optional)</span>
          <input
            inputMode="numeric"
            pattern="[1-5][0-9][0-9]"
            title="A status between 100 and 599"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            placeholder="any 2xx or 3xx"
          />
        </label>
        <label className="field">
          <span>Expected text (optional)</span>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Welcome" />
        </label>
      </div>
      <p id={helpId} className="hint">
        Once a day the app also asks for well-known paths that should not be public, such as /.git and /.env. This can show up in the server’s logs.
      </p>
      <label className="check-row">
        <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} required />
        This address is mine, or I may check it
      </label>
      {error && (
        <p className="error-text" role="alert">
          {error}.
        </p>
      )}
      <span className="inline-form">
        <button className="btn primary tall" disabled={busy}>
          {busy ? "Checking…" : "Watch this address"}
        </button>
      </span>
    </form>
  );
}
