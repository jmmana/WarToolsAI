import path from 'node:path';

export function getModuleDir(): string {
  if (typeof __dirname === 'string') {
    return __dirname;
  }
  return path.resolve(process.cwd(), 'packages', 'node', 'src');
}
