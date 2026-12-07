## Summary

Describe the changes in this pull request and link any related issue.

Fixes #

## Type of Change

- [ ] Bug fix (non-breaking change addressing an issue)
- [ ] New feature (non-breaking change adding functionality)
- [ ] Security or compliance fix
- [ ] Documentation or build/CI update

## Checklist

- [ ] I have read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
- [ ] My changes preserve Minomeet's privacy-first defaults and do not leak credentials or user meeting data.
- [ ] I have added or updated automated tests covering new features or bug fixes.
- [ ] Frontend checks pass (`cd frontend && pnpm exec tsc --noEmit && pnpm lint && pnpm test`).
- [ ] Rust checks pass (`cargo fmt --check && cargo clippy -p minomeet --all-targets && cargo test -p minomeet`).
- [ ] Documentation or [CHANGELOG.md](CHANGELOG.md) has been updated if user-facing behavior changed.
