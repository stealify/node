/* SPDX-License-Identifier: BSD-3-Clause */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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

interface DomainStackApi extends NativeB8gModuleHandle {
  smtpAddAllow(rule: string): number;
  smtpCheckSender(sender: string): number;
  routeMatch(path: string): number;
}

describe('stealify/node — ABI-Stable N-API Bridge + module.registerHooks for b8g-stealify-abi.h', () => {
  it(
    'loads real native C++20 b8g-domain-stack.dll via b8g:domain-stack with named methods (zero magic op numbers)',
    { skip: !existsSync(DOMAIN_STACK_DLL) ? 'b8g-domain-stack.dll not present on this host' : false },
    async () => {
    registerNativeModule('b8g:domain-stack', DOMAIN_STACK_DLL, {
      arenaBytes: 65536,
      ops: {
        smtpAddAllow: { op: 3, kind: 'str' },
        smtpCheckSender: { op: 4, kind: 'str' },
        routeMatch: { op: 6, kind: 'str' },
      },
    });
    installStealifyNodeHooks();

    // Dynamic ESM import resolved by module.registerHooks() -> native C++20 DLL with named methods!
    const imported = (await import('b8g:domain-stack')) as { default: DomainStackApi };
    const domainStack = imported.default;

    try {
      assert.equal(domainStack.name, 'b8g-domain-stack');
      assert.equal(domainStack.magic, 0x33564742);
      assert.equal(domainStack.abiVersion, 1);
      assert.ok(domainStack.arenaMinBytes > 0);

      // Clean named calls — zero raw op numbers!
      assert.equal(domainStack.smtpAddAllow('@awesome-os.test'), 0);
      assert.equal(domainStack.smtpAddAllow('frank@lemanschik.com'), 1);
      assert.equal(domainStack.smtpCheckSender('frank@lemanschik.com'), 250);
      assert.equal(domainStack.smtpCheckSender('spammer@evil.test'), 550);
      assert.equal(domainStack.routeMatch('/unknown'), -1);
    } finally {
      domainStack.close();
    }
  });
});
