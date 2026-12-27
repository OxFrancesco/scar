// Footage that goes into the video as it was filmed. H.264 is made of groups of pictures that need nothing from outside, so whole groups can be
// taken over without decoding them. Every file calls its settings number 0, so each kind of footage gets numbers of its own here:
// then one video holds them all, and players find the right ones.
#define _GNU_SOURCE
#include <errno.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/display.h>

#include "keep.h"

#define FAIL(...) do { blot_say(__VA_ARGS__); return -1; } while (0)

// ---------------------------------------------------------------- bits

typedef struct { uint8_t *b; size_t n; } Bytes;                   // `n` counts bytes, or bits while a set is being written
typedef struct { const uint8_t *b; size_t at, end; } Bits;
static int bit(Bits *r) { if (r->at >= r->end) { r->at++; return 0; } int v = r->b[r->at >> 3] >> (7 - (r->at & 7)) & 1; r->at++; return v; }
static uint32_t number(Bits *r) { int z = 0; while (z < 32 && r->at < r->end && !bit(r)) z++; uint64_t v = 1; for (int i = 0; i < z; i++) v = v << 1 | bit(r); return (uint32_t)(v - 1); }
static void put_bit(Bytes *o, int v) { if (!(o->n & 7)) o->b[o->n >> 3] = 0; o->b[o->n >> 3] |= v << (7 - (o->n & 7)); o->n++; }
static void put_number(Bytes *o, uint32_t v) { uint64_t x = (uint64_t)v + 1; int k = 63 - __builtin_clzll(x); for (int i = 0; i < k; i++) put_bit(o, 0); for (int i = k; i >= 0; i--) put_bit(o, x >> i & 1); }

// Takes out, and puts back, the 3 that H.264 puts after two zeros.
static size_t bare(uint8_t *d, const uint8_t *s, size_t n) {
  size_t k = 0; int z = 0;
  for (size_t i = 0; i < n; i++) { if (z >= 2 && s[i] == 3) { z = 0; continue; } d[k++] = s[i]; z = s[i] ? 0 : z + 1; }
  return k;
}
static size_t dress(uint8_t *d, const uint8_t *s, size_t n) {
  size_t k = 0; int z = 0;
  for (size_t i = 0; i < n; i++) { if (z >= 2 && s[i] <= 3) { d[k++] = 3; z = 0; } d[k++] = s[i]; z = s[i] ? 0 : z + 1; }
  if (n && !s[n - 1]) d[k++] = 3;
  return k;
}

// ---------------------------------------------------------------- one source

typedef struct { const uint8_t *b; size_t n; } Unit;
enum { UNITS = 64 };
// The units of a packet or of a file's settings. `size` is how many bytes tell a length, or 0 for start codes.
static int units(const uint8_t *b, size_t n, int size, Unit *o) {
  int k = 0;
  if (size) {
    for (size_t i = 0; i + size <= n;) { size_t len = 0; for (int q = 0; q < size; q++) len = len << 8 | b[i++]; if (len > n - i || k == UNITS) return -1; if (len) o[k++] = (Unit){b + i, len}; i += len; }
    return k;
  }
  size_t i = 0;
  while (i + 3 <= n && (b[i] || b[i + 1] || b[i + 2] != 1)) i++;
  while (i + 3 <= n) {
    size_t from = i + 3, to = from;
    while (to < n && !(to + 3 <= n && !b[to] && !b[to + 1] && b[to + 2] == 1)) to++;
    size_t end = to; while (end > from && !b[end - 1]) end--;
    if (k == UNITS) return -1;
    if (end > from) o[k++] = (Unit){b + from, end - from};
    i = to;
  }
  return k;
}

typedef struct {
  AVFormatContext *f; AVStream *s; int size;  // `size` as above
  uint8_t *sets; size_t set_bytes;            // the settings as they came, one after another
} Source;
static void source_free(Source *c) { avformat_close_input(&c->f); free(c->sets); }

static int settings(const AVCodecParameters *p, int *size, Unit *o) {
  const uint8_t *x = p->extradata; int n = p->extradata_size, k = 0;
  if (n < 7) return -1;
  if (x[0] != 1) { *size = 0; return units(x, n, 0, o); }
  *size = (x[4] & 3) + 1;
  int at = 5;
  for (int kind = 0; kind < 2; kind++) {
    if (at >= n) return -1;
    int many = kind ? x[at] : x[at] & 31; at++;
    for (int i = 0; i < many; i++) { if (at + 2 > n) return -1; int len = x[at] << 8 | x[at + 1]; at += 2; if (len < 1 || len > n - at || k == UNITS) return -1; o[k++] = (Unit){x + at, len}; at += len; }
  }
  return k;
}

// Opens footage and looks whether it can go into this video as it is.
static int source_open(Source *c, const char *path, int w, int h) {
  memset(c, 0, sizeof *c);
  int e, i;
  char *own = blot_checked(path);
  if (!own) return -1;
  e = blot_open_media(&c->f, own);
  free(own);
  if (e < 0 || (e = avformat_find_stream_info(c->f, NULL)) < 0 || (i = av_find_best_stream(c->f, AVMEDIA_TYPE_VIDEO, -1, -1, NULL, 0)) < 0) FAIL("it can't be opened");
  c->s = c->f->streams[i];
  for (unsigned q = 0; q < c->f->nb_streams; q++) if ((int)q != i) c->f->streams[q]->discard = AVDISCARD_ALL;
  AVCodecParameters *p = c->s->codecpar;
  if (p->codec_id != AV_CODEC_ID_H264) FAIL("it isn't H.264");
  if (p->format != AV_PIX_FMT_YUV420P) FAIL("its pixels aren't yuv420p");
  if (p->width != w || p->height != h) FAIL("it has another size");
  if (p->color_range != AVCOL_RANGE_MPEG) FAIL("it doesn't say that its colours are in limited range");
  // Without a word on primaries or curve, what the video's own container says holds: BT.709 too.
  if (p->color_space != AVCOL_SPC_BT709 || (p->color_primaries != AVCOL_PRI_BT709 && p->color_primaries != AVCOL_PRI_UNSPECIFIED) || (p->color_trc != AVCOL_TRC_BT709 && p->color_trc != AVCOL_TRC_UNSPECIFIED)) FAIL("it doesn't say that its colours are BT.709");
  if (p->field_order != AV_FIELD_PROGRESSIVE && p->field_order != AV_FIELD_UNKNOWN) FAIL("it's interlaced");
  if (p->sample_aspect_ratio.num && p->sample_aspect_ratio.num != p->sample_aspect_ratio.den) FAIL("its pixels aren't square");
  const AVPacketSideData *m = av_packet_side_data_get(p->coded_side_data, p->nb_coded_side_data, AV_PKT_DATA_DISPLAYMATRIX);
  if (m) {
    const int32_t *q = (const int32_t *)m->data;
    if (q[0] != 65536 || q[1] || q[3] || q[4] != 65536) FAIL("the camera was turned");
  }
  Unit u[UNITS]; int n = settings(p, &c->size, u);
  if (n < 2) FAIL("its settings can't be read");
  size_t all = 0; for (int q = 0; q < n; q++) all += u[q].n + 4;
  c->sets = malloc(all);
  int sps = 0;
  for (int q = 0; q < n; q++) {
    int kind = u[q].b[0] & 31;
    if (kind == 7) sps++; else if (kind != 8) continue;
    uint32_t len = u[q].n;
    memcpy(c->sets + c->set_bytes, &len, 4); memcpy(c->sets + c->set_bytes + 4, u[q].b, len); c->set_bytes += 4 + len;
  }
  if (sps != 1) FAIL("it changes its settings on the way");
  return 0;
}

// ---------------------------------------------------------------- which pictures

typedef struct { int64_t pts, dts; int start, bad; } Shot;  // one packet
typedef struct { int64_t pts; size_t at; } Shown;
static int by_time(const void *a, const void *b) { const Shown *x = a, *y = b; return x->pts < y->pts ? -1 : x->pts > y->pts; }

static int is_start(Source *c, const AVPacket *p) { Unit u[UNITS]; int n = units(p->data, p->size, c->size, u); for (int i = 0; i < n; i++) { int k = u[i].b[0] & 31; if (k == 5) return 1; if (k == 1) return 0; } return 0; }

// Goes to the last group that starts on screen at or before `from` seconds. Files are searched by when pictures are decoded, so the first
// answer can be a group that starts a picture or two later.
static void go_to(Source *c, double from) {
  int st = c->s->index; double tb = av_q2d(c->s->time_base); int64_t zero = c->s->start_time == AV_NOPTS_VALUE ? 0 : c->s->start_time, to = (int64_t)(from / tb) + zero;
  AVPacket *p = av_packet_alloc();
  for (double back = 0.25;; back *= 2) {
    if (to <= zero || av_seek_frame(c->f, st, to, AVSEEK_FLAG_BACKWARD) < 0) { av_seek_frame(c->f, st, zero, AVSEEK_FLAG_BACKWARD); break; }
    int64_t landed = AV_NOPTS_VALUE; int early = 0;
    while (av_read_frame(c->f, p) >= 0) {
      int mine = p->stream_index == st, start = mine && is_start(c, p); double at = p->pts == AV_NOPTS_VALUE ? INFINITY : (p->pts - zero) * tb;
      if (mine && landed == AV_NOPTS_VALUE) landed = p->dts;
      av_packet_unref(p);
      if (start) early = at <= from + 1e-4;
      if (start || (mine && at > from + 1 && at < INFINITY)) break;
    }
    if (early) { av_seek_frame(c->f, st, to, AVSEEK_FLAG_BACKWARD); break; }
    to = (int64_t)((from - back) / tb) + zero;
    if (landed != AV_NOPTS_VALUE && landed <= to) to = landed - 1;
  }
  av_packet_free(&p);
}

// Reads the packets that hold what's on screen from `from` to `to`, in seconds, and the group after them.
static Shot *shots(Source *c, double from, double to, size_t *count) {
  Shot *o = NULL; size_t n = 0, room = 0; AVPacket *p = av_packet_alloc();
  double tb = av_q2d(c->s->time_base); int64_t zero = c->s->start_time == AV_NOPTS_VALUE ? 0 : c->s->start_time;
  go_to(c, from);
  while (av_read_frame(c->f, p) >= 0) {
    if (p->stream_index == c->s->index) {
      if (n == room) o = realloc(o, (room = room ? room * 2 : 1024) * sizeof *o);
      o[n] = (Shot){p->pts, p->dts, is_start(c, p), p->pts == AV_NOPTS_VALUE || (p->flags & (AV_PKT_FLAG_DISCARD | AV_PKT_FLAG_CORRUPT))};
      n++;
      if (o[n - 1].start && !o[n - 1].bad && (p->pts - zero) * tb > to) { av_packet_unref(p); break; }
    }
    av_packet_unref(p);
  }
  av_packet_free(&p);
  *count = n;
  return o;
}

// Finds stretches of the frames shown at the seconds `t` that are whole groups of the footage at `path`, one picture after the other.
// `out` gets where each starts and ends. The number of stretches, or -1 when this footage can't be copied, with the reason.
int64_t blot_copy_find(const uint8_t *path, size_t pn, int32_t w, int32_t h, const double *t, size_t n, int64_t *out, size_t room) {
  char p[4096]; Source c; size_t count = 0; int64_t found = 0;
  if (!n || pn >= sizeof p) return 0;
  memcpy(p, path, pn); p[pn] = 0;
  if (source_open(&c, p, w, h) < 0) { source_free(&c); return -1; }
  Shot *s = shots(&c, t[0] > 0 ? t[0] : 0, t[n - 1], &count);
  double tb = av_q2d(c.s->time_base); int64_t zero = c.s->start_time == AV_NOPTS_VALUE ? 0 : c.s->start_time;
  Shown *v = malloc((count + 1) * sizeof *v); size_t *on = malloc(n * sizeof *on);
  for (size_t i = 0; i < count; i++) v[i] = (Shown){s[i].bad ? INT64_MAX : s[i].pts, i};
  qsort(v, count, sizeof *v, by_time);
  // Which picture each frame shows, by the same rule as decoding.
  for (size_t i = 0, k = 0; i < n; i++) {
    double at = t[i] > 0 ? t[i] : 0;
    if (i && t[i] < t[i - 1]) k = 0;
    while (k + 1 < count && v[k + 1].pts != INT64_MAX && (v[k + 1].pts - zero) * tb <= at + 1e-4) k++;
    on[i] = count && v[k].pts != INT64_MAX && (v[k].pts - zero) * tb <= at + 1e-4 ? k : SIZE_MAX;
  }
  // A group runs from one start to the next. Its pictures have to stand together on screen too, behind their start.
  size_t f = 0;
  for (size_t a = 0; a < count;) {
    size_t b = a + 1;
    while (b < count && !s[b].start) b++;
    int whole = s[a].start && !s[a].bad;
    // What follows the last packet isn't known unless the file ends there, and then nothing follows.
    size_t from = 0;
    if (whole) { size_t lo = 0, hi = count; while (lo < hi) { size_t m = (lo + hi) / 2; if (v[m].pts < s[a].pts) lo = m + 1; else hi = m; } from = lo; }
    for (size_t q = 0; whole && q < b - a; q++) { size_t at = v[from + q].at; if (from + q >= count || at < a || at >= b || v[from + q].pts == INT64_MAX || (q && v[from + q].pts == v[from + q - 1].pts)) whole = 0; }
    if (whole) {
      size_t i = f; while (i < n && on[i] != from) i++;
      size_t q = 0; while (q < b - a && i + q < n && on[i + q] == from + q) q++;
      if (q == b - a) {
        if (found && out[found * 2 - 1] == (int64_t)i) out[found * 2 - 1] = i + q;
        else if ((size_t)(found * 2 + 2) <= room) { out[found * 2] = i; out[found * 2 + 1] = i + q; found++; }
        f = i + q;
      }
    }
    a = b;
  }
  free(s); free(v); free(on); source_free(&c);
  return found;
}

// ---------------------------------------------------------------- copying

// The settings of every kind of footage in this video so far, and with them its number.
static struct { uint8_t *b; size_t n; } kinds[16]; static int kind_count;

// Writes unit `u` with new numbers for its settings. Pictures say their number near the front, coded in 1 or 3 bits. The new ones take
// exactly eight more, so everything behind moves by one byte and stays as it was. The bytes written, or 0 when that can't be done.
static uint32_t new_number(uint32_t old, uint32_t kind) { return old == 0 ? 15 + kind : old <= 2 ? 31 + kind * 2 + (old - 1) : UINT32_MAX; }
static size_t renumber(Unit u, int kind, uint8_t *out, uint8_t *work) {
  int type = u.b[0] & 31;
  uint8_t *raw = work, *made = work + u.n + 64;
  if (type == 7 || type == 8) {
    size_t n = bare(raw, u.b, u.n);
    while (n && !raw[n - 1]) n--;
    size_t head = type == 7 ? 4 : 1;
    if (n <= head) return 0;
    memcpy(made, raw, head);
    Bits r = {raw, head * 8, n * 8}; Bytes o = {made, head * 8};
    while (!(raw[(r.end - 1) >> 3] >> (7 - ((r.end - 1) & 7)) & 1)) r.end--;
    uint32_t old = number(&r);
    if (type == 7) put_number(&o, 15 + kind);
    else { uint32_t v = new_number(old, kind); if (v == UINT32_MAX) return 0; number(&r); put_number(&o, v); put_number(&o, 15 + kind); }
    while (r.at < r.end) put_bit(&o, bit(&r));
    return dress(out, made, (o.n + 7) / 8);
  }
  // Only the front has to be taken apart.
  size_t n = bare(raw, u.b, u.n);
  Bits r = {raw, 8, n * 8}; Bytes o = {made, 8};
  made[0] = raw[0];
  put_number(&o, number(&r)); put_number(&o, number(&r));
  uint32_t v = new_number(number(&r), kind);
  if (v == UINT32_MAX || r.at >= r.end) return 0;
  put_number(&o, v);
  if (o.n != r.at + 8) return 0;
  while (r.at & 7 && r.at < r.end) put_bit(&o, bit(&r));
  memcpy(made + (o.n >> 3), raw + (r.at >> 3), n - (r.at >> 3));
  return dress(out, made, n + 1);
}

static const uint8_t CODE[4] = {0, 0, 0, 1};
// Writes the pictures shown at the seconds `t`, a stretch that `blot_copy_find` gave, to a part for `blot_join`. The number of pictures.
int64_t blot_copy_part(const uint8_t *path, size_t pn, const uint8_t *part, size_t an, int32_t w, int32_t h, int32_t fps, int32_t every, const double *t, size_t n) {
  char p[4096], o[4096]; Source c; size_t count = 0;
  if (!n || pn >= sizeof p || an >= sizeof o) FAIL("the path is too long");
  memcpy(p, path, pn); p[pn] = 0; memcpy(o, part, an); o[an] = 0;
  if (source_open(&c, p, w, h) < 0) { source_free(&c); return -1; }
  int kind = 0;
  while (kind < kind_count && (kinds[kind].n != c.set_bytes || memcmp(kinds[kind].b, c.sets, c.set_bytes))) kind++;
  if (kind == 16) { source_free(&c); FAIL("the video has too many kinds of footage"); }
  double tb = av_q2d(c.s->time_base); int64_t zero = c.s->start_time == AV_NOPTS_VALUE ? 0 : c.s->start_time;
  Shot *s = shots(&c, t[0] > 0 ? t[0] : 0, t[n - 1], &count);
  // The first packet, and the order on screen from there.
  size_t a = count;
  for (size_t i = 0; i < count; i++) if (s[i].start && !s[i].bad && (s[i].pts - zero) * tb <= (t[0] > 0 ? t[0] : 0) + 1e-4) a = i;
  Shown *v = malloc((n + 1) * sizeof *v); int64_t *place = malloc((n + 1) * sizeof *place), back = 0;
  int bad = a + n > count;
  for (size_t i = 0; !bad && i < n; i++) v[i] = (Shown){s[a + i].pts, i};
  if (!bad) { qsort(v, n, sizeof *v, by_time); for (size_t i = 0; i < n; i++) place[v[i].at] = i; for (size_t i = 0; i < n; i++) if ((int64_t)i - place[i] > back) back = i - place[i]; }
  int64_t first = bad ? 0 : s[a].dts;
  size_t room = c.set_bytes * 4 + 4096, len = 0; uint8_t *sets = malloc(room), *work = malloc(room), *made = NULL;
  for (size_t i = 0; !bad && i < c.set_bytes;) {
    uint32_t k; memcpy(&k, c.sets + i, 4);
    memcpy(sets + len, CODE, 4);
    size_t got = renumber((Unit){c.sets + i + 4, k}, kind, sets + len + 4, work);
    if (!got) bad = 2;
    len += 4 + got; i += 4 + k;
  }
  FILE *f = bad ? NULL : fopen(o, "wb");
  if (!bad && !f) bad = 3;
  size_t done = 0; AVPacket *q = av_packet_alloc(); size_t work_room = 0, made_room = 0;
  if (!bad) {
    setvbuf(f, NULL, _IOFBF, 1 << 20);
    AVCodecParameters *x = c.s->codecpar;
    int64_t m[11] = {AV_CODEC_ID_H264, w, h, AV_PIX_FMT_YUV420P, x->profile, x->level, len, fps, 0, 0, every};
    if (fwrite(m, sizeof m, 1, f) != 1 || fwrite(sets, 1, len, f) != len) bad = 3;
    // Back to the start, once more over the same packets.
    go_to(&c, t[0] > 0 ? t[0] : 0);
  }
  int going = 0;
  while (!bad && done < n && av_read_frame(c.f, q) >= 0) {
    if (q->stream_index != c.s->index || (!going && !(q->pts == s[a].pts && q->dts == first))) { av_packet_unref(q); continue; }
    going = 1;
    if (q->pts != s[a + done].pts) { bad = 1; break; }
    Unit u[UNITS]; int many = units(q->data, q->size, c.size, u); size_t bytes = 0;
    if (many < 1) { bad = 2; break; }
    size_t need = (size_t)q->size * 2 + 4096;
    if (need > made_room) { free(made); made = malloc(made_room = need * 2); }
    if (need * 2 > work_room) { free(work); work = malloc(work_room = need * 4); }
    for (int i = 0; i < many && !bad; i++) {
      int type = u[i].b[0] & 31;
      if (type == 7 || type == 8) {
        // Settings said again have to be the ones from the front.
        int had = 0;
        for (size_t k = 0; k < c.set_bytes && !had;) { uint32_t z; memcpy(&z, c.sets + k, 4); had = z == u[i].n && !memcmp(c.sets + k + 4, u[i].b, z); k += 4 + z; }
        if (!had) bad = 2;
      } else if (type == 1 || type == 5) {
        size_t got = renumber(u[i], kind, made + bytes + 4, work);
        if (!got) { bad = 2; break; }
        memcpy(made + bytes, CODE, 4); bytes += 4 + got;
      } else if (type != 6 && type != 9 && type != 12 && type != 10 && type != 11) bad = 2;  // notes for the decoder can go, unknown things can't
    }
    int64_t r[5] = {place[done], (int64_t)done - back, q->flags & AV_PKT_FLAG_KEY, bytes, 0};
    if (!bad && (fwrite(r, sizeof r, 1, f) != 1 || fwrite(made, 1, bytes, f) != bytes)) bad = 3;
    done++;
    av_packet_unref(q);
  }
  if (!bad && done < n) bad = 1;
  if (f && fclose(f)) bad = 3;
  if (!bad && kind == kind_count) { kinds[kind].b = c.sets; kinds[kind].n = c.set_bytes; c.sets = NULL; kind_count++; }
  av_packet_free(&q); free(s); free(v); free(place); free(sets); free(work); free(made); source_free(&c);
  if (bad == 1) FAIL("its pictures don't come in the order that was expected");
  if (bad == 2) FAIL("it has parts that can't be taken over");
  if (bad == 3) FAIL("cannot write %.300s: %s", o, strerror(errno));
  return n;
}
