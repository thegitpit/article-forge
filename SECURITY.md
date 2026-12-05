# Security Policy

## Reporting a Vulnerability

Article Forge runs locally in your browser with no backend, telemetry, or external network requests (`connect-src 'none'`), and exports self-contained HTML/JSON/ZIP review files. Security issues we care most about include:

- Cross-site scripting (XSS) or HTML injection in the editor, preview, or exported HTML review bundle
- Path traversal or unsafe file handling in `demo/serve.mjs` or packaging scripts
- Violations of the offline / zero-external-requests boundary

Please **do not** open a public GitHub issue for security vulnerabilities. Instead, report them privately using **GitHub Private Vulnerability Reporting** under the **Security** tab of this repository.

Include:
- A description of the issue and its impact
- Reproduction steps (and sample draft/file if applicable)
- Browser and Node.js versions

You can expect an acknowledgment within 7 days.
