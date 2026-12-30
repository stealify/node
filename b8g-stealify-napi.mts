/* SPDX-License-Identifier: BSD-3-Clause */
/**
 * b8g-stealify-napi.mts — Zero-node-gyp, All-Node-Versions C++20 Node-API (N-API) Bridge
 * for 4-Symbol `b8g-stealify-abi.h` Native Modules.
 *
 * Resolves `napi_*` symbols directly from the host Node binary (`GetModuleHandleA(NULL)`
 * on Windows / `RTLD_DEFAULT` on POSIX) — zero `node.lib`, zero `node_api.h` SDK download,
 * ABI-stable across Node 18, 20, 22, 24, 26, 27+.
 *
 * Exports to JS:
 *   - `loadModule(dllPath: string, arena: ArrayBuffer | SharedArrayBuffer)` ->
 *       `{ name, ociRef, magic, abiVersion, arenaMinBytes, step(op, arg), stepStr(op, str), close() }`
 */

import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function emitB8gStealifyNapiCpp20(): string {
  return String.raw`/* SPDX-License-Identifier: BSD-3-Clause */
#include "b8g-stealify-abi.h"
#include <cstdint>
#include <cstddef>
#include <cstring>

#if defined(_WIN32)
  #define WIN32_LEAN_AND_MEAN
  #include <windows.h>
  using LibHandle = HMODULE;
  static LibHandle host_handle() { return GetModuleHandleA(nullptr); }
  static void *host_sym(const char *s) { return reinterpret_cast<void *>(GetProcAddress(host_handle(), s)); }
  static LibHandle lib_open(const char *p) { return LoadLibraryA(p); }
  static void *lib_sym(LibHandle h, const char *s) { return reinterpret_cast<void *>(GetProcAddress(h, s)); }
  static void lib_close(LibHandle h) { if (h) FreeLibrary(h); }
  #define NAPI_EXPORT __declspec(dllexport)
#else
  #include <dlfcn.h>
  using LibHandle = void *;
  static void *host_sym(const char *s) { return dlsym(RTLD_DEFAULT, s); }
  static LibHandle lib_open(const char *p) { return dlopen(p, RTLD_NOW | RTLD_LOCAL); }
  static void *lib_sym(LibHandle h, const char *s) { return dlsym(h, s); }
  static void lib_close(LibHandle h) { if (h) dlclose(h); }
  #define NAPI_EXPORT __attribute__((visibility("default")))
#endif

// Minimal ABI-stable Node-API (N-API v8) types & dynamic symbol table
using napi_env = void *;
using napi_value = void *;
using napi_callback_info = void *;
using napi_status = int;
using napi_callback = napi_value (*)(napi_env, napi_callback_info);

struct NapiTable {
  napi_status (*get_cb_info)(napi_env, napi_callback_info, size_t *, napi_value *, napi_value *, void **);
  napi_status (*get_value_string_utf8)(napi_env, napi_value, char *, size_t, size_t *);
  napi_status (*get_value_uint32)(napi_env, napi_value, uint32_t *);
  napi_status (*get_value_int64)(napi_env, napi_value, int64_t *);
  napi_status (*get_arraybuffer_info)(napi_env, napi_value, void **, size_t *);
  napi_status (*create_object)(napi_env, napi_value *);
  napi_status (*create_string_utf8)(napi_env, const char *, size_t, napi_value *);
  napi_status (*create_uint32)(napi_env, uint32_t, napi_value *);
  napi_status (*create_int64)(napi_env, int64_t, napi_value *);
  napi_status (*create_function)(napi_env, const char *, size_t, napi_callback, void *, napi_value *);
  napi_status (*set_named_property)(napi_env, napi_value, const char *, napi_value);
  napi_status (*throw_error)(napi_env, const char *, const char *);
  napi_status (*get_undefined)(napi_env, napi_value *);
};

static NapiTable g_napi{};

static bool init_napi_table() {
  if (g_napi.create_function) return true;
  auto load = []<typename T>(T &fn, const char *name) {
    fn = reinterpret_cast<T>(host_sym(name));
    return fn != nullptr;
  };
  return load(g_napi.get_cb_info, "napi_get_cb_info") &&
         load(g_napi.get_value_string_utf8, "napi_get_value_string_utf8") &&
         load(g_napi.get_value_uint32, "napi_get_value_uint32") &&
         load(g_napi.get_value_int64, "napi_get_value_int64") &&
         load(g_napi.get_arraybuffer_info, "napi_get_arraybuffer_info") &&
         load(g_napi.create_object, "napi_create_object") &&
         load(g_napi.create_string_utf8, "napi_create_string_utf8") &&
         load(g_napi.create_uint32, "napi_create_uint32") &&
         load(g_napi.create_int64, "napi_create_int64") &&
         load(g_napi.create_function, "napi_create_function") &&
         load(g_napi.set_named_property, "napi_set_named_property") &&
         load(g_napi.throw_error, "napi_throw_error") &&
         load(g_napi.get_undefined, "napi_get_undefined");
}

struct LoadedB8gSlot {
  LibHandle        lib;
  b8g_mod_info_fn  fn_info;
  b8g_mod_init_fn  fn_init;
  b8g_mod_step_fn  fn_step;
  b8g_mod_close_fn fn_close;
  bool             active;
};

constexpr size_t kMaxLoaded = 32;
static LoadedB8gSlot g_slots[kMaxLoaded]{};

static napi_value js_step(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2]{};
  void *data = nullptr;
  g_napi.get_cb_info(env, info, &argc, argv, nullptr, &data);
  auto *slot = static_cast<LoadedB8gSlot *>(data);
  if (!slot || !slot->active) { g_napi.throw_error(env, "ERR_B8G_CLOSED", "Module closed"); return nullptr; }
  uint32_t op = 0;
  int64_t arg = 0;
  g_napi.get_value_uint32(env, argv[0], &op);
  if (argc >= 2) g_napi.get_value_int64(env, argv[1], &arg);
  int64_t rc = slot->fn_step(op, static_cast<uint64_t>(arg));
  napi_value out = nullptr;
  g_napi.create_int64(env, rc, &out);
  return out;
}

static napi_value js_step_str(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2]{};
  void *data = nullptr;
  g_napi.get_cb_info(env, info, &argc, argv, nullptr, &data);
  auto *slot = static_cast<LoadedB8gSlot *>(data);
  if (!slot || !slot->active) { g_napi.throw_error(env, "ERR_B8G_CLOSED", "Module closed"); return nullptr; }
  uint32_t op = 0;
  char strbuf[512]{};
  size_t slen = 0;
  g_napi.get_value_uint32(env, argv[0], &op);
  g_napi.get_value_string_utf8(env, argv[1], strbuf, sizeof(strbuf), &slen);
  int64_t rc = slot->fn_step(op, reinterpret_cast<uint64_t>(strbuf));
  napi_value out = nullptr;
  g_napi.create_int64(env, rc, &out);
  return out;
}

static napi_value js_close(napi_env env, napi_callback_info info) {
  size_t argc = 0;
  void *data = nullptr;
  g_napi.get_cb_info(env, info, &argc, nullptr, nullptr, &data);
  auto *slot = static_cast<LoadedB8gSlot *>(data);
  if (slot && slot->active) {
    if (slot->fn_close) slot->fn_close();
    lib_close(slot->lib);
    std::memset(slot, 0, sizeof(*slot));
  }
  napi_value undef = nullptr;
  g_napi.get_undefined(env, &undef);
  return undef;
}

static napi_value js_load_module(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2]{};
  g_napi.get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 2) { g_napi.throw_error(env, "ERR_ARGS", "loadModule(dllPath, arenaBuffer) requires 2 args"); return nullptr; }

  char path_buf[1024]{};
  size_t plen = 0;
  g_napi.get_value_string_utf8(env, argv[0], path_buf, sizeof(path_buf), &plen);

  void *arena_ptr = nullptr;
  size_t arena_len = 0;
  if (g_napi.get_arraybuffer_info(env, argv[1], &arena_ptr, &arena_len) != 0 || !arena_ptr) {
    g_napi.throw_error(env, "ERR_ARENA", "Second argument must be an ArrayBuffer");
    return nullptr;
  }

  LoadedB8gSlot *slot = nullptr;
  for (size_t i = 0; i < kMaxLoaded; ++i) {
    if (!g_slots[i].active) { slot = &g_slots[i]; break; }
  }
  if (!slot) { g_napi.throw_error(env, "ERR_SLOTS", "Max 32 loaded b8g-stealify-abi modules reached"); return nullptr; }

  LibHandle lib = lib_open(path_buf);
  if (!lib) { g_napi.throw_error(env, "ERR_DLOPEN", "Failed to load native b8g-stealify-abi library"); return nullptr; }

  slot->lib      = lib;
  slot->fn_info  = reinterpret_cast<b8g_mod_info_fn>(lib_sym(lib, "b8g_mod_info"));
  slot->fn_init  = reinterpret_cast<b8g_mod_init_fn>(lib_sym(lib, "b8g_mod_init"));
  slot->fn_step  = reinterpret_cast<b8g_mod_step_fn>(lib_sym(lib, "b8g_mod_step"));
  slot->fn_close = reinterpret_cast<b8g_mod_close_fn>(lib_sym(lib, "b8g_mod_close"));

  if (!slot->fn_info || !slot->fn_init || !slot->fn_step || !slot->fn_close) {
    lib_close(lib);
    std::memset(slot, 0, sizeof(*slot));
    g_napi.throw_error(env, "ERR_ABI", "Library missing required 4-symbol b8g-stealify-abi exports");
    return nullptr;
  }

  const b8g_lo_info_t *mi = slot->fn_info();
  if (!mi || mi->magic != B8G_STEALIFY_ABI_MAGIC) {
    lib_close(lib);
    std::memset(slot, 0, sizeof(*slot));
    g_napi.throw_error(env, "ERR_MAGIC", "Invalid B8G_STEALIFY_ABI_MAGIC");
    return nullptr;
  }

  if (slot->fn_init(arena_ptr, static_cast<uint64_t>(arena_len)) != 0) {
    lib_close(lib);
    std::memset(slot, 0, sizeof(*slot));
    g_napi.throw_error(env, "ERR_INIT", "b8g_mod_init returned non-zero (check arena_min_bytes)");
    return nullptr;
  }
  slot->active = true;

  napi_value obj = nullptr, v = nullptr;
  g_napi.create_object(env, &obj);
  g_napi.create_string_utf8(env, mi->name ? mi->name : "", static_cast<size_t>(-1), &v);
  g_napi.set_named_property(env, obj, "name", v);
  g_napi.create_string_utf8(env, mi->oci_ref ? mi->oci_ref : "", static_cast<size_t>(-1), &v);
  g_napi.set_named_property(env, obj, "ociRef", v);
  g_napi.create_uint32(env, mi->magic, &v);
  g_napi.set_named_property(env, obj, "magic", v);
  g_napi.create_uint32(env, mi->abi_version, &v);
  g_napi.set_named_property(env, obj, "abiVersion", v);
  g_napi.create_uint32(env, mi->arena_min_bytes, &v);
  g_napi.set_named_property(env, obj, "arenaMinBytes", v);

  g_napi.create_function(env, "step", static_cast<size_t>(-1), js_step, slot, &v);
  g_napi.set_named_property(env, obj, "step", v);
  g_napi.create_function(env, "stepStr", static_cast<size_t>(-1), js_step_str, slot, &v);
  g_napi.set_named_property(env, obj, "stepStr", v);
  g_napi.create_function(env, "close", static_cast<size_t>(-1), js_close, slot, &v);
  g_napi.set_named_property(env, obj, "close", v);
  return obj;
}

extern "C" NAPI_EXPORT napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  if (!init_napi_table()) return exports;
  napi_value fn = nullptr;
  g_napi.create_function(env, "loadModule", static_cast<size_t>(-1), js_load_module, nullptr, &fn);
  g_napi.set_named_property(env, exports, "loadModule", fn);
  return exports;
}
`;
}

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Ensures `b8g-stealify-napi.node` exists in `outDir`, compiling the emitted
 * C++20 source directly with `CXX` / `clang++` / `g++` (zero `node-gyp`, zero
 * sibling `../lang` coupling).
 */
export function ensureNapiAddon(outDir = join(HERE, 'out')): string {
  const dir = resolve(outDir);
  const addonPath = join(dir, 'b8g-stealify-napi.node');
  if (existsSync(addonPath)) return addonPath;

  mkdirSync(dir, { recursive: true });
  const srcPath = join(dir, 'b8g-stealify-napi.cpp');
  writeFileSync(srcPath, emitB8gStealifyNapiCpp20(), 'utf8');

  const ext = process.platform === 'win32' ? '.dll' : process.platform === 'darwin' ? '.dylib' : '.so';
  const sharedPath = join(dir, `b8g-stealify-napi${ext}`);
  const compiler = process.env.CXX ?? (process.platform === 'win32' ? 'clang++' : 'c++');
  const args = [
    '-std=c++20',
    '-O2',
    '-fno-exceptions',
    '-fno-rtti',
    '-shared',
    ...(process.platform === 'win32' ? [] : ['-fPIC']),
    srcPath,
    '-o',
    sharedPath,
  ];
  const res = spawnSync(compiler, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(compiler),
  });
  if (res.status !== 0) {
    throw new Error(`[stealify/node] Failed to compile b8g-stealify-napi.node with ${compiler} (exit ${res.status})`);
  }
  copyFileSync(sharedPath, addonPath);
  return addonPath;
}
