/*
 * The allocator the module is linked with, in place of wasi-libc's: a bump
 * arena the caller resets before each one-shot. It is what keeps the module
 * free of imports. Linear memory never shrinks, so an instance keeps what its
 * largest input needed.
 */
#include <stddef.h>
#include <stdint.h>
#include <errno.h>

extern unsigned char __heap_base;
static uintptr_t top;

void *malloc(size_t n) {
  if (!top) top = (uintptr_t)&__heap_base;
  uintptr_t p = (top + 63) & ~(uintptr_t)63;
  uintptr_t e = p + n;
  size_t have = __builtin_wasm_memory_size(0) * 65536u;
  if (e > have && __builtin_wasm_memory_grow(0, (e - have + 65535) / 65536) == (size_t)-1) return 0;
  top = e;
  return (void *)p;
}
void free(void *p) { (void)p; }
void *calloc(size_t a, size_t b) { return malloc(a * b); }
int posix_memalign(void **o, size_t a, size_t n) {
  (void)a;
  *o = malloc(n);
  return *o ? 0 : ENOMEM;
}
void *aligned_alloc(size_t a, size_t n) {
  (void)a;
  return malloc(n);
}

__attribute__((export_name("reset"))) void w_reset(void) { top = (uintptr_t)&__heap_base; }
