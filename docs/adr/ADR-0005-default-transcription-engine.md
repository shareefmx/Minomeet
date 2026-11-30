# ADR-0005: Parakeet default with Whisper alternative

- **Status:** Observed in source; original rationale Not verified.
- **Evidence:** Frontend `defaultSettings`, onboarding/model controls, Rust model managers, and engine-specific commands.

## Observed architecture

The frontend default transcription engine is `parakeet-tdt-0.6b-v3-int8`. Whisper model selection and model-management paths remain available. The engines have distinct model download, load, and transcription commands.

## Consequences visible in code

- First-run and settings flows can guide users to the default Parakeet model while retaining Whisper alternatives.
- Model downloads require local disk and network access to the configured model host.
- Relative accuracy, performance, and hardware suitability were not benchmarked here.

## Rationale and trade-offs

Why this engine is the default, and any comparative evaluation, are Not verified from the repository.
