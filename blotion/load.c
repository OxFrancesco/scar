// Rendering beside other work. A render takes the lowest priority, leaves memory for the rest of the computer, waits when other renders of the same
// user have taken what there is, and lets fewer workers draw while memory is short. job.blood decides how large a render is. `--load full` turns all
// of this off.
#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

#include "keep.h"

static int gentle;
static int64_t killed_before;
// Counted from the start, whether the render is gentle or not.
__attribute__((constructor)) static void count_killed(void) { killed_before = blot_number_in("/proc/vmstat", "oom_kill "); }

static int64_t now_ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1000ll + t.tv_nsec / 1000000; }
static void put(const char *path, const char *s) { int fd = open(path, O_WRONLY | O_CLOEXEC); if (fd >= 0) { if (write(fd, s, strlen(s)) < 0) { /* then not */ } close(fd); } }

// ---------------------------------------------------------------- behind everybody else

// Everything started from here on inherits it.
void blot_load_gentle(void) {
  gentle = 1;
  struct sched_param p = {0};
  sched_setscheduler(0, SCHED_BATCH, &p);
  setpriority(PRIO_PROCESS, 0, 19);
  syscall(SYS_ioprio_set, 1, 0, 2 << 13 | 7);  // the last of those that take turns at the disk
  // When memory runs out all the same, this goes and not somebody's browser.
  put("/proc/self/oom_score_adj", "1000");
}
// Whether the system stopped somebody for lack of memory since this render began.
int32_t blot_out_of_memory(void) { return blot_number_in("/proc/vmstat", "oom_kill ") > killed_before; }

// ---------------------------------------------------------------- what there is

// What the rest of the computer keeps: a tenth of its memory, and never less than 1 GB.
static int64_t reserve(void) { int64_t all = blot_number_in("/proc/meminfo", "MemTotal:") * 1024; return all / 10 > 1000000000 ? all / 10 : 1000000000; }
static int64_t own_room(void) { return (int64_t)(blot_memory() * 0.85) - 40000000; }
static int64_t owed;  // what renders that began a moment ago will still take
static int32_t others;
// Bytes a render may plan with.
int64_t blot_room(void) {
  int64_t hard = own_room();
  if (!gentle) return hard;
  int64_t left = blot_number_in("/proc/meminfo", "MemAvailable:") * 1024 - reserve();
  return (left < hard ? left : hard) - owed;
}

// ---------------------------------------------------------------- renders that know of each other

// Each render has a note in the user's runtime folder, and holds a lock on it for as long as any of its processes lives. What a note without a lock
// says doesn't count. Who changes who's next holds the lock on `gate`.
typedef struct { int64_t kind, ticket, beat, since, need; int32_t running; } Note;
enum { KIND = 0x424C4F5445 };
static int folder = -1, gate = -1, held = -1;
static Note *mine; static char my_name[64];
enum { FRESH = 15000, FILLS = 4000 };  // milliseconds: after which silence means that a render hangs, and until a new one has taken its memory

static int own_folder(int fd) { struct stat s; return fd >= 0 && !fstat(fd, &s) && S_ISDIR(s.st_mode) && s.st_uid == geteuid() && !(s.st_mode & 022); }
static int open_folder(void) {
  char p[64]; const char *run = getenv("XDG_RUNTIME_DIR");
  if (!run || *run != '/') { snprintf(p, sizeof p, "/run/user/%d", (int)geteuid()); run = p; }
  int in = open(run, O_RDONLY | O_DIRECTORY | O_CLOEXEC), at = -1;
  if (own_folder(in)) { if (!mkdirat(in, "blotion-renders", 0700) || errno == EEXIST) at = openat(in, "blotion-renders", O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC); }
  if (in >= 0) close(in);
  if (at >= 0 && !own_folder(at)) { close(at); at = -1; }
  return at;
}
static int is_note(const char *s) { if (strncmp(s, "render.", 7) || !s[7] || strlen(s) > 40) return 0; for (s += 7; *s; s++) if ((*s < '0' || *s > '9') && *s != '.') return 0; return 1; }
static int regular(int fd, off_t size) { struct stat s; return fd >= 0 && !fstat(fd, &s) && S_ISREG(s.st_mode) && s.st_uid == geteuid() && s.st_size >= size; }

typedef struct { int running, before; int64_t owed; } Around;
// Looks at the others. `sweep` also removes the notes of renders that are gone, which only the holder of the gate may do.
static Around look_around(int sweep) {
  Around r = {0}; int again = folder < 0 ? -1 : openat(folder, ".", O_RDONLY | O_DIRECTORY | O_CLOEXEC); DIR *d = again < 0 ? NULL : fdopendir(again); struct dirent *e;
  if (!d) { if (again >= 0) close(again); return r; }
  int64_t now = now_ms();
  while ((e = readdir(d))) {
    if (!is_note(e->d_name) || !strcmp(e->d_name, my_name)) continue;
    int fd = openat(folder, e->d_name, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC); Note n;
    if (!regular(fd, 0)) { if (fd >= 0) close(fd); continue; }
    if (!flock(fd, LOCK_SH | LOCK_NB)) { if (sweep) unlinkat(folder, e->d_name, 0); }
    else if (pread(fd, &n, sizeof n, 0) == sizeof n && n.kind == KIND && now - n.beat < FRESH) {
      if (n.running) { r.running++; int64_t age = now - n.since; if (age < FILLS && n.need > 0) r.owed += n.need / FILLS * (FILLS - (age > 0 ? age : 0)); }
      else if (mine && n.ticket < mine->ticket) r.before++;
    }
    close(fd);
  }
  closedir(d);
  return r;
}
static int take_gate(void) {
  // Whoever holds it only does so for a moment. One that was paused right then can't hold everybody up.
  for (int i = 0; i < 1000; i++) { if (!flock(gate, LOCK_EX | LOCK_NB)) return 1; mine->beat = now_ms(); usleep(10000); }
  return 0;
}
static void leave_folder(void) {
  if (mine) munmap(mine, sizeof *mine);
  if (folder >= 0 && *my_name) unlinkat(folder, my_name, 0);
  if (held >= 0) close(held);
  if (gate >= 0) close(gate);
  if (folder >= 0) close(folder);
  mine = NULL; *my_name = 0; held = gate = folder = -1;
}
static int join_folder(void) {
  if ((folder = open_folder()) < 0) return 0;
  gate = openat(folder, "gate", O_CREAT | O_RDWR | O_NOFOLLOW | O_CLOEXEC, 0600);
  static Note none; mine = &none;
  int in = regular(gate, 0) && take_gate();
  mine = NULL;
  if (in) {
    struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t);
    snprintf(my_name, sizeof my_name, "render.%d.%lld", (int)getpid(), t.tv_sec * 1000000000ll + t.tv_nsec);
    held = openat(folder, my_name, O_CREAT | O_EXCL | O_RDWR | O_NOFOLLOW | O_CLOEXEC, 0600);
    if (held < 0) *my_name = 0;
    if (held >= 0 && !flock(held, LOCK_EX | LOCK_NB) && !posix_fallocate(held, 0, sizeof *mine)) { mine = mmap(NULL, sizeof *mine, PROT_READ | PROT_WRITE, MAP_SHARED, held, 0); if (mine == MAP_FAILED) mine = NULL; }
    if (mine) *mine = (Note){KIND, t.tv_sec * 1000000000ll + t.tv_nsec, now_ms(), 0, 0, 0};
    flock(gate, LOCK_UN);
  }
  if (!mine) leave_folder();
  return mine != NULL;
}

// Waits until there's room for the smallest render that makes sense, `least` bytes, after those that asked before. A render that's alone never waits:
// if the rest of the computer has the memory, waiting wouldn't bring it back. Gives the milliseconds waited. Until `blot_load_go`, nobody else decides.
int64_t blot_load_enter(int64_t least, int32_t cores) {
  owed = 0; others = 0;
  if (!gentle || !join_folder()) return 0;
  int64_t from = now_ms(); int said = 0;
  for (;;) {
    if (!take_gate()) { leave_folder(); break; }
    mine->beat = now_ms();
    Around a = look_around(1);
    owed = a.owed; others = a.running;
    if (!a.before && (!a.running || (a.running < (cores > 3 ? cores / 2 : 1) && blot_room() >= least))) { mine->running = 1; mine->since = now_ms(); mine->need = least; break; }
    flock(gate, LOCK_UN);
    if (!said++) fprintf(stderr, "blotion: waiting for %d other render%s to finish or make room\n", a.running + a.before, a.running + a.before == 1 ? "" : "s");
    usleep(200000);
  }
  int64_t waited = now_ms() - from;
  if (said) fprintf(stderr, "blotion: going on after %.1f s\n", waited / 1000.0);
  return said ? waited : 0;
}
int32_t blot_load_others(void) { return others; }
// The size is settled: `need` bytes.
void blot_load_go(int64_t need) { if (mine) { mine->need = need; mine->since = now_ms(); flock(gate, LOCK_UN); } owed = 0; }

// ---------------------------------------------------------------- while it runs

static pthread_t watcher; static int watching, resting; static int32_t most, limit, was_cut;
static pthread_mutex_t rest_mu = PTHREAD_MUTEX_INITIALIZER; static pthread_cond_t rest_cv = PTHREAD_COND_INITIALIZER;

// Microseconds that programs stood still for lack of memory, since the computer started. -1 where the system doesn't count them.
static int64_t stalled(void) {
  char b[256]; int fd = open("/proc/pressure/memory", O_RDONLY | O_CLOEXEC); ssize_t n = fd < 0 ? 0 : read(fd, b, sizeof b - 1);
  if (fd >= 0) close(fd);
  if (n <= 0) return -1;
  b[n] = 0;
  char *t = strstr(b, "total=");
  return t ? atoll(t + 6) : -1;
}
static void *watch(void *o) {
  (void)o; int64_t before = stalled(), at = now_ms(); int calm = 0;
  for (;;) {
    struct timespec t; clock_gettime(CLOCK_REALTIME, &t);
    t.tv_nsec += 250000000; if (t.tv_nsec >= 1000000000) t.tv_nsec -= 1000000000, t.tv_sec++;
    pthread_mutex_lock(&rest_mu);
    if (!resting) pthread_cond_timedwait(&rest_cv, &rest_mu, &t);
    int over = resting;
    pthread_mutex_unlock(&rest_mu);
    if (over) return NULL;
    if (mine) mine->beat = now_ms();
    Around a = look_around(0);
    int64_t s = stalled(), now = now_ms(), room;
    owed = a.owed; room = blot_room(); owed = 0;
    // A tenth of the time lost to it is much: on a computer with enough memory it's nothing at all.
    int tight = room < 0 || (before >= 0 && s - before > (now - at) * 100);
    before = s; at = now;
    int share = (most + a.running) / (a.running + 1), to = limit;
    calm = tight ? 0 : calm + 1;
    if (tight) to = limit / 2; else if (calm >= 2 && room > 200000000) to = limit * 2, calm = 0;
    if (to > share) to = share;
    if (to < 1) to = 1;
    if (to < limit) was_cut = 1;
    if (to != limit) blot_line_limit(limit = to);
  }
}
// Looks after this render from now on. `all` workers are there and `first` may draw.
void blot_load_watch(int32_t all, int32_t first) {
  most = all; limit = first; resting = 0;
  if (!gentle || watching) return;
  sigset_t none, was; sigfillset(&none);
  pthread_sigmask(SIG_SETMASK, &none, &was);
  watching = !pthread_create(&watcher, NULL, watch, NULL);
  pthread_sigmask(SIG_SETMASK, &was, NULL);
}
void blot_load_rest(void) {
  if (watching) {
    pthread_mutex_lock(&rest_mu); resting = 1; pthread_cond_signal(&rest_cv); pthread_mutex_unlock(&rest_mu);
    pthread_join(watcher, NULL); watching = 0;
  }
  leave_folder();
}
int32_t blot_load_cut(void) { return was_cut; }
