# veil

How veil is built and how to work on it. Goals and how they are measured are in GOALS.md; fium rules in ~/Documents/fium/RULES.md.

This codebase is yours to shape: within a change, rework the structure rather than bolt onto it. Duplicates outside the change are named as the next change, not fixed in passing. A bug found on the way is fixed before the change is done: `fium done --bug "<what>" "<its failing test>"`.

## Layout
```
veil.mjs          # the CLI: up, status, down, watch; starts the holder, warden and caffeinate
veil.js           # JXA: the holder, the warden and the watcher; pure decisions on top, glue in run()
test/             # node:test; the decisions under node:vm, the CLI against test/fakes
bench/run.mjs     # the fake world: every trigger and every way a lock ends
bench/live.mjs    # live, on a loft with the lock stubbed; --real locks once while the user is away
```

## How it works
- `veil up` spawns `veil.js holder` detached; it covers each physical display with a borderless non-activating NSPanel at `CGShieldingWindowLevel()+1`, alpha 0.999, with a grey lock and "This Mac is in use" roaming the whole screen (`drift`, under a point a second, against burn-in), checks the cover in CGWindowList and answers one JSON line. Then `veil.js warden` (holding the holder's pid) and `caffeinate -d -i -w <holder>`. The record is `$VEIL_HOME/veil.json` (default `~/Library/Application Support/veil`); `up.lock` (a directory) keeps ups one at a time.
- A real veil activates itself and keeps a cover as the key window (a `VeilPanel` that can become key), taking it back whenever another app comes forward, so a key lands on veil and locks. It hides the cursor once the cover is up (`CGDisplayHideCursor`, after `SetsCursorInBackground` on its connection so the hide holds when veil is not in front; logged as `cursor`) and shows it when the cover closes; a dry run that does not take the keyboard leaves it alone.
- The holder ticks every 100ms (`spin`, so AppKit sees display changes and the cover absorbs clicks): HID idle (`CGEventSourceSecondsSinceLastEventType`, no permission), active displays (lofts, vendor `0x6c66`, skipped), the cover every fifth tick, the owner pid, the warden's pid, `$VEIL_HOME/down`, and whether the session is locked (IOConsoleUsers). It writes `beat` each tick. `holderStep` decides: arm after 2s idle; then a drop in the idle counter, or anytime the owner gone, `down`, a new display, the display asleep (`dark`, on a real veil), the cover lost, the warden gone or the time limit, requests the lock.
- The lock is `SACLockScreenImmediate` (private login.framework, bound after `dlopen`, no permission), `pmset displaysleepnow` 1s later if it hasn't taken. Locked: the cover closes and both exit. Not locked within 3s: the cover closes anyway and the holder exits `lock_failed`. Nothing re-raises.
- The warden (`wardenStep`) locks when the holder dies or its beat is 1.5s stale (killing it first), or 5s stale with no input since when a loft just came or went (AppKit keeps the holder busy over a second then), or past the time limit plus 5s; it exits without locking when the holder left `exit.json` (a clean end).
- `veil watch` runs `veil.js watch HOME NODE CLI` under osascript; `--install` writes `~/Library/LaunchAgents/veil.watch.plist` with full paths (launchd's PATH has no node) and bootstraps it into the Aqua session. Every 15s it reads input idle, the lock and the display, then `awayStep` decides: 300s of no input and 30s past the display's own sleep timer (`displaysleep` in `pmset -g`: a display still on after it is being kept on; before it, the Mac may yet sleep by itself), 300s since it last saw the Mac locked or the display off (`sawGone`: an unlock does not always reset the idle counter), unlocked, display on, no veil up, and no display hold in `pmset -g assertions` other than an agent's (`AGENT_HOLDERS`) or one over 3 hours old. It never looks for an agent's hold: the Claude app keeps the display on with captures that last 0s. Then it runs `veil up --let-sleep` once, with no owner (no `caffeinate`: when the work stops the display sleeps, and a real veil locks on that, `dark`), and not again until there has been input. `VEIL_READING` (JSON, or a file of it read every tick) stands in for the readings and `VEIL_WATCH_TICK` for the 15s, in tests.
- `VEIL_DRY=lock|fail|watch` stubs the lock (it takes, it never takes, or input is logged as `would_lock` and rearms); only then may `VEIL_DISPLAYS` limit the cover to named displays, which a dry run uses to cover a loft. A real veil always covers every physical display.

## Rules
- Never unlock, never touch the authorization database or login policy, never install a root component; `test/contract.test.mjs` greps for it.
- Never set `canBecomeVisibleWithoutLogin`: at the lock screen the cover must be gone, so the user can always type their password.
- The cover stays below alpha 1: an opaque one makes pages under it hidden and perch's trusted clicks refuse.
- Until the Mac locks, a failure locks; after a lock, or a lock that can't be made, veil leaves nothing on screen.
- veil may take the foreground: it runs only when the user chose to leave the Mac unlocked, and holding the keyboard keeps the first key off their apps. A dry run (a bench while they may be here) never does, unless `VEIL_TAKE_KEYS=1`. It never moves the cursor.
- When a lock doesn't take, the cover drops rather than staying up: a user must never be left behind a black screen with no lock screen to type into. Fail closed covers everything before that point.
- Single-file CLI plus the JXA file, Node built-ins only, no build step.

## Test
```bash
npm test
```
A change is done when `fium done` says so: it measures every How we know row in GOALS.md where the change started and now.

## Live checks
- `node bench/live.mjs` covers only a loft perch makes and opens a Safari tab there on a 127.0.0.1 page; the lock is stubbed, so it runs while the user is here.
- `--real` locks the Mac once, and only while `fium away` says the user is away.
