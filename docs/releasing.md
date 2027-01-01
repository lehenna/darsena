# Releasing Dársena

## Before

- The version, commit and tag rules are in [standards.md](standards.md); `node scripts/check-standards.mjs` passes.
- Only the owner publishes, or someone the owner asked.

## Publish

1. On a branch, set the new number in `VERSION` and in every `package.json` of the workspace. Commit:
   `chore(release): new version X.Y.Z`.
2. Merge it into `main`. [release.yml](../.github/workflows/release.yml) runs the tests, pushes
   `ghcr.io/lehenna/darsena:X.Y.Z` and `latest`, and creates the tag and the release `vX.Y.Z`.
3. Check that the release notes say what changed for who uses it, breaking changes first.

Do not create tags or releases by hand. A version already published is never published again: use a new number.
