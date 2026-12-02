# Contributing to WarToolsAI

1. Pick a [tool issue](https://github.com/jmmana/WarToolsAI/issues) and read its input and output contract.
2. Discuss ambiguous behavior in the issue before changing the contract.
3. Branch from main. Keep the pull request focused on the linked issue.
4. For SDK work, add shared contract cases for success, invalid input and disabled tools. Add boundary cases for time zones, state isolation or sandbox rules where applicable.
5. Record which SDKs pass the shared cases in the pull request and update the catalog when the contract changes.

Report vulnerabilities through the process in [SECURITY.md](SECURITY.md).
