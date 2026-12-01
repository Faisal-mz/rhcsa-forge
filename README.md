# RHCSA Forge — EX200 (RHEL 10) Mastery Platform

A **local-first, 100% hands-on** 20-day interactive trainer for the Red Hat EX200 (RHCSA on RHEL 10) exam. This is *not* a reading or multiple-choice app — every task is solved by **typing real commands into a simulated RHEL 10 shell**, editing config files in a built-in line-numbered editor, and being graded on **two axes: immediate functionality AND reboot persistence**.

**🎮 Play it live: [https://faisal-mz.github.io/rhcsa-forge/](https://faisal-mz.github.io/rhcsa-forge/)**

Everything works **offline and deterministically** — no API key required. An optional OpenRouter AI coach (bring-your-own-key) is the only online feature.

## Quick start

**Online (nothing to install):** open [https://faisal-mz.github.io/rhcsa-forge/](https://faisal-mz.github.io/rhcsa-forge/) — every push to `main` auto-deploys via GitHub Actions.

**Local:**
```bash
npm install
npm run dev        # → http://localhost:5173 (web simulator)
npm run dev:vm     # → Vite + SSH VM bridge together on :5173 & :8787
```

Other commands:

```bash
npm run build      # strict typecheck + production bundle (dist/)
npm run typecheck  # tsc --noEmit only
npm test           # engine smoke tests + curriculum + e2e + vim + vm-bridge tests
npm run vm-bridge  # start local SSH VM bridge on http://127.0.0.1:8787 for real VMs
```

## Live SSH VM Mode (Optional — connect real VMs like `172.16.0.111` or `ssh labA` / `ssh labB`)

Instead of using only the built-in browser simulator, you can optionally connect **real RHEL-compatible VMs** over SSH — either directly in the UI with **User + IP/Host + Jump Host + Password / 1-Click SSH Key Setup** (no manual `~/.ssh/config` editing needed), or using existing `~/.ssh/config` aliases (`labA` / `labB`):

1. Start the zero-dependency local SSH bridge (or use `npm run dev:vm` locally, or download `vm-bridge.mjs` directly from the deployed UI):
   ```bash
   npm run vm-bridge
   ```
   *(Optional env vars: `PORT=8787`, `HOST=127.0.0.1`, `RHCSA_SSH_BIN=ssh`, `RHCSA_BRIDGE_TOKEN=...`)*
2. In the app, click **Live VMs** on the Dashboard (or **Configure SSH VMs** / **Settings**).
3. Enter your **User** (e.g. `root`), **Host/IP or alias** (e.g. `172.16.0.111` or `labA`), optional **Jump Host** (e.g. `root@192.168.10.2`), and optional **session-only password** (kept only in memory, never saved to storage).
4. Click **1-Click Setup SSH Key** to automatically create/install your local public key for passwordless login (or click **Save to ~/.ssh/config** to write clean `Host` entries), then click **Test SSH**.
5. Use the node switcher pills (`node1`, `node2`, …) in the terminal toolbar to run commands directly on each VM, edit remote files in modal Vim (`vim /etc/fstab`), optionally stage task prerequisites (`stage lab`), and grade directly against the live VM state (with optional real `systemctl reboot` verification on Quizzes/Mock Exams).

## What it covers (Days 1–20)

| Day | Topic |
|----:|-------|
| 1 | Shell, redirection, pipes, command docs (man/apropos), vim basics |
| 2 | grep/regex, find, hard/symbolic links, tar/gzip/bzip2/xz |
| 3 | Permissions, umask, SUID/SGID/sticky, POSIX ACLs |
| 4 | Users, groups, primary vs supplementary (`-aG` trap), chage, sudoers.d |
| 5 | DNF modules/repos, RPM queries, Flatpak (RHEL 10 has no `flatpak --user`) |
| 6 | Processes, `nice`/`renice` (non-persistent trap), tuned profiles |
| 7 | Logs, journald persistence (`Storage=persistent` trap) |
| 8 | systemd units, targets, `grubby` kernel args |
| 9 | `rd.break` root password recovery, broken fstab / emergency mode |
| 10 | nmcli connections & keyfiles, hostnamectl, SSH keys, scp/rsync |
| 11 | firewalld: runtime vs `--permanent` trap, zones, rich rules |
| 12 | at, cron, systemd timers, chrony NTP |
| 13 | GPT partitions, mkfs, swap, UUID fstab entries |
| 14 | LVM creation (PV → VG → LV → fs → fstab) |
| 15 | Extending storage: vgextend/lvextend -r, UUID repair |
| 16 | NFS server/client + autofs |
| 17 | SELinux modes/contexts, the cp-vs-mv context trap, semanage fcontext |
| 18 | SELinux ports, booleans, full httpd troubleshooting |
| 19 | Bash scripting (positional args, tests, loops) |
| 20 | **Capstone mock exam: 18 tasks, 300 points, 210 to pass, 3-hour timer** |

## The 4-stage learning loop

Every module enforces the flow:

1. **Micro-slides** — syntax anatomy with color-coded segments and trap/persist/tip callouts, arrow-key navigation.
2. **Worked examples** — realistic RHEL 10 command output, plus a *Show Config File Result* tab.
3. **Guided lab** — simulated terminal + config editor split pane, 3-level hint system, command history (↑/↓), offline man pages.
4. **Randomized quiz gate** — procedurally regenerated each attempt (fresh user names, UIDs, IPs, VG/LV names, sizes, cron schedules…), spiral review (≈80% current day + ≈20% earlier days), **≥90% to pass** (100% in strict mode).

## The simulation engine

- **Flexible command parser** — short/long/combined flags in any order, `sudo` prefixes, `yum→dnf` / `vi→vim` aliases, pipes, all redirect forms, `&&`/`;` chains, `$(…)`/`` `…` `` command substitution (single-quote aware, so script contents stay literal), `$VAR` expansion, `#` comment lines.
- **Stateful virtual RHEL 10 VM** — users/groups, filesystem with SELinux contexts/ACLs/special bits, GPT partitions, LVM, systemd services & timers, NetworkManager connections (keyfiles), firewall (runtime vs permanent), SELinux booleans/fcontexts/ports, packages/repos/flatpaks, cron/at, GRUB kernel args, ~70 commands.
- **`simulateReboot()`** — the exam's persistence axis: runtime firewall rules, non-enabled services, `setenforce` runtime mode, nice values, and non-autoconnect connections all evaporate; broken fstab entries trigger **emergency mode**; `/.autorelabel` is consumed.
- **Two-axis grading** — every task checks `functionOk` (works right now) *and* `persistOk` (survives the grader's reboot), with detailed post-mortems and reference solutions.
- All 152 quiz task reference solutions are verified end-to-end by `npm test` — every solution is actually **typed through the simulated shell** and graded.

## Platform features

- **Gamified learning path** — winding 20-day map in 4 color-coded units, 3D pushable day nodes, streak/XP/quests HUD, Daylight & Dark themes.
- **Real modal Vim** — CodeMirror 6 + `@replit/codemirror-vim` whenever you type `vim` in the simulator: NORMAL/INSERT/VISUAL modes, `:w` / `:q` / `:q!` / `:wq` / `:x` / `ZZ` wired to the virtual filesystem, authentic status bar.
- **Synthesized sound + confetti** — Web Audio chimes/buzzes/fanfares and canvas-confetti celebrations (mutable, fully local).
- **Dashboard** — readiness score, locked/active/completed day grid, weak-domain breakdown.
- **Offline man-page drawer** — 18 searchable manual pages.
- **Rapid-fire weakness drill trainer** — by day/topic with streak tracking.
- **Export/Import progress JSON** — full offline portability (localStorage-backed).
- **Keyboard-first UX** — Ctrl+Enter submit, arrow navigation, terminal history, Ctrl+S save in editor.
- **Instructor mode** — unlock-all-days toggle (default OFF).
- **Optional AI coach** — OpenRouter BYOK; graceful fallback when offline.

## Architecture

```
src/
  engine/
    virtualSystem.ts   # RhelVM state model, freshVM/cloneVM, simulateReboot
    commandParser.ts   # tokenizer, flag specs, ~70 command handlers
    grading.ts         # two-axis check helpers per domain
    quizGenerator.ts   # gradeQuiz (pre/post clone + reboot)
    rng.ts             # seeded mulberry32 + RHEL randomizers
  data/
    curriculum.ts      # DAYS array, generateDayQuiz (spiral review)
    manPages.ts        # offline man library
    days/dayNN.ts      # one file per day: slides, examples, labs, builders
  components/          # TerminalLab, QuizArena, Dashboard, MockExam, DrillTrainer, …
  store.ts             # progress + settings (localStorage, export/import)
tests/
  smoke.ts             # engine assertions
  integration.ts       # 20-day structural + determinism validation
  e2e.ts               # every reference solution executed & graded (152/152)
  vm-bridge.ts         # SSH bridge, snapshot hydrator, and node config tests
```

## Disclaimer & Trademarks

RHCSA Forge is an independent, unofficial open-source study tool and is **not affiliated with, endorsed by, or sponsored by Red Hat, Inc.** Red Hat®, Red Hat Enterprise Linux®, RHEL®, RHCSA®, and EX200 are trademarks or registered trademarks of Red Hat, Inc. All exercises are original practice tasks aligned with public exam objectives (no real exam questions or dumps), and passing practice exams does not guarantee passing an official exam. See [DISCLAIMER.md](DISCLAIMER.md) for full legal, NDA, Live SSH VM safety, and AI coach privacy notices.
