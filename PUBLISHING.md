# Publishing Neel Browser to GitHub

Repository: `https://github.com/saiautog/neel-browser`

> Do not push, tag, or publish a release until you have explicit approval.

## Check the remote

```powershell
git remote -v
```

If no `origin` exists, add it once:

```powershell
git remote add origin https://github.com/saiautog/neel-browser.git
```

After approval, push the branch:

```powershell
git branch -M main
git push -u origin main
```

GitHub will ask for sign-in the first time. Use your GitHub username and a personal access token (not your account password) if prompted.

## Publishing a release

After the branch is pushed and the release is approved:

```powershell
git tag v1.1.0
git push origin v1.1.0
```

Pushing the `v1.1.0` tag starts `.github/workflows/release-installers.yml`. When it finishes, open the repository's **Releases** page, review the generated draft release and installers, then publish it.

Neel Browser's Settings → Desktop App → **Check for updates** reads that published release. Until a release exists, it correctly reports that no published release was found.
