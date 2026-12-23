// Pins the holder's and the warden's decisions (holderStep, wardenStep in
// veil.js), run under node:vm with no osascript: when each trigger locks,
// what a lock that takes or doesn't take leaves behind, and that nothing
// comes back after the end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { core } from "./helpers/core.mjs";

const { holderStep, wardenStep, holderInit, wardenInit, K } = core();
const D = [{ id: 1, loft: false, mirrorOf: 0 }];
const base = (o = {}) => ({ t: 0, idle: 5, displays: D, covered: [1], coverOk: true, ownerAlive: true, wardenAlive: true, down: false, locked: false, ...o });

// Runs the holder from `s` through readings until `until` (or one tick).
function drive(s, rs) { const acts = []; for (const r of rs) { const o = holderStep(s, r); s = o.s; acts.push(...o.act); } return { s, acts }; }
function ready(o = {}) { return drive(holderInit({ max: 7200, ...o }), [base({ t: 0, idle: 0.1 }), base({ t: 0.1, idle: 0.2 })]).s; }
function armed() { return drive(ready(), [base({ t: 3, idle: K.ARM_IDLE + 0.5 })]).s; }
const kinds = (acts) => acts.map((a) => a.kind);

test("R1 input after arming locks; input while arming doesn't", () => {
  let s = ready();
  assert.equal(s.phase, "arming");
  let o = drive(s, [base({ t: 0.5, idle: 0.05 })]);
  assert.deepEqual(kinds(o.acts), []);
  s = armed();
  assert.equal(s.phase, "armed");
  o = drive(s, [base({ t: 3.1, idle: 0.02 })]);
  assert.deepEqual(kinds(o.acts), ["lock"]);
  assert.equal(o.acts[0].why, "input");
});

test("R1 the idle counter climbing is not input", () => {
  const o = drive(armed(), [base({ t: 3.1, idle: 2.6 }), base({ t: 3.2, idle: 2.7 }), base({ t: 60, idle: 59 })]);
  assert.deepEqual(kinds(o.acts), []);
});

for (const [why, r] of [
  ["owner", { ownerAlive: false }],
  ["down", { down: true }],
  ["display", { displays: [...D, { id: 2, loft: false, mirrorOf: 0 }] }],
  ["cover", { coverOk: false }],
  ["warden", { wardenAlive: false }],
  ["max", { t: 7300, idle: 7299 }],
]) {
  test(`R2 ${why} locks, armed or still arming`, () => {
    for (const s of [ready(), armed()]) {
      const o = drive(s, [base({ t: 4, idle: 0.01, ...r })]);
      assert.deepEqual(kinds(o.acts), ["lock"], why);
      assert.equal(o.acts[0].why, why);
    }
  });
}

test("R2 a loft display and a mirror of a covered display don't lock", () => {
  const o = drive(armed(), [base({ t: 4, idle: 4, displays: [...D, { id: 9, loft: true, mirrorOf: 0 }, { id: 3, loft: false, mirrorOf: 1 }] })]);
  assert.deepEqual(kinds(o.acts), []);
});

test("R3 a lock that takes closes the cover and ends", () => {
  let o = drive(armed(), [base({ t: 4, idle: 0.01, down: true })]);
  o = drive(o.s, [base({ t: 4.1, idle: 0.1 }), base({ t: 4.3, idle: 0.3, locked: true })]);
  assert.deepEqual(kinds(o.acts), ["close", "exit"]);
  assert.equal(o.acts[1].why, "locked");
});

test("R3 a lock that doesn't take tries pmset, then drops the cover within 3s", () => {
  let o = drive(armed(), [base({ t: 10, idle: 0.01, down: true })]);
  const ticks = [];
  for (let i = 1; i <= 31; i++) ticks.push(base({ t: 10 + i / 10, idle: i / 10 }));
  o = drive(o.s, ticks);
  assert.deepEqual(kinds(o.acts), ["pmset", "close", "exit"]);
  assert.equal(o.acts[2].why, "lock_failed");
  assert.equal(o.s.phase, "done");
});

test("R4 no warden within its wait ends without locking", () => {
  const o = drive(holderInit({ max: 7200 }), [base({ t: 0, wardenAlive: null }), base({ t: K.PARTNER_WAIT + 0.1, wardenAlive: null })]);
  assert.deepEqual(kinds(o.acts), ["close", "exit"]);
  assert.equal(o.acts[1].why, "no_warden");
});

test("R4 a cover that never checks out ends without locking", () => {
  const o = drive(holderInit({ max: 7200 }), [base({ t: 0, coverOk: false }), base({ t: K.PARTNER_WAIT + 0.1, coverOk: false })]);
  assert.deepEqual(kinds(o.acts), ["close", "exit"]);
  assert.equal(o.acts[1].why, "cover_failed");
});

test("R4 someone locking the Mac by hand ends the veil", () => {
  const o = drive(armed(), [base({ t: 5, idle: 0.01, locked: true })]);
  assert.deepEqual(kinds(o.acts), ["close", "exit"]);
  assert.equal(o.acts[1].why, "locked");
});

test("R6 nothing comes back after the end", () => {
  let o = drive(armed(), [base({ t: 4, idle: 0.01, down: true }), base({ t: 4.2, idle: 0.2, locked: true })]);
  assert.equal(o.s.phase, "done");
  o = drive(o.s, [base({ t: 5, idle: 0.01, down: true }), base({ t: 9, locked: false, idle: 0.01, coverOk: false })]);
  assert.deepEqual(o.acts, []);
});

test("R7 a dry watch still locks for every other trigger", () => {
  const s = armed(); s.dry = "watch";
  const o = drive(s, [base({ t: 4, idle: 4, down: true })]);
  assert.deepEqual(kinds(o.acts), ["lock"]);
});

test("R7 a dry watch logs the lock input would make and rearms", () => {
  const s = armed(); s.dry = "watch";
  const o = drive(s, [base({ t: 4, idle: 0.03 })]);
  assert.deepEqual(kinds(o.acts), ["would_lock"]);
  assert.equal(o.acts[0].idle, 0.03);
  assert.equal(o.s.phase, "arming");
});

const w = (o = {}) => ({ t: 1, holderAlive: true, beatAge: 0.1, exitReason: null, locked: false, ...o });
function wdrive(s, rs) { const acts = []; for (const r of rs) { const o = wardenStep(s, r); s = o.s; acts.push(...o.act); } return { s, acts }; }

test("R5 the holder gone without a clean exit locks", () => {
  const o = wdrive(wardenInit({ max: 7200 }), [w(), w({ t: 2, holderAlive: false })]);
  assert.deepEqual(kinds(o.acts), ["lock"]);
});

test("R5 a stalled holder is killed, then the Mac locks", () => {
  const o = wdrive(wardenInit({ max: 7200 }), [w(), w({ t: 3, beatAge: K.BEAT_STALE + 0.1 })]);
  assert.deepEqual(kinds(o.acts), ["kill", "lock"]);
});

// A loft coming up or going keeps AppKit, and so the holder, busy for over a second.
test("R5 a holder busy with a loft that just came or went isn't stalled", () => {
  const late = K.BEAT_STALE + 0.1;
  for (const [was, is] of [["", "7"], ["7", ""], ["7", "7,8"]]) {
    const o = wdrive(wardenInit({ max: 7200 }), [w({ lofts: was }), w({ t: 3, lofts: is }), w({ t: 3 + late, lofts: is, beatAge: late, idle: 60 }), w({ t: 5, lofts: is, idle: 60 })]);
    assert.deepEqual(kinds(o.acts), []);
  }
});

test("R5 a loft's grace ends at the first input, at LOFT_BUSY, and for a holder that hangs later", () => {
  const late = K.BEAT_STALE + 0.1, up = [w({ lofts: "" }), w({ t: 3, lofts: "7" })];
  for (const r of [w({ t: 3 + late, lofts: "7", beatAge: late, idle: 0.2 }), w({ t: 3 + K.LOFT_BUSY + 0.1, lofts: "7", beatAge: K.LOFT_BUSY + 0.1, idle: 60 }), w({ t: 20, lofts: "7", beatAge: late, idle: 60 })]) {
    const o = wdrive(wardenInit({ max: 7200 }), [...up, r]);
    assert.deepEqual(kinds(o.acts), ["kill", "lock"]);
    assert.equal(o.acts[1].why, "holder_stalled");
  }
});

test("R5 a loft already up when the warden starts gives no grace", () => {
  const o = wdrive(wardenInit({ max: 7200 }), [w({ lofts: "7" }), w({ t: 3, lofts: "7", beatAge: K.BEAT_STALE + 0.1, idle: 60 })]);
  assert.deepEqual(kinds(o.acts), ["kill", "lock"]);
});

test("R5 past the time limit the warden kills the holder and locks", () => {
  const o = wdrive(wardenInit({ max: 60 }), [w(), w({ t: 1 + 60 + K.MAX_GRACE + 0.1 })]);
  assert.deepEqual(kinds(o.acts), ["kill", "lock"]);
});

for (const why of ["locked", "lock_failed", "no_warden", "cover_failed"]) {
  test(`R5 a clean holder exit (${why}) ends the warden without locking`, () => {
    const o = wdrive(wardenInit({ max: 7200 }), [w(), w({ t: 2, holderAlive: false, exitReason: why })]);
    assert.deepEqual(kinds(o.acts), ["exit"]);
  });
}

test("R5 the warden's lock that takes or doesn't, ends it", () => {
  let o = wdrive(wardenInit({ max: 7200 }), [w({ holderAlive: false })]);
  o = wdrive(o.s, [w({ t: 1.5, holderAlive: false, locked: true })]);
  assert.deepEqual(kinds(o.acts), ["exit"]);
  o = wdrive(wardenInit({ max: 7200 }), [w({ holderAlive: false })]);
  const ticks = []; for (let i = 1; i <= 31; i++) ticks.push(w({ t: 1 + i / 10, holderAlive: false }));
  o = wdrive(o.s, ticks);
  assert.deepEqual(kinds(o.acts), ["pmset", "exit"]);
  assert.equal(o.s.phase, "done");
});

test("R10 display ids decode from the buffer's base64", () => {
  const { u32s } = core();
  assert.deepEqual([...u32s(Buffer.from(Uint32Array.from([1, 261, 0, 4294967295]).buffer).toString("base64"))], [1, 261, 0, 4294967295]);
  assert.deepEqual([...u32s("AgAAAA==")], [2]);
});

test("R23 the cover's mark roams the whole screen: never fast, never still for long, no spot lit for long", () => {
  const { drift } = core();
  // The room each way on a 1470 x 956 screen, for a mark about 130 x 70.
  const ax = 650, ay = 420;
  let prev = drift(0, ax, ay), anchor = prev, since = 0, still = 0, fastest = 0, far = 0, lit = 0, n = 0;
  assert.ok(Math.hypot(prev.x, prev.y) < 10, "starts at the center");
  for (let t = K.TICK; t < 2 * 3600; t += K.TICK) {
    const d = drift(t, ax, ay);
    assert.ok(Math.abs(d.x) <= ax && Math.abs(d.y) <= ay, `${d.x}, ${d.y} pt from center at ${t} s`);
    fastest = Math.max(fastest, Math.hypot(d.x - prev.x, d.y - prev.y) / K.TICK);
    if (Math.hypot(d.x - anchor.x, d.y - anchor.y) > 1) { anchor = d; since = t; }
    still = Math.max(still, t - since); prev = d;
    far = Math.max(far, Math.abs(d.x) / ax, Math.abs(d.y) / ay);
    // The lock's body, about 28 x 34, over the middle of the screen.
    n++; if (Math.abs(d.x) <= 14 && Math.abs(d.y) <= 17) lit++;
  }
  assert.ok(fastest < 1, `moves ${fastest} pt/s`);
  assert.ok(still < 30, `sits within 1 pt of one spot for ${still} s`);
  assert.ok(far > 0.5, `gets ${far} of the way to an edge in two hours`);
  assert.ok(lit / n < 0.05, `the middle is lit ${lit / n} of the time`);
});

test("a physical display arriving before the first warden reading locks as soon as the warden is ready", () => {
  const displays = [...D, { id: 2, loft: false, mirrorOf: 0 }];
  const state = drive(holderInit({ max: 7200 }), [base({ wardenAlive: null })]).s;
  const safe = [...D, { id: 2, loft: true, mirrorOf: 0 }, { id: 3, loft: false, mirrorOf: 1 }];
  const control = drive(state, [base({ t: 0.3, displays: safe })]);
  assert.equal(control.s.phase, "arming");
  assert.deepEqual(kinds(control.acts), []);
  const o = drive(state, [base({ t: 0.3, displays })]);
  assert.deepEqual(kinds(o.acts), ["lock"]);
  assert.equal(o.acts[0].why, "display");
  const end = drive(o.s, [base({ t: 0.4, displays, locked: true })]);
  assert.deepEqual(kinds(end.acts), ["close", "exit"]);
});

// `pmset -g assertions` at 22:20 on 2026-12-17: nobody at the Mac since 22:06,
// the display kept on by the Claude app's momentary captures.
const PMSET = `Listed by owning process:
   pid 22302(Claude): [0x000260aa0001a293] 165:18:45 NoIdleSleepAssertion named: "Electron"
   pid 22302(Claude): [0x00000005000086da] 00:00:00 NoDisplaySleepAssertion named: "Capturing"
   pid 34464(caffeinate): [0x00000005000083a3] 00:02:10 PreventUserIdleDisplaySleep named: "caffeinate command-line tool"
   pid 99350(Playwright): [0x000000050000a32a] 00:00:04 PreventUserIdleDisplaySleep named: "Screen Wake Lock"
   pid 757(coreaudiod): [0x000a6c780001a07f] 24:32:00 PreventUserIdleDisplaySleep named: "com.apple.audio.context446699.preventuseridledisplaysleep"
   pid 545(powerd): [0x000a70f30010873f] 00:00:33 InternalPreventDisplaySleep named: "com.apple.powermanagement.delayDisplayOff"`;
const DIA = '\n   pid 80632(Dia): [0x000000050000a094] 00:01:00 NoDisplaySleepAssertion named: "Video Wake Lock"';

test("R13 nobody there, unlocked, display on and only agents holding it: a veil comes up", () => {
  const { awayStep, holds } = core();
  assert.deepEqual(JSON.parse(JSON.stringify(holds(PMSET))).map((h) => h.name), ["Claude", "caffeinate", "Playwright", "coreaudiod"]);
  const r = (o = {}) => ({ idle: 840, locked: false, asleep: false, up: false, holds: holds(PMSET), ...o });
  assert.equal(awayStep(r()).up, true);
  assert.match(awayStep(r()).why, /no input for 840s/);
  for (const [o, why] of [
    [{ idle: 10 }, /input 10s ago/],
    [{ idle: K.AWAY - 1 }, /input/],
    [{ locked: true }, /locked/],
    [{ asleep: true }, /display is off/],
    [{ up: true }, /already up/],
    [{ holds: holds(PMSET + DIA) }, /Dia keeps the display on/],
  ]) {
    const d = awayStep(r(o));
    assert.equal(d.up, false, JSON.stringify(o));
    assert.match(d.why, why);
  }
  // A display hold nobody has touched in three hours isn't someone watching.
  assert.equal(awayStep(r({ holds: [{ name: "coreaudiod", age: K.HOLD_STALE - 1 }] })).up, false);
  assert.equal(awayStep(r({ holds: [{ name: "coreaudiod", age: K.HOLD_STALE }] })).up, true);
});

test("R19 after an unlock or the display coming on, the wait starts over even if the idle counter didn't notice", () => {
  const { awayStep, sawGone } = core();
  const r = (o = {}) => ({ idle: 1266, locked: false, asleep: false, up: false, holds: [], ...o });
  assert.equal(awayStep(r({ since: 3 })).up, false);
  assert.match(awayStep(r({ since: 3 })).why, /locked or dark 3s ago/);
  assert.equal(awayStep(r({ since: K.AWAY - 1 })).up, false);
  assert.equal(awayStep(r({ since: K.AWAY })).up, true);
  // The last moment the watcher saw the Mac locked or its display off.
  assert.equal(sawGone(100, r({ locked: true }), 500), 500);
  assert.equal(sawGone(100, r({ asleep: true }), 500), 500);
  assert.equal(sawGone(100, r(), 500), 100);
});

test("R20 the watcher waits until the display has outstayed its own sleep timer", () => {
  const { awayStep } = core();
  const r = (o = {}) => ({ idle: 310, locked: false, asleep: false, up: false, holds: [], sleepAfter: 600, ...o });
  assert.equal(awayStep(r()).up, false);
  assert.match(awayStep(r()).why, /sleeps on its own/);
  assert.equal(awayStep(r({ idle: 600 + K.PAST - 1 })).up, false);
  assert.equal(awayStep(r({ idle: 600 + K.PAST })).up, true);
  // A display set never to sleep, or to sleep sooner than the wait, goes by the wait.
  assert.equal(awayStep(r({ sleepAfter: 0 })).up, true);
  assert.equal(awayStep(r({ sleepAfter: 120 })).up, true);
});

test("R21 a veil locks when the display goes to sleep", () => {
  const o = drive(armed(), [base({ t: 3.1, idle: 2.6, asleep: true })]);
  assert.deepEqual(kinds(o.acts), ["lock"]);
  assert.equal(o.acts[0].why, "dark");
});
