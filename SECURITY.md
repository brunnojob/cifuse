# Security

Do not report live secrets in public issues. For a vulnerability, use GitHub's private vulnerability reporting if enabled; otherwise email contato@brunnodev.store with a minimal sanitized reproducer. Do not include credentials or full private logs.

Treat filenames, paths, metadata, source patches and in-memory results as sensitive. Exported reports omit log context and source lines. Untrusted logs and pull requests may influence heuristics. Never use them to choose a validation command or a privileged checkout. Keep Git config, local tooling and credentials under operator control. Use a clean, isolated runner for opt-in execution. Read docs/LIMITATIONS.md before sharing them. CIFuse never executes log content. Supported version: latest 0.2.x release. Use a reviewed full commit SHA when consuming the Action. Explicit CLI validation executes trusted project code; it is not a security sandbox.
