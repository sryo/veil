// Stands in for `osascript -l JavaScript veil.js holder|warden HOME ...`.
// FAKE_VEIL: "ok" (default), "fail" (the holder answers ok:false), "mute"
// (no answer). Once up it stays alive until killed; the holder ends like
// veil.js when HOME/down appears, writing HOME/exit.json.
import { writeFileSync, existsSync, appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
const [mode, home, a2] = process.argv.slice(2);
const how = process.env.FAKE_VEIL || "ok";
// As `launchctl`: FAKE_LAUNCHCTL names the file its arguments are appended to.
// FAKE_LAUNCHCTL_REFUSE=<n> refuses that many bootstraps first, as launchd does while a bootout is still settling.
if (process.env.FAKE_LAUNCHCTL) {
  appendFileSync(process.env.FAKE_LAUNCHCTL, process.argv.slice(2).join(" ") + "\n");
  const seen = readFileSync(process.env.FAKE_LAUNCHCTL, "utf8").split("\n").filter((l) => l.startsWith("bootstrap ")).length;
  if (process.argv[2] === "bootstrap" && seen <= Number(process.env.FAKE_LAUNCHCTL_REFUSE || 0)) { process.stderr.write("Bootstrap failed: 5: Input/output error\n"); process.exit(5); }
  process.exit(0);
}
// A run killed midway cleans nothing up, so the fake ends with its home, or after five minutes.
const mortal = () => { if (!existsSync(home)) process.exit(0); };
setTimeout(() => process.exit(0), Number(process.env.FAKE_LIFE_MS || 300000)).unref();
const say = (o) => process.stdout.write(JSON.stringify(o) + "\n");
if (mode === "holder") {
  if (how === "fail") { say({ ok: false, code: "cover_failed", error: "a display could not be covered" }); process.exit(1); }
  if (how === "ok") say({ ok: true, pid: process.pid, covered: [1] });
  setInterval(() => {
    mortal();
    if (existsSync(join(home, "down"))) { writeFileSync(join(home, "exit.json"), JSON.stringify({ why: process.env.FAKE_EXIT || "locked" })); process.exit(0); }
  }, 20);
} else {
  if (how !== "mute") { writeFileSync(join(home, "warden.json"), JSON.stringify({ pid: process.pid })); say({ ok: true, pid: process.pid }); }
  setInterval(() => { mortal(); try { process.kill(Number(a2), 0); } catch { process.exit(0); } }, 20);
}
