// Installs a test version of Stepwise and lets it update itself to the next one,
// with real packages made by the real release script. The test app has a name, an
// id and a key of its own, so an installed Stepwise isn't touched.
//
//   node scripts/try-update.mjs [how often to repeat the update]
//
// Windows: as is. macOS: needs APPLE_SIGNING_IDENTITY and APPLE_KEYCHAIN_PROFILE
// in the environment, and sends both versions to Apple. Linux: tries the .deb and
// the AppImage. It needs a screen, and an account that may install packages
// without a password.
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { wait } from "./webview.mjs";

const [NAME, ID, PROGRAM] = ["StepwiseTrial", "com.dennisrongo.stepwise.trial", "stepwise-trial"];
const [OLD, NEW] = ["1.0.0", "1.0.1"];
const PORT = 9392;
const ADDRESS = `http://127.0.0.1:${PORT}`;
const root = path.join(import.meta.dirname, "..");
const temp = mkdtempSync(path.join(tmpdir(), "stepwise-trial-"));
const copy = path.join(temp, "app");
const again = { recursive: true, force: true, maxRetries: 20, retryDelay: 250 };

const run = (command, args, options) =>
  execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...options });
const powershell = (code) => run("powershell", ["-NoProfile", "-Command", code]).trim();
const edit = (file, ...pairs) => {
  let text = readFileSync(path.join(copy, file), "utf8");
  for (const [from, to] of pairs) {
    if (!text.includes(from)) {
      throw new Error(`${file} has no "${from}" any more, so this test has to change with it.`);
    }
    text = text.replaceAll(from, to);
  }
  writeFileSync(path.join(copy, file), text);
};

let failed = 0;
const check = async (what, look, ms = 5000) => {
  let ok = false;
  let error = "";
  const begun = Date.now();
  for (; ; await wait(100)) {
    try {
      ok = !!look();
    } catch (e) {
      error = ` (${e.message})`;
    }
    if (ok || Date.now() - begun > ms) break;
  }
  if (!ok) failed++;
  console.log(`${ok ? `ok    ${what} (${((Date.now() - begun) / 1000).toFixed(1)} s)` : `FAIL  ${what}${error}`}`);
};

// The person at the test app: sets a goal, takes the update, and reads what's new
// before and after it.
const PERSON = `// @ts-nocheck
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getGoal, setGoal } from "./goal";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let version;
const tell = (what, text = "") =>
  fetch("${ADDRESS}/tell", { method: "POST", mode: "no-cors", body: JSON.stringify({ version, what, text }) }).catch(() => {});
const until = async (what, look) => {
  for (let i = 0; i < 900; i++, await wait(100)) {
    const found = look();
    if (found) return found;
  }
  await tell("stuck", what + " | " + document.body.textContent);
  throw new Error(what);
};
const button = (text) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === text && !b.disabled);
const press = async (text) => (await until(text, () => button(text))).click();
const news = async () => (await until("news", () => document.querySelector("[role=dialog]"))).textContent;
const go = async () => {
  if (getCurrentWindow().label !== "main") return;
  version = await invoke("app_version");
  if (version === "${OLD}") {
    setGoal(12500);
    await press("Update to ${NEW}");
    await tell("offered", await news());
    await press("Update");
    await press("Restart now");
    await until("the restart", () => document.querySelector("[role=dialog] [role=alert]"));
    await tell("refused", await news());
  } else {
    await until("told", () => document.body.textContent.includes("Updated to ${NEW}"));
    await wait(1500);
    await tell("visible", String(await getCurrentWindow().isVisible()));
    await tell("goal", String(getGoal()));
    await press("What's new");
    await tell("updated", await news());
  }
};
void go();
`;

// Installed packages and compiled libraries are borrowed, the rest is a copy.
const links = [];
function makeCopy() {
  const borrowed = ["node_modules", "src-tauri/target"].map((f) => path.join(root, f));
  const skip = [".git", ".env", "dist"].map((f) => path.join(root, f));
  cpSync(root, copy, {
    recursive: true,
    filter: (from) => !borrowed.includes(from) && !skip.includes(from),
  });
  for (const from of borrowed) {
    mkdirSync(from, { recursive: true });
    const link = path.join(copy, path.relative(root, from));
    symlinkSync(from, link, "junction");
    links.push(link);
  }
  // release-win.ps1 wants to be inside a repository.
  run("git", ["init", "-q", "-b", "main", copy]);
  run("git", ["-c", "user.name=trial", "-c", "user.email=trial", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "trial"], { cwd: copy });

  const key = path.join(temp, "trial.key");
  const tauri = path.join(root, "node_modules/@tauri-apps/cli/tauri.js");
  run(process.execPath, [tauri, "signer", "generate", "--ci", "-p", "", "-w", key], { stdio: "ignore" });
  const mac = ["APPLE_SIGNING_IDENTITY", "APPLE_KEYCHAIN_PROFILE"]
    .filter((name) => process.env[name])
    .map((name) => `${name}="${process.env[name]}"\n`);
  writeFileSync(
    path.join(copy, ".env"),
    `GOOGLE_CLIENT_ID=trial.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=trial
TAURI_SIGNING_PRIVATE_KEY=${key.replaceAll("\\", "/")}
TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
${mac.join("")}`,
  );

  const file = path.join(copy, "src-tauri/tauri.conf.json");
  const config = JSON.parse(readFileSync(file, "utf8"));
  Object.assign(config, { productName: NAME, identifier: ID, mainBinaryName: PROGRAM });
  config.app.security.csp += ` ${ADDRESS}`;
  Object.assign(config.plugins.updater, {
    pubkey: readFileSync(`${key}.pub`, "utf8").trim(),
    endpoints: [`${ADDRESS}/latest.json`],
    dangerousInsecureTransportProtocol: true,
  });
  writeFileSync(file, JSON.stringify(config, null, 2));
  // A Mac's web view talks to this computer only when the app says so.
  edit("src-tauri/Info.plist", [
    "<key>LSUIElement",
    "<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict><key>LSUIElement",
  ]);
  const release = {
    win32: ["scripts/release-win.ps1", ['"https://github.com/$Repo/releases/download/$Tag/', `"${ADDRESS}/`]],
    darwin: [
      "scripts/release-mac.sh",
      ["https://github.com/${REPO}/releases/download/v${VERSION}/", `${ADDRESS}/`],
      ["Stepwise.app", `${NAME}.app`],
    ],
    linux: [
      "scripts/release-linux.sh",
      ["https://github.com/${REPO}/releases/download/${TAG}/", `${ADDRESS}/`],
      ["/Stepwise_", `/${NAME}_`],
      ["$RELEASE_DIR/stepwise", `$RELEASE_DIR/${PROGRAM}`],
    ],
  }[process.platform];
  edit(...release);
  edit("src/main.tsx", ['import "./styles/theme.css";', 'import "./styles/theme.css";\nimport "./trial";']);
  writeFileSync(path.join(copy, "src/trial.ts"), PERSON);
}

const manifest = path.join(copy, "updater/latest.json");
function build(version) {
  for (const [file, pattern] of [
    ["src-tauri/tauri.conf.json", /"version": "[^"]+"/],
    ["package.json", /"version": "[^"]+"/],
    ["src-tauri/Cargo.toml", /^version = "[^"]+"/m],
    ["src-tauri/Cargo.lock", /(?<=^name = "stepwise"\r?\n)version = "[^"]+"/m],
  ]) {
    const text = readFileSync(path.join(copy, file), "utf8");
    if (!pattern.test(text)) throw new Error(`no version in ${file}`);
    writeFileSync(
      path.join(copy, file),
      text.replace(pattern, (line) => line.replace(/\d[^"]*/, version)),
    );
  }
  writeFileSync(
    path.join(copy, `releases/${version}.md`),
    `# Stepwise ${version}\n\nWhat ${version} is about.\n\n## New\n- **A point of ${version}** — with its text.\n`,
  );
  // What the Mac's release leaves for the others to add to.
  const mac = { signature: "of the Mac", url: `${ADDRESS}/mac` };
  writeFileSync(manifest, JSON.stringify({ version, platforms: { "darwin-aarch64": mac } }));
  const begun = Date.now();
  const [command, ...args] = {
    win32: ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts/release-win.ps1"],
    darwin: ["bash", "scripts/release-mac.sh"],
    linux: ["bash", "scripts/release-linux.sh"],
  }[process.platform];
  try {
    run(command, args, { cwd: copy, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1e9 });
  } catch (e) {
    throw new Error(`the release script failed:\n${`${e.stdout}${e.stderr}`.slice(-4000)}`);
  }
  console.log(`      built ${version} in ${Math.round((Date.now() - begun) / 1000)} s`);
}

const triple = process.platform === "darwin" ? (process.env.TARGET ?? "universal-apple-darwin") : "";
const bundles = path.join(process.env.CARGO_TARGET_DIR ?? path.join(copy, "src-tauri/target"), triple, "release/bundle");
/** The packages of the test app. */
const packages = () =>
  readdirSync(bundles, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => readdirSync(path.join(bundles, d.name)).map((f) => path.join(bundles, d.name, f)))
    .filter((f) => path.basename(f).startsWith(NAME) || path.basename(f).startsWith(PROGRAM));
// Building the next version empties some of the folders (dmg), so the first
// version's packages are put aside.
const aside = path.join(temp, "old");
const made = (version, end) => {
  const all = version === OLD ? readdirSync(aside).map((f) => path.join(aside, f)) : packages();
  return all.find((f) => path.basename(f).includes(`_${version}_`) && f.endsWith(end));
};

const pgrep = () => {
  try {
    return run("pgrep", ["-f", `/${PROGRAM}( |$)|${NAME}.*AppImage`]).split("\n").filter(Boolean);
  } catch {
    return [];
  }
};
// An AppImage has a second process that keeps its file mounted. The new version
// inherits the old one's, which therefore ends only when Stepwise is closed. So this
// goes by the program that runs, not by the command line.
const apps = () =>
  readdirSync("/proc").filter((id) => {
    try {
      return /^\d+$/.test(id) && path.basename(readlinkSync(`/proc/${id}/exe`)).startsWith(PROGRAM);
    } catch {
      return false;
    }
  });
const stop = () => {
  try {
    run("pkill", ["-x", PROGRAM]);
  } catch {
    // It isn't running.
  }
};
// Without Google an app doesn't look for updates, so it starts with demo data.
const env = { ...process.env, STEPWISE_DEMO: "1" };
const launch = (program, more) =>
  spawn(program, ["--autostart"], { cwd: temp, env: { ...env, ...more }, detached: true, stdio: "ignore" }).unref();

const systems = {
  win32: () => {
    const folder = path.join(process.env.LOCALAPPDATA, NAME);
    const app = path.join(folder, `${PROGRAM}.exe`);
    return [
      {
        kind: "the installer",
        app,
        data: [path.join(process.env.APPDATA, ID), path.join(process.env.LOCALAPPDATA, ID)],
        install: () => run(made(OLD, "-setup.exe"), ["/S"]),
        start: () => launch(app),
        version: () => powershell(`(Get-Item '${app}' -ErrorAction SilentlyContinue).VersionInfo.ProductVersion`),
        processes: () =>
          powershell(`(Get-Process ${PROGRAM} -ErrorAction SilentlyContinue).Id -join ' '`)
            .split(" ")
            .filter(Boolean),
        // An uninstaller that meets a closing app gives up without a word. It
        // leaves the installer's own note and the entry for starting at login. The
        // web view closes last, and holds the app's data until then.
        remove: () =>
          powershell(`$app = Get-Process ${PROGRAM} -ErrorAction SilentlyContinue
            if ($app) { $app | Stop-Process -Force; $app | Wait-Process -Timeout 20 }
            Get-CimInstance Win32_Process -Filter "Name = 'msedgewebview2.exe' and CommandLine like '%${ID}%'" |
              ForEach-Object { Wait-Process -Id $_.ProcessId -Timeout 20 -ErrorAction SilentlyContinue }
            if (Test-Path '${folder}\\uninstall.exe') { Start-Process -Wait '${folder}\\uninstall.exe' -ArgumentList /S }
            Remove-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' ${NAME} -ErrorAction SilentlyContinue
            Remove-Item 'HKCU:\\Software\\dennisrongo\\${NAME}' -Recurse -ErrorAction SilentlyContinue
            exit 0`),
      },
    ];
  },
  darwin: () => {
    const app = path.join(homedir(), "Applications", `${NAME}.app`);
    const disk = path.join(temp, "disk");
    const library = (...at) => path.join(homedir(), "Library", ...at);
    return [
      {
        kind: "the disk image",
        app,
        data: [
          ...["Application Support", "WebKit", "Caches"].map((d) => library(d, ID)),
          library("LaunchAgents", `${NAME}.plist`),
        ],
        install: () => {
          run("hdiutil", ["attach", "-nobrowse", "-mountpoint", disk, made(OLD, ".dmg")]);
          try {
            run("ditto", [path.join(disk, `${NAME}.app`), app]);
          } finally {
            run("hdiutil", ["detach", "-force", disk]);
          }
        },
        start: () => run("open", ["--env", "STEPWISE_DEMO=1", app]),
        version: () =>
          run("defaults", ["read", path.join(app, "Contents/Info"), "CFBundleShortVersionString"]).trim(),
        processes: pgrep,
        // Apple's own word on the app that the update left there.
        genuine: () => {
          run("codesign", ["--verify", "--deep", "--strict", app], { stdio: "ignore" });
          run("spctl", ["-a", app], { stdio: "ignore" });
          run("xcrun", ["stapler", "validate", app], { stdio: "ignore" });
          return true;
        },
        remove: () => {
          stop();
          rmSync(app, again);
        },
      },
    ];
  },
  linux: () => {
    const home = (...at) => path.join(homedir(), ...at);
    const data = [
      home(".local/share", ID),
      home(".cache", ID),
      home(".config/autostart", `${NAME}.desktop`),
    ];
    const image = path.join(temp, `${NAME}.AppImage`);
    return [
      {
        kind: "the .deb",
        app: `/usr/bin/${PROGRAM}`,
        data,
        install: () => run("sudo", ["dpkg", "-i", made(OLD, ".deb")]),
        start: () => launch(`/usr/bin/${PROGRAM}`),
        version: () => run("dpkg-query", ["-W", "-f", "${Version}", "stepwise-trial"]),
        processes: apps,
        genuine: () => run("dpkg", ["--verify", "stepwise-trial"]) === "",
        remove: () => {
          stop();
          run("sudo", ["dpkg", "--purge", "stepwise-trial"]);
        },
      },
      {
        kind: "the AppImage",
        app: image,
        data,
        install: () => {
          copyFileSync(made(OLD, ".AppImage"), image);
          chmodSync(image, 0o755);
        },
        start: () => launch(image),
        version: () =>
          readFileSync(image).equals(readFileSync(made(NEW, ".AppImage"))) ? NEW : OLD,
        processes: apps,
        remove: () => {
          stop();
          rmSync(image, { force: true });
        },
      },
    ];
  },
}[process.platform]();
for (const { app } of systems) {
  if (existsSync(app)) throw new Error(`${app} is left from an earlier run. Remove it first.`);
}

let heard = [];
let fetched = [];
const server = createServer((ask, answer) => {
  if (ask.method === "POST") {
    let text = "";
    ask.on("data", (d) => (text += d));
    return ask.on("end", () => {
      heard.push(JSON.parse(text));
      answer.end();
    });
  }
  fetched.push(ask.url);
  const name = path.basename(decodeURIComponent(ask.url));
  const file = name === "latest.json" ? manifest : packages().find((f) => path.basename(f) === name);
  if (!file) return answer.writeHead(404).end();
  answer.end(readFileSync(file));
});
const said = (version, what) => heard.find((h) => h.version === version && h.what === what)?.text ?? "";

async function trial(it) {
  console.log(`\nUpdating from ${it.kind}`);
  heard = [];
  fetched = [];
  try {
    it.install();
    await check(`${OLD} is installed`, () => it.version() === OLD);
    it.start();
    await check("it runs", () => it.processes().length > 0, 30_000);
    const before = it.processes();
    await check("it offers the new version and says what is new in it", () => said(OLD, "offered").includes(`A point of ${NEW}`), 60_000);
    await check("it fetched the update", () => fetched.some((f) => f !== "/latest.json"), 60_000);
    await check(`${NEW} is in its place`, () => it.version() === NEW, 120_000);
    await check("the new version has started", () => it.processes().some((id) => !before.includes(id)), 120_000);
    await check("it says that it was updated, and what is new", () => said(NEW, "updated").includes(`A point of ${NEW}`), 120_000);
    await check("the old one is gone", () => {
      const now = it.processes();
      return now.length > 0 && now.length <= before.length && now.every((id) => !before.includes(id));
    });
    await check("its panel is open", () => said(NEW, "visible") === "true");
    await check("the goal set before the update is still there", () => said(NEW, "goal") === "12500");
    if (it.genuine) await check("the system accepts what the update put there", it.genuine);
  } finally {
    for (const { version, what, text } of heard) {
      if (what === "stuck" || what === "refused") console.log(`      ${version} ${what}: ${text}`);
    }
    it.remove();
    await check("it can be removed", () => !existsSync(it.app), 20_000);
    for (const folder of it.data) rmSync(folder, again);
  }
}

// A Linux package needs the user's password. This user doesn't give it.
async function refusal(it) {
  console.log(`\nUpdating from ${it.kind}, without permission`);
  heard = [];
  const no = path.join(temp, "no");
  mkdirSync(no);
  for (const name of ["sudo", "pkexec"]) writeFileSync(path.join(no, name), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  try {
    it.install();
    launch(`/usr/bin/${PROGRAM}`, { PATH: `${no}:${env.PATH}` });
    await check("it says that it needs permission", () => said(OLD, "refused").includes("permission"), 120_000);
    await check(`${OLD} still runs`, () => it.version() === OLD && it.processes().length > 0);
  } finally {
    it.remove();
    for (const folder of it.data) rmSync(folder, again);
  }
}

try {
  makeCopy();
  build(OLD);
  mkdirSync(aside);
  for (const f of packages().filter((f) => path.basename(f).includes(`_${OLD}_`) && !f.endsWith(".sig"))) {
    cpSync(f, path.join(aside, path.basename(f)), { recursive: true });
  }
  build(NEW);
  await new Promise((done) => server.listen(PORT, "127.0.0.1", done));
  for (let i = 0; i < (Number(process.argv[2]) || 1); i++) {
    for (const it of systems) await trial(it);
  }
  if (process.platform === "linux") await refusal(systems[0]);
} catch (e) {
  failed++;
  console.log(`FAIL  ${e.stack}`);
} finally {
  server.close();
  server.closeAllConnections();
  if (existsSync(bundles)) for (const file of packages()) rmSync(file, again);
  // Only the links go, never what is behind them. If one stays, this stops
  // before the folder is emptied.
  for (const link of links) unlinkSync(link);
  rmSync(temp, again);
}
console.log(failed ? `\n${failed} failed` : "\nAll good");
process.exitCode = failed ? 1 : 0;
