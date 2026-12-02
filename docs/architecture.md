# Architecture

The planned runtime separates tool metadata, activation, validation, execution, and transport. A registry holds descriptors and handler references. Registration has zero tools active by default. The host resolves explicit names, domain selectors and presets before building the active tool list. Disabled or unknown tools return a controlled error. Implementations load when needed and use the same public contract from SDK and MCP.

```mermaid
flowchart TD
    A["CLI, environment, config, SDK"] --> B["Activation policy"]
    C["Tool catalog"] --> B
    B --> D["Active registry"]
    D --> E["SDK"]
    D --> F["MCP"]
    E --> G["Validation and lazy dispatch"]
    F --> G
    G --> H["Tool handler and result envelope"]
```

The first delivery targets time, key-value storage and scratchpad tools. State belongs to the host's session. Contract fixtures will cover envelope shape and consistent behavior across .NET, Python and TypeScript. Availability and publication depend on implementation and contract tests in each runtime.

See the [technical specification](../WarToolsAI.md) and [preset definitions](presets.md).
