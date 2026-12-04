# Docker

Run the MCP server from GitHub Container Registry, no Node install needed:

```bash
docker run -i --rm ghcr.io/jmmana/wartools-ai --preset minimal
```

Claude Code: `claude mcp add wartools -- docker run -i --rm ghcr.io/jmmana/wartools-ai --preset minimal`

Tags: `X.Y.Z`, `X.Y` and `latest`, for `linux/amd64` and `linux/arm64`. The image runs as a non-root user and bundles `registry-manifest.json`.

To enable filesystem tools, mount a directory:

```bash
docker run -i --rm -v "$PWD/workspace:/workspace" ghcr.io/jmmana/wartools-ai \
  --enable "time.*,fs.read_file" --fs-root /workspace
```

Build locally: `docker build -t wartools-ai .`
