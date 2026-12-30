<div align="center">
  <img src="https://raw.githubusercontent.com/stealify/.github/main/assets/stealify-wordmark-hud.svg" alt="STEALIFY // VAMPIRE EDITION • BARE METAL" width="760" />
  <br /><br />
  <p>
    <img src="https://raw.githubusercontent.com/stealify/.github/main/assets/badge-bare-metal.svg" alt="RUNTIME: 0B BARE METAL" />
    <img src="https://raw.githubusercontent.com/stealify/.github/main/assets/badge-arena-speed.svg" alt="ARENA QUERY: 9.34 µs" />
    <img src="https://raw.githubusercontent.com/stealify/.github/main/assets/badge-partition.svg" alt="11,257 FILES: 267 ms" />
  </p>
</div>

<p align="center">
  <img src="https://raw.githubusercontent.com/stealify/.github/main/assets/uv-plasma-divider.svg" alt="UV Plasma Divider" width="100%" />
</p>

# `stealify/node` — Universal Node-API (N-API) Bridge & Resolver Hooks for `b8g-stealify-abi.h`

Bridges **any** Node.js version (18 / 20 / 22 / 24 / 26 / 27+) directly to native 4-symbol **`b8g-stealify-abi.h`** C++20/C11 modules (`b8g-domain-stack.dll`, `b8g-web-slab.dll`, etc.) with **zero `node-gyp`** and **zero Node SDK download**:

- **[`b8g-stealify-napi.mts`](b8g-stealify-napi.mts)**: StealifyLang module (`stealify/lang` `defineBuild` + `runMain`) compiling `b8g-stealify-napi.node` via `b8g-cc -std=c++20 -O2 -fno-exceptions -fno-rtti -Werror`, resolving `napi_*` symbols directly from the host Node binary.
- **[`register-hooks.mts`](register-hooks.mts)**: ESM `module.registerHooks()` resolver mapping `import mod from 'b8g:domain-stack'` straight to the native `b8g-stealify-abi.h` shared library over a zero-copy `ArrayBuffer` arena.

## External Consumer Quickstart (No Repo Clone Required)

```sh
BASE="https://github.com/stealify/node/releases/download/v0.1.0"
for f in b8g-stealify-napi.mts bootstrap-lo.mts register-hooks.mts package.json manifest.json SHA256SUMS.txt; do
  curl -fsSLO "$BASE/$f"
done

sha256sum -c SHA256SUMS.txt
```

## Verify

```sh
npm test
```
