# Russian fork maintenance

This fork is `exorich-lab/skills-manager`. The original project is
`xingkongliang/skills-manager`. Russian uses the existing i18next setup; no new
translation library is needed.

## Use Russian

Open **Settings → Language → Русский**. On first launch, a Russian system locale
selects Russian automatically. A previously saved language takes priority.

Translations live in `src/i18n/ru.json`. New upstream strings fall back to English
until translated. `npm run lint` checks for obsolete keys and invalid placeholders.
Keep placeholders such as `{{count}}`, `{{name}}`, and `{{path}}` intact.
Count labels use forms such as `Навыков: {{count}}`, which work for all counts.

Skill content, names supplied by users, backend error details, the bundled
management skill, and upstream release notes retain their original language.

## Automatic upstream releases

Once `upstream-sync.yml` is on the default branch, **Actions → Upstream Sync**
checks the latest stable upstream release daily at 07:23 UTC. **Run workflow**
checks immediately. Scheduled workflows must be enabled in the fork's Actions tab.
GitHub can disable schedules after 60 days without repository activity.

In **Settings → Actions → General → Workflow permissions**, enable **Allow GitHub
Actions to create and approve pull requests**. The workflow explicitly requests
only the repository and PR permissions it needs; no personal token is required.
It does not approve or merge PRs.

The workflow:

1. Checks whether the latest release is already an ancestor of the fork's `main`.
   If so, it exits without changes. A fork containing newer unreleased upstream
   code is kept as-is.
2. Merges the release into `automation/upstream-sync`, starting from the fork's
   `main`. Existing manual fixes on that branch are preserved.
3. Pushes without force and creates a draft PR, or returns an existing PR to draft
   before updating it.
4. Runs the existing frontend and Rust workflows against the exact pushed commit.
   These checks run explicitly because PRs created with `GITHUB_TOKEN` do not
   trigger ordinary `pull_request` workflows.
5. Marks the PR ready only after lint, locale checks, component tests, sync script
   tests, a production frontend build, and Rust tests on macOS, Windows, and Linux
   pass. It first confirms that the PR still points to the tested commit.

Review the linked Actions run and the changes, then choose **Create a merge
commit**. Do not squash or rebase upstream-sync PRs: retaining the upstream commit
ancestry gives the next update a shared merge base. Changes never merge into
`main` automatically.

Repository setup enables Actions-created PRs and disables squash/rebase merging
in this fork, leaving merge commits as the available merge method.

If the merge conflicts, the workflow stops before pushing and lists conflicting
files in the Actions summary. If tests fail, the PR remains a draft. A newer run
reuses the same branch. Resolve conflicts explicitly; avoid accepting all of one
side, which can remove the translation or upstream fixes.

## Resolve an update locally

Configure the original remote once, then fetch both repositories:

```sh
git remote add upstream https://github.com/xingkongliang/skills-manager.git
git fetch origin
git fetch upstream --tags
git switch --track origin/automation/upstream-sync
git merge origin/main
git merge --no-ff upstream/main
```

Use a release tag instead of `upstream/main` if you want only that release.
If the automation branch has not been created, start an update branch with
`git switch -c automation/upstream-sync origin/main`. If it already exists locally,
use `git switch automation/upstream-sync` and `git merge --ff-only
origin/automation/upstream-sync` instead of `git switch --track`.

For conflicts, edit the listed files, stage them, and run `git merge --continue`.
To cancel the current merge, run `git merge --abort`. After validation, push with
`git push -u origin automation/upstream-sync`, then run **Upstream Sync** again.
To resolve before an upstream release, open a normal PR from that branch.

For your own features, create a separate branch from the fork's `main` and keep
each feature in its own commits. Keep translation changes in the Russian dictionary
where possible, and avoid unrelated formatting of upstream components.

## Validate and build

Use Node.js 22 (the same version as CI) and a Rust toolchain with Tauri prerequisites:

```sh
npm ci
npm run lint
npm test
node --test scripts/test-upstream-sync.mjs
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri:dev
```

To build a local macOS `.app` without updater signatures:

```sh
npm run tauri -- build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

The result is `src-tauri/target/release/bundle/macos/skills-manager.app`.
This local build is not notarized for public distribution.

For Node.js 26, run tests with `NODE_OPTIONS=--no-experimental-webstorage npm test`
to prevent Node's native localStorage from shadowing jsdom's implementation.
Local development uses the existing upstream application identifier and skill
storage, so it shares data with an installed upstream app.

## Publish fork releases

Fork releases use tags such as `v1.45.0-ru.1`. The first three numbers must match
`package.json`; increase the final number for another fork release of that version.
The tag suffix is also embedded in the app's version so future fork updates can be
compared correctly. Package files keep their upstream version to reduce conflicts.

After merging the release changes into `main`, publish with:

```sh
git switch main
git pull --ff-only origin main
git tag -a v1.45.0-ru.1 -m 'Russian fork release 1.45.0-ru.1'
git push origin v1.45.0-ru.1
```

Use a new tag for each version. To retry an existing tag, run **Actions → Fork
Release → Run workflow** with that tag. The workflow produces installers for all
five upstream desktop targets:

| Target | Installers |
| --- | --- |
| macOS Apple Silicon | DMG |
| macOS Intel | DMG |
| Windows x64 | NSIS EXE and MSI |
| Linux x64 | DEB, RPM and AppImage |
| Linux ARM64 | DEB, RPM and AppImage |

Each target also includes a standalone CLI binary. macOS images are mounted and
their application signatures and versions are verified. Collection rejects missing
or empty files; publication requires all 15 installers and CLI binaries and creates
SHA-256 checksums for them. Frontend, release-script and cross-platform Rust checks
must pass before publication. Windows MSI receives a numeric version such as
`1.45.0.2` for `1.45.0-ru.2`, while the application retains the full fork version.
Linux ARM64 uses a native ARM64 runner. The workflow uses
`GITHUB_TOKEN` and needs no signing secrets. The inherited **Prepare Release** and
**Build & Release** workflows run only in the original repository.

To build a local Apple Silicon DMG for the same fork version:

```sh
npm run tauri -- build --bundles dmg --config src-tauri/tauri.fork.conf.json --config '{"version":"1.45.0-ru.1"}'
```

Find it in `src-tauri/target/release/bundle/dmg/`. The app inside is signed ad hoc;
it is not notarized by Apple. A downloaded copy may need **Open Anyway** in macOS
Privacy & Security after verifying its source. Do not disable Gatekeeper.

## Application binary updates

Source sync and installed-app updates are separate. This fork checks only
`exorich-lab/skills-manager` releases and treats an empty release list as no update.
The updater endpoint list is empty, so a fork build cannot install the author's
binary over the Russian version. Published fork releases are offered as manual
downloads.

The fork release workflow supports installers for macOS, Windows and Linux without
signing credentials. macOS uses an ad hoc signature; Windows installers are unsigned.
For notarized macOS distribution, configure your own
Apple signing credentials and notarization steps. Before enabling in-app
installation, replace the inherited updater public key
with your own and add your fork's `latest.json` endpoint in
`src-tauri/tauri.conf.json`. The in-app install button becomes available on macOS
and Windows when an updater endpoint is configured.
