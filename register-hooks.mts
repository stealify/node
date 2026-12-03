/* SPDX-License-Identifier: BSD-3-Clause */
/**
 * register-hooks.mts — Node.js `module.registerHooks()` Resolver for `b8g:` / `stealify:` Native Modules.
 *
 * Usage:
 *   node --import ./register-hooks.mts app.mts
 *
 * Inside `app.mts`:
 *   import domainStack from 'b8g:domain-stack';
 */

import { createRequire, registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureNapiAddon } from './b8g-stealify-napi.mts';

export interface NativeB8gModuleHandle {
  readonly name: string;
  readonly ociRef: string;
  readonly magic: number;
  readonly abiVersion: number;
  readonly arenaMinBytes: number;
  step(op: number, arg?: number): number;
  stepStr(op: number, str: string): number;
  close(): void;
}

export interface NapiBridge {
  loadModule(dllPath: string, arena: ArrayBuffer): NativeB8gModuleHandle;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const nativeRegistry = new Map<string, { dllPath: string; arenaBytes: number }>();
let cachedBridge: NapiBridge | null = null;

export function getNapiBridge(): NapiBridge {
  if (!cachedBridge) {
    const addonPath = ensureNapiAddon(join(HERE, 'out'));
    const req = createRequire(import.meta.url);
    cachedBridge = req(addonPath) as NapiBridge;
  }
  return cachedBridge;
}

export function registerNativeModule(specifierKey: string, dllPath: string, arenaBytes = 65536): void {
  nativeRegistry.set(specifierKey, { dllPath: resolve(dllPath), arenaBytes });
}

export function loadRegisteredNative(specifierKey: string): NativeB8gModuleHandle {
  const entry = nativeRegistry.get(specifierKey);
  if (!entry) throw new Error(`[stealify/node] No native b8g-stealify-abi module registered for "${specifierKey}"`);
  const arena = new ArrayBuffer(entry.arenaBytes);
  return getNapiBridge().loadModule(entry.dllPath, arena);
}

let hooksInstalled = false;
export function installStealifyNodeHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;
  const selfUrl = import.meta.url;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('b8g:') || specifier.startsWith('stealify:')) {
        return { url: `stealify-native:///${specifier}`, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith('stealify-native:///')) {
        const key = url.slice('stealify-native:///'.length);
        const source = [
          `import { loadRegisteredNative } from ${JSON.stringify(selfUrl)};`,
          `const mod = loadRegisteredNative(${JSON.stringify(key)});`,
          `export default mod;`,
        ].join('\n');
        return { format: 'module', source, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}
