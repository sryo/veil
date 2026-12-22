// The fake veil ends by itself: a test run killed midway leaves no process behind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FAKE = new URL("./fakes/fake-veil.mjs", import.meta.url).pathname;
const run = (args, env = {}) => spawn("node", [FAKE, ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "ignore"] });
const ended = (c, ms) => new Promise((ok) => { const t = setTimeout(() => ok(false), ms); c.on("exit", () => { clearTimeout(t); ok(true); }); });
const up = (c) => new Promise((ok) => c.stdout.once("data", ok));

test("the fake holder and warden end once their home is gone", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "veil-test-"));
  const holder = run(["holder", home, "0", "7200"]), warden = run(["warden", home, String(process.pid), "7200"]);
  t.after(() => { holder.kill("SIGKILL"); warden.kill("SIGKILL"); });
  await Promise.all([up(holder), up(warden)]);
  rmSync(home, { recursive: true, force: true });
  assert.deepEqual(await Promise.all([ended(holder, 5000), ended(warden, 5000)]), [true, true]);
});

test("the fake holder ends at its time limit with its home still there", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "veil-test-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const holder = run(["holder", home, "0", "7200"], { FAKE_LIFE_MS: "300" });
  t.after(() => holder.kill("SIGKILL"));
  assert.equal(await ended(holder, 5000), true);
});
