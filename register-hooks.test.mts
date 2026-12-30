/* SPDX-License-Identifier: BSD-3-Clause */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  installStealifyNodeHooks,
  loadRegisteredNative,
  registerNativeModule,
} from './register-hooks.mts';

describe('stealify/node register-hooks (cross-platform)', () => {
  it('fails closed when loading an unregistered b8g: specifier', () => {
    assert.throws(
      () => loadRegisteredNative('b8g:unregistered-cap'),
      /No native b8g-stealify-abi module registered/,
    );
  });

  it('registers native module descriptors and installs hooks idempotently', () => {
    registerNativeModule('b8g:sample-test', './missing-sample.dll', {
      arenaBytes: 4096,
      ops: { ping: { op: 1, kind: 'num' } },
    });
    assert.doesNotThrow(() => installStealifyNodeHooks());
    assert.doesNotThrow(() => installStealifyNodeHooks());
  });
});
