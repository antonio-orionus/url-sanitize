## Shell command wrapper

This repo prefers `rtk` as a token-optimized shell command proxy.

Bootstrap exception: before using `rtk`, check whether it is available:

```bash
command -v rtk
```

If available, prefix repo shell commands with `rtk`. If unavailable, run commands directly and mention that `rtk` was not found.

@/home/anton/projects/url-sanitize/RTK.md

# url-sanitize — agent context

ClearURLs-compatible URL tracking cleanup toolkit. Removes tracking parameters and unwraps tracking redirects from TypeScript, Rust, npm CLI, native binaries, and Python wrapper surfaces.

## Package layout

```
packages/
  core/        @url-sanitize/core        pure algorithm, zero deps, MIT
  clearurls/   @url-sanitize/clearurls   ClearURLs catalog + pre-compiled sanitize(), LGPL-3.0 data
  adguard/     @url-sanitize/adguard     AdGuard catalog, GPL-3.0 data, opt-in
  brave/       @url-sanitize/brave       Brave catalog, MPL-2.0 data
  firefox/     @url-sanitize/firefox     Firefox catalog, MPL-2.0 data
  merged/      @url-sanitize/merged      default catalog (ClearURLs + Brave + Firefox), MIT
  cli/         @url-sanitize/cli         pure TypeScript npm CLI, MIT
  fetch/       @url-sanitize/fetch       runtime ClearURLs fetch + hash pinning, MIT
site/          playground on GitHub Pages (private, never published)
crates/
  url-sanitize-core/                    Rust implementation
  url-sanitize/                         native CLI with embedded catalog
python/
  url_sanitize/                         PyPI wrapper around native CLI / PATH binary
sources/
  clearurls/   upstream sync script (pnpm sync:clearurls)
docs/          threat model, license model, roadmap, compat notes
```

## Common workflows

```bash
pnpm install                  # install all workspace deps
pnpm sync:clearurls           # fetch + SHA256-verify upstream rules → packages/clearurls/data/
pnpm build                    # vp pack all packages (must run before typecheck)
pnpm test                     # vp test run
pnpm lint                     # vp check: format, lint and type check (also sorts imports)
pnpm format                   # vp check --fix
pnpm typecheck                # tsc --noEmit across all packages
cargo fmt --all --check       # Rust formatting check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace        # Rust conformance + unit tests
cargo package -p url-sanitize-core
cargo package -p url-sanitize
```

Pre-push hook runs: `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, and `cargo package -p url-sanitize-core --allow-dirty`.

## Key conventions

- **Toolchain**: Vite+ (`vp`), configured in the root `vite.config.ts`: Oxfmt formats, Oxlint lints with type checking, Vitest runs tests (import from `vite-plus/test`). Not Biome, ESLint or Prettier. Run `pnpm lint` to check, `pnpm format` to fix.
- **Build**: `vp pack` (tsdown; ESM only, `.d.ts` emitted), configured in each package's `vite.config.ts`. `dist/` is gitignored, included in npm via `"files"`.
- **Test runner**: `vp test`. Single test file: `pnpm exec vp test run packages/core/test/sanitize.test.ts`
- **Imports**: sorted by the formatter. Use `.js` extensions in source imports.
- **Hooks**: `.vite-hooks/` (pre-commit runs `vp staged`, pre-push runs `scripts/pre-push.sh`); `pnpm install` enables them through `vp config`, after `scripts/prepare-hooks.mjs` drops the husky `core.hooksPath` that older clones still carry.
- **Versions**: npm packages, Rust workspace, and PyPI wrapper version-bump together on every release.
- **Roadmap**: `docs/roadmap.md` is canonical. Do not recreate `PLAN.md`.
- **npm native packages**: intentionally not used in v0.2. They create one package/trusted-publisher setup per platform. Keep npm CLI pure TypeScript unless this tradeoff is explicitly reopened.

## Publishing

Publish is automated from version-bump PRs and `v*` tags:

- npm packages use npm trusted publishing (OIDC).
- crates.io uses `rust-lang/crates-io-auth-action` trusted publishing.
- PyPI uses trusted publishing with the `pypi` GitHub environment.
- GitHub Releases receive native archives, SHA256SUMS, and installer scripts for Linux x64/ARM64, macOS Apple Silicon/Intel, and Windows x64.
- Homebrew and Scoop metadata are rendered from the published `SHA256SUMS` and pushed to the configured tap/bucket repos.
- `publish-winget` opens a PR on `microsoft/winget-pkgs` with the `WINGET_TOKEN` secret (classic token, `public_repo`); if it expires, replace the secret and re-run the job.
- Public release smoke verifies npm, crates.io, PyPI, GitHub Release assets, Homebrew, and Scoop after publishing.

No long-lived registry token should be required after trusted publishers are configured.

> **First publish of a NEW package needs a manual bootstrap.** OIDC trusted publishing cannot create a package name that has zero published versions — the trusted-publisher binding is per-package and does not exist yet. The automated release will fail with `npm error 404 ... could not be found or you do not have permission` (npm) or the equivalent on crates.io/PyPI. Before relying on CI/CD for a brand-new package, publish v1 manually once, then configure its trusted publisher on the registry. See [Adding a new package](#adding-a-new-package).
>
> After the manual publish, registry propagation lags ~minutes. Re-running CI too soon makes the "already published; skipping" guard miss and retry the publish, which then fails with `403 cannot publish over the previously published versions`. Wait for propagation, then re-run.

```bash
# bump versions in packages/*/package.json, Cargo.toml, Cargo.lock, pyproject.toml
git commit -m "release: vX.Y.Z"
git push
# After main CI passes, .github/workflows/auto-tag.yml creates vX.Y.Z and dispatches release.yml.
```

`release.yml` also supports manual dispatch from an existing `v*` tag for recovery, but normal releases should go through the version-bump PR path. Tags pushed with `GITHUB_TOKEN` do not trigger another tag-push workflow automatically, so `auto-tag.yml` explicitly dispatches `release.yml`.

## Architecture

`compileSanitizer(catalog, opts?) → Sanitizer` — factory pattern. Compiles all RegExp at factory time. Call once at module init, reuse the returned function.

`@url-sanitize/clearurls` exports `sanitize` (pre-compiled with default options) for one-import usage:
```ts
import { sanitize } from '@url-sanitize/clearurls';
```

Result is a discriminated union: `{ kind: 'unchanged' } | { kind: 'cleaned', strippedParams, matchedRules } | { kind: 'redirected', via } | { kind: 'blocked', via }`

## Daily sync

`.github/workflows/sync-clearurls.yml` runs at 04:17 UTC, bumps the patch version and regenerates the catalogs, conformance corpus and `Cargo.lock` on change, opens a PR, auto-merges via squash. Once main CI passes, `auto-tag.yml` tags and releases. No manual action needed.

It opens the PR and enables auto-merge with the `SYNC_TOKEN` secret, a fine-grained personal access token scoped to this repository with **Contents** and **Pull requests** read/write. `GITHUB_TOKEN` does not work here: the PR's checks then wait for manual approval, and the merge it makes starts no `ci` run on `main`, so nothing is tagged. If `SYNC_TOKEN` expires, the sync fails at "Require SYNC_TOKEN" or at "Open PR"; replace the secret and re-run the workflow.

## Adding a new package

1. Create `packages/<name>/` with `package.json` (`"name": "@url-sanitize/<name>"`, `"publishConfig": { "access": "public" }`)
2. Add `tsconfig.json` extending `../../tsconfig.base.json`
3. Add `"build": "vp pack"` and a `vite.config.ts` with a `pack` block (copy one from another package)
4. Add `"files": ["dist"]`
5. `pnpm install` to link workspace
6. **Bootstrap the first publish manually — do this BEFORE the release CI runs for this package.** OIDC trusted publishing cannot create a name with zero published versions (see [Publishing](#publishing)). Once:

   ```bash
   pnpm build
   npm login                                                          # account with @url-sanitize scope access
   pnpm --filter "@url-sanitize/<name>" pack --pack-destination "$PWD/npm-packages"
   npm publish "$PWD"/npm-packages/url-sanitize-<name>-*.tgz --access public
   ```

   Then on npmjs.org open the package → **Settings → Trusted Publisher** and add the GitHub Actions publisher (repo `antonio-orionus/url-sanitize`, workflow `release.yml`) to match the existing packages. After that, every release publishes via OIDC automatically.

## Non-goals

No browser extension UI, HTTP interception, DNS blocking, or telemetry. See `docs/non-goals.md`.
