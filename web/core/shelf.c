// What the core needs from outside Blood when there's no ffmpeg and no disk: the files and facts that the page hands over, and FreeType and HarfBuzz.
// `scar/type.c` is the file that native renders are built from, so letters come out as they do there.
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <ft2build.h>
#include FT_FREETYPE_H
#include FT_OUTLINE_H
#include FT_TRUETYPE_TABLES_H
#include FT_MULTIPLE_MASTERS_H
#include <hb-ft.h>
#include <hb.h>

#define PAGE(name) __attribute__((export_name(#name))) name

// Blood's own `snprintf` knows only a few of its letters.
#include <stdarg.h>
static int print(char *out, size_t n, const char *f, ...) { va_list a; va_start(a, f); int k = vsnprintf(out, n, f, a); va_end(a); return k; }
#define snprintf print

static char why[512];
#define FAIL(...) do { snprintf(why, sizeof why, __VA_ARGS__); return -1; } while (0)
#define P(h) ((void *)(intptr_t)(h))
#define H(p) ((int64_t)(intptr_t)(p))

// ---------------------------------------------------------------- files

// A file the page read, or only what it knows about it. `facts` are the numbers `edit_probe` gives, `names` its codecs.
typedef struct { char *path; uint8_t *data; size_t n; int64_t facts[15]; char names[96], bad[256]; int known, asked, near; int64_t font; } Item;
static Item *shelf;
static size_t items, item_room;

static Item *item(const uint8_t *path, size_t n, int make) {
  for (size_t i = 0; i < items; i++) if (!strncmp(shelf[i].path, (const char *)path, n) && !shelf[i].path[n]) return &shelf[i];
  if (!make) return NULL;
  if (items == item_room) shelf = realloc(shelf, (item_room = item_room ? item_room * 2 : 32) * sizeof *shelf);
  Item *x = &shelf[items++];
  memset(x, 0, sizeof *x);
  x->path = malloc(n + 1); memcpy(x->path, path, n); x->path[n] = 0;
  return x;
}
void blood_free(void *p, size_t size);
// Gives a file its bytes. They're the core's from now on, so `data` comes from `blood_alloc` and is never given back while a font may use it.
void PAGE(shelf_file)(const uint8_t *path, size_t n, uint8_t *data, size_t size) {
  Item *x = item(path, n, 1);
  if (x->data && !x->font) blood_free(x->data, x->n);
  x->data = data; x->n = size; x->font = 0;
}
// Says what's in a video, a sound or a picture without giving its bytes. With `bad`, why it can't be read.
void PAGE(shelf_facts)(const uint8_t *path, size_t n, const int64_t *facts, const uint8_t *names, size_t nn, const uint8_t *bad, size_t bn) {
  Item *x = item(path, n, 1);
  x->known = 1;
  memcpy(x->facts, facts, sizeof x->facts);
  snprintf(x->names, sizeof x->names, "%.*s", (int)nn, names);
  snprintf(x->bad, sizeof x->bad, "%.*s", (int)bn, bad);
}
// What was looked for and isn't here is written down once, so the page knows what to bring. It says no by leaving it.
static int here(Item *x) { if (x->data || x->known) return 1; if (!x->asked) x->asked = 1; return 0; }
// Files that lie there too, one a line, so a name that's nearly right can be put right.
void PAGE(shelf_near)(const uint8_t *names, size_t n) {
  for (size_t i = 0, j; i < n; i = j + 1) { for (j = i; j < n && names[j] != '\n'; j++) {} if (j > i) item(names + i, j - i, 1)->near = 1; }
}
size_t shelf_names(uint8_t *out, size_t room) {
  size_t at = 0;
  for (size_t i = 0; i < items; i++) {
    size_t k = strlen(shelf[i].path);
    if (!(shelf[i].data || shelf[i].known || shelf[i].near) || at + k + 1 > room) continue;
    memcpy(out + at, shelf[i].path, k); out[at + k] = '\n'; at += k + 1;
  }
  return at;
}
int64_t shelf_size(const uint8_t *path, size_t n) { Item *x = item(path, n, 1); return here(x) && x->data ? (int64_t)x->n : -1; }
int32_t shelf_has(const uint8_t *path, size_t n) { return here(item(path, n, 1)); }
// The names that are wanted, one a line, each told once. Gives their length.
size_t PAGE(shelf_wants)(uint8_t *out, size_t room) {
  size_t at = 0;
  for (size_t i = 0; i < items; i++) {
    if (shelf[i].asked != 1) continue;
    size_t k = strlen(shelf[i].path);
    if (at + k + 1 > room) break;
    memcpy(out + at, shelf[i].path, k); out[at + k] = '\n'; at += k + 1; shelf[i].asked = 2;
  }
  return at;
}
void shelf_take(const uint8_t *path, size_t n, uint8_t *out, size_t room) { Item *x = item(path, n, 0); if (x && x->data) memcpy(out, x->data, room < x->n ? room : x->n); }

uint64_t scar_why(uint8_t *out, size_t n) { size_t k = strlen(why); if (k > n) k = n; memcpy(out, why, k); return k; }
uint64_t edit_why(uint8_t *out, size_t n) { return scar_why(out, n); }
int32_t edit_probe(const uint8_t *path, size_t pn, int32_t all, int64_t *out, size_t n, uint8_t *names, size_t room) {
  Item *x = item(path, pn, 0); (void)all;
  if (!x || !x->known || n < 15) FAIL("the page has said nothing about it");
  if (*x->bad) FAIL("%s", x->bad);
  memcpy(out, x->facts, sizeof x->facts);
  size_t k = strlen(x->names); if (k > room) k = room;
  memcpy(names, x->names, k);
  return k;
}
int32_t edit_same(const uint8_t *a, size_t n, const uint8_t *b, size_t m) { return n == m && !memcmp(a, b, n); }

// A dry run opens a file to learn its size, and never asks for its pictures.
int64_t scar_video_open(const uint8_t *path, size_t n, int32_t threads) { Item *x = item(path, n, 0); (void)threads; if (!x || !x->known) FAIL("the page has said nothing about it"); return x - shelf + 1; }
int32_t scar_video_info(int64_t h, int64_t *out, size_t n) {
  if (n < 6) return -1;
  const int64_t *f = shelf[h - 1].facts;
  out[0] = f[0]; out[1] = f[1]; out[2] = f[5]; out[3] = f[4]; out[4] = f[8]; out[5] = f[10];
  return 0;
}
double scar_clock(void) { return 0; }

// There's no disk and no clock here. Without these the C library asks the page for both.
#define NO(name, ...) uint16_t __wasi_##name(__VA_ARGS__) { return 52; }
NO(fd_close, int32_t a) NO(fd_seek, int32_t a, int64_t b, uint8_t c, uint64_t *d) NO(fd_write, int32_t a, const void *b, size_t c, size_t *d) NO(poll_oneoff, const void *a, void *b, size_t c, size_t *d)
FILE *fopen(const char *p, const char *m) { (void)p; (void)m; return NULL; }
int fclose(FILE *f) { (void)f; return 0; }
size_t fread(void *p, size_t k, size_t n, FILE *f) { (void)p; (void)k; (void)n; (void)f; return 0; }
int fseek(FILE *f, long at, int from) { (void)f; (void)at; (void)from; return -1; }
long ftell(FILE *f) { (void)f; return -1; }
_Noreturn void abort(void) { __builtin_trap(); }

// How loud a file is, a number for every 10 ms, which the page keeps here as `NAME levels`. One at a time.
static struct { const float *at; size_t n; } heard;
int64_t scar_audio_open(const uint8_t *path, size_t n, const uint8_t *filter, size_t fn, double from, double len, int32_t rate) {
  uint8_t name[1024]; (void)filter; (void)fn; (void)len;
  Item *x = NULL;
  if (n + 7 <= sizeof name) { memcpy(name, path, n); memcpy(name + n, " levels", 7); x = item(name, n + 7, 1); }
  if (!x || !here(x) || !x->data) FAIL("the page hasn't listened to %.*s", (int)n, path);
  size_t at = (size_t)lround(from * rate), all = x->n / 4;
  heard.at = (const float *)x->data + (at < all ? at : all); heard.n = at < all ? all - at : 0;
  return 1;
}
void scar_audio_take(int64_t h, float *out, size_t n) { (void)h; memset(out, 0, n * 4); memcpy(out, heard.at, (n < heard.n ? n : heard.n) * 4); }

// ---------------------------------------------------------------- type

void scar_say(const char *format, ...) __attribute__((format(printf, 1, 2)));
void scar_say(const char *f, ...) { va_list a; va_start(a, f); vsnprintf(why, sizeof why, f, a); va_end(a); }
char *scar_checked_font(const uint8_t *path, size_t n) { char *t = malloc(n + 1); if (t) { memcpy(t, path, n); t[n] = 0; } return t; }
static FT_Error shelf_face(FT_Library lib, const char *path, FT_Long i, FT_Face *f) {
  Item *x = item((const uint8_t *)path, strlen(path), 0);
  return x && x->data ? FT_New_Memory_Face(lib, x->data, x->n, i, f) : 1;
}
#undef FAIL
#undef P
#undef H
#define FT_New_Face shelf_face
#define scar_font_open open_font
#define scar_shape shape_line
#include "type.c"
#undef scar_font_open
#undef scar_shape

// A font is opened once, however often the timeline is read again.
int64_t scar_font_open(const uint8_t *path, size_t n) {
  Item *x = item(path, n, 0);
  if (x && x->font) return x->font;
  int64_t h = open_font(path, n);
  if (h > 0 && (x = item(path, n, 0))) x->font = h;
  return h;
}

// The lines shaped lately. Reading a timeline again measures every word of its captions again, and nearly all of them are the same.
#define KEPT 16384
typedef struct { uint64_t key; int64_t h; double size, weight, tracking; uint32_t n, count; double *out; uint8_t *text; } Shaped;
static Shaped *kept;
static uint32_t kept_n;
static uint64_t stir(uint64_t h, const void *p, size_t n) { const uint8_t *b = p; for (size_t i = 0; i < n; i++) h = (h ^ b[i]) * 0x100000001b3; return h ^ h >> 29; }
int64_t scar_shape(int64_t h, double size, double weight, double tracking, const uint8_t *s, size_t n, double *out, size_t cap) {
  Face *f = P(h);
  if (*f->tune || f->back || n > 64) return shape_line(h, size, weight, tracking, s, n, out, cap);
  double set[4] = {size, weight, tracking, (double)h};
  uint64_t key = stir(stir(0xcbf29ce484222325, set, sizeof set), s, n) | 1;
  if (!kept) kept = calloc(KEPT, sizeof *kept);
  uint32_t i = key >> 7 & (KEPT - 1);
  for (; kept[i].key; i = (i + 1) & (KEPT - 1)) {
    Shaped *k = &kept[i];
    if (k->key != key || k->h != h || k->size != size || k->weight != weight || k->tracking != tracking || k->n != n || memcmp(k->text, s, n) || cap < k->count * 4 + 1) continue;
    memcpy(out, k->out, k->count * 4 * sizeof *out);
    out[cap - 1] = k->out[k->count * 4];
    return k->count;
  }
  int64_t c = shape_line(h, size, weight, tracking, s, n, out, cap);
  if (c < 0) return c;
  if (++kept_n > KEPT * 3 / 4) {
    for (uint32_t q = 0; q < KEPT; q++) if (kept[q].key) { free(kept[q].out); free(kept[q].text); }
    memset(kept, 0, KEPT * sizeof *kept); kept_n = 1; i = key >> 7 & (KEPT - 1);
  }
  Shaped k = {key, h, size, weight, tracking, n, c, malloc((c * 4 + 1) * sizeof *out), malloc(n + 1)};
  memcpy(k.out, out, c * 4 * sizeof *out); k.out[c * 4] = out[cap - 1]; memcpy(k.text, s, n);
  kept[i] = k;
  return c;
}
