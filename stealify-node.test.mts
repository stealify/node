/* SPDX-License-Identifier: BSD-3-Clause */
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  installStealifyNodeHooks,
  registerNativeModule,
  type NativeB8gModuleHandle,
} from './register-hooks.mts';

const HERE = dirname(fileURLToPath(import.meta.url));
const DOMAIN_STACK_DLL = resolve(HERE, '..', '..', '..', 'domain-stack', 'out', 'b8g-domain-stack.dll');

describe('stealify/node — ABI-Stable N-API Bridge + module.registerHooks for b8g-stealify-abi.h', () => {
  it('loads real native C++20 b8g-domain-stack.dll via b8g:domain-stack import and executes b8g_mod_step natively', async () => {
    registerNativeModule('b8g:domain-stack', DOMAIN_STACK_DLL, 65536);
    installStealifyNodeHooks();

    // Dynamic ESM import resolved by module.registerHooks() -> native C++20 DLL!
    const imported = (await import('b8g:domain-stack')) as { default: NativeB8gModuleHandle };
    const mod = imported.default;

    try {
      assert.equal(mod.name, 'b8g-domain-stack');
      assert.equal(mod.magic, 0x33564742);
      assert.equal(mod.abiVersion, 1);
      assert.ok(mod.arenaMinBytes > 0);

      // Call native C++20 SMTP allowlist directly via N-API -> b8g_mod_step
      assert.equal(mod.stepStr(3, '@awesome-os.test'), 0);
      assert.equal(mod.stepStr(3, 'frank@lemanschik.com'), 1);
      assert.equal(mod.stepStr(4, 'frank@lemanschik.com'), 250);
      assert.equal(mod.stepStr(4, 'spammer@evil.test'), 550);
    } finally {
      mod.close();
    }
  });
});
