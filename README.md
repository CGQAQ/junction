# Junction

A desktop GUI for [Jujutsu](https://www.jj-vcs.dev/) (`jj`) on macOS, Windows, and Linux. Drag a file or diff hunk onto the change where it belongs, rearrange a stack, or create a merge directly on the revision graph.

[Download](https://github.com/CGQAQ/junction/releases/latest) · [Supported features](#supported-features) · [Screenshots](#screenshots) · [Run from source](#run-from-source) · [Drag gestures](#drag-gestures) · [Keyboard shortcuts](#keyboard-shortcuts) · [BSD 3-Clause](LICENSE)

![Dragging a file from the working copy onto a change, with the destination highlighted beside the diff](docs/workspace.png)

## Supported features

| Area | What you can do in the GUI |
| --- | --- |
| Repositories | Open a jj workspace, initialize a colocated repository in a new folder or Git checkout, or clone a remote. |
| History | Browse the graph, search descriptions, authors, bookmarks and IDs, and filter with live revsets and autocomplete. |
| Diffs | Inspect unified or side-by-side diffs, wrap long lines, move hunks and select individual lines for a split or commit. |
| Changes | Create, edit, describe, commit, abandon, squash, split, duplicate, absorb, restore and revert changes. |
| Stacks and merges | Reorder changes, rebase a single change, a subtree or a branch, and create merges with two or more parents. |
| Conflicts | Compare both sides against the base, choose a side per conflict or file, and edit the result before applying it. |
| Git remotes | Manage fetch and push URLs, fetch changes, track bookmarks and tags, and preview a push before confirming it. |
| Bookmarks and tags | Create, move and delete local references. Drag a bookmark to a new target. |
| Recovery | Undo and redo, compare operations, restore a repository state, or recover an earlier version of a change as a separate change. |
| Workspaces | Add, open, rename, update or forget workspaces. Choose paths for sparse checkout. |
| Signing and bisect | Sign or unsign a change with your configured backend, or run a test across a revision range to find a regression. |

**Command coverage.** Open the command palette with **⌘⇧P** or **Ctrl+Shift+P**. It offers graphical actions and indexes all 125 commands, subcommands and groups documented by the bundled `jj 0.48.0`. Entries starting with `jj` open the [interactive terminal](#interactive-jj) for additional commands, aliases and flags.

## Screenshots

Click any screenshot for a closer look. These are captured from the running desktop app using sample repositories.

| Revision graph and file diff | Compact workspace in dark mode |
| --- | --- |
| [![History view with revision graph, author and time columns, and a file diff](docs/history.png)](docs/history.png) | [![Dark workspace with the graph above the diff in a narrow window](docs/compact.png)](docs/compact.png) |
| **Split a hunk by line** | **Resolve a conflict** |
| [![Line picker with one addition selected for a new change](docs/split-lines.png)](docs/split-lines.png) | [![Three-way merge editor showing left, base, right and editable result](docs/conflict.png)](docs/conflict.png) |
| **Inspect the operation log** | **Find an action or jj command** |
| [![Operation history with a preview of a description change and recovery controls](docs/operation-log.png)](docs/operation-log.png) | [![Command palette listing available actions for the selected revision](docs/commands.png)](docs/commands.png) |

## Install

Choose a package from [GitHub Releases](https://github.com/CGQAQ/junction/releases). Each release includes SHA-256 checksums. Install Git for remote operations. Junction includes the jj executable.

| System | Package |
| --- | --- |
| Windows x64 | Run the `.exe` setup wizard. |
| macOS | Open the `.dmg` and drag Junction into Applications. Choose `arm64` for Apple Silicon or `x64` for Intel. |
| Debian or Ubuntu x64 | Install the downloaded `.deb` with `sudo apt install ./junction-jj_*_amd64.deb`. |
| Fedora x64 | Install the downloaded `.rpm` with `sudo dnf install ./junction-jj-*.x86_64.rpm`. |

The Windows installer is unsigned. The macOS applications use ad hoc signing and have no Apple notarization.

## Run from source

Install Node.js 24, npm and Git. Linux builds also need Python 3, make and a C++ compiler for `node-pty`.

```sh
git clone https://github.com/CGQAQ/junction.git
cd junction
npm ci
npm start
```

The first run downloads Electron and the [official jj 0.48.0 archive](https://github.com/jj-vcs/jj/releases/tag/v0.48.0) for your OS and CPU. Setup verifies the archive's SHA-256 digest and extracts it with `tar` into `.tools/`. To use a different jj build, set `JJ_BINARY` to its absolute executable path.

### Try it in the sample repository

1. On first launch, Junction opens **orbit-web**, an editable example in the app's data folder.
2. Select **Working copy**, open `SearchBar.tsx` and drag the first `@@` hunk header onto **Rank exact matches before partial results**.
3. Inspect the destination. The first hunk moved there and the second stayed in the working copy. Choose **Undo** to restore the original state.

Use the repository switcher to open your own folder, initialize a repository, or clone into an empty directory. **Settings** controls the theme, refresh behavior and an optional author identity. Clear the name and email fields to use your jj configuration.

## Drag gestures

The drag preview shows the action and target before you drop. Press Esc or release outside a target to cancel.

| Pick up | Drop on | Result |
| --- | --- | --- |
| One or more files | Another change | Move the edits and keep both changes, even if the source becomes empty |
| A diff hunk header | Another change | Move only that hunk |
| Files or a hunk | **Split into new change** | Insert a new parent, optionally selecting lines from the hunk |
| A change | Another card's top or bottom edge | Insert it above or below the target |
| A change | The center of another card | Review the combined description and squash into the target |
| Shift + a change | Another change | Start a merge and optionally add more parents |
| Alt or Option + a change | Another change | Rebase the stack, including descendants and side branches |
| A change | A sidebar bookmark | Rebase onto the bookmarked revision |
| A bookmark | A change | Move the bookmark to that revision |

Cmd-click on macOS or Ctrl-click elsewhere selects multiple files. Shift-click selects a range. Click a hunk header to choose individual lines. For a replacement, select both the deletion and the addition. **Commit selected lines** leaves the remaining edits in a fresh working copy.

For keyboard control, press **Space** to pick up an item. Use ↑ or ↓ to choose a card and ← or → to choose an edge or the center. Press **S** to target the split area for files or hunks. Press **Enter** to drop or **Esc** to cancel.

## Search and recovery

- **Search history** filters the loaded changes. The graph starts with the working copy, local bookmark targets and up to 150 recent changes. **Load older changes** extends the list.
- **Search with revsets** queries the repository beyond the loaded history. Try `::@ & bookmarks()`, `mutable() & mine()`, `conflicts()` or `files(root-glob:"src/**")`. Use repository-root paths in file expressions. Tab completes a suggestion and Esc returns to text search.
- **Undo** affects the latest jj operation, including one made outside Junction. Refreshing can snapshot working-copy edits. Check the **Operation log** to compare states, revert one operation or restore an earlier state.
- **Change evolution** in the change menu shows prior versions of that change. Recover a version as a separate change to keep both versions available.

## Interactive jj

Search for a command such as `jj arrange` or type an invocation such as `jj log -r 'mutable() & mine()'` in the palette. The runner shows command help, accepts keyboard input and runs jj in the active workspace. Single or double quotes group arguments. The runner passes an argument array without shell expansion.

**Review and run** shows the workspace and arguments in a native confirmation dialog. Commands run with your account permissions and can start programs, change files or publish data. The graphical push preview does not apply to terminal commands. Keep secrets out of arguments. Use credential helpers or interactive prompts.

Choose **Stop** to interrupt a session or **Done and refresh** to reload the graph.

## Requirements and limits

- **Git remotes** require Git on `PATH`. Configure a credential helper or SSH agent for the graphical forms. Use the terminal for interactive authentication. Signing requires a configured backend and key.
- **Hunk editing** supports regular, modified UTF-8 files up to 16 MiB in a conflict-free change. Move whole files for additions, deletions, renames, mode changes or binary content.
- **Conflict resolution** supports two-sided conflicts in regular UTF-8 text files up to 4 MiB. Use the terminal and your configured merge tools for other cases, including symlinks and delete/modify conflicts.
- **Bisect** temporarily checks out revisions and runs the test program you supply. Run trusted tests only. A zero exit code marks a good revision and 125 skips it.

## Keyboard shortcuts

| Action | macOS | Windows and Linux |
| --- | --- | --- |
| Open a folder | ⌘O | Ctrl+O |
| Search history | ⌘K | Ctrl+K |
| Search with revsets | ⌘⇧F | Ctrl+Shift+F |
| Command palette | ⌘⇧P | Ctrl+Shift+P |
| New change | ⌘N | Ctrl+N |
| Describe selection | ⌘D | Ctrl+D |
| Commit working copy | ⌘Enter | Ctrl+Enter |
| Refresh | ⌘R | Ctrl+R |
| Toggle sidebar | ⌘B | Ctrl+B |
| Drag gesture guide | ? | ? |

## Develop and test

| Command | Purpose |
| --- | --- |
| `npm run dev` | Launch Electron with Vite. Restart after changing the main process or preload. |
| `npm run build` | Type-check and bundle the renderer, main process and preload. |
| `npm test` | Run unit tests and jj integration tests in temporary workspaces. |
| `npm run test:app` | Exercise the desktop UI with disposable profiles and local Git remotes. On headless Linux, use `xvfb-run -a npm run test:app`. |
| `npm run package` | Build a native desktop package in `release/` with the CLI, fonts and licenses. |

Build on the target OS and architecture with a matching Node.js installation. Setup supports x64 and arm64. The [desktop workflow](.github/workflows/desktop.yml) tests and packages on native hosts, then runs Playwright against each packaged application. Building Linux packages also requires RPM tools and fakeroot.

The [release workflow](.github/workflows/release.yml) starts when a maintainer pushes a version tag matching `package.json`, such as `v0.2.0`. After all four builds pass, it checks the five installer files, generates `SHA256SUMS` and publishes a GitHub release. Tags containing a prerelease suffix produce prereleases.

Set `JUNCTION_TEST_EXECUTABLE` to the absolute path of a packaged Junction executable to test that bundle. Structured jj operations have a 16 MiB output limit and a 90-second timeout, extended to 10 minutes for Git clone, fetch and push. The interactive runner uses a pseudo-terminal with no fixed timeout.

## License

Junction is released under the [BSD 3-Clause License](LICENSE). Bundled third-party software, including Jujutsu, Electron and the fonts, retains its own licenses.
