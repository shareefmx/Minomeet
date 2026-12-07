## Summary

Describe the changes in this pull request and link any related issue.

Fixes #

## Type of Change

- [ ] Bug fix (non-breaking change addressing an issue)
- [ ] New feature (non-breaking change adding functionality)
- [ ] Security or compliance fix
- [ ] Documentation or build/CI update

## Checklist

- [ ] I have read [CONTRIBUTING.md](CONTRIBUTING.md), [docs/CODE_REVIEW.md](docs/CODE_REVIEW.md), [docs/CODING_STANDARDS.md](docs/CODING_STANDARDS.md), and [SECURITY.md](SECURITY.md).
- [ ] All significant security, privacy, correctness, accessibility, and licensing review checklist items ([docs/CODE_REVIEW.md](docs/CODE_REVIEW.md)) have been addressed.
- [ ] All commits in this PR include a Developer Certificate of Origin sign-off (`git commit -s`).
- [ ] My changes preserve Minomeet's privacy-first defaults and do not leak credentials or user meeting data.
- [ ] All new/modified source files include valid `SPDX-FileCopyrightText` and `SPDX-License-Identifier` headers (`node scripts/check-licensing.mjs` passes), preserving any third-party notices cleanly.
- [ ] I have added or updated automated regression/feature tests per [docs/TESTING_POLICY.md](docs/TESTING_POLICY.md).
- [ ] Frontend checks pass (`cd frontend && pnpm exec tsc --noEmit && pnpm lint && pnpm test`).
- [ ] Rust checks pass (`cargo fmt --check && cargo clippy -p minomeet --all-targets && cargo test -p minomeet`).
- [ ] Documentation verification passes (`node scripts/check-docs.mjs`) and [CHANGELOG.md](CHANGELOG.md) / docs have been updated if behavior changed.
