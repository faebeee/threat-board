import { useSnapshot } from "@/shared/api";
import { ExternalLink } from "@/shared/ui";
import { plural } from "@/shared/lib/format";
import { SummarySettings } from "./SummarySettings";
import { useUpdateSettings } from "../hooks/useUpdateSettings";

const CHECK_INTERVALS = [
  { minutes: 15, label: "Every 15 minutes" },
  { minutes: 60, label: "Every hour" },
  { minutes: 360, label: "Every 6 hours" },
  { minutes: 1440, label: "Once a day" },
];

/** X bills every post, so it is read less often. */
const X_INTERVALS = [
  { minutes: 60, label: "Every hour" },
  { minutes: 180, label: "Every 3 hours" },
  { minutes: 720, label: "Every 12 hours" },
  { minutes: 1440, label: "Once a day" },
];

/** How often to check, release-date lookups, the daily summary and notifications. */
export function ChecksSettings() {
  const { settings, machine, hasOpengrep, github } = useSnapshot();
  const set = useUpdateSettings(settings);
  return (
    <>
      <div className="stack tight">
        <h2>Checks</h2>
        <p className="hint">
          Lockfile changes are picked up right away. Everything else is checked on a schedule. A project can turn some checks on or off in its own settings.
        </p>
      </div>
      <div className="two-col">
        <label className="field">
          <span>Projects, advisories and feeds</span>
          <select value={settings.intervalMinutes} onChange={(e) => set({ intervalMinutes: Number(e.target.value) })}>
            {CHECK_INTERVALS.map((i) => (
              <option key={i.minutes} value={i.minutes}>
                {i.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>X searches</span>
          <select value={settings.xIntervalMinutes} onChange={(e) => set({ xIntervalMinutes: Number(e.target.value) })}>
            {X_INTERVALS.map((i) => (
              <option key={i.minutes} value={i.minutes}>
                {i.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="check-row top">
        <input type="checkbox" checked={settings.releaseDates} onChange={(e) => set({ releaseDates: e.target.checked })} />
        <span>
          Warn about packages released in the last 7 days
          <span className="hint block">
            Looks up each installed version once at npm, PyPI or crates.io. Packages from private registries in your .npmrc are left out.
          </span>
        </span>
      </label>
      <label className="check-row top">
        <input type="checkbox" checked={settings.packageHealth} onChange={(e) => set({ packageHealth: e.target.checked })} />
        <span>
          Check the health of direct dependencies
          <span className="hint block">
            Asks deps.dev, at most once a week per package, whether a version is deprecated, when the package was last released and how its repository scores on
            OpenSSF Scorecard. Sends only the names of direct dependencies and vulnerable packages, none from a private registry. Lookalike names are checked on
            this computer either way.
          </span>
        </span>
      </label>
      <label className="check-row top">
        <input type="checkbox" checked={settings.nvd} onChange={(e) => set({ nvd: e.target.checked })} />
        <span>
          Look up software in the National Vulnerability Database
          <span className="hint block">
            Sends the names and versions of the software your projects use, never anything about your code, to the US NVD once a day. It knows closed-source
            products that OSV does not, such as 1Password or Zoom. Off unless you turn it on.
          </span>
        </span>
      </label>
      <label className="check-row top">
        <input type="checkbox" checked={settings.codeScan} onChange={(e) => set({ codeScan: e.target.checked })} />
        <span>
          Check your code for risky patterns
          <span className="hint block">
            Looks for commands and SQL built from strings, HTML from variables, TLS checks turned off and unsafe deserialization, on this computer.
          </span>
        </span>
      </label>
      {settings.codeScan && (
        <p className="hint">
          {hasOpengrep ? (
            <>Opengrep is installed, so it also checks each project once a day with the community rules, which the app downloads from GitHub once a week.</>
          ) : (
            <>
              For checks that follow how values move through the code, install the free scanner{" "}
              <ExternalLink href="https://github.com/opengrep/opengrep#installation">Opengrep</ExternalLink>, then press Check now. It runs on this computer.
            </>
          )}
        </p>
      )}
      <label className="check-row top">
        <input type="checkbox" checked={settings.secretHistory} onChange={(e) => set({ secretHistory: e.target.checked })} />
        <span>
          Look for secrets in the git history
          <span className="hint block">
            Reads what every commit of your local folders added, on this computer, once each. A key that was committed and deleted later is still in every
            clone.
          </span>
        </span>
      </label>
      <label className="check-row top">
        <input type="checkbox" checked={settings.repoSettings} onChange={(e) => set({ repoSettings: e.target.checked })} />
        <span>
          Check the settings of your GitHub repositories
          <span className="hint block">
            Asks GitHub once a day about branch protection, workflow permissions, secret scanning, deploy keys and outside collaborators of the projects hosted
            there. It only reads. Needs admin access to the repository, and a token with read access to Administration.
            {settings.repoSettings && !github.login && " You are not signed in to GitHub yet: sign in under GitHub."}
          </span>
        </span>
      </label>
      <label className="check-row top">
        <input type="checkbox" checked={settings.machine} onChange={(e) => set({ machine: e.target.checked })} />
        <span>
          Check this computer
          <span className="hint block">
            Looks for credentials kept in plain files, globally installed tools, editor extensions and MCP servers in your home folder. Tool names and versions
            are checked at OSV like project packages. Credential values are never read into the app.
            {machine.scanned > 0 &&
              ` Last check: ${plural(machine.tools, "tool")}, ${plural(machine.extensions, "extension")}, ${plural(machine.mcpServers, "MCP server")}, ${plural(machine.credentials, "stored credential")}.`}
          </span>
        </span>
      </label>
      <label className="check-row top">
        <input type="checkbox" checked={settings.extensionLookup} disabled={!settings.machine} onChange={(e) => set({ extensionLookup: e.target.checked })} />
        <span>
          Look up editor extensions in their marketplace
          <span className="hint block">
            Sends the ids of installed extensions to the VS Code Marketplace or Open VSX, once a week, to warn about extensions the marketplace no longer lists
            and about unverified publishers with few installs. Off unless you turn it on.
          </span>
        </span>
      </label>
      <label className="check-row top">
        <input type="checkbox" checked={settings.updates} onChange={(e) => set({ updates: e.target.checked })} />
        <span>
          Check for new versions of the app
          <span className="hint block">
            Asks GitHub once a day whether there is a newer release, and notifies you once per version with a link to what changed. You update from your clone.
            Sends nothing about your code.
          </span>
        </span>
      </label>
      <SummarySettings settings={settings} />
      <div className="stack tight">
        <h2>Alerts</h2>
        <label className="check-row">
          <input type="checkbox" checked={settings.notifications} onChange={(e) => set({ notifications: e.target.checked })} />
          Notify me when something new needs action
        </label>
      </div>
    </>
  );
}
