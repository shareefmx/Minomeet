# Contributing to Minomeet

Thank you for contributing to Minomeet! Application development is centered in `frontend/` (Next.js 14 frontend and Tauri v2 Rust backend).

## Before You Start

- Search open and closed issues and pull requests before starting new work.
- Discuss substantial features, architectural changes, and large refactors in an issue before implementation. Straightforward bug fixes and documentation corrections can go directly to a focused PR.
- Keep each PR focused on one specific feature or fix.

## Development Workflow

### Branch Strategy

- `main` - Production branch
- Feature branches should be branched directly from `main`

### Getting Started

1. Fork the repository
2. Clone your fork:

   ```bash
   git clone https://github.com/YOUR_USERNAME/Minomeet-Desktop-Application.git
   cd Minomeet-Desktop-Application
   ```

3. Add the original repository as upstream:

   ```bash
   git remote add upstream https://github.com/shareefmx/Minomeet-Desktop-Application.git
   ```

4. Create a new branch:

   ```bash
   git checkout -b feature/your-feature-name
   ```

### Development Process

1. Create a new branch for each feature/fix
2. Make your changes
3. Write or update tests as needed
4. Run relevant checks (`pnpm build` and `cargo check`)
5. Update documentation if necessary

### Issue Creation

Use [GitHub Issues](https://github.com/shareefmx/Minomeet-Desktop-Application/issues/new) for bug reports and feature requests. For bugs, provide the app version, OS and architecture, reproduction steps, and expected versus actual behavior.

### Pull Request Process

1. Open a focused PR from your feature branch to `main`.
2. Link related issues or discussions when applicable.
3. Review your own changes and verify that `pnpm build` and `cargo check` pass without warnings.
4. Request review and address feedback.

## Code Style

- Follow existing code style and patterns across Next.js and Rust
- Avoid unnecessary external dependencies
- Use meaningful variable, component, and function names
- Add concise comments for complex audio/neural logic
- Write clear commit messages adhering to Conventional Commits

## Commit Message Format

```
<type>(<scope>): <subject>

<body>

<footer>
```

Types:
- `feat`: New feature
- `fix`: Bug fix
- `docs`: Documentation changes
- `style`: Code style changes
- `refactor`: Code refactoring
- `test`: Adding/updating tests
- `chore`: Maintenance tasks

## Development Resources

- [Build instructions](docs/BUILDING.md)
- [Linux build instructions](docs/building_in_linux.md)
- [GPU acceleration guide](docs/GPU_ACCELERATION.md)
- [Architecture overview](docs/architecture.md)

## License

By contributing, you agree that your contributions will be licensed under the project's MIT License.
