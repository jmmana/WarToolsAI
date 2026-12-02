<div align="center">

<img src="docs/assets/wartoolsai-banner.svg" width="100%" alt="WarToolsAI by WarlockCode">

[![License: MIT](https://img.shields.io/badge/License-MIT-37a78d)](LICENSE)
[![Estado: Workbench TS/Node Activo](https://img.shields.io/badge/Workbench-50%2F50%20Tools%20Implementadas-37a78d)](docs/roadmap.md)
[![Entorno: Node.js 22 + TypeScript](https://img.shields.io/badge/Runtime-Node.js%2022%20%2B%20TS-5d71bf)](WarToolsAI.md)
[![GitHub issues](https://img.shields.io/github/issues/jmmana/WarToolsAI)](https://github.com/jmmana/WarToolsAI/issues)

**Kit modular de herramientas para agentes de IA con política Default-Off.**

[English](README.md) · [Español](README.es.md) · [Hoja de ruta](docs/roadmap.md) · [Arquitectura](docs/architecture.md) · [Modelo de seguridad](docs/security-model.md) · [Contribuir](CONTRIBUTING.md)

</div>

---

## Resumen

Cargar decenas de esquemas innecesarios en la ventana de contexto de un agente degrada la precisión al seleccionar herramientas, incrementa el consumo de tokens por turno y amplía la superficie de ataque. **WarToolsAI** aplica una arquitectura **Zero-By-Default (`defaultState: "off"`)** sobre 50 herramientas deterministas organizadas por dominio (`dominio.accion`).

Ninguna herramienta se expone ni puede ejecutarse salvo que se habilite explícitamente mediante un preset, un selector de dominio (`time.*`) o un nombre exacto (`time.now`). Toda invocación devuelve un sobre JSON uniforme (`ok`, `tool`, `data`, `error`, `meta`).

---

## Estado Actual de Implementación

| Componente | Estado | Detalles |
| --- | --- | --- |
| **Especificación Técnica y Contratos** | Completo | Catálogo de 50 issues, presets y modelo de seguridad ([WarToolsAI.md](WarToolsAI.md)) |
| **Runtime y Workbench TypeScript / Node.js** | Implementado (50 / 50) | Las 50 herramientas (#01–#50), política Default-Off, store de sesión, FS sandboxed e interfaz web |
| **Servidor MCP (`stdio` / HTTP SSE)** | Planificado | Transporte MCP sobre el registro activo |
| **SDK Python (`warlockcode-wartools-ai`)** | Planificado | Objetivo: PyPI (`>= 3.10`, Pydantic v2) |
| **SDK .NET (`WarlockCode.WarToolsAI`)** | Planificado | Objetivo: NuGet (`net8.0`, `net9.0`, `netstandard2.0`) |

---

## Inicio Rápido (Workbench y API)

Ejecuta el runtime TypeScript/Node.js, el playground interactivo de las 50 herramientas y el visor de documentación:

```bash
npm install
npm run dev
```

El servidor escucha en `http://0.0.0.0:3000`. Comandos disponibles:

```bash
npm run build   # Compila el frontend para producción
npm run lint    # Ejecuta ESLint y verificación de tipos TypeScript (tsc --noEmit)
npm start       # Inicia el servidor Express en modo producción (puerto 3000)
```

### Endpoints HTTP

| Método | Ruta | Propósito |
| --- | --- | --- |
| `GET` | `/api/catalog` | Devuelve metadatos y contratos de las 50 herramientas |
| `POST` | `/api/tools/definitions` | Exporta esquemas JSON únicamente de las herramientas habilitadas |
| `POST` | `/api/tools/execute` | Ejecuta una herramienta bajo la configuración enviada y devuelve el sobre estándar |
| `GET` | `/api/session` | Inspecciona KV store, scratchpad, checkpoints y trazas de sesión |
| `POST` | `/api/session/reset` | Reinicia el estado en memoria de la sesión |
| `GET` | `/api/docs/:docId` | Obtiene los documentos Markdown originales del repositorio |

---

## Activación Explícita y Presets

El registro inicia con **0 herramientas activas**. Activa capacidades mediante `wartools.config.json`, variables de entorno, presets o selectores explícitos:

```json
{
  "defaultState": "off",
  "enable": ["time.now", "kv.get", "kv.set", "scratchpad.*"],
  "security": {
    "fsRoot": "./workspace",
    "httpAllowDomains": ["example.com", "api.github.com"],
    "maxOutputChars": 16000,
    "timeoutMs": 10000
  }
}
```

Presets disponibles (ver [docs/presets.md](docs/presets.md)):

| Preset | Selectores | Caso de uso |
| --- | --- | --- |
| `none` | *(ninguno)* | Estado por defecto. Cero herramientas expuestas. |
| `minimal` | `time.now`, `kv.get`, `kv.set`, `scratchpad.add_note` | Asistentes ligeros con reloj y notas rápidas. |
| `agent-core` | `time.*`, `scratchpad.*`, `kv.*` | Agentes autónomos multi-paso con plan de trabajo y memoria de sesión. |
| `research` | `time.now`, `web.*`, `text.chunk`, `scratchpad.*` | Consulta web con allowlist, fragmentación y síntesis. |
| `data-ops` | `json.*`, `csv.*`, `text.*`, `math.*` | Transformación de JSON/CSV y aritmética determinista. |

---

## Catálogo de Herramientas (50 / 50 en Node/TS)

| Prioridad | Progreso | Dominios y Capacidades | Ejemplos |
| --- | --- | --- | --- |
| **P0** | 12 / 12 | Reloj, memoria clave-valor y cuaderno de trabajo | `time.now`, `time.diff`, `kv.set`, `scratchpad.set_plan` |
| **P1** | 12 / 12 | Acceso web controlado, JSON y procesamiento de texto | `web.fetch_markdown`, `json.repair`, `json.validate`, `text.chunk` |
| **P2** | 14 / 14 | Aritmética AST segura, CSV, archivos en sandbox y PII | `math.eval`, `csv.filter_aggregate`, `fs.read_file`, `text.redact_pii` |
| **P3** | 8 / 8 | Criptografía, UUIDv7/ULID, JWT y seguridad defensiva | `crypto.hash`, `encoding.jwt_inspect`, `security.url_inspect`, `state.checkpoint` |
| **P4** | 4 / 4 | Descubrimiento, extracción de tablas, reportes y trazas | `catalog.search`, `doc.extract_tables`, `doc.to_markdown_report`, `trace.log_event` |

Consulta el detalle issue por issue en [docs/roadmap.md](docs/roadmap.md).

---

## Convención de Respuesta Estándar

Toda invocación devuelve un sobre uniforme en éxito o error controlado:

```json
{
  "ok": true,
  "tool": "time.now",
  "data": {
    "iso": "2026-12-01T19:30:00-05:00",
    "unixMs": 1796171400000,
    "date": "2026-12-01",
    "time": "19:30:00",
    "weekday": "Tuesday",
    "timezone": "America/Bogota"
  },
  "error": null,
  "meta": {
    "durationMs": 1,
    "truncated": false
  }
}
```

---

## Arquitectura y Seguridad

- **Política Default-Off:** La activación se valida antes de despachar cualquier herramienta.
- **Aislamiento de Archivos:** Las herramientas `fs.*` validan rutas reales con `realpath` dentro de `./workspace` y bloquean traversal (`../`).
- **Control de Red y SSRF:** Las herramientas `web.*` exigen coincidencia en `httpAllowDomains`, verifican resolución DNS frente a redes privadas/loopback y validan cada redirección.
- **Evaluación Segura:** `math.eval` utiliza un parser AST recursivo dedicado sin `eval` ni ejecución dinámica.

Consulta los detalles en [docs/architecture.md](docs/architecture.md) y [docs/security-model.md](docs/security-model.md).

---

## Contribuir y Licencia

Revisa [CONTRIBUTING.md](CONTRIBUTING.md) y elige un objetivo pendiente de lenguaje o transporte en [docs/roadmap.md](docs/roadmap.md). Reporta vulnerabilidades de forma privada siguiendo [SECURITY.md](SECURITY.md).

Publicado bajo la [Licencia MIT](LICENSE) por **WarlockCode**.
