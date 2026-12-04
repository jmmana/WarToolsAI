# Contributing

1. Pick a [tool issue](https://github.com/jmmana/WarToolsAI/issues) and read its input and output contract.
2. Discuss ambiguous behavior in the issue before changing the contract.
3. Branch from `main`. Keep the pull request focused on the linked issue.
4. For SDK work, add shared contract cases (`spec/contracts/*.json`) for success, invalid input and disabled tools, plus boundary cases where applicable.
5. Record which SDKs pass the shared cases in the pull request and update the catalog when the contract changes.

Verify locally:

```bash
npm run sync:check    # manifest <-> contracts <-> Node/Python/.NET parity
npm run build:node
npm run test:node
npm run test:python
dotnet test packages/dotnet/WarToolsAI.slnx -c Release
```

The source of truth is `spec/registry-manifest.json`; this site's [catalog](catalog.md) is generated from it. Report vulnerabilities as described in [SECURITY.md](https://github.com/jmmana/WarToolsAI/blob/main/SECURITY.md).
