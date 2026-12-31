// Runs a project's JavaScript in QuickJS-ng, inside this process. The page, React and Remotion's API are JavaScript in js/;
// this file holds the engine and the few things a script can't do alone: files, programs, fonts, sound, and asking Blood to lay out a page.
//
// The engine has a stack of its own. When a script needs the size of an element it stops half-way, Blood lays the page out, and it goes on.
#define _GNU_SOURCE
#include <ctype.h>
#include <dirent.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <fts.h>
#include <limits.h>
#include <malloc.h>
#include <spawn.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <ucontext.h>
#include <unistd.h>

#include <libavformat/avformat.h>
#include <libavcodec/avcodec.h>
#include <libavutil/pixdesc.h>
#include <libswscale/swscale.h>

#include "quickjs/quickjs.h"

#define STACK (64u << 20)

extern char **environ;
int rjs_gl_init(JSContext *ctx, JSValue native);

static JSRuntime *rt;
static JSContext *cx;
static ucontext_t outside, inside;
static int status;                       // 0 done, 1 asks, -1 failed
static char *name_in, *arg_in;           // the call that waits
static size_t arg_len;
static char *out; static size_t out_len; // what the last call gave, or what it asks
static char *answer; static size_t answer_len;

static void set_out(const char *s, size_t n) { free(out); out = malloc(n + 1); memcpy(out, s, n); out[n] = 0; out_len = n; }
static char *dup_n(const uint8_t *s, size_t n) { char *t = malloc(n + 1); memcpy(t, s, n); t[n] = 0; return t; }

static void keep_error(void) {
  JSValue e = JS_GetException(cx);
  const char *m = JS_ToCString(cx, e);
  JSValue st = JS_IsObject(e) ? JS_GetPropertyStr(cx, e, "stack") : JS_UNDEFINED;
  const char *s = JS_IsUndefined(st) ? NULL : JS_ToCString(cx, st);
  size_t n = (m ? strlen(m) : 0) + (s ? strlen(s) : 0) + 16;
  char *b = malloc(n);
  snprintf(b, n, "%s%s%s", m ? m : "unknown error", s && *s ? "\n" : "", s ? s : "");
  set_out(b, strlen(b)); free(b);
  if (m) JS_FreeCString(cx, m);
  if (s) JS_FreeCString(cx, s);
  JS_FreeValue(cx, st); JS_FreeValue(cx, e);
}

// Promises that are ready. -1 when one threw.
static int run_jobs(void) {
  JSContext *c; int r;
  while ((r = JS_ExecutePendingJob(rt, &c)) > 0) {}
  return r;
}

#define ARG_STR(v, i) const char *v = JS_ToCString(ctx, argv[i]); if (!v) return JS_EXCEPTION
#define FN(name) static JSValue name(JSContext *ctx, JSValueConst self, int argc, JSValueConst *argv)

// ---- what a script may touch: it reads in the project's folders and writes in the cache, whatever it asks for

static char *run(char **a, size_t *size);
static char **reads, *cache_dir, *public_dir; static size_t n_reads;
static void keep_read(const char *p) { reads = realloc(reads, (n_reads + 1) * sizeof *reads); reads[n_reads++] = strdup(p); }
// Never the whole disk: an empty name or "/" adds nothing.
static bool add_read(const char *p) {
  char r[PATH_MAX];
  if (!p[strspn(p, "/")]) return false;
  if (!realpath(p, r)) return true;
  if (!r[1]) return false;
  keep_read(r);
  return true;
}
enum { OUTSIDE, FINE, HIDDEN };
// Where a real path lies. A hidden file or folder below one of the project's, such as .env or .git, is nobody's picture.
static int place_of(const char *r) {
  int found = OUTSIDE;
  for (size_t i = 0; i < n_reads; i++) {
    size_t n = strlen(reads[i]);
    if (strncmp(r, reads[i], n) || (r[n] && r[n] != '/')) continue;
    if (!strstr(r + n, "/.")) return FINE;
    found = HIDDEN;
  }
  return found;
}
// Links are followed first: what counts is the file they lead to. `r` gets that file's path, and only that is opened.
static bool may_read(const char *p, char *r) {
  if (!realpath(p, r)) return false;
  int w = place_of(r);
  if (w == FINE) return true;
  // Said once a file, for the first few.
  static char *told[5]; int i = 0; struct stat s;
  while (i < 5 && told[i] && strcmp(told[i], p)) i++;
  if (i == 5 || told[i] || stat(r, &s) || !S_ISREG(s.st_mode)) return false;
  told[i] = strdup(p);
  bool link = strcmp(p, r) && !strstr(p, "/../");
  if (w == HIDDEN) fprintf(stderr, "scar: %s%s%s is hidden, so the project's code can't read it\n", p, link ? ", a link to " : "", link ? r : "");
  else fprintf(stderr, "scar: %s%s%s is outside the project's folders, so its code can't read it. To allow that, name the folder in SCAR_READ\n", p, link ? ", a link to " : "", link ? r : "");
  return false;
}
// Fonts of this computer are fine too. fc-list is only asked when a font comes from nowhere else.
static bool may_font(const char *p, char *r) {
  static char *all; size_t n;
  if (realpath(p, r) && place_of(r) == FINE) return true;
  if (!all) { char *a[] = {"fc-list", "-f", "\n%{file}\n", NULL}; all = run(a, &n); if (!all) all = strdup(""); }
  char *q = NULL; if (asprintf(&q, "\n%s\n", p) < 0) return false;
  bool ok = strstr(all, q) != NULL; free(q);
  return ok ? realpath(p, r) != NULL : may_read(p, r);
}
extern int (*scar_gate)(const char *path, int font, char *real);
int scar_open_media(AVFormatContext **f, const char *p);
static int gate(const char *p, int font, char *r) { return font ? may_font(p, r) : may_read(p, r); }
// Blood names them before any script runs. `what`: 0 a folder or file to read, 1 the cache, 2 the public folder.
// From the first one on, Scar itself opens nothing else either: scripts write the page that it paints.
void rjs_allow(uint32_t what, const uint8_t *path, size_t n) {
  char *p = dup_n(path, n);
  scar_gate = gate;
  if (add_read(p)) {
    for (n = strlen(p); n > 1 && p[n - 1] == '/';) p[--n] = 0;
    if (what == 1) { cache_dir = p; return; }
    if (what == 2) { public_dir = p; return; }
  }
  free(p);
}
// The plain name of a file straight in the cache, or null. `kind` is what it has to start with.
static const char *cached(const char *p, const char *kind) {
  size_t n = cache_dir ? strlen(cache_dir) : 0;
  if (!n || strncmp(p, cache_dir, n) || p[n] != '/') return NULL;
  p += n + 1;
  if (!isalnum((unsigned char)*p) || strlen(p) > 200 || strncmp(p, kind, strlen(kind))) return NULL;
  for (const char *c = p; *c; c++) if (!isalnum((unsigned char)*c) && !strchr("._-", *c)) return NULL;
  return p;
}
static FILE *write_new(const char *p) { int d = open(p, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW | O_CLOEXEC, 0644); return d < 0 ? NULL : fdopen(d, "wb"); }

static uint8_t *slurp(const char *p, size_t *n) {
  FILE *f = fopen(p, "rb");
  struct stat s;
  if (!f) return NULL;
  if (fstat(fileno(f), &s) || !S_ISREG(s.st_mode)) { fclose(f); errno = EISDIR; return NULL; }
  uint8_t *b = malloc(s.st_size + 1);
  *n = fread(b, 1, s.st_size, f); b[*n] = 0; fclose(f);
  return b;
}
// Pictures come and go once a frame. The last two buffers are kept for the next ones, which otherwise cost the kernel a thousand empty pages each.
static void *spare[2];
static uint8_t *big_take(size_t n) {
  for (int i = 0; i < 2; i++) { size_t has = spare[i] ? malloc_usable_size(spare[i]) : 0; if (has >= n && has - n <= n / 4) { uint8_t *p = spare[i]; spare[i] = NULL; return p; } }
  return malloc(n);
}
static void big_give(void *p) {
  if (!p || malloc_usable_size(p) < 1u << 20) { free(p); return; }
  free(spare[1]); spare[1] = spare[0]; spare[0] = p;
}
static void *free_ab(JSRuntime *r, void *o, void *p, size_t n) { if (n) return realloc(p, n); big_give(p); return NULL; }

FN(js_read_text) { ARG_STR(p, 0); char r[PATH_MAX]; size_t n; uint8_t *b = may_read(p, r) ? slurp(r, &n) : NULL; JSValue v = b ? JS_NewStringLen(ctx, (char *)b, n) : JS_NULL; free(b); JS_FreeCString(ctx, p); return v; }
FN(js_read_bytes) { ARG_STR(p, 0); char r[PATH_MAX]; size_t n; uint8_t *b = may_read(p, r) ? slurp(r, &n) : NULL; JS_FreeCString(ctx, p); return b ? JS_NewArrayBuffer(ctx, b, n, 0, free_ab, NULL, false) : JS_NULL; }
FN(js_exists) { ARG_STR(p, 0); char r[PATH_MAX]; struct stat s; int no = !may_read(p, r) || stat(r, &s); JS_FreeCString(ctx, p); return JS_NewInt32(ctx, no ? 0 : S_ISDIR(s.st_mode) ? 2 : 1); }

// The memory of a buffer or a view of one, or null. No call into a script may come between this and its use: it could take the memory away.
static const uint8_t *bytes_of(JSContext *ctx, JSValueConst v, size_t *n) {
  size_t off = 0, len, el, whole; uint8_t *p = NULL;
  *n = 0;
  if (JS_IsArrayBuffer(v)) { p = JS_GetArrayBuffer(ctx, &len, v); }
  else if (JS_GetTypedArrayType(v) >= 0) { JSValue ab = JS_GetTypedArrayBuffer(ctx, v, &off, &len, &el); if (!JS_IsException(ab)) p = JS_GetArrayBuffer(ctx, &whole, ab); JS_FreeValue(ctx, ab); }
  if (JS_HasException(ctx)) { JS_FreeValue(ctx, JS_GetException(ctx)); return NULL; }
  if (p) *n = len;
  return p ? p + off : NULL;
}

// Writes to a new name first, so another worker never reads half a file.
FN(js_write_bytes) {
  ARG_STR(p, 0);
  size_t n; const uint8_t *b = bytes_of(ctx, argv[1], &n);
  if (!cached(p, "")) { JS_FreeCString(ctx, p); return JS_FALSE; }
  char t[PATH_MAX]; snprintf(t, sizeof t, "%s.%d", p, getpid());
  FILE *f = b ? write_new(t) : NULL;
  int ok = f && fwrite(b, 1, n, f) == n;
  if (f && fclose(f)) ok = 0;
  ok = ok && !rename(t, p);
  JS_FreeCString(ctx, p);
  return JS_NewBool(ctx, ok);
}

// Runs one of the two programs below with a list of arguments, no shell, and gives back what it prints. Null when it fails. Scripts can't call it.
static char *run(char **a, size_t *size) {
  int fd[2]; pid_t pid; int st = 1; char *b = NULL; size_t len = 0, cap = 0;
  if (!pipe2(fd, O_CLOEXEC)) {
    posix_spawn_file_actions_t fa; posix_spawn_file_actions_init(&fa);
    posix_spawn_file_actions_adddup2(&fa, fd[1], 1);
    posix_spawn_file_actions_addopen(&fa, 0, "/dev/null", O_RDONLY, 0);
    int bad = posix_spawnp(&pid, a[0], &fa, NULL, a, environ);
    posix_spawn_file_actions_destroy(&fa); close(fd[1]);
    if (!bad) {
      for (;;) { if (len + 65537 > cap) b = realloc(b, cap = cap * 2 + 65537); ssize_t r = read(fd[0], b + len, 65536); if (r < 0 && errno == EINTR) continue; if (r <= 0) break; len += r; }
      while (waitpid(pid, &st, 0) < 0 && errno == EINTR) {}
    }
    close(fd[0]);
  }
  if (st || !b) { free(b); return NULL; }
  b[len] = 0; *size = len;
  return b;
}

// fetch(address, file in the cache, headers): curl gets a page from the web. The headers are a list of "Name: value".
FN(js_fetch) {
  ARG_STR(u, 0); const char *p = JS_ToCString(ctx, argv[1]); if (!p) { JS_FreeCString(ctx, u); return JS_EXCEPTION; }
  bool ok = cached(p, "") && (!strncasecmp(u, "http://", 7) || !strncasecmp(u, "https://", 8));
  char part[PATH_MAX]; snprintf(part, sizeof part, "%s.%d.part", p, getpid());
  char *a[100] = {"curl", "-q", "-fsSL", "--globoff", "--proto", "=http,https", "--proto-redir", "=http,https", "--max-time", "60", "-o", part}; int n = 12, own = n;
  int64_t many = 0; JSValue l = JS_GetPropertyStr(ctx, argv[2], "length"); JS_ToInt64(ctx, &many, l); JS_FreeValue(ctx, l);
  bool threw = JS_HasException(ctx);
  if (many > 40) ok = false;
  for (int i = 0; ok && !threw && i < many; i++) {
    JSValue v = JS_GetPropertyUint32(ctx, argv[2], i); const char *s = JS_ToCString(ctx, v);
    // curl reads a header that starts with @ from a file, so a name has to be a name.
    size_t k = s ? strspn(s, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_") : 0;
    if (!k || s[k] != ':' || strpbrk(s, "\r\n")) ok = false; else { a[n++] = "-H"; a[n++] = strdup(s); }
    if (!s) threw = true;
    if (s) JS_FreeCString(ctx, s); JS_FreeValue(ctx, v);
  }
  if (ok && !threw) { a[n] = "--"; a[n + 1] = (char *)u; unlink(part); size_t size; char *b = run(a, &size); ok = b && !rename(part, p); free(b); if (!ok) unlink(part); }
  for (int i = own; i < n; i += 2) free(a[i + 1]);
  JS_FreeCString(ctx, u); JS_FreeCString(ctx, p);
  return threw ? JS_EXCEPTION : JS_NewBool(ctx, ok);
}
// What `fc-match -f FORMAT PATTERN` prints, asked of the library behind it: starting the program takes 5 ms, and a page asks for nine kinds of every
// font. Without the library the program is asked.
static char *match(const char *pattern, size_t *size) {
  static const char FORMAT[] = "%{file}\n%{family}\n%{variable}";
  static void *lib; static int up;
  static int (*init)(void), (*fill)(void *, void *, int); static void *(*parse)(const char *), *(*best)(void *, void *, int *); static void (*rest)(void *), (*drop)(void *); static char *(*print)(void *, const char *);
  if (!up) {
    up = -1; lib = dlopen("libfontconfig.so.1", RTLD_NOW | RTLD_LOCAL);
    if (lib && (init = dlsym(lib, "FcInit")) && (parse = dlsym(lib, "FcNameParse")) && (fill = dlsym(lib, "FcConfigSubstitute")) && (rest = dlsym(lib, "FcDefaultSubstitute"))
        && (best = dlsym(lib, "FcFontMatch")) && (print = dlsym(lib, "FcPatternFormat")) && (drop = dlsym(lib, "FcPatternDestroy")) && init()) up = 1;
  }
  if (up < 0) { char *a[] = {"fc-match", "-f", (char *)FORMAT, "--", (char *)pattern, NULL}; return run(a, size); }
  void *p = parse(pattern), *m = NULL; int how; char *b = NULL;
  if (!p) return NULL;
  fill(NULL, p, 0); rest(p);
  if ((m = best(NULL, p, &how))) { b = print(m, FORMAT); drop(m); }
  drop(p);
  if (b) *size = strlen(b);
  return b;
}
// fontMatch(family, weight as fontconfig counts, slanted): the file of a font on this computer, its family, and whether it holds a range of weights.
FN(js_font_match) {
  ARG_STR(s, 0); int32_t w = 80; JS_ToInt32(ctx, &w, argv[1]); int slant = JS_ToBool(ctx, argv[2]);
  char q[600]; size_t k = 0;
  for (const char *c = s; *c && k < 500; c++) { if (strchr("-:,\\=", *c)) q[k++] = '\\'; q[k++] = *c; }
  snprintf(q + k, sizeof q - k, ":weight=%d%s", w, slant ? ":slant=100" : "");
  JS_FreeCString(ctx, s);
  size_t n; char *b = match(q, &n);
  if (!b) return JS_NULL;
  char *e = strchr(b, '\n'); if (e) { *e = 0; add_read(b); *e = '\n'; }
  JSValue v = JS_NewStringLen(ctx, b, n); free(b);
  return v;
}
// link(file, link-… in the cache): a second name for a file that can be read anyway.
FN(js_link) {
  ARG_STR(to, 0); const char *p = JS_ToCString(ctx, argv[1]); if (!p) { JS_FreeCString(ctx, to); return JS_EXCEPTION; }
  char t[PATH_MAX]; snprintf(t, sizeof t, "%s.%d", p, getpid());
  char r[PATH_MAX]; bool ok = cached(p, "link-") && may_read(to, r);
  if (ok) { unlink(t); ok = !symlink(r, t) && !rename(t, p); }
  JS_FreeCString(ctx, to); JS_FreeCString(ctx, p);
  return JS_NewBool(ctx, ok);
}
static int by_name(const FTSENT **a, const FTSENT **b) { return strcmp((*a)->fts_name, (*b)->fts_name); }
// The files of the public folder, a line for each: name, size and when it changed. Hidden ones, and links that lead away, aren't in it.
FN(js_files) {
  if (!public_dir) return JS_NewString(ctx, "");
  char *at[] = {public_dir, NULL}, *b = NULL, r[PATH_MAX]; size_t n = 0, skip = strlen(public_dir) + 1; FILE *o = open_memstream(&b, &n); FTS *f = fts_open(at, FTS_PHYSICAL | FTS_COMFOLLOW | FTS_NOCHDIR, by_name); FTSENT *e;
  while (f && (e = fts_read(f))) {
    if (e->fts_level && *e->fts_name == '.') { fts_set(f, e, FTS_SKIP); continue; }
    if (e->fts_info == FTS_SL && realpath(e->fts_path, r) && place_of(r) == FINE) fts_set(f, e, FTS_FOLLOW);
    else if (e->fts_level && e->fts_info == FTS_F && e->fts_pathlen > skip) fprintf(o, "%s\t%lld\t%lld.%09ld\n", e->fts_path + skip, (long long)e->fts_statp->st_size, (long long)e->fts_statp->st_mtim.tv_sec, e->fts_statp->st_mtim.tv_nsec);
  }
  if (f) fts_close(f);
  fclose(o); JSValue v = JS_NewStringLen(ctx, b, n); free(b);
  return v;
}
// Takes away a canvas that Blood painted, once it has been read.
FN(js_drop) { ARG_STR(p, 0); if (cached(p, "canvas-")) unlink(p); JS_FreeCString(ctx, p); return JS_UNDEFINED; }
// Takes away the pictures this run made for single frames.
static int own_pid;
FN(js_tidy) {
  char k[32]; snprintf(k, sizeof k, "px-%d-", own_pid); DIR *d = cache_dir ? opendir(cache_dir) : NULL; struct dirent *e;
  while (d && (e = readdir(d))) if (!strncmp(e->d_name, k, strlen(k))) unlinkat(dirfd(d), e->d_name, 0);
  if (d) closedir(d);
  return JS_UNDEFINED;
}

// turn(bytes, bytes in a row, rows, upside down, multiply): a copy with its rows in the other order, or with colours multiplied by their transparency, or both.
FN(js_turn) {
  int64_t row = 0, rows = 0; JS_ToInt64(ctx, &row, argv[1]); JS_ToInt64(ctx, &rows, argv[2]); int flip = JS_ToBool(ctx, argv[3]), mul = JS_ToBool(ctx, argv[4]);
  if (JS_HasException(ctx)) return JS_EXCEPTION;
  size_t n; const uint8_t *px = bytes_of(ctx, argv[0], &n);
  if (!px || row < 1 || rows < 1 || (uint64_t)row > n || (uint64_t)rows > n / row) return JS_ThrowRangeError(ctx, "not enough pixels");
  size_t used = (size_t)row * rows; uint8_t *b = big_take(n);
  if (!b) return JS_ThrowOutOfMemory(ctx);
  for (int64_t y = 0; y < rows; y++) memcpy(b + y * row, px + (flip ? rows - 1 - y : y) * row, row);
  memset(b + used, 0, n - used);
  if (mul) for (size_t i = 0; i + 4 <= used; i += 4) if (b[i + 3] < 255) for (int k = 0; k < 3; k++) b[i + k] = b[i + k] * b[i + 3] / 255.0 + 0.5;
  return JS_NewArrayBuffer(ctx, b, n, 0, free_ab, NULL, false);
}

// room(bytes): empty memory for a picture that's gone again within the frame.
FN(js_room) {
  int64_t n = 0; JS_ToInt64(ctx, &n, argv[0]); if (JS_HasException(ctx)) return JS_EXCEPTION;
  if (n < 1 || n > 1 << 30) return JS_ThrowRangeError(ctx, "no room for that");
  uint8_t *b = big_take(n); if (!b) return JS_ThrowOutOfMemory(ctx);
  memset(b, 0, n);
  return JS_NewArrayBuffer(ctx, b, n, 0, free_ab, NULL, false);
}

// Straight RGBA as a QOI file (https://qoiformat.org, a public domain format). `flip` when the first row is the lowest, as OpenGL has it.
FN(js_write_qoi) {
  ARG_STR(p, 0);
  size_t n; int32_t w = 0, h = 0;
  JS_ToInt32(ctx, &w, argv[2]); JS_ToInt32(ctx, &h, argv[3]); int flip = argc > 4 && JS_ToBool(ctx, argv[4]); int32_t how = 0; if (argc > 5) JS_ToInt32(ctx, &how, argv[5]);
  if (JS_HasException(ctx)) { JS_FreeCString(ctx, p); return JS_EXCEPTION; }
  const uint8_t *px = bytes_of(ctx, argv[1], &n);
  if (!cached(p, "px-")) { JS_FreeCString(ctx, p); return JS_FALSE; }
  if (!px || w < 1 || h < 1 || (size_t)w * h * 4 > n) { JS_FreeCString(ctx, p); return JS_ThrowRangeError(ctx, "not enough pixels"); }
  int rjs_write_qoi(const char *p, const uint8_t *px, int w, int h, int flip, int how);
  int r = rjs_write_qoi(p, px, w, h, flip, how);
  JS_FreeCString(ctx, p);
  return JS_NewBool(ctx, r == 0);
}
// `how`: 1 when colours are multiplied by their transparency, 2 when everything is solid.
int rjs_write_qoi(const char *p, const uint8_t *px, int w, int h, int flip, int how) {
  static uint8_t *b; static size_t room; uint32_t seen[64] = {0}, last = 0xff000000u, raw = 0; int run = 0; bool any = false;
  if (room < (size_t)w * h * 5 + 22) { free(b); b = malloc(room = (size_t)w * h * 5 + 22); if (!b) { room = 0; return -1; } }
  uint8_t *o = b;
  memcpy(o, "qoif", 4); o += 4;
  for (int i = 0; i < 4; i++) *o++ = w >> (24 - i * 8);
  for (int i = 0; i < 4; i++) *o++ = h >> (24 - i * 8);
  *o++ = 4; *o++ = 0;
  for (int y = 0; y < h; y++) {
    const uint8_t *from = px + (size_t)(flip ? h - 1 - y : y) * w * 4; uint8_t s[4];
    for (int x = 0; x < w; x++, from += 4) {
      // A pixel like the one before it needs no work, and most pictures have long rows of those.
      uint32_t now; memcpy(&now, from, 4);
      if (any && now == raw) {
        uint64_t two = (uint64_t)raw << 32 | raw, next; int k = 1;
        while (x + k + 2 <= w && (memcpy(&next, from + k * 4, 8), next == two)) k += 2;
        for (run += k; run >= 62; run -= 62) *o++ = 0xc0 | 61;
        x += k - 1; from += (k - 1) * 4; continue;
      }
      any = true; raw = now; memcpy(s, from, 4);
      if (how == 2) s[3] = 255;
      else if (how == 1 && s[3] < 255) { if (!s[3]) memset(s, 0, 4); else for (int k = 0; k < 3; k++) { int v = (s[k] * 255 + s[3] / 2) / s[3]; s[k] = v > 255 ? 255 : v; } }
      uint32_t c; memcpy(&c, s, 4);
      if (c == last) { if (++run == 62) { *o++ = 0xc0 | 61; run = 0; } continue; }
      if (run) { *o++ = 0xc0 | (run - 1); run = 0; }
      unsigned k = (s[0] * 3 + s[1] * 5 + s[2] * 7 + s[3] * 11) & 63;
      const uint8_t *q = (const uint8_t *)&last;
      if (seen[k] == c) *o++ = k;
      else {
        seen[k] = c;
        if (s[3] == q[3]) {
          int8_t r = s[0] - q[0], g = s[1] - q[1], u = s[2] - q[2], rg = r - g, bg = u - g;
          if (r > -3 && r < 2 && g > -3 && g < 2 && u > -3 && u < 2) *o++ = 0x40 | (r + 2) << 4 | (g + 2) << 2 | (u + 2);
          else if (rg > -9 && rg < 8 && g > -33 && g < 32 && bg > -9 && bg < 8) { *o++ = 0x80 | (g + 32); *o++ = (rg + 8) << 4 | (bg + 8); }
          else { *o++ = 0xfe; *o++ = s[0]; *o++ = s[1]; *o++ = s[2]; }
        } else { *o++ = 0xff; memcpy(o, s, 4); o += 4; }
      }
      last = c;
    }
  }
  if (run) *o++ = 0xc0 | (run - 1);
  memcpy(o, "\0\0\0\0\0\0\0\1", 8); o += 8;
  FILE *f = write_new(p);
  int ok = f && fwrite(b, 1, o - b, f) == (size_t)(o - b);
  if (f && fclose(f)) ok = 0;
  return ok ? 0 : -1;
}

FN(js_log) { ARG_STR(s, 0); fprintf(stderr, "%s\n", s); JS_FreeCString(ctx, s); return JS_UNDEFINED; }
FN(js_jobs) { return JS_NewInt32(ctx, run_jobs()); }

// Stops the script and hands a question to Blood.
FN(js_ask) {
  size_t n; const char *s = JS_ToCStringLen(ctx, &n, argv[0]);
  if (!s) return JS_EXCEPTION;
  set_out(s, n); JS_FreeCString(ctx, s);
  status = 1;
  swapcontext(&inside, &outside);
  return JS_NewStringLen(ctx, answer ? answer : "", answer_len);
}

// ---- fonts and files, through the same code that draws them

int64_t scar_font_open(const uint8_t *path, size_t n);
int32_t scar_font_box(int64_t h, double size, double weight, double *out, size_t n);
int64_t scar_shape(int64_t h, double size, double weight, double tracking, const uint8_t *text, size_t n, double *out, size_t cap);
int64_t scar_audio_open(const uint8_t *path, size_t n, const uint8_t *filter, size_t fn, double from, double len, int32_t rate);
uint64_t scar_audio_len(int64_t h);
void scar_audio_take(int64_t h, float *out, size_t n);
uint64_t scar_why(uint8_t *out, size_t n);
int32_t scar_covers(int64_t h, uint32_t c);
int32_t scar_font_looks(int64_t h, double *out, size_t n);

static JSValue fail_native(JSContext *ctx) { char b[513]; b[scar_why((uint8_t *)b, 512)] = 0; return JS_ThrowInternalError(ctx, "%s", b); }

FN(js_font) { ARG_STR(p, 0); int64_t h = scar_font_open((const uint8_t *)p, strlen(p)); JS_FreeCString(ctx, p); return h < 0 ? fail_native(ctx) : JS_NewInt64(ctx, h); }
FN(js_covers) { int64_t h; uint32_t c; JS_ToInt64(ctx, &h, argv[0]); JS_ToUint32(ctx, &c, argv[1]); return JS_NewBool(ctx, scar_covers(h, c) != 0); }
// fontRange(font): the lightest and the boldest weight of a font that holds a range, or 0 and 0, and the weight of its letters.
FN(js_font_range) {
  int64_t h; double r[3]; JS_ToInt64(ctx, &h, argv[0]); scar_font_looks(h, r, 3);
  JSValue a = JS_NewArray(ctx); for (uint32_t i = 0; i < 3; i++) JS_SetPropertyUint32(ctx, a, i, JS_NewFloat64(ctx, r[i]));
  return a;
}
FN(js_font_box) {
  int64_t h; double s, w, o[8] = {0};
  JS_ToInt64(ctx, &h, argv[0]); JS_ToFloat64(ctx, &s, argv[1]); JS_ToFloat64(ctx, &w, argv[2]);
  if (scar_font_box(h, s, w, o, 8) < 0) return fail_native(ctx);
  JSValue a = JS_NewArray(ctx);
  for (int i = 0; i < 8; i++) JS_SetPropertyUint32(ctx, a, i, JS_NewFloat64(ctx, o[i]));
  return a;
}
// How wide a text is: font, size, weight, letter spacing, text.
FN(js_text_width) {
  int64_t h; double s, w, t; size_t n;
  JS_ToInt64(ctx, &h, argv[0]); JS_ToFloat64(ctx, &s, argv[1]); JS_ToFloat64(ctx, &w, argv[2]); JS_ToFloat64(ctx, &t, argv[3]);
  const char *x = JS_ToCStringLen(ctx, &n, argv[4]);
  if (!x) return JS_EXCEPTION;
  size_t cap = (n + 4) * 8; double *o = calloc(cap, sizeof *o);
  int64_t r = scar_shape(h, s, w, t, (const uint8_t *)x, n, o, cap);
  double wide = r < 0 ? 0 : o[cap - 1];
  JS_FreeCString(ctx, x); free(o);
  return r < 0 ? fail_native(ctx) : JS_NewFloat64(ctx, wide);
}
// A sound as stereo floats at 48000 a second.
FN(js_sound) {
  ARG_STR(p, 0);
  int32_t rate = 48000; if (argc > 1) JS_ToInt32(ctx, &rate, argv[1]);
  int64_t h = scar_audio_open((const uint8_t *)p, strlen(p), (const uint8_t *)"", 0, 0, -1, rate);
  JS_FreeCString(ctx, p);
  if (h < 0) return fail_native(ctx);
  size_t n = scar_audio_len(h) * 2; float *b = malloc(n * 4 + 4);
  scar_audio_take(h, b, n);
  return JS_NewArrayBuffer(ctx, (uint8_t *)b, n * 4, 0, free_ab, NULL, false);
}
// What's in a media file, without decoding it.
FN(js_probe) {
  ARG_STR(p, 0); char r[PATH_MAX]; if (!may_read(p, r)) { JS_FreeCString(ctx, p); return JS_NULL; }
  AVFormatContext *f = NULL;
  int e = scar_open_media(&f, r);
  JS_FreeCString(ctx, p);
  if (e < 0 || avformat_find_stream_info(f, NULL) < 0) { avformat_close_input(&f); return JS_NULL; }
  JSValue o = JS_NewObject(ctx);
  int v = av_find_best_stream(f, AVMEDIA_TYPE_VIDEO, -1, -1, NULL, 0), a = av_find_best_stream(f, AVMEDIA_TYPE_AUDIO, -1, -1, NULL, 0);
  double d = f->duration > 0 ? f->duration / (double)AV_TIME_BASE : 0;
  if (v >= 0) {
    AVStream *s = f->streams[v];
    JS_SetPropertyStr(ctx, o, "width", JS_NewInt32(ctx, s->codecpar->width)); JS_SetPropertyStr(ctx, o, "height", JS_NewInt32(ctx, s->codecpar->height));
    JS_SetPropertyStr(ctx, o, "fps", JS_NewFloat64(ctx, av_q2d(s->avg_frame_rate)));
    JS_SetPropertyStr(ctx, o, "codec", JS_NewString(ctx, avcodec_get_name(s->codecpar->codec_id)));
    if (s->duration > 0) JS_SetPropertyStr(ctx, o, "videoDuration", JS_NewFloat64(ctx, s->duration * av_q2d(s->time_base)));
  }
  if (a >= 0) { AVStream *s = f->streams[a]; JS_SetPropertyStr(ctx, o, "sampleRate", JS_NewInt32(ctx, s->codecpar->sample_rate)); JS_SetPropertyStr(ctx, o, "channels", JS_NewInt32(ctx, s->codecpar->ch_layout.nb_channels)); if (s->duration > 0) JS_SetPropertyStr(ctx, o, "audioDuration", JS_NewFloat64(ctx, s->duration * av_q2d(s->time_base))); }
  JS_SetPropertyStr(ctx, o, "duration", JS_NewFloat64(ctx, d));
  JS_SetPropertyStr(ctx, o, "hasVideo", JS_NewBool(ctx, v >= 0)); JS_SetPropertyStr(ctx, o, "hasAudio", JS_NewBool(ctx, a >= 0));
  avformat_close_input(&f);
  return o;
}

// A picture, or a moment of a video, as straight RGBA. ffmpeg reads the file. The last few files stay open, so that the frames of a
// video one after another cost no seeking.
int64_t scar_video_open(const uint8_t *path, size_t n, int32_t threads);
AVFrame *scar_video_at(int64_t h, double t);
void scar_video_close(int64_t h);
typedef struct { char *path; int64_t h; uint64_t used; struct SwsContext *z; } Reel;
static Reel reels[6];
static void reel_free(Reel *r) { if (r->path) scar_video_close(r->h); free(r->path); sws_freeContext(r->z); memset(r, 0, sizeof *r); }
static Reel *reel_open(const char *p) {
  static uint64_t turn; Reel *r = &reels[0];
  for (int i = 0; i < 6; i++) { if (reels[i].path && !strcmp(reels[i].path, p)) { reels[i].used = ++turn; return &reels[i]; } if (reels[i].used < r->used) r = &reels[i]; }
  reel_free(r);
  int64_t h = scar_video_open((const uint8_t *)p, strlen(p), 1);
  if (h <= 0) return NULL;
  r->h = h; r->path = strdup(p); r->used = ++turn;
  return r;
}
// A picture as RGBA, w * h * 4 bytes. ffmpeg works out packed RGBA one pixel at a time, but red, green and blue apart many at once, with the same sums.
// So pictures without transparency come apart, a strip of rows after another, and are put together here.
enum { STRIP = 32, ROOM = STRIP * 2 };
bool rjs_rgba(struct SwsContext **z, const AVFrame *v, uint8_t *b, bool packed) {
  int w = v->width, h = v->height; const AVPixFmtDescriptor *d = av_pix_fmt_desc_get(v->format);
  if (!d) return false;
  bool apart = !packed && d->nb_components == 3 && !(d->flags & (AV_PIX_FMT_FLAG_RGB | AV_PIX_FMT_FLAG_PAL | AV_PIX_FMT_FLAG_ALPHA | AV_PIX_FMT_FLAG_HWACCEL | AV_PIX_FMT_FLAG_BITSTREAM)) && d->log2_chroma_h <= 2 && h > 8;
  *z = sws_getCachedContext(*z, w, h, v->format, w, h, apart ? AV_PIX_FMT_GBRP : AV_PIX_FMT_RGBA, SWS_BILINEAR | SWS_ACCURATE_RND | SWS_FULL_CHR_H_INT, NULL, NULL, NULL);
  if (!*z) return false;
  const int *in = sws_getCoefficients(v->colorspace == AVCOL_SPC_BT709 || (v->colorspace == AVCOL_SPC_UNSPECIFIED && h >= 720) ? SWS_CS_ITU709 : SWS_CS_ITU601);
  sws_setColorspaceDetails(*z, in, v->color_range == AVCOL_RANGE_JPEG, in, 1, 0, 1 << 16, 1 << 16);
  if (!apart) { int line[4] = {w * 4}; uint8_t *to[4] = {b}; return sws_scale(*z, (const uint8_t *const *)v->data, v->linesize, 0, h, to, line) == h; }
  static uint8_t *strip; static size_t room; size_t row = ((size_t)w + 63 & ~(size_t)63) + 64, all = row * ROOM;
  if (room < all * 3) { free(strip); strip = NULL; room = 0; if (posix_memalign((void **)&strip, 64, all * 3)) return false; room = all * 3; }
  int done = 0;
  for (int y = 0; y < h; y += STRIP) {
    const uint8_t *from[4] = {0}; int n = h - y < STRIP ? h - y : STRIP, planes = av_pix_fmt_count_planes(v->format);
    for (int i = 0; i < planes; i++) from[i] = v->data[i] + (ptrdiff_t)(i ? y >> d->log2_chroma_h : y) * v->linesize[i];
    // ffmpeg counts rows from the top of the picture. The strip starts at the first row that isn't out yet.
    uint8_t *to[4]; int line[4] = {row, row, row}; for (int i = 0; i < 3; i++) to[i] = (uint8_t *)((uintptr_t)(strip + all * i) - (uintptr_t)done * row); to[3] = NULL;
    int got = sws_scale(*z, from, v->linesize, y, n, to, line);
    if (got < 0 || got > ROOM || done + got > h) return false;
    for (int k = 0; k < got; k++) {
      const uint8_t *restrict g = strip + k * row, *restrict u = g + all, *restrict r = u + all; uint8_t *restrict o = b + (size_t)(done + k) * w * 4;
      for (int x = 0; x < w; x++) { o[x * 4] = r[x]; o[x * 4 + 1] = g[x]; o[x * 4 + 2] = u[x]; o[x * 4 + 3] = 255; }
    }
    done += got;
  }
  return done == h;
}
static bool rgba_of(struct SwsContext **z, const AVFrame *v, uint8_t *b) { return rjs_rgba(z, v, b, false); }
FN(js_pixels) {
  ARG_STR(p, 0); char real[PATH_MAX]; if (!may_read(p, real)) { JS_FreeCString(ctx, p); return JS_NULL; }
  double at = 0; if (argc > 1) JS_ToFloat64(ctx, &at, argv[1]);
  Reel *r = reel_open(real); JS_FreeCString(ctx, p);
  if (!r) return JS_NULL;
  // Times come from scripts, rounded, so a picture may be up to a millisecond away.
  AVFrame *v = scar_video_at(r->h, at + 0.0009); if (!v) return JS_NULL;
  int w = v->width, h = v->height; uint8_t *b = big_take((size_t)w * h * 4);
  if (v->format == AV_PIX_FMT_RGBA) for (int y = 0; y < h; y++) memcpy(b + (size_t)y * w * 4, v->data[0] + (ptrdiff_t)y * v->linesize[0], (size_t)w * 4);
  else if (!rgba_of(&r->z, v, b)) { free(b); return JS_NULL; }
  JSValue o = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, o, "w", JS_NewInt32(ctx, w)); JS_SetPropertyStr(ctx, o, "h", JS_NewInt32(ctx, h)); JS_SetPropertyStr(ctx, o, "px", JS_NewArrayBuffer(ctx, b, (size_t)w * h * 4, 0, free_ab, NULL, false));
  return o;
}

static int start(void) {
  rt = JS_NewRuntime();
  JS_SetMaxStackSize(rt, STACK - (1u << 20));
  JS_SetGCThreshold(rt, 64u << 20);
  cx = JS_NewContext(rt);
  JSValue g = JS_GetGlobalObject(cx), n = JS_NewObject(cx);
  static const struct { const char *n; JSCFunction *f; int a; } all[] = {
    {"readText", js_read_text, 1}, {"readBytes", js_read_bytes, 1}, {"writeBytes", js_write_bytes, 2}, {"exists", js_exists, 1}, {"writeQoi", js_write_qoi, 6}, {"turn", js_turn, 5}, {"room", js_room, 1}, {"pixels", js_pixels, 2}, {"fetch", js_fetch, 3}, {"fontMatch", js_font_match, 3}, {"link", js_link, 2}, {"files", js_files, 0}, {"drop", js_drop, 1}, {"tidy", js_tidy, 0}, {"log", js_log, 1},
    {"jobs", js_jobs, 0}, {"ask", js_ask, 1}, {"font", js_font, 1}, {"covers", js_covers, 2}, {"fontRange", js_font_range, 1}, {"fontBox", js_font_box, 3}, {"textWidth", js_text_width, 5}, {"sound", js_sound, 2}, {"probe", js_probe, 1}};
  for (size_t i = 0; i < sizeof all / sizeof *all; i++) JS_SetPropertyStr(cx, n, all[i].n, JS_NewCFunction(cx, all[i].f, all[i].n, all[i].a));
  JS_SetPropertyStr(cx, n, "pid", JS_NewInt32(cx, own_pid = getpid()));
  rjs_gl_init(cx, n);
  // js/native.js takes this away again before the project's own code runs.
  JS_SetPropertyStr(cx, g, "__native", n);
  JS_FreeValue(cx, g);
  return 0;
}

// ---- compiled scripts

// A script is compiled once. The result lies beside it, as NAME.jsc, for the next time. The engine doesn't check compiled code, so it may only
// come from here: scripts write in the cache folder alone, and this is outside of it. What was compiled from other text or by another engine,
// or wasn't written whole, is compiled again.
typedef struct { char what[24]; uint64_t source, source_len, code, code_len; } Compiled;
static uint64_t sum_of(const uint8_t *b, size_t n) {
  uint64_t h = 0x9e3779b97f4a7c15u ^ n, w;
  for (; n >= 8; b += 8, n -= 8) { memcpy(&w, b, 8); h = (h ^ w) * 0xff51afd7ed558ccdu; h ^= h >> 32; }
  w = 0; memcpy(&w, b, n); h = (h ^ w) * 0xc4ceb9fe1a85ec53u;
  return h ^ h >> 29;
}
static JSValue load_script(const uint8_t *b, size_t n) {
  Compiled c = {.source = sum_of(b, n), .source_len = n};
  snprintf(c.what, sizeof c.what, "scar1 %s %zu", JS_GetVersion(), sizeof(void *));
  char p[PATH_MAX], t[PATH_MAX]; bool named = (size_t)snprintf(p, sizeof p, "%sc", arg_in) < sizeof p && (size_t)snprintf(t, sizeof t, "%s.%d", p, getpid()) < sizeof t;
  size_t m = 0; uint8_t *k = named ? slurp(p, &m) : NULL; const Compiled *h = (const Compiled *)k;
  if (k && m > sizeof c && !memcmp(h->what, c.what, sizeof c.what) && h->source == c.source && h->source_len == n && h->code_len == m - sizeof c && h->code == sum_of(k + sizeof c, m - sizeof c)) {
    JSValue f = JS_ReadObject(cx, k + sizeof c, m - sizeof c, JS_READ_OBJ_BYTECODE);
    if (!JS_IsException(f)) { free(k); return JS_EvalFunction(cx, f); }
    JS_FreeValue(cx, JS_GetException(cx));
  }
  free(k);
  JSValue f = JS_Eval(cx, (const char *)b, n, arg_in, JS_EVAL_TYPE_GLOBAL | JS_EVAL_FLAG_COMPILE_ONLY);
  if (JS_IsException(f)) return f;
  uint8_t *o = named ? JS_WriteObject(cx, &m, f, JS_WRITE_OBJ_BYTECODE) : NULL;
  if (o) {
    c.code = sum_of(o, m); c.code_len = m;
    // It goes there whole or not at all. Without it the next run compiles again.
    FILE *w = write_new(t); bool ok = w && fwrite(&c, sizeof c, 1, w) == 1 && fwrite(o, 1, m, w) == m;
    if (w && fclose(w)) ok = false;
    if (w && (!ok || rename(t, p))) unlink(t);
    js_free(cx, o);
  } else if (JS_HasException(cx)) JS_FreeValue(cx, JS_GetException(cx));
  return JS_EvalFunction(cx, f);
}

// Answers calls one after another, for as long as the program runs. A call named "load" runs a script file, and "eval" a script.
static void loop(void) {
  start();
  for (;;) {
    JS_UpdateStackTop(rt);
    JSValue r;
    if (!strcmp(name_in, "load")) {
      size_t n; uint8_t *b = slurp(arg_in, &n);
      if (!b) { char m[600]; snprintf(m, sizeof m, "cannot read %.500s", arg_in); set_out(m, strlen(m)); status = -1; swapcontext(&inside, &outside); continue; }
      r = load_script(b, n);
      free(b);
    } else if (!strcmp(name_in, "eval")) r = JS_Eval(cx, arg_in, arg_len, "scar", JS_EVAL_TYPE_GLOBAL);
    else {
      JSValue g = JS_GetGlobalObject(cx), o = JS_GetPropertyStr(cx, g, "__scar"), f = JS_GetPropertyStr(cx, o, name_in), a = JS_NewStringLen(cx, arg_in, arg_len);
      r = JS_Call(cx, f, o, 1, &a);
      JS_FreeValue(cx, a); JS_FreeValue(cx, f); JS_FreeValue(cx, o); JS_FreeValue(cx, g);
    }
    if (JS_IsException(r)) { keep_error(); status = -1; }
    else {
      size_t n; const char *s = JS_IsUndefined(r) ? NULL : JS_ToCStringLen(cx, &n, r);
      set_out(s ? s : "", s ? n : 0); if (s) JS_FreeCString(cx, s);
      status = 0;
    }
    JS_FreeValue(cx, r);
    swapcontext(&inside, &outside);
  }
}

// 0 when it's done, 1 when the script asks something first, -1 when it failed. `rjs_take` has the words either way.
int32_t rjs_call(const uint8_t *name, size_t n, const uint8_t *arg, size_t an) {
  static int up;
  free(name_in); free(arg_in);
  name_in = dup_n(name, n); arg_in = dup_n(arg, an); arg_len = an;
  if (!up) {
    up = 1;
    void *s = mmap(NULL, STACK, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
    if (s == MAP_FAILED) return -1;
    getcontext(&inside);
    inside.uc_stack.ss_sp = s; inside.uc_stack.ss_size = STACK; inside.uc_link = NULL;
    makecontext(&inside, loop, 0);
  }
  swapcontext(&outside, &inside);
  return status;
}
int32_t rjs_answer(const uint8_t *s, size_t n) { free(answer); answer = dup_n(s, n); answer_len = n; swapcontext(&outside, &inside); return status; }
uint64_t rjs_size(void) { return out_len; }
void rjs_take(uint8_t *o, size_t n) { memcpy(o, out, n < out_len ? n : out_len); }

// ---- the drawn-up frames, shared by all workers: each writes to a file of its own, and a table says where a frame is

struct slot { int32_t who; int64_t at, len; };
static struct slot *table; static uint64_t slots; static int files[256]; static int own = -1; static int64_t end_at;

int32_t rjs_store_open(const uint8_t *dir, size_t n, uint32_t workers, uint64_t frames) {
  if (workers > 256) return -1;
  slots = frames;
  table = mmap(NULL, (frames + 1) * sizeof *table, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
  if (table == MAP_FAILED) return -1;
  for (uint64_t i = 0; i < frames; i++) table[i].who = -1;
  // Files without a name: they go when the last worker ends.
  char *d = dup_n(dir, n);
  for (uint32_t i = 0; i < workers; i++) if ((files[i] = open(d, O_TMPFILE | O_RDWR | O_CLOEXEC, 0600)) < 0) {
    char t[4200]; snprintf(t, sizeof t, "%s/.frames.XXXXXX", d);
    if ((files[i] = mkostemp(t, O_CLOEXEC)) < 0) { free(d); return -1; }
    unlink(t);
  }
  free(d);
  return 0;
}
void rjs_store_own(uint32_t who) { own = who; end_at = lseek(files[who], 0, SEEK_END); }
int32_t rjs_store_put(uint64_t i, const uint8_t *s, size_t n) {
  static uint8_t *last; static size_t last_n; static int64_t last_at;
  if (i >= slots || own < 0) return -1;
  if (last && last_n == n && !memcmp(last, s, n)) { table[i] = (struct slot){own, last_at, n}; return 0; }
  for (size_t k = 0; k < n;) { ssize_t r = pwrite(files[own], s + k, n - k, end_at + k); if (r < 0 && errno == EINTR) continue; if (r <= 0) return -1; k += r; }
  free(last); last = (uint8_t *)dup_n(s, n); last_n = n; last_at = end_at;
  table[i] = (struct slot){own, end_at, n};
  end_at += n;
  return 0;
}
int64_t rjs_store_len(uint64_t i) { return i < slots && table[i].who >= 0 ? table[i].len : -1; }
int32_t rjs_store_get(uint64_t i, uint8_t *o, size_t n) {
  if (i >= slots || table[i].who < 0) return -1;
  for (size_t k = 0; k < n;) { ssize_t r = pread(files[table[i].who], o + k, n - k, table[i].at + k); if (r < 0 && errno == EINTR) continue; if (r <= 0) return -1; k += r; }
  return 0;
}
