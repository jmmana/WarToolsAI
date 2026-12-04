# Docker

Ejecuta el servidor MCP desde GitHub Container Registry, sin instalar Node:

```bash
docker run -i --rm ghcr.io/jmmana/wartools-ai --preset minimal
```

Claude Code: `claude mcp add wartools -- docker run -i --rm ghcr.io/jmmana/wartools-ai --preset minimal`

Tags: `X.Y.Z`, `X.Y` y `latest`, para `linux/amd64` y `linux/arm64`. La imagen corre sin root e incluye `registry-manifest.json`.

Para habilitar herramientas de archivos, monta un directorio:

```bash
docker run -i --rm -v "$PWD/workspace:/workspace" ghcr.io/jmmana/wartools-ai \
  --enable "time.*,fs.read_file" --fs-root /workspace
```

Construir en local: `docker build -t wartools-ai .`
