// What the edit command asks ffmpeg by itself: what a file holds, and photographs turned the way the camera was held.
#define _GNU_SOURCE
#include <limits.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>

#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/display.h>
#include <libavutil/pixdesc.h>
#include <libswscale/swscale.h>

// Scar's own way to open a file, with its rules about what may be opened.
int scar_open_media(AVFormatContext **f, const char *p);
// And its reader, which knows how long an animated WebP is when ffmpeg doesn't.
int64_t scar_video_open(const uint8_t *path, size_t n, int32_t threads);
int32_t scar_video_info(int64_t h, int64_t *out, size_t n);
void scar_video_close(int64_t h);

// How loud a stretch of a file is, as an earlier render kept it.
int64_t scar_keep_heard(const char *dir, const char *path, double from, double seconds, double *out, size_t most);
void scar_keep_hear(const char *dir, const char *path, double from, double seconds, const double *all, size_t n);

static _Thread_local char why[512];
#define FAIL(...) do { snprintf(why, sizeof why, __VA_ARGS__); return -1; } while (0)

uint64_t edit_why(uint8_t *out, size_t n) { size_t k = strlen(why); if (k > n) k = n; memcpy(out, why, k); return k; }

static char *text_of(const uint8_t *s, size_t n) { char *t = malloc(n + 1); if (t) { memcpy(t, s, n); t[n] = 0; } return t; }
static int is_picture(const AVFormatContext *f) { const char *n = f->iformat->name; size_t k = strlen(n); return !strcmp(n, "image2") || (k > 5 && !strcmp(n + k - 5, "_pipe")); }
static int64_t micro(int64_t t, AVRational b) { return av_rescale_q(t, b, (AVRational){1, 1000000}); }
static int quarter(const int32_t *m) { double d = av_display_rotation_get(m); return isnan(d) ? 0 : ((int)lround(-d / 90.0) % 4 + 4) % 4; }

// The quarter turns a JPEG photograph asks for in its EXIF data, 0 to 3, and whether it's mirrored. ffmpeg's own answer changed between versions.
static int photo_turn(const char *path, int *flip) {
  static const int turns[9] = {0, 0, 0, 2, 2, 3, 1, 1, 3}, flips[9] = {0, 0, 1, 0, 1, 1, 0, 1, 0};
  uint8_t *b = malloc(1 << 17); size_t n = 0; int k = 0;
  FILE *f = fopen(path, "rb");
  *flip = 0;
  if (f) { n = b ? fread(b, 1, 1 << 17, f) : 0; fclose(f); }
  for (size_t i = 2; n > 4 && b[0] == 0xff && b[1] == 0xd8 && i + 4 < n && b[i] == 0xff && b[i + 1] != 0xda;) {
    size_t long_ = (size_t)b[i + 2] << 8 | b[i + 3], end = i + 2 + long_ < n ? i + 2 + long_ : n;
    const uint8_t *t = b + i + 10;  // where the TIFF part begins
    if (b[i + 1] == 0xe1 && i + 18 < end && !memcmp(b + i + 4, "Exif", 4)) {
      size_t m = end - i - 10; int little = t[0] == 'I';
#define TWO(p) (little ? t[(p) + 1] << 8 | t[p] : t[p] << 8 | t[(p) + 1])
      size_t at = little ? (size_t)TWO(6) << 16 | TWO(4) : (size_t)TWO(4) << 16 | TWO(6);
      if (at + 2 <= m) for (int q = 0, c = TWO(at); q < c && at + 2 + (size_t)q * 12 + 12 <= m; q++) if (TWO(at + 2 + q * 12) == 0x0112) k = TWO(at + 2 + q * 12 + 8);
#undef TWO
      break;
    }
    i += 2 + long_;
  }
  free(b);
  if (k < 1 || k > 8) return 0;
  *flip = flips[k];
  return turns[k];
}

// Whether the head of the file says all that a timeline needs. Asking ffmpeg for the rest decodes a picture, which takes forty times as long.
static int says_enough(AVFormatContext *f) {
  if (strncmp(f->iformat->name, "mov,", 4)) return 0;
  int64_t first = INT64_MAX;
  for (unsigned i = 0; i < f->nb_streams; i++) {
    const AVStream *s = f->streams[i]; const AVCodecParameters *c = s->codecpar;
    if (c->codec_type != AVMEDIA_TYPE_VIDEO && c->codec_type != AVMEDIA_TYPE_AUDIO) continue;
    if (s->start_time == AV_NOPTS_VALUE || s->duration == AV_NOPTS_VALUE) return 0;
    // These never carry transparency that Scar could show.
    if (c->codec_type == AVMEDIA_TYPE_VIDEO && ((c->codec_id != AV_CODEC_ID_H264 && c->codec_id != AV_CODEC_ID_HEVC && c->codec_id != AV_CODEC_ID_AV1) || c->width <= 0 || !s->avg_frame_rate.num || !s->avg_frame_rate.den)) return 0;
    if (c->codec_type == AVMEDIA_TYPE_AUDIO && (c->sample_rate <= 0 || c->ch_layout.nb_channels <= 0)) return 0;
    int64_t t = micro(s->start_time, s->time_base); if (t < first) first = t;
  }
  if (first == INT64_MAX) return 0;
  if (f->start_time == AV_NOPTS_VALUE) f->start_time = first;
  return 1;
}

// Width and height as shown, quarter turns, whether it has pictures, sound and transparency, whether it's a still picture, HDR,
// length of the pictures and of the sound, frames per second times 1000 on average and at the finest, how much later the pictures start
// than Scar counts the sound from, channels and sample rate. Times are in microseconds. `names` gets the codecs, one a line. `all`
// asks for everything. Without it HDR and the finest frame rate can be missing.
int32_t edit_probe(const uint8_t *path, size_t pn, int32_t all, int64_t *out, size_t n, uint8_t *names, size_t room) {
  if (n < 15) FAIL("no room for the answer");
  memset(out, 0, n * sizeof *out);
  char *p = text_of(path, pn);
  uint8_t head[21] = {0};
  FILE *h = fopen(p, "rb");
  if (h) { if (fread(head, 1, 21, h) != 21) head[0] = 0; fclose(h); }
  if (!memcmp(head, "RIFF", 4) && !memcmp(head + 8, "WEBPVP8X", 8) && (head[20] & 2)) {
    free(p);
    int64_t o[6], v = scar_video_open(path, pn, 1);
    if (v <= 0) FAIL("animated WebP needs libwebpdemux");
    scar_video_info(v, o, 6); scar_video_close(v);
    out[0] = o[0]; out[1] = o[1]; out[3] = 1; out[5] = 1; out[8] = o[4]; out[10] = out[11] = o[5];
    return snprintf((char *)names, room, "webp\n");
  }
  AVFormatContext *f = NULL;
  int e = scar_open_media(&f, p);
  if (e >= 0 && (all || !says_enough(f))) e = avformat_find_stream_info(f, NULL);
  if (e < 0) { snprintf(why, sizeof why, "%s", av_err2str(e)); avformat_close_input(&f); free(p); return -1; }
#if LIBAVFORMAT_VERSION_INT >= AV_VERSION_INT(61, 0, 100)
  // A phone's HEIC photo is a mosaic of small pictures, and taking one of them for the photo would be worse than saying no.
  for (unsigned i = 0; i < f->nb_stream_groups; i++) if (f->stream_groups[i]->type == AV_STREAM_GROUP_PARAMS_TILE_GRID && f->stream_groups[i]->nb_streams > 1) { avformat_close_input(&f); free(p); FAIL("it's a photo in tiles, as HEIC makes them. Turn it into a JPEG first"); }
#endif
  int v = av_find_best_stream(f, AVMEDIA_TYPE_VIDEO, -1, -1, NULL, 0), a = av_find_best_stream(f, AVMEDIA_TYPE_AUDIO, -1, -1, NULL, 0);
  // The cover of a song isn't footage.
  if (v >= 0 && a >= 0 && (f->streams[v]->disposition & AV_DISPOSITION_ATTACHED_PIC)) v = -1;
  int64_t whole = f->duration == AV_NOPTS_VALUE ? 0 : f->duration, begin = f->start_time == AV_NOPTS_VALUE ? 0 : f->start_time;
  char vn[64] = "", an[64] = "";
  if (v >= 0) {
    AVStream *s = f->streams[v];
    const AVCodecParameters *c = s->codecpar;
    int w = c->width & ~1, h = c->height & ~1;
    const AVPacketSideData *m = av_packet_side_data_get(c->coded_side_data, c->nb_coded_side_data, AV_PKT_DATA_DISPLAYMATRIX);
    int turn = m ? quarter((const int32_t *)m->data) : 0;
    const AVPixFmtDescriptor *d = av_pix_fmt_desc_get(c->format);
    AVDictionaryEntry *t = av_dict_get(s->metadata, "alpha_mode", NULL, 0);
    AVRational r = av_guess_frame_rate(f, s, NULL), avg = s->avg_frame_rate;
    int64_t long_v = s->duration != AV_NOPTS_VALUE ? micro(s->duration, s->time_base) : whole - (s->start_time == AV_NOPTS_VALUE || !whole ? 0 : micro(s->start_time, s->time_base) - begin);  // Matroska only says how long the whole file is.
    out[0] = turn & 1 ? h : w; out[1] = turn & 1 ? w : h; out[2] = turn; out[3] = 1;
    out[5] = (d && (d->flags & AV_PIX_FMT_FLAG_ALPHA)) || (t && t->value[0] == '1');
    out[6] = is_picture(f) || (long_v <= 0 && a < 0);  // AVIF looks like a video without a length
    if (out[6]) { int flip; turn = photo_turn(p, &flip); out[0] = turn & 1 ? h : w; out[1] = turn & 1 ? w : h; out[2] = turn; }
    out[7] = c->color_trc == AVCOL_TRC_SMPTE2084 || c->color_trc == AVCOL_TRC_ARIB_STD_B67;
    out[8] = long_v;
    out[10] = avg.den && avg.num ? (int64_t)(av_q2d(avg) * 1000 + .5) : r.den ? (int64_t)(av_q2d(r) * 1000 + .5) : 0;
    out[11] = r.den ? (int64_t)(av_q2d(r) * 1000 + .5) : 0;
    snprintf(vn, sizeof vn, "%s", avcodec_get_name(c->codec_id));
  }
  if (a >= 0) {
    AVStream *s = f->streams[a];
    int64_t from = s->start_time == AV_NOPTS_VALUE ? 0 : micro(s->start_time, s->time_base);
    out[4] = 1;
    out[9] = s->duration != AV_NOPTS_VALUE ? micro(s->duration, s->time_base) : whole - (whole ? from - begin : 0);
    // Pictures count from their own first one, sound from the first thing in the file.
    if (v >= 0) out[12] = (f->streams[v]->start_time == AV_NOPTS_VALUE ? 0 : micro(f->streams[v]->start_time, f->streams[v]->time_base)) - (begin < from ? begin : from);
    out[13] = s->codecpar->ch_layout.nb_channels; out[14] = s->codecpar->sample_rate;
    snprintf(an, sizeof an, "%s", avcodec_get_name(s->codecpar->codec_id));
  }
  size_t k = snprintf((char *)names, room, "%s\n%s", vn, an);
  avformat_close_input(&f); free(p);
  return k < room ? (int)k : (int)room - 1;
}

typedef struct { int w, h; uint8_t *px; } Photo;

// Reads a still picture upright, as RGBA, no larger than it takes to cover `mw` by `mh`. `size` gets its width and height as kept, then as stored.
int64_t edit_photo(const uint8_t *path, size_t pn, int32_t mw, int32_t mh, int32_t *size, size_t sn) {
  if (sn < 4) FAIL("no room for the answer");
  char *p = text_of(path, pn);
  AVFormatContext *f = NULL; AVCodecContext *c = NULL; const AVCodec *d = NULL;
  AVPacket *k = av_packet_alloc(); AVFrame *o = av_frame_alloc();
  int e = scar_open_media(&f, p), st = -1, got = 0, flip, turn = photo_turn(p, &flip);
  free(p);
  if (e >= 0) e = avformat_find_stream_info(f, NULL);
  if (e >= 0) e = st = av_find_best_stream(f, AVMEDIA_TYPE_VIDEO, -1, -1, &d, 0);
  if (e >= 0) { c = avcodec_alloc_context3(d); avcodec_parameters_to_context(c, f->streams[st]->codecpar); e = avcodec_open2(c, d, NULL); }
  while (e >= 0 && !got) {
    int r = av_read_frame(f, k);
    if (r >= 0 && k->stream_index != st) { av_packet_unref(k); continue; }
    avcodec_send_packet(c, r < 0 ? NULL : k); av_packet_unref(k);
    int q = avcodec_receive_frame(c, o);
    if (q >= 0) got = 1; else if (r < 0) e = AVERROR_INVALIDDATA;
  }
  Photo *x = NULL;
  if (got) {
    int side = turn & 1;
    double w = o->width, h = o->height, z = fmax((side ? mh : mw) / w, (side ? mw : mh) / h);
    int sw = z < 1 ? (int)lround(w * z) : o->width, sh = z < 1 ? (int)lround(h * z) : o->height;
    if (sw < 1) sw = 1;
    if (sh < 1) sh = 1;
    uint8_t *flat = malloc((size_t)(sw + 16) * 4 * (sh + 1));
    int full = o->color_range == AVCOL_RANGE_JPEG || o->format == AV_PIX_FMT_YUVJ420P || o->format == AV_PIX_FMT_YUVJ422P || o->format == AV_PIX_FMT_YUVJ444P;
    const AVPixFmtDescriptor *pd = av_pix_fmt_desc_get(o->format);
    int rgb = pd && (pd->flags & AV_PIX_FMT_FLAG_RGB);
    struct SwsContext *s = sws_getContext(o->width, o->height, o->format, sw, sh, AV_PIX_FMT_RGBA, SWS_AREA | SWS_ACCURATE_RND | SWS_FULL_CHR_H_INT, NULL, NULL, NULL);
    if (s && flat) {
      // Photographs use the older colour matrix unless they say otherwise.
      sws_setColorspaceDetails(s, sws_getCoefficients(o->colorspace == AVCOL_SPC_BT709 ? SWS_CS_ITU709 : SWS_CS_ITU601), full || rgb, sws_getCoefficients(SWS_CS_ITU601), 1, 0, 1 << 16, 1 << 16);
      uint8_t *to[4] = {flat}; int line[4] = {sw * 4};
      sws_scale(s, (const uint8_t *const *)o->data, o->linesize, 0, o->height, to, line);
      x = calloc(1, sizeof *x);
      x->w = side ? sh : sw; x->h = side ? sw : sh;
      if (!turn && !flip) { x->px = flat; flat = NULL; }
      else {
        const uint32_t *in = (const uint32_t *)flat; uint32_t *u = malloc((size_t)sw * sh * 4);
        for (int j = 0; j < sh; j++) for (int i = 0; i < sw; i++) {
          int q = flip ? sw - 1 - i : i;
          int a = turn == 0 ? q : turn == 1 ? sh - 1 - j : turn == 2 ? sw - 1 - q : j, b = turn == 0 ? j : turn == 1 ? q : turn == 2 ? sh - 1 - j : sw - 1 - q;
          u[(size_t)b * x->w + a] = in[(size_t)j * sw + i];
        }
        x->px = (uint8_t *)u;
      }
      size[0] = x->w; size[1] = x->h; size[2] = side ? o->height : o->width; size[3] = side ? o->width : o->height;
    }
    sws_freeContext(s); free(flat);
  }
  if (!x) snprintf(why, sizeof why, "%s", e < 0 ? av_err2str(e) : "it can't be converted");
  av_frame_free(&o); av_packet_free(&k); avcodec_free_context(&c); avformat_close_input(&f);
  return x ? (int64_t)(intptr_t)x : -1;
}
void edit_photo_take(int64_t h, uint8_t *out, size_t n) { Photo *x = (Photo *)(intptr_t)h; size_t k = (size_t)x->w * x->h * 4; memcpy(out, x->px, n < k ? n : k); free(x->px); free(x); }

// ---------------------------------------------------------------- files that mustn't be lost

// Whether two names lead to one file, through links of either kind too.
int32_t edit_same(const uint8_t *a, size_t an, const uint8_t *b, size_t bn) {
  char *p = text_of(a, an), *q = text_of(b, bn);
  struct stat x, y;
  int same = !stat(p, &x) && !stat(q, &y) && x.st_dev == y.st_dev && x.st_ino == y.st_ino;
  free(p); free(q);
  return same;
}
// Whether something stands there that isn't a plain file, such as /dev/null, and so has to be written to as it is.
int32_t edit_odd(const uint8_t *path, size_t n) { char *p = text_of(path, n); struct stat x; int odd = !stat(p, &x) && !S_ISREG(x.st_mode); free(p); return odd; }
// Whether a result may go there: 0, or -1 with the reason. A file that's write-protected stays as it is, even for somebody who could replace it.
int32_t edit_target(const uint8_t *path, size_t n) {
  char *p = text_of(path, n);
  struct stat x;
  int e = 0;
  if (!n || p[n - 1] == '/') { snprintf(why, sizeof why, "it's the name of a folder"); e = -1; }
  else if (!stat(p, &x)) {
    if (S_ISDIR(x.st_mode)) { snprintf(why, sizeof why, "it's a folder"); e = -1; }
    else if (!(x.st_mode & 0222) || faccessat(AT_FDCWD, p, W_OK, AT_EACCESS)) { snprintf(why, sizeof why, "it's there already and write-protected"); e = -1; }
  }
  if (!e && (stat(p, &x) || S_ISREG(x.st_mode))) {
    // Both a new file and a replaced one need a folder that takes files.
    char *s = strrchr(p, '/');
    const char *at = !s ? "." : s == p ? "/" : (*s = 0, p);
    if (faccessat(AT_FDCWD, at, W_OK | X_OK, AT_EACCESS)) { snprintf(why, sizeof why, "the folder %.300s: %s", at, strerror(errno)); e = -1; }
  }
  free(p);
  return e;
}
// Puts a finished file in another's place in one step. It gets the permissions and the group of the one it replaces.
int32_t edit_replace(const uint8_t *from, size_t fn, const uint8_t *to, size_t tn) {
  char *p = text_of(from, fn), *q = text_of(to, tn);
  struct stat x;
  // It may have been protected since the work began.
  if (edit_target(to, tn)) { free(p); free(q); return -1; }
  // The group first, because changing it can take permissions away.
  if (!stat(q, &x)) { if (chown(p, -1, x.st_gid)) { /* not a member of it */ } if (chmod(p, x.st_mode & 07777)) { /* a file system without permissions */ } }
  int e = rename(p, q);
  if (e) snprintf(why, sizeof why, "%s", strerror(errno));
  free(p); free(q);
  return e;
}
// Waits until nobody else changes timelines in this folder, and keeps others waiting until `edit_let_go`, or until this program ends. The folder itself is locked, so
// there's no lock file to leave behind.
static int held = -1;
void edit_let_go(void) { if (held >= 0) { flock(held, LOCK_UN); close(held); held = -1; } }
int32_t edit_hold(const uint8_t *folder, size_t n) {
  char *p = text_of(folder, n);
  int f = open(*p ? p : ".", O_RDONLY | O_DIRECTORY | O_CLOEXEC), e = f < 0;
  free(p);
  while (!e && flock(f, LOCK_EX)) if (errno != EINTR) e = 1;
  if (e) { snprintf(why, sizeof why, "%s", strerror(errno)); if (f >= 0) close(f); return -1; }
  held = f;
  return 0;
}

// ---------------------------------------------------------------- what was heard before

int64_t edit_heard(const uint8_t *dir, size_t dn, const uint8_t *path, size_t pn, double from, double seconds, double *out, size_t n) {
  char *d = text_of(dir, dn), *p = text_of(path, pn);
  int64_t r = d && p ? scar_keep_heard(d, p, from, seconds, out, n) : -1;
  free(d); free(p);
  return r;
}
void edit_hear(const uint8_t *dir, size_t dn, const uint8_t *path, size_t pn, double from, double seconds, const double *all, size_t n) {
  char *d = text_of(dir, dn), *p = text_of(path, pn);
  if (d && p) scar_keep_hear(d, p, from, seconds, all, n);
  free(d); free(p);
}
