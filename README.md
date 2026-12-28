# elp-router — Ely Packages registry

Automatic package index for Ely. The static site in `site/` lists packages
scanned from GitHub repositories tagged with the `ely-package` topic.

## Publishing a package

1. Create a public GitHub repository.
2. Add `module.json` in the repository root.
3. Add the topic `ely-package` to the repository.
4. Tag a release:

   ```bash
   git tag v1.0.0
   git push --tags
   ```

5. Wait up to 6 hours, or run **Actions → scan-registry → Run workflow**.

Your package will be installable as:

```bash
elp add @owner/repo
```

If the bare name is free:

```bash
elp add repo-name
```

No pull requests are required.

## Site

`site/index.html` — package list with search.
`site/package.html?repo=<url>` — package page with versions, install commands and README.

The design shares tokens and shell styles with the main Ely site
(`ely-language.github.io`): `assets/css/tokens.css`, `base.css`, `shell.css`,
and the same logo (`Ely.png`).

## Development

```bash
node scripts/build-site.mjs   # copies site/ + index.json + names.json into dist/
```

Preview locally from `dist/` with any static server.