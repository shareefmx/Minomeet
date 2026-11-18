# Minomeet Privacy Policy

*Last updated: [Current Date]*

## Our Privacy-First Commitment

Minomeet is built on the principle that your meeting data should remain private and under your control. This privacy policy explains how we handle data in our open-source meeting assistant.

## Data Processing Philosophy

### Local-First Processing
- **Meeting transcription**: Processed entirely on your device using local Whisper models
- **Audio recordings**: Never transmitted to external servers
- **Meeting content**: Remains on your infrastructure
- **AI summaries**: Generated locally or through your chosen LLM provider

Official builds may fetch seasonal assets from minomeet.ai.

### Your Data Ownership
- You own all meeting data, transcripts, and recordings
- Data is stored locally on your device
- No vendor lock-in - export your data anytime
- Complete control over data retention and deletion

## Usage Analytics & Telemetry

### Zero Remote Telemetry Guarantee
Minomeet does not transmit usage data, telemetry events, or device fingerprints to any third-party analytics provider. All telemetry libraries (such as PostHog) have been completely removed from the desktop application runtime.

- **No Remote Trackers**: Zero network calls to remote analytics or event logging endpoints.
- **Local Diagnostics Only**: Diagnostic metrics (such as local transcription duration or error states) exist exclusively within local in-memory session logs on your workstation and are never transmitted externally.
- **Zero Third-Party SDKs**: No trackers, cookies, or remote surveillance modules exist in the codebase.

### What We NEVER Collect
We never collect, monitor, or transmit:
- ❌ Meeting content, transcripts, or recordings
- ❌ Personal information or identifiable data
- ❌ File names, meeting titles, or database records
- ❌ Audio data, speech waveforms, or voice patterns
- ❌ Participant names or contact information
- ❌ LLM prompts, conversations, or AI-generated summaries

## Third-Party Services

### LLM Providers (Optional & User-Configured)
If you configure external cloud LLM providers in Settings:
- **Anthropic Claude**: Subject to Anthropic's privacy policy
- **OpenAI**: Subject to OpenAI's privacy policy
- **Google Gemini**: Subject to Google's privacy policy
- **Groq**: Subject to Groq's privacy policy
- **Local Ollama**: Processed entirely on your device with 100% offline isolation



## Your Privacy Rights

### Data Control
- **Access**: View all data stored locally on your device
- **Export**: Export your data in standard formats
- **Delete**: Remove all data from your device


### Analytics Transparency
- **Open source**: Full analytics implementation available for review in our source code
- **Opt-in**: New and existing installs have analytics disabled until you turn it on
- **Questions**: Contact us for any analytics-related concerns

## Data Security

### Local Security
- Data encrypted at rest using your device's security features
- No transmission of sensitive meeting data
- Standard file system permissions protect your data

### Open Source Transparency
- Full source code available for security review
- Community-audited privacy implementations
- No hidden data collection or tracking

## Changes to This Policy

We will notify users of any material changes to this privacy policy through:
- Updates to this document in our GitHub repository
- Release notes for application updates
- In-app notifications for significant privacy changes

## Contact Us

For privacy-related questions or concerns:
- **GitHub Issues**: [Create an issue](https://github.com/shareefmx/Minomeet-Desktop-Application/issues)
- **Email**: [support@minomeet.ai](mailto:support@minomeet.ai)
- **Repository**: [shareefmx/Minomeet-Desktop-Application](https://github.com/shareefmx/Minomeet-Desktop-Application)

## Open Source Commitment

As an open-source project under MIT license, you can:
- Review our complete privacy implementation
- Modify data handling to meet your requirements
- Deploy entirely on your own infrastructure
- Contribute to privacy improvements

---

*This privacy policy applies to Minomeet v0.0.5 and later versions. For enterprise deployments, additional privacy controls may be available.*
