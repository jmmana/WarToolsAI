# Security Model

WarToolsAI enforces defense-in-depth across every runtime implementation:

1. **Default-Off Execution Policy**: Calling any disabled tool immediately returns `ok: false` with `error.code = "TOOL_DISABLED"`.
2. **Filesystem Sandboxing (`fs.*`)**:
   - All paths are resolved relative to canonical `fsRoot`.
   - `../` traversal, absolute paths, and symlink targets pointing outside `fsRoot` (verified via `realpath`) are rejected with `SANDBOX_PATH_DENIED`.
3. **Outbound Web SSRF Protection (`web.*`)**:
   - Only `http:` and `https:` protocols are permitted (`UNSUPPORTED_PROTOCOL`).
   - Targets must match `security.httpAllowDomains` and not match `security.httpBlockDomains` (`DOMAIN_NOT_ALLOWED`).
   - Literal and DNS-resolved private, loopback, and link-local IP addresses are blocked (`PRIVATE_NETWORK_BLOCKED`).
   - Redirects (`3xx`) are handled manually and re-validated at every hop.
   - Request timeouts return structured `TIMEOUT` errors.
4. **AST-Only Math (`math.eval`)**:
   - Uses a recursive-descent parser with no `eval()` or dynamic code execution (`EXPRESSION_ERROR`, `DIVISION_BY_ZERO`).
5. **Bounded Outputs**:
   - Every response tracks `meta.truncated` against `security.maxOutputChars`.
