import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { WARTOOLS_CATALOG } from './src/shared/catalog.ts';
import { DEFAULT_CONFIG, resolveSelectors } from './src/shared/presets.ts';
import type { WarToolsConfig } from './src/shared/types.ts';
import { executeWarTool, getSessionSnapshot, resetSessionState } from './server/wartoolsEngine.ts';

const DOC_REGISTRY: Record<string, { path: string; title: string; category: string }> = {
  'readme-en': { path: 'README.md', title: 'README.md (English)', category: 'Overview' },
  'readme-es': { path: 'README.es.md', title: 'README.es.md (Español)', category: 'Overview' },
  spec: { path: 'WarToolsAI.md', title: 'WarToolsAI.md (Full Spec)', category: 'Specification' },
  architecture: { path: 'docs/architecture.md', title: 'docs/architecture.md', category: 'Docs' },
  presets: { path: 'docs/presets.md', title: 'docs/presets.md', category: 'Docs' },
  roadmap: { path: 'docs/roadmap.md', title: 'docs/roadmap.md', category: 'Docs' },
  security: { path: 'docs/security-model.md', title: 'docs/security-model.md', category: 'Docs' },
  contributing: { path: 'CONTRIBUTING.md', title: 'CONTRIBUTING.md', category: 'Project' },
  'security-policy': { path: 'SECURITY.md', title: 'SECURITY.md', category: 'Project' },
  license: { path: 'LICENSE', title: 'LICENSE', category: 'Project' },
  handoff: { path: 'IMPLEMENTATION_HANDOFF.md', title: 'IMPLEMENTATION_HANDOFF.md', category: 'Handoff' },
};

async function ensureWorkspaceSeed() {
  const wsDir = path.resolve(process.cwd(), 'workspace');
  await fs.mkdir(wsDir, { recursive: true });
  const readmePath = path.join(wsDir, 'notes.md');
  try {
    await fs.access(readmePath);
  } catch {
    await fs.writeFile(
      readmePath,
      '# Sandbox Workspace\n\nThis directory serves as the fsRoot sandbox (./workspace) for WarToolsAI fs.* tools.\nPath traversal outside this directory is blocked with SANDBOX_PATH_DENIED.\n',
      'utf-8',
    );
  }
}

async function startServer() {
  await ensureWorkspaceSeed();
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Serve repo docs assets cleanly
  app.use('/repo-assets', express.static(path.resolve(process.cwd(), 'docs/assets')));

  app.get('/api/catalog', (_req, res) => {
    res.json({
      total: WARTOOLS_CATALOG.length,
      tools: WARTOOLS_CATALOG,
    });
  });

  app.post('/api/tools/definitions', (req, res) => {
    const config: WarToolsConfig = {
      ...DEFAULT_CONFIG,
      ...(req.body?.config ?? {}),
      security: {
        ...DEFAULT_CONFIG.security,
        ...(req.body?.config?.security ?? {}),
      },
    };
    const activeSet = resolveSelectors(WARTOOLS_CATALOG, config.preset, config.enable);
    const definitions = WARTOOLS_CATALOG.filter((t) => activeSet.has(t.name)).map((t) => ({
      name: t.name,
      description: t.summary,
      inputSchema: t.inputSchema,
    }));
    res.json({
      activeCount: definitions.length,
      totalCount: WARTOOLS_CATALOG.length,
      definitions,
    });
  });

  app.post('/api/tools/execute', async (req, res) => {
    const tool = typeof req.body?.tool === 'string' ? req.body.tool : '';
    const input = req.body?.input && typeof req.body.input === 'object' ? req.body.input : {};
    const config: WarToolsConfig = {
      ...DEFAULT_CONFIG,
      ...(req.body?.config ?? {}),
      security: {
        ...DEFAULT_CONFIG.security,
        ...(req.body?.config?.security ?? {}),
      },
    };

    const envelope = await executeWarTool(tool, input, config);
    res.json(envelope);
  });

  app.get('/api/session', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : 'default';
    res.json(getSessionSnapshot(sessionId));
  });

  app.post('/api/session/reset', (req, res) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : 'default';
    resetSessionState(sessionId);
    res.json(getSessionSnapshot(sessionId));
  });

  app.get('/api/docs', (_req, res) => {
    res.json(
      Object.entries(DOC_REGISTRY).map(([id, meta]) => ({
        id,
        title: meta.title,
        path: meta.path,
        category: meta.category,
      })),
    );
  });

  app.get('/api/docs/:docId', async (req, res) => {
    const entry = DOC_REGISTRY[req.params.docId];
    if (!entry) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    try {
      const content = await fs.readFile(path.resolve(process.cwd(), entry.path), 'utf-8');
      res.json({ id: req.params.docId, title: entry.title, path: entry.path, content });
    } catch {
      res.status(500).json({ error: 'Could not read document' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`WarToolsAI workbench running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
