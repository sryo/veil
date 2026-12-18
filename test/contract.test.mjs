// Pins what veil must never contain: an unlock path, a login-policy change,
// a root component, a cover that stays at the lock screen or one opaque
// enough to stop pages painting. Also compiles veil.js with real osascript
// and runs its read-only self-test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { SOURCE } from "./helpers/core.mjs";

const ALL = SOURCE + readFileSync(new URL("../veil.mjs", import.meta.url), "utf8");

test("R9 no unlock, no authorization database, no root", () => {
  for (const bad of [/canBecomeVisibleWithoutLogin/, /Authorization(RightSet|ExecuteWithPrivileges|CreateFromExternalForm)/, /SecurityAgentPlugins/, /\bsudo\b/, /LaunchDaemons/, /with administrator privileges/i, /system\.login/]) {
    assert.doesNotMatch(ALL, bad, String(bad));
  }
});

test("R9 the cover is below full opacity, so pages under it keep painting", () => {
  const m = SOURCE.match(/const ALPHA = ([0-9.]+)/);
  assert.ok(m); assert.ok(Number(m[1]) < 1 && Number(m[1]) >= 0.999);
  assert.doesNotMatch(SOURCE, /\.opaque\s*=\s*true/);
});

test("R10 veil.js compiles and its self-test reads the Mac without changing it", () => {
  const out = JSON.parse(execFileSync("osascript", ["-l", "JavaScript", new URL("../veil.js", import.meta.url).pathname, "selftest"], { encoding: "utf8", timeout: 20000 }));
  assert.equal(out.ok, true);
  assert.equal(out.lockBinds, true);
  assert.ok(out.displays.length >= 1 || out.asleep, "no display while the main one is awake");
  assert.equal(typeof out.idle, "number");
  assert.equal(typeof out.locked, "boolean");
});

test("R11 input means a real key, click, move or scroll, not the any-event counter", () => {
  // macOS also counts null events (another process's first posted event, power
  // assertions) in the any-event counter; perch's background posts land there.
  const body = SOURCE.slice(SOURCE.indexOf("const INPUT_TYPES"), SOURCE.indexOf("function displays()"));
  assert.doesNotMatch(body, /4294967295/);
  for (const t of [1, 3, 5, 6, 7, 10, 12, 22, 25, 27]) assert.match(body, new RegExp(`\\b${t}\\b`), `event type ${t}`);
});

test("R12 a real veil takes the keyboard, so the first key lands on the cover", () => {
  assert.match(SOURCE, /canBecomeKeyWindow/);
  assert.match(SOURCE, /activateIgnoringOtherApps\(true\)/);
  // A dry run (a bench while the user may be here) takes it only when asked.
  assert.match(SOURCE, /const takeKeys = !dry \|\| env\.VEIL_TAKE_KEYS === "1"/);
});

test("R18 a real veil hides the cursor, and a dry run that leaves the keyboard alone never does", () => {
  const hide = SOURCE.slice(SOURCE.indexOf("function hideCursor()"), SOURCE.indexOf("function close()"));
  assert.match(hide, /if \(!takeKeys \|\| hides\) return;/);
  assert.match(hide, /SetsCursorInBackground[\s\S]*CGDisplayHideCursor\(\$\.CGMainDisplayID\(\)\)/);
  assert.match(hide, /log\(\{ ev: "cursor", hidden \}\)/);
  assert.match(SOURCE, /function close\(\) \{[^\n]*CGDisplayShowCursor/);
  assert.match(SOURCE, /hideCursor\(\);\n  say\(\{ ok: true, pid/);
  assert.match(readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8"), /hides the cursor/);
});

test("live bench keeps the Safari target and only fium can allow a real lock", () => {
  const live = readFileSync(new URL("../bench/live.mjs", import.meta.url), "utf8");
  assert.match(live, /call\("new_tab", \{[^}]*app: "Safari"/);
  assert.match(live, /const away = spawnSync\("fium", \["away"\]\).status === 0;/);
});

test("R16 watch --once reads this Mac and says what it would do, raising nothing", () => {
  const cli = new URL("../veil.mjs", import.meta.url).pathname;
  const o = JSON.parse(execFileSync("node", [cli, "watch", "--once", "--json"], { encoding: "utf8", timeout: 20000, env: { ...process.env, VEIL_HOME: "/nonexistent/veil" } }));
  assert.equal(typeof o.idle, "number");
  assert.equal(typeof o.up, "boolean");
  assert.ok(o.why);
  assert.ok(Array.isArray(o.holds));
});

test("R17 the README and the goals say veil also comes up on its own", () => {
  const doc = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
  assert.match(doc("README.md"), /veil watch --install/);
  assert.match(doc("GOALS.md"), /\| 5 \|[^\n]*watch/);
  assert.match(doc("AGENTS.md"), /awayStep/);
});
