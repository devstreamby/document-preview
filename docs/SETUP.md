# GitHub setup — `@devstreamby/document-preview`

Repo: [devstreamby/document-preview](https://github.com/devstreamby/document-preview) (source may be public).  
**npm package on GitHub Packages stays Private** — consumers always authenticate.  
CI: GitHub Actions. Registry: `npm.pkg.github.com`.

Scope `@devstreamby` matches the GitHub owner `devstreamby` (required by GitHub Packages).

## Steps

### 1. CI

Push/PR → workflow **CI** (typecheck + build).

### 2. Publish a version

1. Confirm `"version"` in `package.json`.
2. Merge to `master`.
3. GitHub → Releases → Draft → tag `vX.Y.Z` → Publish release.
4. Actions → **Publish** should succeed.
5. Confirm Packages shows `@devstreamby/document-preview` (keep **Private**).

### 3. Consume in an app

Grant the consumer access: org/repo package permissions, or use a PAT with `read:packages`.

`.npmrc`:

```ini
@devstreamby:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

`package.json`:

```json
"@devstreamby/document-preview": "0.1.7"
```

```bash
cd /path/to/consumer-app
export GITHUB_TOKEN="<PAT with read:packages>"
npm install
```

CI: put the same token in a secret (e.g. `GH_PACKAGES_TOKEN`) and write `.npmrc` in the job before `npm ci`.
