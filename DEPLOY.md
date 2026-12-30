## Steps to deploy on local machine

Installs this fork to `C:\Program Files\Zotero`, where the Start Menu shortcut points.

### 1. Commit your work

**Why:** so you can recreate the exact build later.

### 2. Build (Git Bash, repo root)

```bash
NODE_OPTIONS=--openssl-legacy-provider npm run build && app/scripts/dir_build
```

**Why:** `npm run build` compiles the source into `build/`. `dir_build` packages that
with the Firefox runtime into a runnable app in `app/staging/Zotero_win-x64/`.
The `NODE_OPTIONS` flag avoids a pdf.js build error.

If an edit doesn't show up, run `npm run clean-build` in place of `npm run build`,
then `app/scripts/dir_build -f`.

### 3. Quit Zotero and back up (PowerShell as administrator)

```powershell
$b = "C:\Users\poops\Desktop\zotero-backup-$(Get-Date -Format yyyyMMdd-HHmm)"
robocopy "C:\Users\poops\Zotero" "$b\data" /E
robocopy "C:\Users\poops\AppData\Roaming\Zotero\Zotero" "$b\profile" /E
robocopy "C:\Program Files\Zotero" "$b\program" /E
```

**Why:** the fork uses your real library. Quitting unlocks the program files and
avoids copying the database while it is in use.

### 4. Deploy (same window)

```powershell
robocopy "C:\Users\poops\Desktop\Coding_Shenanigans\zotero\app\staging\Zotero_win-x64" "C:\Program Files\Zotero" /MIR
```

**Why:** `/MIR` makes the install match the build and removes leftover old files.
It **deletes anything extra in the destination**, so check both paths.
Exit codes 0-7 mean success; 8 or higher means something failed.

### Undo

Quit Zotero, then in the same window (or set `$b` to the backup folder again):

```powershell
robocopy "$b\program" "C:\Program Files\Zotero" /MIR
```

### Avoid

- The official Zotero installer: it would replace the fork.
- The `app/scripts/*_build_and_deploy` scripts: they are for Zotero's own release servers.

## Steps to run during development

Uses separate dev data, so testing doesn't touch the real library:

- Data: `C:\Users\poops\Zotero-dev`
- Profile (settings, plugins): `C:\Users\poops\Desktop\Coding_Shenanigans\zotero-dev-profile`

### Build and run (Git Bash, repo root)

Close the previous dev window first, then:

```bash
MOZ_NO_REMOTE=1 app/scripts/build_and_run -- \
	-profile 'C:\Users\poops\Desktop\Coding_Shenanigans\zotero-dev-profile' \
	-datadir 'C:\Users\poops\Zotero-dev'
```

**Why:**

- `build_and_run` builds, updates `app/staging/` and launches it. Nothing is installed.
- `--` is required. Without it the script reads `-profile` as its own option and exits.
- `-profile` and `-datadir` are both needed. Without them it opens the real profile and library.
- `MOZ_NO_REMOTE=1` starts a separate instance even if the installed Zotero is open.

### When to build

| Situation | Script options (before `--`) |
|---|---|
| Changed any source file (JS, SCSS, XHTML, FTL, prefs) | none |
| Only restarting, no changes | `-n` (skip the build) |
| Need the debugger | `-d` |
| Edit doesn't show up | `npm run clean-build` first, then `-f` (full rebuild) |

For example, to restart without building: `app/scripts/build_and_run -n -- -profile ...`

**Why:** the app runs from the packaged copy in `app/staging/`, not from the source,
so edits only appear after a build and restart.

### Careful

- Don't sign in to sync with your real account in the dev profile: test changes would
  sync to your real library.
- Deploy only after testing here.
