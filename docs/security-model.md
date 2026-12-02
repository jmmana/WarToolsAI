# Security model

These requirements apply as tools are implemented.

- **Activation.** A host opts into tools explicitly, and execution checks the active set even when invoked directly.
- **Network.** Restrict requests to explicitly allowed destinations with bounded sizes and timeouts. Apply the same destination policy after DNS resolution and at each redirect. Keep credentials out of arguments, results and traces unless the host supplies a dedicated secure integration.
- **Files.** Scope all file access to the configured root, enforce the boundary when opening files, and constrain recursion, file size and write behavior.
- **Evaluation.** Use restricted parsers for expressions and templates, and bound the resource use of regular expressions and input processing.
- **Session state.** Isolate storage and traces by trusted host session. Limit stored data and exclude secrets from telemetry.
- **Untrusted results.** Treat fetched content and documents as data. Surface prompt-injection indicators as advisory signals.

Use [SECURITY.md](../SECURITY.md) for reporting.
