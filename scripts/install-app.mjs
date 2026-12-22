// Builds a release of the app and installs it on this computer: `pnpm install:app`.
// On macOS it replaces the app in /Applications (or ~/Applications when that is not writable), quitting the
// running copy first and starting it again afterwards. A copy installed under a former name of the app is quit and
// removed too, so only one is left. Elsewhere it builds the installers and says where they are.
import { execFileSync, spawnSync } from "node:child_process";
import { accessSync, constants, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const { productName } = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
const bundles = join(root, "src-tauri/target/release/bundle");
/** Names the app was installed under before. They share its data, so the old copy goes when the new one comes. */
const FORMER_NAMES = ["Situation Board"];

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) {
    console.error(`\n${command} ${args.join(" ")} failed. Fix the error above and run pnpm install:app again.`);
    process.exit(result.status ?? 1);
  }
}

function isRunning(name) {
  return spawnSync("pgrep", ["-x", name]).status === 0;
}

/** Quits the app running under `name`; exits when it does not quit. */
function quit(name) {
  console.log(`Quitting ${name}…`);
  spawnSync("osascript", ["-e", `quit app "${name}"`]);
  for (let i = 0; i < 50 && isRunning(name); i++) execFileSync("sleep", ["0.2"]);
  if (isRunning(name)) {
    console.error(`${name} did not quit. Quit it from its menu and run pnpm install:app again.`);
    process.exit(1);
  }
}

function writable(dir) {
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

if (process.platform !== "darwin") {
  run("pnpm", ["tauri", "build"]);
  console.log(`\nBuilt the installers of ${productName} in ${bundles}. Run the one for your system to install it.`);
  process.exit(0);
}

run("pnpm", ["tauri", "build", "--bundles", "app"]);
const built = join(bundles, "macos", `${productName}.app`);
if (!existsSync(built)) {
  console.error(`The build finished, but ${built} is missing.`);
  process.exit(1);
}

const target = writable("/Applications") ? "/Applications" : join(homedir(), "Applications");
mkdirSync(target, { recursive: true });
const installed = join(target, `${productName}.app`);

const running = [productName, ...FORMER_NAMES].filter(isRunning);
running.forEach(quit);

rmSync(installed, { recursive: true, force: true });
for (const name of FORMER_NAMES) {
  for (const dir of ["/Applications", join(homedir(), "Applications")]) {
    const old = join(dir, `${name}.app`);
    if (!existsSync(old)) continue;
    try {
      rmSync(old, { recursive: true, force: true });
      console.log(`Removed ${old}: the app is called ${productName} now.`);
    } catch {
      console.warn(`Could not remove ${old}. Move it to the Bin yourself: the app is called ${productName} now.`);
    }
  }
}
cpSync(built, installed, { recursive: true, verbatimSymlinks: true });
console.log(`\nInstalled ${productName} in ${target}.`);
if (running.length > 0) execFileSync("open", [installed]);
