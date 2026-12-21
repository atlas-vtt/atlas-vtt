# Contributing

## Pick something to work on

Every open issue is on the [issue board](https://github.com/orgs/atlas-vtt/projects/1), so you can see what is free and who works on what.

- Comment `/take` on an issue to claim it; it is assigned to you. You can hold three open issues at a time. Comment `/drop` to give one back.
- An issue someone already holds is theirs: ask in the issue if you want to help.
- Open a draft pull request early and write `Fixes #<number>` in its description. The board then shows the issue as in review and closes it when the pull request is merged.
- Issues labelled `good first issue` are a good start. For anything not on the board yet, open an issue first, so nobody else starts the same work.

After your second merged pull request you are invited to the `contributors` team with the next release. Its members also label, assign and close issues, move them on the board and review pull requests.

## Making a change

1. Create a branch from `beta`. Changes reach `main` only through beta promotion, see [`.github/development.md`](.github/development.md).
2. Make your change. Coding conventions are described in [`AGENTS.md`](AGENTS.md); the short version: PIXI.js v8 (not the v7 Obsidian bundles), SCSS with Obsidian CSS variables, explicit return types, files of at most 300 lines.
3. Run `npm run check` while you work and `npm run verify` before you open the pull request, then `npm run build` and try the change in Obsidian. Lint must be clean; see [`.github/development.md`](.github/development.md#lint).
4. Open a pull request against `beta` that describes what changed and how you tested it.

## Text and translations

Write every text a user reads or hears with a key: add it to `src/app/i18n/locales/en/` and show it with `t('file.key')`, instead of writing the English into the component. You do not have to translate it; a language that lacks a key shows the English, and translations come as their own pull requests.

- A key's first segment names its file: `palette.moveTool` lives in `palette.ts` of each language's folder. The segment must be a valid identifier and no reserved word (`exportDialog`, not `export`).
- `{name}` in a text takes a value: `t('file.key', { name })`. A translation keeps the placeholders of the English text; a test checks this.
- A text that changes with a number has plural forms, `{ one: '{count} file', other: '{count} files' }` (the categories of `Intl.PluralRules`), and the value `count` picks one.
- Keep each sentence one whole text, never joined from translated pieces: languages decline and order their words differently. Join lists with `formatList`. The lint catches `t(…) + …` (`atlas/translated-pieces`) and an `Intl` formatter that is not given `getLocale()` (`atlas/intl-locale`).
- Only what is shown is translated, never keys, ids or stored data. Game system presets, the issue report and log messages stay English.
- A new language is a folder beside `locales/en/` with the same files, registered in `src/app/i18n/languages.ts` under Obsidian's language code.

## Release notes

Add player-facing changes to `changelog/Unreleased.md` as you work. Use **New**, **Improved**, **Fixed**, and **Important changes**; omit empty categories. Describe the behavior a player or GM will notice and where to find new features. Keep test counts and internal refactoring details in the pull request.

Beta builds publish the pending notes as their release notes, so keep `Unreleased.md` current while a beta cycle runs.

When preparing a stable release:

1. Move the pending notes into `changelog/<version>.md`, with the frontmatter shown below, and clear the pending entries from `Unreleased.md`. Keep the release date in `YYYY-MM-DD` format and the metadata values as unquoted single lines.
2. Run `npm version <x.y.z>`; its hook updates `manifest.json` and `versions.json` (beta versions never enter `versions.json`).
3. Run `npm run changelog:generate` and commit the generated files: `CHANGELOG.md`, `src/app/changelog/releases.json` (every release, which the website's changelog reads) and `src/app/changelog/recentReleases.json` (the recent releases Atlas bundles). `npm run changelog:check` detects stale output. Do not edit generated files directly.
4. Run typecheck, tests, `npm run build:ci`, `npm run preflight`, and `npm run release:prepare`. Preparation refuses assets from a stale build and writes `release/release-notes.md` from the same content used in the plugin.
5. Push `release/<x.y.z>` and open its pull request against `main`. Once Plugin CI on that push has passed, run **Prepare Plugin Release** in GitHub Actions on that branch and enter the matching version; the workflow refuses beta versions and any other branch. It takes the build Plugin CI tested for the selected commit and creates a draft containing the notes and three Obsidian assets. It never publishes automatically. Re-running the same commit refreshes its draft; published releases and drafts from different commits are refused.
6. Inspect the draft and attached assets, then publish it. The tag is the version without a `v` prefix. Do not publish an empty release first.
7. Merge the pull request right after publishing, with a merge commit. **Release Gate** holds it until then: Obsidian offers what the manifest on `main` names at once, so it must be installable by then.

```markdown
---
version: 0.1.7
date: 2026-09-21
title: A short description of the update
---

## New

- Describe the new capability and how to use it.

## Fixed

- Describe the problem that no longer occurs.
```

Vite regenerates the bundled notes on build and on changelog edits during watch mode. Versions newer than the installed build are excluded. Stable builds exclude `Unreleased.md`; beta builds bundle it as their own headline entry (titled "Coming in x.y.z", without a date) so testers see the pending notes in the app. Release history remains available offline through **Atlas VTT: View changelog** and Atlas settings; ordinary `npm run dev` builds do not auto-announce updates.

The announcement preferences are stored with Atlas settings. **Show changelog after updates** enables announcements; **Feature updates only** filters them to feature releases at any version (such as 0.1 → 0.2 or 1.2 → 1.3), including major-version changes, while skipping patch-only updates (such as 1.2.0 → 1.2.1). Turning the first checkbox off disables automatic announcements while preserving the feature-only preference. Manual history browsing is always available.

Acknowledgment is device/vault-local (`atlas-vtt:changelog` in Obsidian local storage), increases monotonically, and is recorded after the current notes render and the user closes the dialog. Fresh installations establish a baseline silently; existing Atlas data with no acknowledgment gets the current release once. Disabled or filtered updates advance the baseline without opening the modal, so changing the preference does not replay them. Skipping directly across a feature-release boundary still announces the update (for example, 1.2.0 → 1.3.2). Plugin unload and render failures do not acknowledge a displayed release.

Atlas VTT follows the [Obsidian plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines). Changes that add network requests must be disclosed in `README.md` and `PRIVACY.md`.

Contributions are accepted under the repository’s licence, the [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`), together with the additional permission described in the [README](README.md#credits-and-license).

Before your first pull request can be merged you need to sign the [Contributor License Agreement](CLA.md). The CLA Assistant bot comments on the pull request with the sentence to post; one signature covers all later contributions. The bot knows you by the email address your commits are written with, so that address must belong to your GitHub account (or be your GitHub `noreply` address): where the bot says you seem not to be a GitHub user, or still asks for a signature after you posted it, [add the address to your account](https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-personal-account-on-github/managing-email-preferences/adding-an-email-address-to-your-github-account) and comment `recheck`. You keep the copyright in your work. The agreement lets the maintainer also offer Atlas VTT under other licence terms, and commits him to keeping every version that includes your work open source.
