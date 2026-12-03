/* SPDX-License-Identifier: BSD-3-Clause */
/**
 * stealify/node/bootstrap-lo.mts — Node.js Compatibility Preload for `globalThis.lo` & `globalThis.stealifyModules`.
 *
 * Preloaded by `stealify.exe` (`lib/cli/cli.cc`) ONLY when running `.mts` on the
 * Node compatibility backend. When running natively on `b8g-v8.dll`, the C++
 * runtime injects the exact same `globalThis.lo` and `globalThis.stealifyModules`
 * objects directly — keeping `stealify.mts` 100% free of `node:*` imports.
 */

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface LoFsPrimitive {
  exists(p: string): boolean;
  isDir(p: string): boolean;
  isFile(p: string): boolean;
  statSize(p: string): number;
  readDir(dir: string): { name: string; isDir: boolean; isFile: boolean }[];
  readText(p: string): string;
  writeText(p: string, text: string): void;
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
  toFileUri(p: string): string;
}

export interface LoGlobal {
  readonly runtime: 'b8g-v8' | 'stealify-node-compat';
  readonly platform: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  cwd(): string;
  exit(code?: number): never;
  readonly fs: LoFsPrimitive;
  load<T = unknown>(name: string): T;
  loadModule<T = unknown>(specifier: string): T;
}

export interface StealifyModulesRegistry {
  load<T = unknown>(name: string): T;
  list(): readonly string[];
  register(name: string, mod: unknown): void;
}

const fsPrimitive: LoFsPrimitive = {
  exists: (p) => existsSync(p),
  isDir: (p) => {
    try { return statSync(p).isDirectory(); } catch { return false; }
  },
  isFile: (p) => {
    try { return statSync(p).isFile(); } catch { return false; }
  },
  statSize: (p) => {
    try { return statSync(p).size; } catch { return 0; }
  },
  readDir: (dir) => {
    try {
      return readdirSync(dir, { withFileTypes: true }).map((e) => ({
        name: e.name,
        isDir: e.isDirectory(),
        isFile: e.isFile(),
      }));
    } catch {
      return [];
    }
  },
  readText: (p) => readFileSync(p, 'utf8'),
  writeText: (p, text) => writeFileSync(p, text, 'utf8'),
  join: (...parts) => join(...parts),
  resolve: (...parts) => resolve(...parts),
  toFileUri: (p) => pathToFileURL(resolve(p)).href,
};

const registry = new Map<string, unknown>([
  ['fs', fsPrimitive],
  ['platform', { os: process.platform, arch: process.arch }],
]);

const stealifyModules: StealifyModulesRegistry = {
  load<T = unknown>(name: string): T {
    const mod = registry.get(name);
    if (!mod) throw new Error(`[stealifyModules] module not loaded: ${name}`);
    return mod as T;
  },
  list: () => [...registry.keys()],
  register: (name, mod) => { registry.set(name, mod); },
};

const lo: LoGlobal = {
  runtime: 'stealify-node-compat',
  platform: process.platform,
  args: process.argv.slice(2),
  env: process.env,
  cwd: () => process.cwd(),
  exit: (code = 0) => process.exit(code),
  fs: fsPrimitive,
  load: <T = unknown>(name: string) => stealifyModules.load<T>(name),
  loadModule: <T = unknown>(specifier: string) => stealifyModules.load<T>(specifier),
};

(globalThis as Record<string, unknown>).stealifyModules = stealifyModules;
(globalThis as Record<string, unknown>).lo = lo;
