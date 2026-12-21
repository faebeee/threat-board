// Builds a release of the app and installs it on this computer: `pnpm install:app`.
// On macOS it replaces the app in /Applications (or ~/Applications when that is not writable), quitting the
// running copy first and starting it again afterwards. Elsewhere it builds the installers and says where they are.
import { execFileSync, spawnSync } from "node:child_process";
import { accessSync, constants, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const { productName } = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
const bundles = join(root, "src-tauri/target/release/bundle");

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) {
    console.error(`\n${command} ${args.join(" ")} failed. Fix the error above and run pnpm install:app again.`);
    process.exit(result.status ?? 1);
  }
}

function isRunning() {
  return spawnSync("pgrep", ["-x", productName]).status === 0;
}

function writable(dir) {
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

// Update packages are signed in the release workflow; a local build has no signing key and needs none.
const local = ["--config", JSON.stringify({ bundle: { createUpdaterArtifacts: false } })];

if (process.platform !== "darwin") {
  run("pnpm", ["tauri", "build", ...local]);
  console.log(`\nBuilt the installers of ${productName} in ${bundles}. Run the one for your system to install it.`);
  process.exit(0);
}

run("pnpm", ["tauri", "build", "--bundles", "app", ...local]);
const built = join(bundles, "macos", `${productName}.app`);
if (!existsSync(built)) {
  console.error(`The build finished, but ${built} is missing.`);
  process.exit(1);
}

const target = writable("/Applications") ? "/Applications" : join(homedir(), "Applications");
mkdirSync(target, { recursive: true });
const installed = join(target, `${productName}.app`);

const wasRunning = isRunning();
if (wasRunning) {
  console.log(`Quitting ${productName}…`);
  spawnSync("osascript", ["-e", `quit app "${productName}"`]);
  for (let i = 0; i < 50 && isRunning(); i++) execFileSync("sleep", ["0.2"]);
  if (isRunning()) {
    console.error(`${productName} did not quit. Quit it from its menu and run pnpm install:app again.`);
    process.exit(1);
  }
}

rmSync(installed, { recursive: true, force: true });
cpSync(built, installed, { recursive: true, verbatimSymlinks: true });
console.log(`\nInstalled ${productName} in ${target}.`);
if (wasRunning) execFileSync("open", [installed]);
