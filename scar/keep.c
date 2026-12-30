// What a render keeps for the next one. Finished pieces of video lie in a folder, each under a name made from everything that shaped it.
// This half knows files: which ones a render opened, whether they changed, and how a piece gets in and out of the folder whole.
// job.blood decides what a piece is and makes its name.
#define _GNU_SOURCE
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <link.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#include <libavcodec/avcodec.h>
#include <libavutil/cpu.h>

#include "keep.h"

#define FAIL(...) do { scar_say(__VA_ARGS__); return -1; } while (0)

// ---------------------------------------------------------------- numbers for things

static uint64_t fold(uint64_t a, uint64_t b) { __uint128_t p = (__uint128_t)(a ^ 0x9E3779B97F4A7C15u) * (b ^ 0xD6E8FEB86659FD93u); return (uint64_t)p ^ (uint64_t)(p >> 64) ^ a; }
static uint64_t sum_of(const void *at, size_t n, uint64_t k) {
  const uint8_t *s = at; uint64_t v;
  k = fold(k, n);
  if (n >= 64) {
    // Four at a time, because one after the other waits for each.
    uint64_t q[4] = {k, ~k, k ^ 0xA0761D6478BD642Fu, k ^ 0xE7037ED1A0B428DBu}, w[4];
    for (; n >= 32; s += 32, n -= 32) { memcpy(w, s, 32); for (int i = 0; i < 4; i++) q[i] = fold(q[i], w[i]); }
    k = fold(fold(q[0], q[1]), fold(q[2], q[3]));
  }
  for (; n >= 8; s += 8, n -= 8) { memcpy(&v, s, 8); k = fold(k, v); }
  if (n) { v = 0; memcpy(&v, s, n); k = fold(k, v); }
  return k;
}
uint64_t scar_sum(const void *at, size_t n, uint64_t seed) { return sum_of(at, n, seed); }
static uint64_t sum_text(const char *s, uint64_t k) { return sum_of(s, strlen(s), k); }

// ---------------------------------------------------------------- the files a render reads

// Size and times alone would miss a file that was swapped for another with its old date, but the kernel's own change time doesn't.
typedef struct { uint64_t dev, ino, size, mtime, ctime; } Mark;
typedef struct { char *real; uint64_t base, id; Mark mark; int font; } Known;
static Known *known; static size_t knowns, known_room;
static uint32_t *spots; static size_t spot_room;           // finds a file by its path
static uint64_t *hints; static size_t hint_count, hint_room; // names that files such as SVG drawings mention
static int noting;                                          // whether pages are being noted
static pid_t owner;                                         // set once the workers start: from then on nothing new should be opened
static int64_t *odd;                                        // shared: files that workers opened and the dry run knew nothing of, pieces that found no room, and why

static int mark_of(const char *real, Mark *m) {
  struct stat s;
  if (stat(real, &s) || !S_ISREG(s.st_mode)) return 0;
  *m = (Mark){s.st_dev, s.st_ino, s.st_size, s.st_mtim.tv_sec * 1000000000ull + s.st_mtim.tv_nsec, s.st_ctim.tv_sec * 1000000000ull + s.st_ctim.tv_nsec};
  return 1;
}

static int in_name(unsigned char c) { return isalnum(c) || c == '.' || c == '_' || c == '-' || c == '@' || c == '+' || c == '~'; }
// Whether this looks like the plain name of a file: `logo.png`, and not `0.5` or `12.5px`.
static int is_name(const char *s, size_t n) {
  size_t dot = n;
  while (dot && s[dot - 1] != '.') dot--;
  if (dot < 2 || n - dot < 2 || n - dot > 6 || !isalpha((unsigned char)s[dot])) return 0;
  for (size_t i = 0; i < n; i++) if (!in_name(s[i])) return 0;
  return 1;
}

static Known *find(const char *real) {
  if (!spot_room) return NULL;
  for (size_t i = sum_text(real, 1) & (spot_room - 1);; i = (i + 1) & (spot_room - 1)) {
    if (!spots[i]) return NULL;
    if (!strcmp(known[spots[i] - 1].real, real)) return &known[spots[i] - 1];
  }
}
static void spot(size_t k) { size_t i = sum_text(known[k].real, 1) & (spot_room - 1); while (spots[i]) i = (i + 1) & (spot_room - 1); spots[i] = k + 1; }

static void push(uint64_t **v, size_t *n, size_t *room, uint64_t x) {
  if (*n == *room) { *room = *room ? *room * 2 : 256; *v = realloc(*v, *room * sizeof **v); }
  (*v)[(*n)++] = x;
}

static void look_through(const char *s, size_t n, const char *folder, uint64_t **names, size_t *count, size_t *room, int *any);

// A drawing or an animation can name more files.
static int hint_any;
static void study(const char *path, uint64_t size) {
  char real[PATH_MAX]; snprintf(real, sizeof real, "%s", path);
  const char *dot = strrchr(real, '.'); char *cut = strrchr(real, '/');
  if (!dot || !cut || (strcasecmp(dot, ".svg") && strcasecmp(dot, ".json") && strcasecmp(dot, ".css"))) return;
  FILE *f = size < 64u << 20 ? fopen(real, "rb") : NULL; char *b = f ? malloc(size + 1) : NULL;
  *cut = 0;
  if (b) look_through(b, fread(b, 1, size, f), real, &hints, &hint_count, &hint_room, &hint_any); else hint_any = 1;
  if (f) fclose(f);
  free(b);
}

// native.c tells of every file here, just before it opens it.
void scar_saw(const char *path, int font) {
  char real[PATH_MAX]; Mark m; Known *old;
  int e = errno;
  if (!realpath(path, real)) { errno = e; return; }
  old = find(real);
  if (owner && getpid() != owner) { if (!old && odd) __atomic_fetch_add(odd, 1, __ATOMIC_SEQ_CST); errno = e; return; }
  if (old) { old->font |= font; errno = e; return; }
  if (!mark_of(real, &m)) { errno = e; return; }
  if (knowns == known_room) known = realloc(known, (known_room = known_room ? known_room * 2 : 64) * sizeof *known);
  const char *cut = strrchr(real, '/'), *base = cut ? cut + 1 : real;
  size_t bn = strlen(base);
  Known k = {strdup(real), is_name(base, bn) ? sum_of(base, bn, 2) : 0, sum_of(&m, sizeof m, sum_text(real, 3)), m, font};
  known[knowns++] = k;
  if (knowns * 2 > spot_room) { spot_room = spot_room ? spot_room * 2 : 256; free(spots); spots = calloc(spot_room, sizeof *spots); for (size_t i = 0; i < knowns; i++) spot(i); }
  else spot(knowns - 1);
  if (noting) study(real, m.size);
  errno = e;
}

// A number for a file as it was when it was first opened. 0 for one that has no number, such as a web address.
uint64_t scar_file_mark(const uint8_t *path, size_t n) {
  char p[PATH_MAX], real[PATH_MAX];
  if (n >= sizeof p) return 0;
  memcpy(p, path, n); p[n] = 0;
  if (!realpath(p, real)) return 0;
  if (!find(real)) scar_saw(real, 0);
  Known *k = find(real);
  return k ? k->id : 0;
}

// Whether every file is still what it was when the render first looked.
static int all_same(void) {
  for (size_t i = 0; i < knowns; i++) { Mark m; if (!mark_of(known[i].real, &m) || memcmp(&m, &known[i].mark, sizeof m)) return 0; }
  return 1;
}

// ---------------------------------------------------------------- the files a page names

typedef struct { size_t from, count; int any, page; } Page;
static Page *pages, page_now; static size_t page_count, page_room;
static uint64_t *names; static size_t name_count, name_room;
static uint64_t *tried; static size_t tried_count, tried_room;  // a set of what was looked up already

static int first_time(uint64_t k) {
  if (!k) k = 1;
  if (tried_count * 2 >= tried_room) {
    size_t was = tried_room; uint64_t *old = tried;
    tried_room = was ? was * 2 : 4096; tried = calloc(tried_room, sizeof *tried);
    for (size_t i = 0; i < was; i++) if (old[i]) { size_t q = old[i] & (tried_room - 1); while (tried[q]) q = (q + 1) & (tried_room - 1); tried[q] = old[i]; }
    free(old);
  }
  size_t q = k & (tried_room - 1);
  for (; tried[q]; q = (q + 1) & (tried_room - 1)) if (tried[q] == k) return 0;
  tried[q] = k; tried_count++;
  return 1;
}

// Looks a possible path up, so that a file counts as known before any worker opens it.
static void try_path(const char *s, size_t n, const char *folder) {
  while (n && (*s == ' ' || *s == '\n' || *s == '\t')) s++, n--;
  while (n && (s[n - 1] == ' ' || s[n - 1] == '\n' || s[n - 1] == '\t')) n--;
  size_t dot = n;
  while (dot && s[dot - 1] != '.' && s[dot - 1] != '/') dot--;
  if (dot < 2 || n - dot < 2 || n - dot > 6 || s[dot - 1] != '.' || !isalpha((unsigned char)s[dot]) || n > 1000 || !strncmp(s, "data:", n < 5 ? n : 5)) return;
  if (!first_time(sum_of(s, n, sum_text(folder, 4)))) return;
  char p[PATH_MAX]; size_t k = 0;
  if (*s != '/' && *folder) k = snprintf(p, sizeof p, "%s/", folder);
  if (k + n + 1 >= sizeof p) return;
  for (size_t i = 0; i < n; i++) { p[k++] = s[i]; if (s[i] == '&' && n - i > 4 && !memcmp(s + i, "&amp;", 5)) i += 4; }
  p[k] = 0;
  Mark m;
  if (mark_of(p, &m)) scar_look(p);
}

// Goes through a text for names of files. `any` is set when a name may be spelled in a way that can't be compared.
static void look_through(const char *s, size_t n, const char *folder, uint64_t **o, size_t *count, size_t *room, int *any) {
  size_t word = 0, piece = 0;
  for (size_t i = 0; i <= n; i++) {
    unsigned char c = i < n ? s[i] : 0;
    if (i == n || !in_name(c)) { if (i - word > 3 && is_name(s + word, i - word)) push(o, count, room, sum_of(s + word, i - word, 2)); word = i + 1; }
    if (i == n || c == '"' || c == '\'' || c == '(' || c == ')' || c == '<' || c == '>' || c == '=') {
      if (i - piece > 3 && memchr(s + piece, '.', i - piece)) {
        try_path(s + piece, i - piece, folder);
        // Several in one, as in `srcset`.
        if (i - piece < 4000 && (memchr(s + piece, ',', i - piece) || memchr(s + piece, ' ', i - piece)))
          for (size_t a = piece, b = piece; b <= i; b++) if (b == i || s[b] == ' ' || s[b] == ',') { if (b - a > 3) try_path(s + a, b - a, folder); a = b + 1; }
      }
      piece = i + 1;
    }
    if ((c == '\\' && i + 1 < n && !strchr("\"'/\\n", s[i + 1])) || (c == '&' && i + 1 < n && s[i + 1] == '#') || (c == '%' && i + 2 < n && isxdigit((unsigned char)s[i + 1]) && isxdigit((unsigned char)s[i + 2]))) *any = 1;
  }
}

// The frame being noted shows a page with this text and this style sheet.
void scar_page(const uint8_t *src, size_t n, const uint8_t *css, size_t cn, const uint8_t *root, size_t rn) {
  char folder[PATH_MAX];
  snprintf(folder, sizeof folder, "%.*s", (int)rn, (const char *)root);
  if (!page_now.page) page_now = (Page){name_count, 0, 0, 1};
  look_through((const char *)src, n, folder, &names, &name_count, &name_room, &page_now.any);
  look_through((const char *)css, cn, folder, &names, &name_count, &name_room, &page_now.any);
  page_now.count = name_count - page_now.from;
}
// The next frame starts.
void scar_page_done(void) {
  if (page_count == page_room) pages = realloc(pages, (page_room = page_room ? page_room * 2 : 1024) * sizeof *pages);
  // Following frames mostly name the same files.
  if (page_now.page && page_count) {
    Page *b = &pages[page_count - 1];
    if (b->page && b->count == page_now.count && !memcmp(names + b->from, names + page_now.from, b->count * sizeof *names)) { name_count = page_now.from; page_now.from = b->from; }
  }
  pages[page_count++] = page_now;
  page_now = (Page){0};
}

static int by_number(const void *a, const void *b) { uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b; return x < y ? -1 : x > y; }
typedef struct { uint64_t base, sum; } Named;
static int by_base(const void *a, const void *b) { return by_number(&((const Named *)a)->base, &((const Named *)b)->base); }

// A number for the files behind each noted frame, 0 for frames without pages. A page depends on the files it names, on those that drawings name,
// and on every font. Where a name can't be told, or the page spells names in an unusual way, it depends on all of them.
void scar_page_marks(int64_t *out, size_t n) {
  uint64_t always = 5, all = 6; size_t k = 0;
  Named *own = malloc((knowns + 1) * sizeof *own);
  qsort(hints, hint_count, sizeof *hints, by_number);
  for (size_t i = 0; i < knowns; i++) {
    uint64_t v = fold(known[i].id, 7);
    all += v;
    if (hint_any || known[i].font || !known[i].base || (hint_count && bsearch(&known[i].base, hints, hint_count, sizeof *hints, by_number))) always += v;
    else own[k++] = (Named){known[i].base, v};
  }
  qsort(own, k, sizeof *own, by_base);
  size_t m = 0;
  for (size_t i = 0; i < k; i++) if (m && own[m - 1].base == own[i].base) own[m - 1].sum += own[i].sum; else own[m++] = own[i];
  for (size_t i = 0; i < n; i++) {
    uint64_t v = 0;
    if (i < page_count && pages[i].page) {
      if (i && pages[i - 1].page && pages[i].from == pages[i - 1].from && pages[i].count == pages[i - 1].count && pages[i].any == pages[i - 1].any) { out[i] = out[i - 1]; continue; }
      v = pages[i].any ? all : always;
      if (!pages[i].any && m) for (size_t q = 0; q < pages[i].count; q++) {
        Named key = {names[pages[i].from + q], 0}, *f = bsearch(&key, own, m, sizeof *own, by_base);
        int again = 0;
        if (f) for (size_t r = 0; r < q && !again; r++) again = names[pages[i].from + r] == key.base;
        if (f && !again) v += f->sum;
      }
      v = fold(v, 8) >> 1 | 1;
    }
    out[i] = (int64_t)v;
  }
  free(own);
}

// ---------------------------------------------------------------- what made the pictures

static int add_library(struct dl_phdr_info *i, size_t n, void *sum) {
  (void)n; struct stat s; uint64_t *k = sum;
  if (i->dlpi_name && *i->dlpi_name == '/' && !stat(i->dlpi_name, &s)) {
    uint64_t v[3] = {s.st_size, s.st_mtim.tv_sec, s.st_mtim.tv_nsec};
    *k += sum_of(v, sizeof v, sum_text(i->dlpi_name, 9));
  }
  return 0;
}
// Numbers for the program itself, byte for byte, and for every library it's linked with.
static int made_by(uint64_t out[2]) {
  static uint64_t was[2]; static int known_already;
  if (known_already) { memcpy(out, was, sizeof was); return 0; }
  uint64_t libs = fold(avcodec_version(), av_get_cpu_flags()), me = 0;
  dl_iterate_phdr(add_library, &libs);
  int fd = open("/proc/self/exe", O_RDONLY | O_CLOEXEC); struct stat s;
  if (fd < 0 || fstat(fd, &s)) FAIL("cannot read the program itself: %s", strerror(errno));
  void *at = mmap(NULL, s.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
  close(fd);
  if (at == MAP_FAILED) FAIL("cannot read the program itself: %s", strerror(errno));
  me = sum_of(at, s.st_size, 10);
  munmap(at, s.st_size);
  out[0] = was[0] = me; out[1] = was[1] = libs; known_already = 1;
  return 0;
}
// Starts noting. Gives the numbers of `made_by`, and one that no other run gets.
int32_t scar_keep_start(int64_t *out, size_t n) {
  uint64_t by[2];
  if (n < 3 || made_by(by)) return -1;
  struct timespec t; clock_gettime(CLOCK_REALTIME, &t);
  uint64_t one = 0;
  if (getentropy(&one, sizeof one)) one = 0;
  one = fold(fold(one, t.tv_sec), fold(t.tv_nsec, getpid())) | 1;
  out[0] = by[0] >> 1; out[1] = by[1] >> 1; out[2] = one >> 1 | 1;
  noting = 1;
  for (size_t i = 0; i < knowns; i++) study(known[i].real, known[i].mark.size);
  return 0;
}
// The workers are about to start.
int32_t scar_keep_watch(void) {
  odd = mmap(NULL, 3 * sizeof *odd, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
  if (odd == MAP_FAILED) { odd = NULL; FAIL("no shared memory: %s", strerror(errno)); }
  owner = getpid();
  return 0;
}
int64_t scar_keep_odd(void) { return odd ? __atomic_load_n(odd, __ATOMIC_SEQ_CST) : 0; }
static void lost(int e) { if (odd) { __atomic_store_n(odd + 2, e, __ATOMIC_SEQ_CST); __atomic_fetch_add(odd + 1, 1, __ATOMIC_SEQ_CST); } }
// How many pieces couldn't be put into the cache. `scar_why` then says what was in the way.
int64_t scar_keep_lost(void) {
  int64_t n = odd ? __atomic_load_n(odd + 1, __ATOMIC_SEQ_CST) : 0;
  if (n) scar_say("%lld pieces don't fit into the cache: %s", (long long)n, strerror((int)odd[2]));
  return n;
}

// ---------------------------------------------------------------- the folder

static int make_folders(const char *path) {
  char p[PATH_MAX]; snprintf(p, sizeof p, "%s", path);
  for (char *c = p + 1; *c; c++) if (*c == '/') { *c = 0; if (mkdir(p, 0777) && errno != EEXIST) return -1; *c = '/'; }
  return mkdir(p, 0777) && errno != EEXIST ? -1 : 0;
}
static char *text(const uint8_t *s, size_t n) { char *t = malloc(n + 1); memcpy(t, s, n); t[n] = 0; return t; }

static int all_of(const char *s, size_t n, int (*is)(int)) { for (size_t i = 0; i < n; i++) if (!is((unsigned char)s[i])) return 0; return 1; }
static int is_piece(const char *s) { return strlen(s) == 69 && all_of(s, 64, isxdigit) && !strcmp(s + 64, ".part"); }

// A render works in up to two folders of its own: one beside the video for what it makes, and one inside the cache for pieces on their way in and
// out. Their names are only ours, one of these and six letters. A lock in each says that somebody is still there, for as long as any process of
// that render lives.
static const char *const ROOMS[2] = {".scar.", ".scar-cache."};
typedef struct { int in, lock; char name[32]; } Room;
static Room rooms[2] = {{-1, -1, ""}, {-1, -1, ""}};
// What the process that tidies up has to know: the names of those folders, said before they're made, and the files a render writes at the end.
// Until all of those are done, none of them is worth keeping.
typedef struct { struct { char in[PATH_MAX], name[32]; } room[2]; int32_t count; struct { uint64_t dev, ino; char path[PATH_MAX]; } out[4]; } Unfinished;
static Unfinished *unfinished;
static int is_room(const char *s, int kind) { size_t n = strlen(ROOMS[kind]); return !strncmp(s, ROOMS[kind], n) && strlen(s) == n + 6 && all_of(s + n, 6, isalnum); }
// The files a render makes in its folder: the lock, pieces under the number of their first frame, the sound, and pieces on their way in.
static int is_ours(const char *s) {
  size_t n = strlen(s);
  return !strcmp(s, "lock") || !strcmp(s, "sound") || (n >= 9 && all_of(s, n, isdigit)) || (n == 68 && !strncmp(s, "new-", 4) && all_of(s + 4, 64, isxdigit));
}
// Removes the folder `name` inside `in` when it's really one of ours, holds nothing else, and nobody is there any more, however long that takes to
// find out. Without a lock there's no telling, so it stays. Links are never followed: everything goes through the folder that was looked at, and
// never through a path. `patience` is how many hundredths of a second to wait for the lock. `own` is for a folder that's known to be this render's,
// which may have been stopped before there was a lock.
static void clear_room(int in, const char *name, int kind, int patience, int own) {
  struct stat top, was, s;
  if (!is_room(name, kind) || fstat(in, &top) || fstatat(in, name, &was, AT_SYMLINK_NOFOLLOW) || !S_ISDIR(was.st_mode) || was.st_uid != geteuid() || was.st_dev != top.st_dev) return;
  int at = openat(in, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  if (at < 0) return;
  int lock = -1, fine = !fstat(at, &s) && s.st_ino == was.st_ino && s.st_dev == was.st_dev;
  if (fine) {
    lock = openat(at, "lock", O_RDWR | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    fine = lock >= 0 ? !fstat(lock, &s) && S_ISREG(s.st_mode) && s.st_uid == geteuid() : own && errno == ENOENT;
    while (fine && lock >= 0 && flock(lock, LOCK_EX | LOCK_NB)) if (patience-- > 0) usleep(10000); else fine = 0;
  }
  int again = fine ? dup(at) : -1; DIR *w = again < 0 ? NULL : fdopendir(again); struct dirent *x;
  if (again >= 0 && !w) close(again);
  if (!w) fine = 0;
  while (fine && (x = readdir(w))) if (strcmp(x->d_name, ".") && strcmp(x->d_name, "..") && !(own && !strcmp(x->d_name, "new")) && (!is_ours(x->d_name) || fstatat(at, x->d_name, &s, AT_SYMLINK_NOFOLLOW) || !S_ISREG(s.st_mode) || s.st_uid != geteuid())) fine = 0;
  if (fine) {
    rewinddir(w);
    while ((x = readdir(w))) if (is_ours(x->d_name) && strcmp(x->d_name, "lock")) unlinkat(at, x->d_name, 0);
    if (own) unlinkat(at, "new", 0);
    unlinkat(at, "lock", 0);
    unlinkat(in, name, AT_REMOVEDIR);
  }
  if (w) closedir(w);
  if (lock >= 0) close(lock);
  close(at);
}
static void clear_rooms(int in, int kind) {
  int again = dup(in); DIR *o = again < 0 ? NULL : fdopendir(again); struct dirent *e;
  if (!o) { if (again >= 0) close(again); return; }
  while ((e = readdir(o))) if (is_room(e->d_name, kind)) clear_room(in, e->d_name, kind, 0, 0);
  closedir(o);
}
// A new folder inside `d`. Its lock gets its name when it's held already, so nobody ever finds one that's free by chance.
static int64_t make_room(const char *d, int kind, uint8_t *out, size_t cap) {
  char t[PATH_MAX]; Room *r = &rooms[kind];
  char name[32]; int k, made = 0;
  for (int i = 0; i < 100 && !made; i++) {
    static const char letters[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"; uint8_t dice[6];
    if (getentropy(dice, sizeof dice)) FAIL("no random numbers: %s", strerror(errno));
    size_t n = snprintf(name, sizeof name, "%s", ROOMS[kind]);
    for (int q = 0; q < 6; q++) name[n + q] = letters[dice[q] % 62];
    name[n + 6] = 0;
    k = snprintf(t, sizeof t, "%s%s%s", d, *d && d[strlen(d) - 1] == '/' ? "" : "/", name);
    if (k < 0 || (size_t)k >= sizeof t || (size_t)k > cap) FAIL("the path is too long");
    // Nobody else has this name, so it may be said before the folder is there. Then a render can be stopped at any moment.
    struct stat s;
    if (!lstat(t, &s)) continue;
    if (unfinished && realpath(d, unfinished->room[kind].in)) memcpy(unfinished->room[kind].name, name, sizeof name);
    made = !mkdir(t, 0700);
    if (!made && errno != EEXIST) FAIL("cannot write in %.300s: %s", d, strerror(errno));
  }
  if (!made) FAIL("cannot write in %.300s", d);
  r->in = open(d, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  int at = open(t, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW);
  r->lock = at < 0 ? -1 : openat(at, "new", O_CREAT | O_EXCL | O_RDWR | O_CLOEXEC | O_NOFOLLOW, 0600);
  if (r->in < 0 || r->lock < 0 || flock(r->lock, LOCK_EX | LOCK_NB) || renameat(at, "new", at, "lock")) {
    scar_say("cannot write in %.300s: %s", d, strerror(errno));
    if (at >= 0) { unlinkat(at, "new", 0); close(at); }
    if (r->lock >= 0) close(r->lock);
    if (r->in >= 0) close(r->in);
    *r = (Room){-1, -1, ""};
    rmdir(t);
    return -1;
  }
  close(at);
  snprintf(r->name, sizeof r->name, "%s", strrchr(t, '/') + 1);
  memcpy(out, t, k);
  return k;
}
// The folder for what a render makes, next to the output so nothing big lands in memory. What renders that were killed left there goes first.
int64_t scar_workdir(const uint8_t *near, size_t n, uint8_t *out, size_t cap) {
  char *p = text(near, n), *cut = strrchr(p, '/');
  if (cut) *cut = 0;
  const char *d = cut ? (*p ? p : "/") : ".";
  int in = open(d, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  if (in >= 0) { clear_rooms(in, 0); close(in); }
  int64_t r = make_room(d, 0, out, cap);
  free(p);
  return r;
}
int64_t scar_keep_room(const uint8_t *dir, size_t n, uint8_t *out, size_t cap) {
  char *d = text(dir, n); int64_t r = -1;
  if (make_folders(d)) scar_say("cannot make the cache folder %.300s: %s", d, strerror(errno)); else r = make_room(d, 1, out, cap);
  free(d);
  return r;
}

// ---- when a render is stopped

static int alive = -1;  // open in every process of this render
void scar_begun(const char *path) {
  struct stat s;
  if (!unfinished || unfinished->count >= 4 || lstat(path, &s) || !S_ISREG(s.st_mode) || !realpath(path, unfinished->out[unfinished->count].path)) return;
  unfinished->out[unfinished->count].dev = s.st_dev; unfinished->out[unfinished->count].ino = s.st_ino;
  __atomic_fetch_add(&unfinished->count, 1, __ATOMIC_SEQ_CST);
}
// Everything is written.
void scar_done(void) { if (unfinished) __atomic_store_n(&unfinished->count, 0, __ATOMIC_SEQ_CST); }

static void leave_rooms(void) {
  for (int i = 0; i < 2; i++) {
    if (rooms[i].in < 0) continue;
    if (rooms[i].lock >= 0) close(rooms[i].lock);
    clear_room(rooms[i].in, rooms[i].name, i, 0, 1);
    close(rooms[i].in);
    rooms[i] = (Room){-1, -1, ""};
  }
}
// This render is over, one way or the other.
void scar_leave_rooms(void) {
  leave_rooms();
  if (alive >= 0) close(alive);
  alive = -1;
  if (unfinished) munmap(unfinished, sizeof *unfinished);
  unfinished = NULL;
}

// Starts a small process that outlives this one and tidies up behind it, however it ends: by a signal, a crash or a mistake in the program.
// It isn't a child, so nobody waits for it, and it belongs to no terminal. It wakes up when the last process of the render is gone.
void scar_tidy_after(void) {
  int p[2], n; char c;
  unfinished = mmap(NULL, sizeof *unfinished, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
  if (unfinished == MAP_FAILED) { unfinished = NULL; return; }
  if (pipe2(p, O_CLOEXEC)) return;
  fflush(NULL);
  pid_t kid = fork();
  if (kid < 0) { close(p[0]); close(p[1]); return; }
  if (kid > 0) { close(p[0]); alive = p[1]; while (waitpid(kid, NULL, 0) < 0 && errno == EINTR) {} return; }
  if (setsid() < 0 || fork()) _exit(0);
  for (int s = 1; s < 32; s++) if (s != SIGKILL && s != SIGSTOP && s != SIGSEGV && s != SIGBUS && s != SIGFPE && s != SIGILL && s != SIGABRT) signal(s, SIG_IGN);
  prctl(PR_SET_NAME, "scar-tidy");
  // When memory runs out, this has to stay.
  int calm = open("/proc/self/oom_score_adj", O_WRONLY | O_CLOEXEC); if (calm >= 0) { if (write(calm, "0", 1) < 0) { /* then not */ } close(calm); }
  // It keeps nothing open that belongs to others: no pipe somebody reads until its end, no lock.
  int nul = open("/dev/null", O_RDWR);
  for (int i = 0; i < 3 && nul >= 0; i++) dup2(nul, i);
  long most = sysconf(_SC_OPEN_MAX);
  DIR *fds = opendir("/proc/self/fd"); struct dirent *e; int open_now[4096], many = 0;
  while (fds && (e = readdir(fds)) && many < 4096) if (isdigit((unsigned char)*e->d_name)) open_now[many++] = atoi(e->d_name);
  if (fds) closedir(fds); else for (int i = 0; i < most && many < 4096; i++) open_now[many++] = i;
  for (int i = 0; i < many; i++) if (open_now[i] > 2 && open_now[i] != p[0]) close(open_now[i]);
  while ((n = read(p[0], &c, 1)) > 0 || (n < 0 && errno == EINTR)) {}
  for (int i = 0; i < 2; i++) {
    int in = *unfinished->room[i].name ? open(unfinished->room[i].in, O_RDONLY | O_DIRECTORY | O_CLOEXEC) : -1;
    if (in >= 0) clear_room(in, unfinished->room[i].name, i, 500, 1);
  }
  for (int i = 0; i < unfinished->count && i < 4; i++) {
    struct stat s;
    if (!lstat(unfinished->out[i].path, &s) && S_ISREG(s.st_mode) && s.st_dev == unfinished->out[i].dev && s.st_ino == unfinished->out[i].ino) unlink(unfinished->out[i].path);
  }
  _exit(0);
}

#define ENDED 0x424C4F54454E44ll
// The last record of a finished piece: how many pictures, how many bytes, and a sum over them.
static int piece_ok(const char *path, int64_t frames) {
  int fd = open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK), ok = 0; struct stat s;
  if (fd < 0) return 0;
  int64_t m[5];
  if (!fstat(fd, &s) && S_ISREG(s.st_mode) && s.st_size > (off_t)sizeof m) {
    uint8_t *b = mmap(NULL, s.st_size, PROT_READ, MAP_PRIVATE | MAP_POPULATE, fd, 0);
    if (b != MAP_FAILED) {
      size_t n = s.st_size - sizeof m;
      memcpy(m, b + n, sizeof m);
      ok = m[0] == ENDED && m[1] == frames && (size_t)m[2] == n && (uint64_t)m[3] == sum_of(b, n, 11);
      munmap(b, s.st_size);
    }
  }
  close(fd);
  return ok;
}
static int copy_file(const char *from, const char *to) {
  int a = open(from, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK), b = a < 0 ? -1 : open(to, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0666), bad = b < 0;
  char *q = malloc(1 << 20); ssize_t n = 0;
  while (!bad && (n = read(a, q, 1 << 20)) > 0) for (ssize_t w, k = 0; k < n; k += w) if ((w = write(b, q + k, n - k)) <= 0) { bad = 1; break; }
  if (n < 0) bad = 1;
  int e = errno;
  free(q);
  if (a >= 0) close(a);
  if (b >= 0 && close(b)) bad = 1, e = errno;
  if (bad && b >= 0) unlink(to);
  errno = e;
  return bad ? -1 : 0;
}
static void piece_name(char *o, size_t n, const char *dir, const char *key) { snprintf(o, n, "%s/%s.part", dir, key); }

// Brings a kept piece to `to`. 1 when it was there and whole. From then on it's this render's own, whoever empties the cache.
int32_t scar_keep_take(const uint8_t *dir, size_t dn, const uint8_t *key, size_t kn, const uint8_t *to, size_t tn, int64_t frames) {
  char *d = text(dir, dn), *k = text(key, kn), *t = text(to, tn), p[PATH_MAX];
  piece_name(p, sizeof p, d, k);
  int ok = !link(p, t) || (errno != ENOENT && !copy_file(p, t));
  if (ok && !piece_ok(t, frames)) { unlink(t); unlink(p); ok = 0; }
  // The date says when it was last of use.
  if (ok) utimensat(AT_FDCWD, p, (struct timespec[2]){{.tv_nsec = UTIME_NOW}, {.tv_nsec = UTIME_NOW}}, AT_SYMLINK_NOFOLLOW);
  free(d); free(k); free(t);
  return ok;
}

// Keeps the finished piece `part`, which lies beside the video. Whoever looks finds all of it or nothing. A piece isn't kept when a file changed
// while it was made, or a worker opened one that its name knows nothing of. A cache without room is no reason to stop.
int32_t scar_keep_put(const uint8_t *from, size_t pn, const uint8_t *dir, size_t dn, const uint8_t *room, size_t rn, const uint8_t *key, size_t kn, int64_t frames) {
  if (scar_keep_odd() || !all_same()) return 0;
  char *part = text(from, pn), *d = text(dir, dn), *w = text(room, rn), *k = text(key, kn), p[PATH_MAX], t[PATH_MAX]; struct stat s;
  int r = 0, fd = open(part, O_RDWR | O_CLOEXEC);
  uint8_t *b = fd < 0 || fstat(fd, &s) ? MAP_FAILED : mmap(NULL, s.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
  if (b != MAP_FAILED) {
    int64_t m[5] = {ENDED, frames, s.st_size, (int64_t)sum_of(b, s.st_size, 11), 0};
    munmap(b, s.st_size);
    if (pwrite(fd, m, sizeof m, s.st_size) != sizeof m) { if (ftruncate(fd, s.st_size)) { /* the join stops at the broken record */ } }
    else {
      piece_name(p, sizeof p, d, k);
      snprintf(t, sizeof t, "%s/new-%s", w, k);
      // On another disk, or one without links: a copy in this render's folder first, then its own name.
      if (!link(part, p) || errno == EEXIST) r = 1;
      else if (copy_file(part, t)) lost(errno);
      else if (rename(t, p)) { lost(errno); unlink(t); }
      else r = 1;
    }
  }
  if (fd >= 0) close(fd);
  free(part); free(d); free(w); free(k);
  return r;
}
// How loud a stretch of a file is, kept beside the pieces so nobody has to listen to it again. The file says what it's for, so a name that fits by chance
// is no match. `scar_keep_heard` gives how many numbers it has, or -1, and `scar_keep_hear` puts them there when the file is still the one that was
// opened. Whatever goes wrong only means listening again. A new file has no name until it's whole, so nothing is left of one that isn't.
typedef struct { uint64_t kind, by[2], file, from, seconds; } Heard;
static int heard_name(char *o, size_t room, const char *dir, const char *path, double from, double seconds, Heard *h) {
  *h = (Heard){.kind = 1, .file = scar_file_mark((const uint8_t *)path, strlen(path))};
  memcpy(&h->from, &from, 8); memcpy(&h->seconds, &seconds, 8);
  if (!h->file || made_by(h->by)) return -1;
  char key[65];
  for (int i = 0; i < 4; i++) snprintf(key + i * 16, 17, "%016llx", (unsigned long long)sum_of(h, sizeof *h, 40 + i));
  piece_name(o, room, dir, key);
  return 0;
}
int64_t scar_keep_heard(const char *dir, const char *path, double from, double seconds, double *out, size_t most) {
  char p[PATH_MAX + 80]; Heard want, have; int64_t m[5], n = -1; struct stat s;
  if (heard_name(p, sizeof p, dir, path, from, seconds, &want)) return -1;
  int fd = open(p, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
  if (fd < 0) return -1;
  if (!fstat(fd, &s) && S_ISREG(s.st_mode) && s.st_size >= (off_t)(sizeof have + sizeof m) && (size_t)s.st_size <= sizeof have + sizeof m + most * sizeof *out) {
    size_t size = s.st_size - sizeof have - sizeof m;
    if (size % sizeof *out == 0 && pread(fd, &have, sizeof have, 0) == sizeof have && !memcmp(&have, &want, sizeof want) && pread(fd, out, size, sizeof have) == (ssize_t)size &&
        pread(fd, m, sizeof m, sizeof have + size) == sizeof m && m[0] == ENDED && m[1] == (int64_t)(size / sizeof *out) && (uint64_t)m[3] == sum_of(out, size, 12)) n = m[1];
  }
  if (n >= 0) futimens(fd, (struct timespec[2]){{.tv_nsec = UTIME_NOW}, {.tv_nsec = UTIME_NOW}}); else unlink(p);
  close(fd);
  return n;
}
void scar_keep_hear(const char *dir, const char *path, double from, double seconds, const double *all, size_t n) {
  char p[PATH_MAX + 80], real[PATH_MAX], at[64]; Heard h; Mark now; Known *k;
  if (heard_name(p, sizeof p, dir, path, from, seconds, &h) || !realpath(path, real) || !(k = find(real)) || !mark_of(real, &now) || memcmp(&now, &k->mark, sizeof now) || make_folders(dir)) return;
  int fd = open(dir, O_TMPFILE | O_RDWR | O_CLOEXEC, 0666);
  if (fd < 0) return;
  int64_t m[5] = {ENDED, n, sizeof h + n * sizeof *all, (int64_t)sum_of(all, n * sizeof *all, 12), 0};
  snprintf(at, sizeof at, "/proc/self/fd/%d", fd);
  if (write(fd, &h, sizeof h) == sizeof h && write(fd, all, n * sizeof *all) == (ssize_t)(n * sizeof *all) && write(fd, m, sizeof m) == sizeof m && linkat(AT_FDCWD, at, AT_FDCWD, p, AT_SYMLINK_FOLLOW)) { /* somebody else was first, or it can't be kept */ }
  close(fd);
}
int scar_piece_ends(int64_t first) { return first == ENDED; }

typedef struct { char name[80]; int64_t size, used; } Piece;
static int by_use(const void *a, const void *b) { const Piece *x = a, *y = b; return x->used < y->used ? -1 : x->used > y->used; }

// Takes away what was of use longest ago until no more than `most` bytes are left, and what renders left behind that were stopped half-way.
int64_t scar_keep_trim(const uint8_t *dir, size_t n, int64_t most) {
  char *d = text(dir, n);
  int in = open(d, O_RDONLY | O_DIRECTORY | O_CLOEXEC), again = in < 0 ? -1 : dup(in);
  free(d);
  DIR *o = again < 0 ? NULL : fdopendir(again); struct dirent *e; struct stat s;
  Piece *all = NULL; size_t count = 0, room = 0; int64_t sum = 0;
  if (!o) { if (again >= 0) close(again); if (in >= 0) close(in); return 0; }
  while ((e = readdir(o))) {
    if (is_room(e->d_name, 1)) { clear_room(in, e->d_name, 1, 0, 0); continue; }
    if (!is_piece(e->d_name) || fstatat(in, e->d_name, &s, AT_SYMLINK_NOFOLLOW) || !S_ISREG(s.st_mode) || s.st_uid != geteuid()) continue;
    if (count == room) all = realloc(all, (room = room ? room * 2 : 256) * sizeof *all);
    snprintf(all[count].name, sizeof all->name, "%s", e->d_name);
    all[count].size = s.st_size; all[count++].used = s.st_mtim.tv_sec * 1000000000ll + s.st_mtim.tv_nsec;
    sum += s.st_size;
  }
  closedir(o);
  if (sum > most) {
    qsort(all, count, sizeof *all, by_use);
    for (size_t i = 0; i < count && sum > most; i++) if (!unlinkat(in, all[i].name, 0)) sum -= all[i].size;
  }
  close(in); free(all);
  return sum;
}
