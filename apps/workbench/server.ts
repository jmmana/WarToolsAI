import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { executeWarTool, getSessionSnapshot, resetSessionState } from './server/wartoolsEngine.ts';
import { TOOL_CATALOG } from './src/shared/catalog.ts';
import { DEFAULT_CONFIG, PRESET_DEFINITIONS, resolveActiveTools } from './src/shared/presets.ts';
import type { WarToolsConfig } from './src/shared/types.ts';

const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const DOC_REGISTRY: Array<{ id: string; title: string; file: string }> = [
  { id: 'readme', title: 'README (EN)', file: 'README.md' },
  { id: 'readme-es', title: 'README (ES)', file: 'README.es.md' },
  { id: 'handoff', title: 'Implementation Handoff', file: 'IMPLEMENTATION_HANDOFF.md' },
  { id: 'architecture', title: 'Architecture', file: 'docs/architecture.md' },
  { id: 'presets', title: 'Presets & Token Budget', file: 'docs/presets.md' },
  { id: 'security', title: 'Security Model', file: 'docs/security-model.md' },
  { id: 'roadmap', title: 'Roadmap & Delivery', file: 'docs/roadmap.md' },
];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  await fs.mkdir(path.resolve(process.cwd(), 'workspace'), { recursive: true });

  app.get('/api/catalog', (_req, res) => {
    res.json({
      totalTools: TOOL_CATALOG.length,
      defaultState: 'off',
      presets: PRESET_DEFINITIONS,
      tools: TOOL_CATALOG,
    });
  });

  app.post('/api/tools/execute', async (req, res) => {
    const { toolName, input = {}, config, sessionId = 'default' } = req.body ?? {};
    if (typeof toolName !== 'string' || !toolName) {
      res.status(400).json({ error: 'toolName is required' });
      return;
    }
    const safeConfig: WarToolsConfig = {
      defaultState: 'off',
      preset: config?.preset ?? DEFAULT_CONFIG.preset,
      enable: Array.isArray(config?.enable) ? config.enable : DEFAULT_CONFIG.enable,
      security: {
        fsRoot: config?.security?.fsRoot ?? DEFAULT_CONFIG.security.fsRoot,
        httpAllowDomains: Array.isArray(config?.security?.httpAllowDomains)
          ? config.security.httpAllowDomains
          : DEFAULT_CONFIG.security.httpAllowDomains,
        httpBlockDomains: Array.isArray(config?.security?.httpBlockDomains)
          ? config.security.httpBlockDomains
          : [],
        allowPrivateTestLoopback: Boolean(config?.security?.allowPrivateTestLoopback),
        maxOutputChars: Number(config?.security?.maxOutputChars ?? DEFAULT_CONFIG.security.maxOutputChars),
        timeoutMs: Number(config?.security?.timeoutMs ?? DEFAULT_CONFIG.security.timeoutMs),
      },
    };
    const envelope = await executeWarTool(toolName, input, safeConfig, String(sessionId));
    res.json(envelope);
  });

  app.post('/api/policy/resolve', (req, res) => {
    const { preset = 'none', enable = [] } = req.body ?? {};
    const active = resolveActiveTools(TOOL_CATALOG, preset, Array.isArray(enable) ? enable : []);
    const activeTools = TOOL_CATALOG.filter((t) => active.has(t.name));
    const totalTokens = TOOL_CATALOG.reduce((sum, t) => sum + t.approxSchemaTokens, 0);
    const activeTokens = activeTools.reduce((sum, t) => sum + t.approxSchemaTokens, 0);
    res.json({
      activeCount: activeTools.length,
      totalCount: TOOL_CATALOG.length,
      activeTokens,
      totalTokens,
      tools: activeTools.map((t) => t.name),
    });
  });

  app.get('/api/session', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId ? req.query.sessionId : 'default';
    res.json(getSessionSnapshot(sessionId));
  });

  app.post('/api/session/reset', (req, res) => {
    const sessionId = typeof req.body?.sessionId === 'string' && req.body.sessionId ? req.body.sessionId : 'default';
    resetSessionState(sessionId);
    res.json({ ok: true, sessionId });
  });

  app.get('/api/docs', async (req, res) => {
    const docId = typeof req.query.id === 'string' && req.query.id ? req.query.id : 'readme';
    const entry = DOC_REGISTRY.find((d) => d.id === docId) ?? DOC_REGISTRY[0];
    try {
      const content = await fs.readFile(path.resolve(process.cwd(), entry.file), 'utf-8');
      res.json({ id: entry.id, title: entry.title, file: entry.file, list: DOC_REGISTRY, content });
    } catch {
      res.status(404).json({ error: `Documentation file "${entry.file}" not found.` });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WarToolsAI workbench running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
