<img src="logo.svg" alt="veil" width="128">

# veil

veil covers your Mac's screens and locks it the moment anyone touches it, so you can leave it unlocked for an agent to keep working. The agent's background work in your browser keeps going under the cover; when its task ends, the Mac locks.

## Install
```bash
git clone https://github.com/sryo/veil ~/.veil && cd ~/.veil && npm link
```

## Use
```bash
veil up             # cover every screen; once you stop typing, the first touch locks the Mac
veil up --owner 123 # also lock when process 123 (the agent's task) ends
veil up --max 60    # lock after 60 minutes at the latest (the default is 120)
veil up --let-sleep # keep nothing awake: when the display sleeps, the Mac locks
veil status         # whether a veil is up, and since when
veil down           # lock the Mac now
veil watch --install   # from now on, veil comes up on its own when you're gone and something keeps the screen on
veil watch --once      # what it sees right now, and whether a veil would come up
veil watch --uninstall # stop that
```

An agent you tell "I'm leaving" can run `veil up --owner <its pid>` itself. With `veil watch --install` you don't have to say it: after 5 minutes without a key, click or move, with the Mac unlocked and the screen still on past its own sleep time (something is keeping it on), a veil comes up. When that work stops, the display sleeps and the Mac locks. A video or a call of yours keeps it down.

## What it never does
- It never unlocks your Mac. You come back to macOS's own lock screen and your password or Touch ID, as always.
- It never changes your login settings or installs anything that runs as administrator.
- It never stays on your screen after the Mac locks, or when a lock doesn't take.

## Known gaps
- veil comes to the front while it's up and hides the cursor, so a key, click or mouse move only reaches the cover.
- With the watcher installed, reading without touching anything, on a screen that something keeps from sleeping, brings the veil up, and your next touch locks the Mac.
- If the agent brings a window to the front or moves the real pointer, that counts as a touch and locks the Mac. perch's background clicks and presses don't.

## Works with
- [perch](https://github.com/sryo/perch): your agent keeps driving your browser under the veil.
- [loft](https://github.com/sryo/loft): windows on a loft aren't covered; nobody sees them anyway.
- `caffeinate`: veil keeps the screen awake while it's up, so it doesn't need it, but works beside it.
