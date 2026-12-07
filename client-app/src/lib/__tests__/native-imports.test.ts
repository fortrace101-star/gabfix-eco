/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Optional native modules must be reached through `@/lib/native-module`, which probes the
 * registry before importing. A module-scope import of any package listed here crashes the
 * bundle while it evaluates on a build that lacks the module — which is exactly how the
 * root layout went down. This test keeps that regression from coming back.
 */
const GUARDED_PACKAGES = [
  'expo-application',
  'expo-audio',
  'expo-crypto',
  'expo-device',
  'expo-local-authentication',
  'expo-network',
  'expo-notifications',
];

const SRC = join(__dirname, '..', '..', '..', 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry: string) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return entry === '__tests__' ? [] : walk(path);
    }
    return /\.(ts|tsx)$/.test(entry) ? [path] : [];
  });
}

/** Comments mention these imports on purpose; only real import statements count. */
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** `import x from 'pkg'` / `export { x } from 'pkg'`, but not `import type`, which erases. */
const importPattern = (pkg: string): RegExp =>
  new RegExp(`^\\s*(?:import|export)\\s+(?!type\\b)[^;\\n]*from\\s+['"]${pkg}['"]`, 'm');

describe('native imports', () => {
  const files = walk(SRC);
  const source = (file: string) => stripComments(readFileSync(file, 'utf8'));

  it.each(GUARDED_PACKAGES)('%s is only imported through native-module', (pkg) => {
    const offenders = files
      .filter((file) => importPattern(pkg).test(source(file)))
      .map((file) => relative(SRC, file).split(sep).join('/'))
      .filter((file) => file !== 'lib/native-module.ts');

    expect(offenders).toEqual([]);
  });

  it('keeps native-module itself free of static native imports', () => {
    const text = source(join(SRC, 'lib', 'native-module.ts'));
    expect(text).not.toMatch(/from\s+['"]expo-(crypto|device|notifications|network)/);
    // It still needs the probe and Platform.
    expect(text).toMatch(/from 'expo'/);
  });
});
