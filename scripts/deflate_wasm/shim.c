/* The module's exports: one-shot zlib-format deflate with the parameters node:zlib's deflateSync(raw, { level: 9 }) uses. */
#include <stdlib.h>
#include "zlib.h"

__attribute__((export_name("alloc"))) void *w_alloc(size_t n) { return malloc(n); }
__attribute__((export_name("bound"))) size_t w_bound(size_t n) { return n + (n >> 3) + 1024; }
__attribute__((export_name("deflate9"))) int w_deflate(const unsigned char *in, size_t n, unsigned char *out, size_t cap) {
  z_stream s = {0};
  if (deflateInit2(&s, 9, Z_DEFLATED, 15, 8, Z_DEFAULT_STRATEGY) != Z_OK) return -1;
  s.next_in = (unsigned char *)in;
  s.avail_in = n;
  s.next_out = out;
  s.avail_out = cap;
  int r = deflate(&s, Z_FINISH);
  int t = (int)s.total_out;
  deflateEnd(&s);
  return r == Z_STREAM_END ? t : -2;
}
