// Pins the veil CLI against a fake holder and warden (test/fakes/fake-veil.mjs):
// what up, status and down print and refuse, and the record they keep.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = new URL("../veil.mjs", import.meta.url).pathname;
const FAKE = new URL("./fakes/fake-veil.mjs", import.meta.url).pathname;
function env(home, extra = {}) {
  return { ...process.env, VEIL_HOME: home, VEIL_OSA: JSON.stringify(["node", FAKE]), VEIL_CAFFEINATE: JSON.stringify(["sleep", "60"]), VEIL_WAIT_MS: "3000", ...extra };
}
const veil = (home, args, extra) => spawnSync("node", [CLI, ...args], { env: env(home, extra), encoding: "utf8", timeout: 15000 });
const fresh = () => mkdtempSync(join(tmpdir(), "veil-test-"));
function cleanup(home) {
  try { const r = JSON.parse(readFileSync(join(home, "veil.json"), "utf8")); for (const p of [r.pid, r.warden, r.caffeinate]) try { process.kill(p, "SIGKILL"); } catch {} } catch {}
  rmSync(home, { recursive: true, force: true });
}

test("R8 up covers, starts a warden and keeps a record; status reports it", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const r = veil(home, ["up", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(o.up, true); assert.deepEqual(o.covered, [1]); assert.equal(o.max, 120 * 60);
  const rec = JSON.parse(readFileSync(join(home, "veil.json"), "utf8"));
  for (const k of ["pid", "warden", "caffeinate", "started", "max"]) assert.ok(rec[k], k);
  const s = JSON.parse(veil(home, ["status", "--json"]).stdout);
  assert.equal(s.up, true); assert.equal(s.pid, rec.pid);
});

test("R8 a second up is refused while one is up", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  assert.equal(veil(home, ["up"]).status, 0);
  const r = veil(home, ["up", "--json"]);
  assert.equal(r.status, 4);
  assert.equal(JSON.parse(r.stdout).code, "already_up");
});

test("R8 down asks the holder to lock and reports how it ended", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  assert.equal(veil(home, ["up"]).status, 0);
  const r = veil(home, ["down", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).why, "locked");
  assert.equal(JSON.parse(veil(home, ["status", "--json"]).stdout).up, false);
});

test("R8 down whose lock didn't take says so and exits 1", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  assert.equal(veil(home, ["up"], { FAKE_EXIT: "lock_failed" }).status, 0);
  const r = veil(home, ["down"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /didn't lock/);
});

test("R8 down with no veil up says so", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const r = veil(home, ["down", "--json"]);
  assert.equal(r.status, 3);
  assert.equal(JSON.parse(r.stdout).code, "not_up");
});

test("R8 bad arguments are refused before anything starts", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const gone = spawn("true");
  const deny = 'process.kill = () => { throw Object.assign(new Error("denied"), {code:"EPERM"}) }';
  for (const [args, code, extra] of [
    [["up", "--owner", "999999"], "bad_owner"],
    [["up", "--owner", "123"], "bad_owner", { NODE_OPTIONS: "--import=data:text/javascript," + encodeURIComponent(deny) }],
    [["up", "--owner", "abc"], "bad_owner"],
    [["up", "--max", "0"], "bad_max"],
    [["up", "--max", "721"], "bad_max"],
    [["up"], "bad_env", { VEIL_DISPLAYS: "5" }],
    [["up"], "bad_env", { VEIL_DRY: "maybe" }],
    [["sideways"], "usage"],
  ]) {
    const r = veil(home, [...args, "--json"], extra);
    assert.notEqual(r.status, 0, args.join(" "));
    assert.equal(JSON.parse(r.stdout).code, code, args.join(" "));
  }
  assert.equal(existsSync(join(home, "veil.json")), false);
  gone.kill();
});

test("R8 a holder that can't cover is reported and leaves nothing running", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const r = veil(home, ["up", "--json"], { FAKE_VEIL: "fail" });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).code, "cover_failed");
  assert.equal(existsSync(join(home, "veil.json")), false);
});

test("R8 a warden that never answers stops the holder and fails up", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const r = veil(home, ["up", "--json"], { FAKE_VEIL: "mute", VEIL_WAIT_MS: "800" });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).code, "holder_timeout");
  assert.equal(existsSync(join(home, "veil.json")), false);
});

test("R8 two ups at once start one veil", async (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const run = () => new Promise((ok) => { const c = spawn("node", [CLI, "up", "--json"], { env: env(home) }); let o = ""; c.stdout.on("data", (d) => (o += d)); c.on("exit", (code) => ok({ code, o: JSON.parse(o) })); });
  const rs = await Promise.all([run(), run(), run()]);
  assert.equal(rs.filter((r) => r.code === 0).length, 1, JSON.stringify(rs));
  for (const r of rs.filter((r) => r.code !== 0)) assert.match(r.o.code, /^(already_up|busy)$/);
});

// `veil watch` runs veil.js's real watch loop under osascript; VEIL_READING
// stands in for what it reads off the Mac, and the veil it raises is the fake one.
const AWAY = JSON.stringify({ idle: 900, locked: false, asleep: false, holds: [], sleepAfter: 600 });
const ups = (home) => { try { return readFileSync(join(home, "log.jsonl"), "utf8").split("\n").filter((l) => l && JSON.parse(l).who === "watch" && JSON.parse(l).ev === "up").length; } catch { return 0; } };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function watching(home, reading, ms, t, extra = {}) {
  const c = spawn("node", [CLI, "watch"], { env: env(home, { VEIL_READING: reading, VEIL_WATCH_TICK: "0.3", VEIL_DRY: "lock", ...extra }), stdio: "ignore" });
  t.after(() => { c.kill(); spawnSync("pkill", ["-f", `veil.js watch ${home}`]); });
  const until = Date.now() + ms;
  while (Date.now() < until && !existsSync(join(home, "veil.json"))) await wait(100);
  await wait(1500);
  const left = () => spawnSync("pgrep", ["-f", `veil.js watch ${home}`], { encoding: "utf8" }).stdout.trim();
  assert.ok(left(), "the watcher was running");
  c.kill();
  await new Promise((ok) => c.on("exit", ok));
  await wait(200);
  assert.equal(left(), "", "a watcher outlived veil watch");
}

test("R14 watch raises one veil while nobody is there, none while someone is or one is up", async (t) => {
  const gone = fresh(), here = fresh(); t.after(() => { cleanup(gone); cleanup(here); });
  await watching(gone, AWAY, 10000, t);
  assert.equal(JSON.parse(veil(gone, ["status", "--json"]).stdout).up, true);
  assert.equal(ups(gone), 1);
  await watching(here, JSON.stringify({ ...JSON.parse(AWAY), idle: 5 }), 1500, t);
  assert.equal(existsSync(join(here, "veil.json")), false);
  assert.equal(ups(here), 0);
  // A veil someone else raised is left alone.
  const up = fresh(); t.after(() => cleanup(up));
  assert.equal(veil(up, ["up"]).status, 0);
  const pid = JSON.parse(readFileSync(join(up, "veil.json"), "utf8")).pid;
  await watching(up, AWAY, 0, t);
  assert.equal(ups(up), 0);
  assert.equal(JSON.parse(readFileSync(join(up, "veil.json"), "utf8")).pid, pid);
});

const logged = (home) => readFileSync(join(home, "log.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.who === "watch");

test("R14 a record left by an old veil, its pid now someone else's, doesn't stop the watcher", async (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const other = spawn("sleep", ["60"]); t.after(() => other.kill());
  writeFileSync(join(home, "veil.json"), JSON.stringify({ pid: other.pid }));
  await wait(50);
  const c = spawn("node", [CLI, "watch"], { env: env(home, { VEIL_READING: AWAY, VEIL_WATCH_TICK: "0.3", VEIL_DRY: "lock" }), stdio: "ignore" });
  t.after(() => { c.kill(); spawnSync("pkill", ["-f", `veil.js watch ${home}`]); });
  for (const end = Date.now() + 10000; Date.now() < end && !ups(home);) await wait(100);
  await wait(1500);
  assert.equal(ups(home), 1);
  assert.notEqual(JSON.parse(readFileSync(join(home, "veil.json"), "utf8")).pid, other.pid);
  assert.equal(logged(home).find((l) => l.ev === "raised").ok, true);
});

test("R14 a veil that can't come up with nobody there locks the Mac, and the log says why", async (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  await watching(home, AWAY, 3000, t, { FAKE_VEIL: "fail" });
  const l = logged(home);
  assert.equal(l.find((e) => e.ev === "raised").code, "cover_failed");
  assert.deepEqual(l.filter((e) => e.ev === "lock").map((e) => [e.why, e.dry]), [["raise_failed", "lock"]]);
});

test("R19 watch raises no veil right after an unlock, though the idle counter still says nobody's there", async (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const file = join(home, "reading.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(AWAY), locked: true }));
  setTimeout(() => writeFileSync(file, AWAY), 900);
  await watching(home, file, 2500, t);
  assert.equal(existsSync(join(home, "veil.json")), false);
  assert.equal(ups(home), 0);
});

test("R24 watch --install loads the agent though launchd refuses it at first; a load that keeps failing says so", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const calls = join(home, "launchctl.log");
  const extra = { VEIL_AGENTS: home, VEIL_LAUNCHCTL: JSON.stringify(["node", FAKE]), FAKE_LAUNCHCTL: calls, FAKE_LAUNCHCTL_REFUSE: "1" };
  const r = veil(home, ["watch", "--install", "--json"], extra);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(calls, "utf8").split("\n").filter((l) => l.startsWith("bootstrap ")).length, 2);
  const bad = veil(home, ["watch", "--install", "--json"], { ...extra, FAKE_LAUNCHCTL_REFUSE: "99" });
  assert.notEqual(bad.status, 0);
  assert.equal(JSON.parse(bad.stdout || bad.stderr).code, "launchd");
});

test("R22 up --let-sleep keeps nothing awake, and the watcher raises its veil that way", async (t) => {
  const home = fresh(), gone = fresh(); t.after(() => { cleanup(home); cleanup(gone); });
  const r = veil(home, ["up", "--let-sleep", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const rec = JSON.parse(readFileSync(join(home, "veil.json"), "utf8"));
  assert.equal(rec.letSleep, true); assert.equal(rec.caffeinate, undefined);
  assert.match(veil(home, ["status"]).stdout, /display sleeps/);
  await watching(gone, AWAY, 10000, t);
  const w = JSON.parse(readFileSync(join(gone, "veil.json"), "utf8"));
  assert.equal(w.letSleep, true); assert.equal(w.caffeinate, undefined);
});

test("R15 watch --install loads a launchd agent with full paths; --uninstall removes it", (t) => {
  const home = fresh(); t.after(() => cleanup(home));
  const calls = join(home, "launchctl.log");
  const extra = { VEIL_AGENTS: home, VEIL_LAUNCHCTL: JSON.stringify(["node", FAKE]), FAKE_LAUNCHCTL: calls };
  const r = veil(home, ["watch", "--install", "--json"], extra);
  assert.equal(r.status, 0, r.stderr);
  const plist = JSON.parse(r.stdout).plist;
  assert.equal(plist, join(home, "veil.watch.plist"));
  const xml = readFileSync(plist, "utf8");
  for (const s of ["<string>veil.watch</string>", "<string>/usr/bin/osascript</string>", `<string>${CLI}</string>`, `<string>${CLI.replace(/mjs$/, "js")}</string>`, "<key>RunAtLoad</key>", "<key>KeepAlive</key>", "<key>AbandonProcessGroup</key>"]) assert.ok(xml.includes(s), s);
  assert.doesNotMatch(xml, /LaunchDaemons|UserName/);
  // node by the path a version upgrade keeps, not the versioned one behind it.
  const node = xml.match(/<string>([^<]*\/node)<\/string>/)[1];
  assert.equal(realpathSync(node), process.execPath);
  if (realpathSync("/opt/homebrew/bin/node") === process.execPath) assert.equal(node, "/opt/homebrew/bin/node");
  assert.match(readFileSync(calls, "utf8"), new RegExp(`bootstrap gui/${process.getuid()} ${plist}\\n$`));
  assert.equal(veil(home, ["watch", "--uninstall", "--json"], extra).status, 0);
  assert.equal(existsSync(plist), false);
  assert.match(readFileSync(calls, "utf8"), new RegExp(`bootout gui/${process.getuid()}/veil.watch\\n$`));
});
