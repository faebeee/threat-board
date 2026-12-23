import type { Folder, Importance, ProjectChecks, ProjectInput, Settings } from "@/shared/api";

/** How much a project can matter, in the order the picker offers them. */
export const IMPORTANCE: { id: Importance; label: string }[] = [
  { id: "critical", label: "Critical" },
  { id: "normal", label: "Normal" },
  { id: "low", label: "Low" },
];

/** The checks a project can turn on or off for itself. */
export const PROJECT_CHECKS: { id: keyof ProjectChecks; label: string; hint: string }[] = [
  {
    id: "codeScan",
    label: "Risky patterns in the code",
    hint: "Commands and SQL built from strings, TLS checks turned off and the like. Runs on this computer.",
  },
  { id: "secretHistory", label: "Secrets in the git history", hint: "Reads what every commit of a local folder added. Runs on this computer." },
  {
    id: "repoSettings",
    label: "Settings of the GitHub repository",
    hint: "Asks GitHub about branch protection, workflow permissions and deploy keys. Needs admin access.",
  },
  {
    id: "packageHealth",
    label: "Health of direct dependencies",
    hint: "Asks deps.dev and npm about deprecations, maintainers and OpenSSF Scorecard. Sends package names.",
  },
];

/** What a project says about a check, for its select. */
export type CheckChoice = "general" | "on" | "off";

export const choiceOf = (own: boolean | null): CheckChoice => (own === null ? "general" : own ? "on" : "off");

/** The settings of a project with some of them changed, as the backend takes them. */
export function projectInput(folder: Folder, change: Partial<ProjectInput>): ProjectInput {
  return { name: folder.name, importance: folder.importance, checks: folder.checks, ...change };
}

/** The checks of a project with one of them set. */
export const withCheck = (checks: ProjectChecks, id: keyof ProjectChecks, choice: CheckChoice): ProjectChecks => ({
  ...checks,
  [id]: choice === "general" ? null : choice === "on",
});

/** Why a check finds nothing in a project although it is on, or an empty string. */
export function checkGap(id: keyof ProjectChecks, folder: Folder, settings: Settings, signedIn: boolean): string {
  if (!(folder.checks[id] ?? settings[id])) return "";
  if (id === "secretHistory" && folder.remote) return "The app only keeps the current files of a repository on GitHub, so its history is not searched.";
  if (id === "repoSettings" && !signedIn) return "You are not signed in to GitHub yet: sign in under Settings, GitHub.";
  return "";
}
