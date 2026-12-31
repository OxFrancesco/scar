// The door of `scar edit`: it takes requests from this computer, sends files, and runs other programs beside it. What a request may do is decided in
// pc.blood. Each connection has a thread of its own, so a slow one holds nobody up, and Blood gets whole requests, one at a time.
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <pthread.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <poll.h>
#include <sys/sendfile.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

extern char **environ;

enum { HEAD = 16 << 10, BODY = 32 << 20, CALLERS = 96, WAITING = 256, JOBS = 64, KEPT = 4 << 20 };
enum { HOST, ORIGIN, KEY, RANGE, MATCH, SITE, TYPE, FIELDS };
static const char *const fields[FIELDS] = {"host", "origin", "x-scar-key", "range", "if-match", "sec-fetch-site", "content-type"};

typedef struct Ask { struct Ask *next; int64_t id; int fd; char method[8], *target, *said[FIELDS]; uint8_t *body; size_t n; } Ask;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t rung = PTHREAD_COND_INITIALIZER;
static Ask *first, *last, *held[WAITING];
static int64_t count;
static int door = -1, callers;
static volatile sig_atomic_t ending;

static void end(int s) { (void)s; ending = 1; }
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
static void forget(Ask *a) { if (!a) return; if (a->fd >= 0) close(a->fd); free(a->target); for (int i = 0; i < FIELDS; i++) free(a->said[i]); free(a->body); free(a); }
static int put_all(int fd, const void *p, size_t n) { for (size_t at = 0; at < n;) { ssize_t r = send(fd, (const char *)p + at, n - at, MSG_NOSIGNAL); if (r < 0 && errno == EINTR) continue; if (r <= 0) return -1; at += r; } return 0; }
static void refuse(int fd, const char *status) { char b[160]; int k = snprintf(b, sizeof b, "HTTP/1.1 %s\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", status); put_all(fd, b, k); }
static int thread(void *(*f)(void *), void *x) { pthread_t t; pthread_attr_t a; pthread_attr_init(&a); pthread_attr_setdetachstate(&a, PTHREAD_CREATE_DETACHED); pthread_attr_setstacksize(&a, 256 << 10); int e = pthread_create(&t, &a, f, x); pthread_attr_destroy(&a); return e; }

// Reads what's there until `until`, a moment of the clock. -1 when the caller is gone or too slow.
static ssize_t some(int fd, void *p, size_t n, double until) {
  for (;;) {
    double left = until - now(); if (left <= 0) return -1;
    struct pollfd q = {fd, POLLIN, 0}; int r = poll(&q, 1, (int)(left * 1000) + 1);
    if (r < 0 && errno == EINTR) continue;
    if (r <= 0) return -1;
    ssize_t k = recv(fd, p, n, 0);
    if (k < 0 && errno == EINTR) continue;
    return k > 0 ? k : -1;
  }
}

// One request, read to its end. NULL when it isn't one that this server takes.
static Ask *read_ask(int fd) {
  char *b = malloc(HEAD + 1), *stop = NULL; size_t n = 0; double until = now() + 10;
  if (!b) return NULL;
  while (!stop) {
    ssize_t r = n < HEAD ? some(fd, b + n, HEAD - n, until) : -1;
    if (r < 0) { free(b); return NULL; }
    n += r; b[n] = 0; stop = strstr(b, "\r\n\r\n");
  }
  Ask *a = calloc(1, sizeof *a); a->fd = -1;
  size_t head = stop + 4 - b; long long body = 0; const char *bad = NULL;
  *stop = 0;
  char *save = NULL, *line = strtok_r(b, "\r\n", &save), *sp = line ? strchr(line, ' ') : NULL, *sp2 = sp ? strchr(sp + 1, ' ') : NULL;
  if (!sp2 || sp - line >= (long)sizeof a->method || strncmp(sp2, " HTTP/1.", 8) || sp[1] != '/') bad = "400 Bad Request";
  else { memcpy(a->method, line, sp - line); *sp2 = 0; a->target = strdup(sp + 1); }
  while (!bad && (line = strtok_r(NULL, "\r\n", &save))) {
    char *c = strchr(line, ':'); if (!c) { bad = "400 Bad Request"; break; }
    *c++ = 0; while (*c == ' ' || *c == '\t') c++;
    for (char *q = c; *q; q++) if ((unsigned char)*q < 32) bad = "400 Bad Request";
    if (!strcasecmp(line, "content-length")) { char *e; body = strtoll(c, &e, 10); if (*e || body < 0) bad = "400 Bad Request"; if (body > BODY) bad = "413 Content Too Large"; }
    if (!strcasecmp(line, "transfer-encoding")) bad = "411 Length Required";
    for (int i = 0; i < FIELDS; i++) if (!strcasecmp(line, fields[i])) { if (a->said[i]) bad = "400 Bad Request"; else a->said[i] = strdup(c); }
  }
  if (!bad && body) {
    size_t got = n - head; if (got > (size_t)body) got = body;
    if (!(a->body = malloc(body))) bad = "413 Content Too Large";
    else { memcpy(a->body, b + head, got); until = now() + 60; while (got < (size_t)body) { ssize_t r = some(fd, a->body + got, body - got, until); if (r < 0) { bad = "408 Request Timeout"; break; } got += r; } a->n = body; }
  }
  free(b);
  if (bad) { refuse(fd, bad); forget(a); return NULL; }
  return a;
}
static void *caller(void *x) {
  int fd = (int)(intptr_t)x; Ask *a = read_ask(fd);
  pthread_mutex_lock(&lock);
  callers--;
  if (a) {
    int64_t k = 0; while (k < WAITING && held[k]) k++;
    if (k < WAITING) { a->fd = fd; a->id = ++count * WAITING + k; held[k] = a; if (last) last->next = a; else first = a; last = a; pthread_cond_signal(&rung); fd = -1; a = NULL; }
  }
  pthread_mutex_unlock(&lock);
  if (a) { refuse(fd, "503 Service Unavailable"); forget(a); }
  if (fd >= 0) close(fd);
  return NULL;
}
static void *porter(void *x) {
  (void)x;
  for (;;) {
    int fd = accept4(door, NULL, NULL, SOCK_CLOEXEC);
    if (fd < 0) { if (errno == EINTR || errno == ECONNABORTED) continue; usleep(20000); continue; }
    struct timeval t = {.tv_sec = 600}; setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof t);
    pthread_mutex_lock(&lock); int full = callers >= CALLERS; if (!full) callers++; pthread_mutex_unlock(&lock);
    if (full) { close(fd); continue; }
    if (thread(caller, (void *)(intptr_t)fd)) { pthread_mutex_lock(&lock); callers--; pthread_mutex_unlock(&lock); close(fd); }
  }
  return NULL;
}

// Opens the door on 127.0.0.1 and gives its port. 0 takes 7337 or one of the next, always the same when it's free, so what a browser keeps for this address
// is there the next time. -1 when there's none.
int32_t edit_serve(uint32_t port) {
  int on = 1;
  door = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0); if (door < 0) return -1;
  setsockopt(door, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
  uint32_t p = port ? port : 7337, stop = port ? port : 7357;
  for (;; p++) {
    struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(p), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    if (!bind(door, (struct sockaddr *)&a, sizeof a)) break;
    if (p >= stop) { close(door); return -1; }
  }
  if (listen(door, 64)) return -1;
  // Only this thread hears that it's over. The others are in the middle of something.
  sigset_t s, was; sigemptyset(&s); sigaddset(&s, SIGINT); sigaddset(&s, SIGTERM); sigaddset(&s, SIGHUP);
  struct sigaction x = {.sa_handler = end}; sigaction(SIGINT, &x, NULL); sigaction(SIGTERM, &x, NULL); sigaction(SIGHUP, &x, NULL); signal(SIGPIPE, SIG_IGN);
  pthread_sigmask(SIG_BLOCK, &s, &was);
  int e = thread(porter, NULL);
  pthread_sigmask(SIG_SETMASK, &was, NULL);
  return e ? -1 : (int32_t)p;
}

// Waits `ms` for a request and writes it down, a line each: its number, method, target, the fields above, and how long its body is. 0 when none came, -1 when
// this program should end.
int64_t edit_next(uint32_t ms, uint8_t *out, size_t room) {
  double until = now() + ms / 1000.0; Ask *a = NULL;
  pthread_mutex_lock(&lock);
  while (!first && !ending && now() < until) { struct timespec t; clock_gettime(CLOCK_REALTIME, &t); t.tv_nsec += 100000000; if (t.tv_nsec >= 1000000000) { t.tv_sec++; t.tv_nsec -= 1000000000; } pthread_cond_timedwait(&rung, &lock, &t); }
  if (!ending && (a = first)) { first = a->next; if (!first) last = NULL; a->next = NULL; }
  pthread_mutex_unlock(&lock);
  if (ending) return -1;
  if (!a) return 0;
#define SAID(i) (a->said[i] ? a->said[i] : "")
  int k = snprintf((char *)out, room, "%lld\n%s\n%s\n%s\n%s\n%s\n%s\n%s\n%s\n%s\n%zu", (long long)a->id, a->method, a->target, SAID(0), SAID(1), SAID(2), SAID(3), SAID(4), SAID(5), SAID(6), a->n);
  return k < (int)room ? k : 0;
}
static Ask *mine(int64_t id) { Ask *a = id > 0 ? held[id % WAITING] : NULL; return a && a->id == id ? a : NULL; }
void edit_body(int64_t id, uint8_t *out, size_t n) { pthread_mutex_lock(&lock); Ask *a = mine(id); if (a && a->n) memcpy(out, a->body, n < a->n ? n : a->n); pthread_mutex_unlock(&lock); }

// An answer on its way: some text, or a part of a file.
typedef struct { int fd, file; char *head; size_t hn; uint8_t *body; size_t n; off_t from, to; } Reply;
static void *deliver(void *x) {
  Reply *r = x;
  if (!put_all(r->fd, r->head, r->hn)) {
    if (r->file < 0) put_all(r->fd, r->body, r->n);
    else while (r->from < r->to) { ssize_t k = sendfile(r->fd, r->file, &r->from, r->to - r->from < 1 << 20 ? (size_t)(r->to - r->from) : 1 << 20); if (k < 0 && errno == EINTR) continue; if (k <= 0) break; }
  }
  // The caller hangs up once it has everything. Closing first could take the end away from it.
  shutdown(r->fd, SHUT_WR); char b[256]; double until = now() + 2; while (some(r->fd, b, sizeof b, until) > 0) {}
  close(r->fd); if (r->file >= 0) close(r->file);
  free(r->head); free(r->body); free(r);
  return NULL;
}
static int hand_over(int64_t id, const uint8_t *status, size_t sn, const uint8_t *more, size_t mn, const uint8_t *body, size_t n, int file, off_t from, off_t to) {
  pthread_mutex_lock(&lock); Ask *a = mine(id); if (a) held[id % WAITING] = NULL; pthread_mutex_unlock(&lock);
  if (!a) { if (file >= 0) close(file); return -1; }
  Reply *r = calloc(1, sizeof *r); r->fd = a->fd; r->file = file; r->from = from; r->to = to; a->fd = -1;
  int k = asprintf(&r->head, "HTTP/1.1 %.*s\r\n%.*sContent-Length: %lld\r\nConnection: close\r\n\r\n", (int)sn, status, (int)mn, more, (long long)(file >= 0 ? to - from : (off_t)n));
  r->hn = k > 0 ? k : 0;
  if (n) { r->body = malloc(n); memcpy(r->body, body, n); r->n = n; }
  forget(a);
  if (thread(deliver, r)) deliver(r);
  return 0;
}
int32_t edit_answer(int64_t id, const uint8_t *status, size_t sn, const uint8_t *more, size_t mn, const uint8_t *body, size_t n) { return hand_over(id, status, sn, more, mn, body, n, -1, 0, 0); }
// Sends a file from `from` up to `to`. -1 when it can't be opened or has got shorter, and then the request still waits for an answer.
int32_t edit_send(int64_t id, const uint8_t *status, size_t sn, const uint8_t *more, size_t mn, const uint8_t *path, size_t pn, int64_t from, int64_t to) {
  char *p = strndup((const char *)path, pn); int f = open(p, O_RDONLY | O_CLOEXEC | O_NONBLOCK); free(p); struct stat s;
  if (f < 0) return -1;
  if (fstat(f, &s) || !S_ISREG(s.st_mode) || to > s.st_size || from < 0 || from > to) { close(f); return -1; }
  return hand_over(id, status, sn, more, mn, NULL, 0, f, from, to);
}

// A number for a file as it is now. It's another one after every change, and 0 without a file.
uint64_t edit_mark(const uint8_t *path, size_t n) {
  char *p = strndup((const char *)path, n); struct stat s; int e = stat(p, &s); free(p);
  if (e) return 0;
  uint64_t h = 0xcbf29ce484222325, v[4] = {s.st_ino, s.st_size, s.st_mtim.tv_sec, s.st_mtim.tv_nsec};
  for (int i = 0; i < 4; i++) for (int k = 0; k < 8; k++) h = (h ^ (v[i] >> k * 8 & 255)) * 0x100000001b3;
  // Pages count in numbers that hold 53 bits.
  h &= (1ull << 52) - 1; return h ? h : 1;
}

// ---------------------------------------------------------------- other programs

typedef struct { pid_t pid; int out, err, state, part, code, whole, stopped; char *said; size_t n; char tail[4096]; size_t tn; } Job;  // state: 0 none, 1 running, 2 over, 3 over because it was stopped
static Job jobs[JOBS];

static void hear(Job *j, const char *b, size_t n) {
  pthread_mutex_lock(&lock);
  for (size_t i = 0; i < n; i++) {
    if (j->tn == sizeof j->tail - 1) { memmove(j->tail, j->tail + 1024, j->tn - 1024); j->tn -= 1024; }
    j->tail[j->tn++] = b[i]; j->tail[j->tn] = 0;
    // `45%` or `progress =  45%` at the end of a line.
    if (b[i] == '\n' && j->tn > 2 && j->tail[j->tn - 2] == '%') { size_t k = j->tn - 2; while (k && j->tail[k - 1] >= '0' && j->tail[k - 1] <= '9') k--; int v = atoi(j->tail + k); if (v >= 0 && v <= 100) j->part = v; j->tn = k; while (j->tn && j->tail[j->tn - 1] != '\n') j->tn--; j->tail[j->tn] = 0; }
  }
  pthread_mutex_unlock(&lock);
}
static void *follow(void *x) {
  Job *j = x; struct pollfd q[2] = {{j->out, POLLIN, 0}, {j->err, POLLIN, 0}}; char b[8192]; int left = 2, code = 0;
  while (left) {
    if (poll(q, 2, -1) < 0) { if (errno == EINTR) continue; break; }
    for (int i = 0; i < 2; i++) if (q[i].fd >= 0 && q[i].revents) {
      ssize_t r = read(q[i].fd, b, sizeof b);
      if (r <= 0) { close(q[i].fd); q[i].fd = -1; left--; continue; }
      if (i) hear(j, b, r);
      else { pthread_mutex_lock(&lock); if (j->n + r <= KEPT) { j->said = realloc(j->said, j->n + r); memcpy(j->said + j->n, b, r); j->n += r; } pthread_mutex_unlock(&lock); }
    }
  }
  while (waitpid(j->pid, &code, 0) < 0 && errno == EINTR) {}
  pthread_mutex_lock(&lock); j->code = WIFEXITED(code) ? WEXITSTATUS(code) : 128 + WTERMSIG(code); j->state = j->stopped ? 3 : 2; j->pid = 0; pthread_mutex_unlock(&lock);
  return NULL;
}
// Starts a program with these words, a zero behind each. Gives its number, or -1. With `whole`, stopping it stops everything it started too. A render isn't stopped
// like that: it leaves somebody behind who tidies up.
int32_t edit_run(const uint8_t *words, size_t n, int32_t whole) {
  // The words have a zero behind each, the one thing a file's name can't hold.
  char *b = malloc(n + 1), *argv[64]; int k = 0, o[2] = {-1, -1}, e[2] = {-1, -1}, at = -1;
  if (!b) return -1;
  memcpy(b, words, n); b[n] = 0;
  for (size_t i = 0; i < n && k < 63; i += strlen(b + i) + 1) argv[k++] = b + i;
  argv[k] = NULL;
  pthread_mutex_lock(&lock); for (int i = 0; i < JOBS && at < 0; i++) if (!jobs[i].state) at = i;
  if (at >= 0) { memset(&jobs[at], 0, sizeof jobs[at]); jobs[at].state = 1; jobs[at].part = -1; jobs[at].whole = whole; }
  pthread_mutex_unlock(&lock);
  if (at < 0 || !k || pipe2(o, O_CLOEXEC) || pipe2(e, O_CLOEXEC)) { if (at >= 0) jobs[at].state = 0; free(b); return -1; }
  posix_spawn_file_actions_t f; posix_spawnattr_t a; posix_spawn_file_actions_init(&f); posix_spawnattr_init(&a);
  posix_spawn_file_actions_addopen(&f, 0, "/dev/null", O_RDONLY, 0); posix_spawn_file_actions_adddup2(&f, o[1], 1); posix_spawn_file_actions_adddup2(&f, e[1], 2);
  // A group of its own, so all of it can be stopped, and signals as every program expects them.
  sigset_t none, usual; sigemptyset(&none); sigemptyset(&usual); sigaddset(&usual, SIGINT); sigaddset(&usual, SIGTERM); sigaddset(&usual, SIGHUP); sigaddset(&usual, SIGPIPE);
  posix_spawnattr_setpgroup(&a, 0); posix_spawnattr_setsigmask(&a, &none); posix_spawnattr_setsigdefault(&a, &usual);
  posix_spawnattr_setflags(&a, POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF);
  int bad = posix_spawnp(&jobs[at].pid, argv[0], &f, &a, argv, environ);
  posix_spawn_file_actions_destroy(&f); posix_spawnattr_destroy(&a); close(o[1]); close(e[1]); free(b);
  if (bad) { close(o[0]); close(e[0]); jobs[at].state = 0; return -1; }
  jobs[at].out = o[0]; jobs[at].err = e[0];
  if (thread(follow, &jobs[at])) follow(&jobs[at]);
  return at;
}
// How a program is doing: its state, how far it is in percent or -1, its exit code, and how much it has written.
void edit_job(int32_t j, int64_t *out, size_t n) { if (j < 0 || j >= JOBS || n < 4) return; pthread_mutex_lock(&lock); out[0] = jobs[j].state; out[1] = jobs[j].part; out[2] = jobs[j].code; out[3] = jobs[j].n; pthread_mutex_unlock(&lock); }
void edit_job_said(int32_t j, uint8_t *out, size_t n) { if (j < 0 || j >= JOBS) return; pthread_mutex_lock(&lock); memcpy(out, jobs[j].said, n < jobs[j].n ? n : jobs[j].n); pthread_mutex_unlock(&lock); }
uint64_t edit_job_tail(int32_t j, uint8_t *out, size_t n) { if (j < 0 || j >= JOBS) return 0; pthread_mutex_lock(&lock); size_t k = jobs[j].tn < n ? jobs[j].tn : n; memcpy(out, jobs[j].tail + jobs[j].tn - k, k); pthread_mutex_unlock(&lock); return k; }
void edit_job_stop(int32_t j) { if (j < 0 || j >= JOBS) return; pthread_mutex_lock(&lock); if (jobs[j].state == 1 && jobs[j].pid > 0) { jobs[j].stopped = 1; kill(jobs[j].whole ? -jobs[j].pid : jobs[j].pid, SIGTERM); } pthread_mutex_unlock(&lock); }
void edit_job_free(int32_t j) { if (j < 0 || j >= JOBS) return; pthread_mutex_lock(&lock); if (!jobs[j].pid) { free(jobs[j].said); memset(&jobs[j], 0, sizeof jobs[j]); } pthread_mutex_unlock(&lock); }
// Before this program ends: nothing it started goes on by itself.
void edit_jobs_end(void) { for (int i = 0; i < JOBS; i++) edit_job_stop(i); double until = now() + 5; for (;;) { int any = 0; pthread_mutex_lock(&lock); for (int i = 0; i < JOBS; i++) any |= jobs[i].pid > 0; pthread_mutex_unlock(&lock); if (!any || now() > until) return; usleep(20000); } }
