// Finding, reading and fetching a new version in the real app, with a server, a
// key and a name of its own, so an installed Stepwise isn't touched. Windows only.
//
//   node scripts/check-update.mjs
//
// It never presses "Restart now", because the update it fetches isn't a real one:
// scripts/try-update.mjs does that.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { connect, wait } from "./webview.mjs";

const [NAME, ID, PROGRAM] = ["StepwiseCheck", "com.dennisrongo.stepwise.check", "stepwise-check"];
const PORT = 9391;
const root = path.join(import.meta.dirname, "..");
const program = path.join(root, `src-tauri/target/debug/${PROGRAM}.exe`);
const data = path.join(process.env.APPDATA, ID);
const settingsFile = path.join(data, "settings.json");
const temp = mkdtempSync(path.join(tmpdir(), "stepwise-check-"));
const HERE = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;

if (existsSync(data)) throw new Error(`${data} is left from an earlier run. Remove it first.`);
const tauri = (...args) =>
  execFileSync(process.execPath, [path.join(root, "node_modules/@tauri-apps/cli/tauri.js"), ...args], {
    cwd: root,
    stdio: ["ignore", "ignore", "pipe"],
  });

console.log("Building...");
const config = path.join(temp, "config.json");
writeFileSync(config, JSON.stringify({ productName: NAME, identifier: ID, mainBinaryName: PROGRAM }));
tauri("build", "--debug", "--no-bundle", "-c", config);
const key = path.join(temp, "test.key");
tauri("signer", "generate", "--ci", "-p", "", "-w", key);

const bytes = randomBytes(4_000_000);
const file = path.join(temp, "update.bin");
writeFileSync(file, bytes);
tauri("signer", "sign", "-f", key, "-p", "", "--app-version", "90.1.0", file);
const signature = readFileSync(`${file}.sig`, "utf8");
const spoiled = Buffer.from(bytes);
spoiled[2_000_000] ^= 1;

const NOTES = `# Stepwise 90

Longer walks.

## New
- **Routes** — see where you went.
- **Text** <img src=x onerror="window.hacked = 1"> — and more.
`;
let mode = "none";
let looks = 0;
const server = createServer(async (request, answer) => {
  const isList = request.url === "/latest.json";
  if (isList) looks++;
  if (mode === "down") return request.socket.destroy();
  if (mode === "silent") return;
  if (isList) {
    // "replay" offers the old file, with its real signature, as something newer.
    const version = { none: "0.0.1", replay: "90.2.0" }[mode] ?? "90.1.0";
    const url = `http://${request.headers.host}/update.bin`;
    const platforms = mode === "elsewhere" ? {} : { "windows-x86_64": { url, signature } };
    return answer.end(
      JSON.stringify({ version, notes: NOTES, pub_date: "2027-01-15T09:00:00Z", platforms }),
    );
  }
  const what = mode === "spoiled" ? spoiled : bytes;
  answer.setHeader("content-length", what.length);
  for (let at = 0; at < what.length && !answer.destroyed; at += 100_000) {
    answer.write(what.subarray(at, at + 100_000));
    if (mode === "slow") await wait(60);
    if (mode === "cut") await wait(15);
    if (mode === "cut" && at > 1_000_000) return answer.destroy();
  }
  answer.end();
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));

let child;
let page;
const start = async (env = { STEPWISE_DEMO: "1" }) => {
  child = spawn(program, {
    cwd: temp,
    stdio: "ignore",
    env: {
      ...process.env,
      STEPWISE_UPDATES: `http://127.0.0.1:${server.address().port}/latest.json`,
      STEPWISE_UPDATES_KEY: readFileSync(`${key}.pub`, "utf8").trim(),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
      ...env,
    },
  });
  page = await connect(PORT);
  await page.until("!!document.querySelector('.sw-panel')");
};
let problems = [];
const quit = async () => {
  if (!child) return;
  problems.push(...(page?.problems ?? []));
  if (child.exitCode === null) {
    const gone = new Promise((done) => child.once("exit", done));
    execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    await gone;
  }
  child = undefined;
  await wait(800);
};

let failed = 0;
const check = async (what, look, ms = 8000) => {
  let ok = false;
  let error = "";
  for (const end = Date.now() + ms; ; await wait(50)) {
    ok = await Promise.resolve(look()).catch((e) => ((error = ` (${e.message})`), false));
    if (ok || Date.now() > end) break;
  }
  if (!ok) failed++;
  console.log(`${ok ? "ok   " : "FAIL "} ${what}${ok ? "" : error}`);
};
const text = (what) => page.run(`document.querySelector(${JSON.stringify(what)})?.textContent ?? ""`);
const sheet = () => text("[role=dialog]");
const bar = () => text("[data-testid=update-bar]");
const openBar = () => page.run("document.querySelector('button[data-testid=update-bar]').click()");
const settings = () => JSON.parse(readFileSync(settingsFile, "utf8"));
// What the tray icon does to the page, without a window in anyone's way.
const openPanel = async () => {
  await page.run("window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: 'panel-opened' })");
  await wait(500);
};
const look = () => page.click("Check for updates");
const answer = () => text("[role=status]");

try {
  await start({ STEPWISE_DEMO: "" });
  await wait(12_500);
  await check("before Google is connected it doesn't look", () => looks === 0, 0);
  await check("a first install is no update", async () => settings().lastVersion === HERE && !(await bar()), 0);
  await quit();

  mode = "down";
  await start();
  await page.click("Settings");
  await look();
  await check("without internet it says so", async () => (await answer()).includes("Are you online?"));
  mode = "none";
  await look();
  await check("the newest version is the newest", async () => (await answer()) === "You have the newest version");
  mode = "elsewhere";
  await look();
  await wait(300);
  await check("a version that is out only for other systems is no news", async () => (await answer()) === "You have the newest version" && !(await bar()));
  await page.click("What's new");
  await check("what this version brought can be read", async () => (await sheet()).includes(`What's new in ${HERE}`));
  await page.click("Done");

  mode = "slow";
  await look();
  await check("a new version shows what is new, and which one is here", async () => {
    const shown = await sheet();
    return ["Stepwise 90.1.0 is available", `You have ${HERE}.`, "see where you went"].every((t) => shown.toLowerCase().includes(t.toLowerCase()));
  });
  await check("the notes can't run anything", () => page.run("!window.hacked && !document.querySelector('[role=dialog] img')"), 0);
  await check("no button has the focus, and what's behind is out of reach", () => page.run("document.activeElement.tagName === 'H2' && document.querySelector('.sw-view').inert"));
  await page.click("Later");
  await check("it can wait, and a line stays", async () => !(await sheet()) && (await bar()) === "Update to 90.1.0");

  await openBar();
  mode = "cut";
  await page.click("Update");
  await check("a download that breaks off can be tried again", async () => (await sheet()).includes("Check your internet connection") && (await sheet()).includes("Try again"));
  await page.click("Later");
  await check("the line says that it stopped", async () => (await bar()) === "Update stopped");
  await openBar();
  mode = "spoiled";
  await page.click("Try again");
  await check("a file with one wrong byte is refused", async () => (await sheet()).includes("isn't the real update") && !(await sheet()).includes("Restart"));
  await quit();

  mode = "replay";
  await start();
  await check("it finds a new version by itself, and nothing opens while the panel is away", async () => (await bar()) === "Update to 90.2.0" && !(await sheet()), 15_000);
  await openPanel();
  await check("it shows itself when the panel opens", async () => (await sheet()).includes("Stepwise 90.2.0 is available"));
  await page.click("Update");
  await check("an old file under a new number is refused", async () => (await sheet()).includes("isn't the real update"));
  await page.click("Later");
  await openPanel();
  await check("it doesn't show itself twice", async () => !(await sheet()), 0);
  await check("that is remembered", () => settings().offeredUpdate === "90.2.0", 0);
  await quit();

  await start();
  await check("after a restart the line is back", async () => (await bar()) === "Update to 90.2.0", 15_000);
  await openPanel();
  await check("and the sheet stays away", async () => !(await sheet()), 0);
  mode = "slow";
  await page.click("Settings");
  // The row offers the version it knows, so ask the way the 6-hourly look does.
  await page.run("window.__TAURI_INTERNALS__.invoke('update_check')");
  await openBar();
  await page.click("Update");
  await check("the download shows how far it is", () => page.run("+document.querySelector('[role=progressbar]').getAttribute('aria-valuenow') > 5"));
  await page.click("Hide");
  await check("the panel can be used meanwhile", async () => !(await sheet()) && /^Updating, \d+%$/.test(await bar()));
  await check("then it is ready", async () => (await bar()) === "Restart to get 90.1.0", 15_000);
  await openBar();
  await check("and asks before it restarts", async () => (await sheet()).includes("Restart now"));
  await quit();

  mode = "none";
  writeFileSync(settingsFile, JSON.stringify({ ...settings(), lastVersion: "0.0.9" }));
  await start();
  await check("the first start of a new version says so", async () => (await bar()).includes(`Updated to ${HERE}`));
  await check("and its panel is open", () => page.run("window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'main' })"));
  await page.click("What's new");
  await check("and shows what is new", async () => (await sheet()).includes(`What's new in ${HERE}`));
  await quit();
  await start();
  await wait(1500);
  await check("only once", async () => !(await bar()), 0);

  mode = "silent";
  await page.click("Settings");
  await look();
  await check("a server that never answers ends in an answer", async () => (await answer()).includes("Couldn't check"), 45_000);
  await quit();
  await check(`no errors in the page ${problems.join("\n")}`, () => problems.length === 0, 0);
} catch (e) {
  failed++;
  console.log(`FAIL  ${e.stack}`);
} finally {
  await quit();
  server.close();
  server.closeAllConnections();
  try {
    // A real build puts itself among the programs that start at login.
    execFileSync("reg", ["delete", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", NAME, "/f"], { stdio: "ignore" });
  } catch {
    // It never got that far.
  }
  const again = { recursive: true, force: true, maxRetries: 20, retryDelay: 250 };
  for (const folder of [data, path.join(process.env.LOCALAPPDATA, ID), temp]) rmSync(folder, again);
  rmSync(program, again);
}
console.log(failed ? `\n${failed} failed` : "\nAll good");
process.exitCode = failed ? 1 : 0;
