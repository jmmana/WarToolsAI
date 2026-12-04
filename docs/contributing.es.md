# Contribuir

1. Elige un [issue de herramienta](https://github.com/jmmana/WarToolsAI/issues) y lee su contrato de entrada y salida.
2. Discute en el issue cualquier comportamiento ambiguo antes de cambiar el contrato.
3. Ramifica desde `main`. Mantén el PR enfocado en el issue enlazado.
4. Para trabajo en SDK, agrega casos de contrato compartidos (`spec/contracts/*.json`) de éxito, entrada inválida y herramienta deshabilitada, más casos límite cuando apliquen.
5. Indica en el PR qué SDK pasan los casos compartidos y actualiza el catálogo si el contrato cambia.

Verifica en local:

```bash
npm run sync:check    # manifiesto <-> contratos <-> paridad Node/Python/.NET
npm run build:node
npm run test:node
npm run test:python
dotnet test packages/dotnet/WarToolsAI.slnx -c Release
```

La fuente de verdad es `spec/registry-manifest.json`; el [catálogo](catalog.md) de este sitio se genera desde ahí. Reporta vulnerabilidades según [SECURITY.md](https://github.com/jmmana/WarToolsAI/blob/main/SECURITY.md).
