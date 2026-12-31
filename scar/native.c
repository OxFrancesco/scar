// The part of Scar that talks to other people's libraries: ffmpeg's for files, and type.c has FreeType and HarfBuzz for type,
// and the kernel for worker processes. Every picture and every decision is made in Blood.
#define _GNU_SOURCE
#include <errno.h>
#include <malloc.h>
#include <math.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#include <libavcodec/avcodec.h>
#include <libavfilter/avfilter.h>
#include <libavfilter/buffersink.h>
#include <libavfilter/buffersrc.h>
#include <libavformat/avformat.h>
#include <libavutil/channel_layout.h>
#include <libavutil/display.h>
#include <libavutil/imgutils.h>
#include <libavutil/mastering_display_metadata.h>
#include <libavutil/opt.h>
#include <libavutil/pixdesc.h>
#include <libswscale/swscale.h>

#include <dlfcn.h>
#include <libswresample/swresample.h>

#include "chip.h"
#include "keep.h"

static _Thread_local char why[512];
#define FAIL(...) do { snprintf(why, sizeof why, __VA_ARGS__); return -1; } while (0)
void scar_say(const char *f, ...) { va_list a; va_start(a, f); vsnprintf(why, sizeof why, f, a); va_end(a); }
#define P(h) ((void *)(intptr_t)(h))
#define H(p) ((int64_t)(intptr_t)(p))

static char *text_of(const uint8_t *s, size_t n) {
  char *t = malloc(n + 1);
  if (t) { memcpy(t, s, n); t[n] = 0; }
  return t;
}

// Asked before a file is opened, when a program sets it: 0 keeps the file shut, and `real` gets the path that was looked at, with no links left
// in it. The React player sets it, because there scripts say what to open.
int (*scar_gate)(const char *path, int font, char *real);
// The path to open for `p`, or null. Whoever opens a file opens what comes from here and never the words it was asked with: those may mean one
// file to the check and another to the library that reads it.
static char *checked(const char *p, int font) {
  char real[PATH_MAX];
  if (!scar_gate) { scar_saw(p, font); return strdup(p); }
  if (scar_gate(p, font, real)) { scar_saw(real, font); return strdup(real); }
  snprintf(why, sizeof why, "the project may not open %.300s", p);
  return NULL;
}
char *scar_checked(const char *p) { return checked(p, 0); }
void scar_look(const char *p) { char was[sizeof why]; memcpy(was, why, sizeof why); free(checked(p, 0)); memcpy(why, was, sizeof why); }
static char *checked_text(const uint8_t *path, size_t n, int font) { char *p = text_of(path, n), *r = checked(p, font); free(p); return r; }
char *scar_checked_font(const uint8_t *path, size_t n) { return checked_text(path, n, 1); }
// The same for Blood: how long the path is, or -1.
int64_t scar_may_open(const uint8_t *path, size_t n, uint8_t *out, size_t room) {
  char *r = checked_text(path, n, 0); if (!r) return -1;
  size_t k = strlen(r); if (k > room) { free(r); FAIL("a path is too long"); }
  memcpy(out, r, k); free(r);
  return k;
}

// ffmpeg opens the one file it was given. Some formats look for others beside it, or take a % in a name for a number.
static int only_this(AVFormatContext *f, AVIOContext **b, const char *url, int flags, AVDictionary **more) {
  if (!f->url || strcmp(url, f->url) || (flags & AVIO_FLAG_WRITE)) return AVERROR(EACCES);
  AVDictionary *o = NULL; av_dict_set(&o, "protocol_whitelist", "file", 0);
  int e = avio_open2(b, url, flags, &f->interrupt_callback, &o);
  av_dict_free(&o);
  return e;
}
// Opens a file with ffmpeg. Formats that are lists of other files or addresses stay out, and so do scripts: a file from somewhere else could
// otherwise name any file here. A web address is ffmpeg's own business, but only in programs that open what they like.
int scar_open_media(AVFormatContext **f, const char *p) {
  static char *ok;
  if (!scar_gate && (!strncasecmp(p, "http://", 7) || !strncasecmp(p, "https://", 8))) return avformat_open_input(f, p, NULL, NULL);
  if (!ok) {
    static const char *const lists[] = {"hls", "dash", "concat", "concatf", "webm_dash_manifest", "imf", "sdp", "rtsp", "rtp", "sap", "avisynth", "vapoursynth", "lavfi", "tty", "bin", "xbin", "mlv", "vobsub", "dvdvideo"};
    char *b = NULL; size_t n = 0; FILE *o = open_memstream(&b, &n); void *at = NULL; const AVInputFormat *d;
    while ((d = av_demuxer_iterate(&at))) {
      int bad = 0;
      for (size_t i = 0; i < sizeof lists / sizeof *lists; i++) { size_t k = strlen(lists[i]); if (!strncmp(d->name, lists[i], k) && (!d->name[k] || d->name[k] == ',')) bad = 1; }
      if (!bad) fprintf(o, "%s,", d->name);
    }
    fclose(o); if (n) b[n - 1] = 0;
    ok = b;
  }
  AVDictionary *o = NULL;
  av_dict_set(&o, "format_whitelist", ok, 0); av_dict_set(&o, "protocol_whitelist", "file", 0);
  if (scar_gate) {
    if (*p != '/' || !(*f = avformat_alloc_context())) { av_dict_free(&o); return AVERROR(EACCES); }
    (*f)->io_open = only_this; av_dict_set(&o, "pattern_type", "none", 0);
  }
  int e = avformat_open_input(f, p, NULL, &o);
  av_dict_free(&o);
  return e;
}

__attribute__((constructor)) static void hush(void) { av_log_set_level(AV_LOG_FATAL); }

// Why the last call failed.
uint64_t scar_why(uint8_t *out, size_t n) {
  size_t k = strlen(why);
  if (k > n) k = n;
  memcpy(out, why, k);
  return k;
}

// ---------------------------------------------------------------- reading video

typedef struct {
  AVFormatContext *f;
  AVCodecContext *c;
  AVPacket *pkt;
  AVFrame *cur, *next;  // `cur` is on screen until `next` is due
  struct SwsContext *sws;
  AVFrame *conv;
  int st, turn, alpha, have_cur, have_next, eof, pic;
  int64_t start;
  double tb;
  // What nobody will see needn't be decoded: `goal` is the moment asked for, `due` the latest picture sent that's on screen by then,
  // `step` how far apart the last moments were, `each` how long a picture lasts and `gone` the ones left out because no step lands on them.
  // `thrifty` is 0 where everything is decoded.
  double goal, due, step, each, gone[64];
  int thrifty, steady, left;
  // After a jump: `landed` is where it came out, `clean` the first keyframe from there, and `jumped` is off when that's the start of the file.
  // `head` is the file's first picture, once seen. Nothing comes before it.
  double clean, head;
  int64_t landed, last;
  int jumped;
  AVFilterGraph *tone;  // HDR footage goes through here
  AVFilterContext *in, *light, *lit, *out;  // light comes out in between and goes back in
  struct Anim *anim;    // an animated WebP, which ffmpeg doesn't read
} Video;

// Animated WebP, through libwebpdemux when the machine has it. Its declarations, so building needs no headers.
typedef struct { const uint8_t *bytes; size_t size; } WebBytes;
typedef struct { int mode, threads; uint32_t pad[7]; } WebOptions;
typedef struct { uint32_t w, h, loops, back, frames, pad[4]; } WebInfo;
typedef struct Anim {
  void *lib, *d;
  uint8_t *file;
  WebInfo info;
  int (*next)(void *, uint8_t **, int *);
  void (*reset)(void *), (*done)(void *);
  int from, to, shown, length;  // milliseconds
} Anim;

static void anim_free(Anim *a) { if (!a) return; if (a->d) a->done(a->d); if (a->lib) dlclose(a->lib); free(a->file); free(a); }

// NULL when the file isn't an animated WebP. `bad` is set when it is and can't be read.
static Anim *anim_open(const char *path, int *bad) {
  uint8_t head[21];
  FILE *f = fopen(path, "rb");
  *bad = 0;
  if (!f) return NULL;
  if (fread(head, 1, 21, f) != 21 || memcmp(head, "RIFF", 4) || memcmp(head + 8, "WEBPVP8X", 8) || !(head[20] & 2)) { fclose(f); return NULL; }
  *bad = 1;
  Anim *a = calloc(1, sizeof *a);
  fseek(f, 0, SEEK_END);
  size_t n = ftell(f);
  rewind(f);
  a->file = malloc(n);
  size_t got = a->file ? fread(a->file, 1, n, f) : 0;
  fclose(f);
  a->lib = dlopen("libwebpdemux.so.2", RTLD_NOW);
  if (!a->lib || got != n) { snprintf(why, sizeof why, a->lib ? "cannot read %.300s" : "animated WebP needs libwebpdemux: %.300s", path); anim_free(a); return NULL; }
  int (*init)(WebOptions *, int) = dlsym(a->lib, "WebPAnimDecoderOptionsInitInternal");
  void *(*make)(const WebBytes *, const WebOptions *, int) = dlsym(a->lib, "WebPAnimDecoderNewInternal");
  int (*info)(void *, WebInfo *) = dlsym(a->lib, "WebPAnimDecoderGetInfo");
  a->next = dlsym(a->lib, "WebPAnimDecoderGetNext"); a->reset = dlsym(a->lib, "WebPAnimDecoderReset"); a->done = dlsym(a->lib, "WebPAnimDecoderDelete");
  WebOptions o;
  WebBytes b = {a->file, n};
  if (!init || !make || !info || !a->next || !a->reset || !a->done || !init(&o, 0x0107)) { snprintf(why, sizeof why, "this libwebpdemux is too old"); a->d = NULL; anim_free(a); return NULL; }
  o.mode = 1; o.threads = 0;
  if (!(a->d = make(&b, &o, 0x0107)) || !info(a->d, &a->info)) { snprintf(why, sizeof why, "cannot read %.300s", path); anim_free(a); return NULL; }
  uint8_t *px; int t = 0;
  while (a->next(a->d, &px, &t)) a->length = t;
  a->reset(a->d);
  a->from = a->to = 0;
  a->shown = -1;
  *bad = 0;
  return a;
}

static void video_free(Video *v) {
  if (!v) return;
  avcodec_free_context(&v->c);
  avformat_close_input(&v->f);
  av_packet_free(&v->pkt);
  av_frame_free(&v->cur);
  av_frame_free(&v->next);
  av_frame_free(&v->conv);
  sws_freeContext(v->sws);
  avfilter_graph_free(&v->tone);
  anim_free(v->anim);
  free(v);
}

static int only_reader(void), lined_up(void);
uint32_t scar_cores(void);
// `threads` is the most it may use, for large footage that one reader decodes for everybody.
int64_t scar_video_open(const uint8_t *path, size_t n, int32_t threads) {
  char *p = checked_text(path, n, 0); if (!p) return -1;
  // A reader opens and closes one clip after the other. Decoded pictures that the system hands out one by one go back to it when their clip closes.
  // Otherwise they stay behind in pieces that fit nothing else.
  if (lined_up()) mallopt(M_MMAP_THRESHOLD, 256 << 10);
  Video *v = calloc(1, sizeof *v);
  const AVCodec *dec = NULL;
  int e, bad;
  if ((v->anim = anim_open(p, &bad)) || bad) {
    free(p);
    if (bad) { video_free(v); return -1; }
    v->alpha = 1; v->conv = av_frame_alloc();
    return H(v);
  }
  if ((e = scar_open_media(&v->f, p)) < 0 || (e = avformat_find_stream_info(v->f, NULL)) < 0 ||
      (e = av_find_best_stream(v->f, AVMEDIA_TYPE_VIDEO, -1, -1, &dec, 0)) < 0) {
    snprintf(why, sizeof why, "cannot open video %.300s: %s", p, av_err2str(e));
    free(p); video_free(v);
    return -1;
  }
  v->st = e;
  AVStream *s = v->f->streams[v->st];
  // VP8 and VP9 carry transparency in a side stream that only libvpx reads.
  AVDictionaryEntry *a = av_dict_get(s->metadata, "alpha_mode", NULL, 0);
  if (a && a->value[0] == '1') {
    const AVCodec *x = avcodec_find_decoder_by_name(s->codecpar->codec_id == AV_CODEC_ID_VP8 ? "libvpx" : "libvpx-vp9");
    if (x) dec = x;
  }
  for (unsigned i = 0; i < v->f->nb_streams; i++) if ((int)i != v->st) v->f->streams[i]->discard = AVDISCARD_ALL;
  v->c = avcodec_alloc_context3(dec);
  avcodec_parameters_to_context(v->c, s->codecpar);
  // Each thread costs about three pictures of memory. Up to Full HD two keep up with the encoders.
  if (threads > 2 && (!only_reader() || (int64_t)s->codecpar->width * s->codecpar->height <= 1920 * 1088)) threads = 2;
  // Only H.265 takes so long that the encoder waits for it.
  int fewer = (int)scar_cores() * 3 / 8 > 2 ? (int)scar_cores() * 3 / 8 : 2;
  if (threads > fewer && s->codecpar->codec_id != AV_CODEC_ID_HEVC) threads = fewer;
  v->c->thread_count = threads > 0 ? threads : 1;
  v->c->pkt_timebase = s->time_base;
  if ((e = avcodec_open2(v->c, dec, NULL)) < 0) {
    snprintf(why, sizeof why, "cannot decode %.300s: %s", p, av_err2str(e));
    free(p); video_free(v);
    return -1;
  }
  free(p);
  const AVPacketSideData *m = av_packet_side_data_get(s->codecpar->coded_side_data, s->codecpar->nb_coded_side_data, AV_PKT_DATA_DISPLAYMATRIX);
  if (m) v->turn = ((int)lround(-av_display_rotation_get((const int32_t *)m->data) / 90.0) % 4 + 4) % 4;
  v->tb = av_q2d(s->time_base);
  v->start = s->start_time == AV_NOPTS_VALUE ? 0 : s->start_time;
  enum AVPixelFormat pf = (enum AVPixelFormat)s->codecpar->format;
  const AVPixFmtDescriptor *d = av_pix_fmt_desc_get(a && a->value[0] == '1' ? AV_PIX_FMT_YUVA420P : pf);
  v->alpha = d && (d->flags & AV_PIX_FMT_FLAG_ALPHA) != 0;
  AVRational every = av_guess_frame_rate(v->f, s, NULL);
  v->each = every.num > 0 && every.den > 0 ? av_q2d(av_inv_q(every)) : 0;
  // 2 also leaves out what the pace of the moments says nobody will ask for. If that turns out wrong it has to go back. MP4 and MOV files say
  // where their keyframes are, so that takes one or two jumps. Others may have to look for them.
  int mov = !strncmp(v->f->iformat->name, "mov,", 4), mkv = !strncmp(v->f->iformat->name, "matroska,", 9);
  if ((s->codecpar->codec_id == AV_CODEC_ID_H264 || s->codecpar->codec_id == AV_CODEC_ID_HEVC) && (s->codecpar->field_order == AV_FIELD_UNKNOWN || s->codecpar->field_order == AV_FIELD_PROGRESSIVE)) v->thrifty = mov ? 2 : mkv;
  v->goal = v->due = v->head = -INFINITY; v->landed = v->last = AV_NOPTS_VALUE;
  v->pkt = av_packet_alloc(); v->cur = av_frame_alloc(); v->next = av_frame_alloc(); v->conv = av_frame_alloc();
  return H(v);
}

// Width, height, has transparency, has sound, duration in microseconds, frames per second times 1000.
int32_t scar_video_info(int64_t h, int64_t *out, size_t n) {
  Video *v = P(h);
  if (n < 6) return -1;
  if (v->anim) { out[0] = v->anim->info.w & ~1; out[1] = v->anim->info.h & ~1; out[2] = 1; out[3] = 0; out[4] = v->anim->length * 1000LL; out[5] = v->anim->length ? v->anim->info.frames * 1000000LL / v->anim->length : 0; return 0; }
  AVStream *s = v->f->streams[v->st];
  int w = s->codecpar->width & ~1, g = s->codecpar->height & ~1;
  out[0] = v->turn & 1 ? g : w;
  out[1] = v->turn & 1 ? w : g;
  out[2] = v->alpha;
  out[3] = av_find_best_stream(v->f, AVMEDIA_TYPE_AUDIO, -1, -1, NULL, 0) >= 0;
  out[4] = s->duration != AV_NOPTS_VALUE ? (int64_t)(s->duration * v->tb * 1e6) : v->f->duration == AV_NOPTS_VALUE ? 0 : v->f->duration;
  AVRational r = av_guess_frame_rate(v->f, s, NULL);
  out[5] = r.den ? (int64_t)(av_q2d(r) * 1000 + .5) : 0;
  return 0;
}

static double when(Video *v, AVFrame *f) {
  int64_t t = f->best_effort_timestamp == AV_NOPTS_VALUE ? f->pts : f->best_effort_timestamp;
  return (t - v->start) * v->tb;
}

// Whether the packet about to be decoded can be left out if no other picture needs it.
static enum AVDiscard unseen(Video *v) {
  const AVPacket *p = v->pkt;
  if (p->pts == AV_NOPTS_VALUE) v->thrifty = 0;
  if (!v->thrifty || (p->flags & AV_PKT_FLAG_DISCARD)) return AVDISCARD_DEFAULT;
  double at = (p->pts - v->start) * v->tb;
  int late = at < v->due;
  if (at <= v->goal && !late) v->due = at;
  // After a jump a decoder may need any picture until it gives its first one.
  if (!v->have_cur) return AVDISCARD_DEFAULT;
  if (late) return AVDISCARD_NONREF;  // a later one is on screen by then
  if (at <= v->goal) return AVDISCARD_DEFAULT;
  // Decoders work ahead. When moments come at an even pace, the next ones are known: 60 pictures a second in a video of 30 show every other one.
  if (v->thrifty < 2 || v->steady < 3 || v->each <= 0 || v->step <= v->each || v->left >= 64) return AVDISCARD_DEFAULT;
  if (v->goal + ceil((at - v->goal) / v->step) * v->step < at + v->each) return AVDISCARD_DEFAULT;
  v->gone[v->left++] = at;
  return AVDISCARD_NONREF;
}

// Whether a packet that follows a jump is of use. Without a keyframe before it a decoder has nothing to build on. -1 when the first keyframe
// is already past the moment asked for: pictures shown before it may need others from before the jump.
static int of_use(Video *v) {
  const AVPacket *p = v->pkt;
  if (v->landed == AV_NOPTS_VALUE) v->landed = p->dts != AV_NOPTS_VALUE ? p->dts : p->pts;
  if (!v->jumped || v->clean < INFINITY) return 1;
  double at = p->pts == AV_NOPTS_VALUE ? -INFINITY : (p->pts - v->start) * v->tb;
  if (p->flags & AV_PKT_FLAG_KEY) v->clean = at;
  return at > v->goal ? -1 : v->clean < INFINITY;
}

// The next picture out of the decoder, in the order they're shown.
static int pull(Video *v, AVFrame *f) {
  for (;;) {
    int e = avcodec_receive_frame(v->c, f);
    if (e == 0) {
      // Old AVI files don't give every picture a time. It comes one step after the last.
      if (f->best_effort_timestamp == AV_NOPTS_VALUE) f->best_effort_timestamp = f->pts != AV_NOPTS_VALUE ? f->pts : v->last == AV_NOPTS_VALUE ? v->start : v->last + (int64_t)(v->each / v->tb + .5);
      v->last = f->best_effort_timestamp;
      return 1;
    }
    if (e != AVERROR(EAGAIN)) return 0;
    for (;;) {
      e = av_read_frame(v->f, v->pkt);
      if (e < 0) { avcodec_send_packet(v->c, NULL); break; }
      int use = v->pkt->stream_index == v->st ? of_use(v) : 0;
      if (use < 0) { av_packet_unref(v->pkt); return 0; }
      if (use) { v->c->skip_frame = unseen(v); avcodec_send_packet(v->c, v->pkt); av_packet_unref(v->pkt); break; }
      av_packet_unref(v->pkt);
    }
  }
}

// Seconds of the last keyframe at or before `t`, from the file's index. Below zero when the file has none.
double scar_video_key(int64_t h, double t) {
  Video *v = P(h);
  if (v->anim) return -1;
  AVStream *s = v->f->streams[v->st];
  int i = av_index_search_timestamp(s, (int64_t)(t / v->tb) + v->start, AVSEEK_FLAG_BACKWARD);
  if (i < 0) return -1;
  const AVIndexEntry *x = avformat_index_get_entry(s, i);
  return x ? (x->timestamp - v->start) * v->tb : -1;
}

// Sixteen rows of sixteen become sixteen columns.
typedef uint8_t Sixteen __attribute__((vector_size(16)));
static inline void turn_square(uint8_t *d, ptrdiff_t out, const uint8_t *s, ptrdiff_t stride) {
  Sixteen a[16], b[16];
  for (int i = 0; i < 16; i++) memcpy(&a[i], s + i * stride, 16);
  for (int round = 0; round < 4; round++) {
    for (int i = 0; i < 8; i++) {
      b[i * 2] = __builtin_shufflevector(a[i], a[i + 8], 0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23);
      b[i * 2 + 1] = __builtin_shufflevector(a[i], a[i + 8], 8, 24, 9, 25, 10, 26, 11, 27, 12, 28, 13, 29, 14, 30, 15, 31);
    }
    memcpy(a, b, sizeof a);
  }
  for (int i = 0; i < 16; i++) memcpy(d + i * out, &a[i], 16);
}

// Puts the rows `first` to `last` of a plane in their place, turned. `s` is where row `first` starts.
static void turn_rows(uint8_t *d, const uint8_t *s, int stride, int w, int h, int turn, int first, int last) {
  if (turn == 0) { for (int y = first; y < last; y++) memcpy(d + (size_t)y * w, s + (ptrdiff_t)(y - first) * stride, w); return; }
  if (turn == 2) { for (int y = first; y < last; y++) for (int x = 0; x < w; x++) d[(size_t)(h - 1 - y) * w + w - 1 - x] = s[(ptrdiff_t)(y - first) * stride + x]; return; }
  // Turned pictures are h wide. In small squares, so that few rows of either side are in use at once.
  for (int top = first; top < last; top += 16) for (int left = 0; left < w; left += 16) {
    int end = top + 16 < last ? top + 16 : last, side = left + 16 < w ? left + 16 : w;
    if (end - top == 16 && side - left == 16) {
      const uint8_t *at = s + (ptrdiff_t)(top - first) * stride + left;
      if (turn == 1) turn_square(d + (size_t)left * h + (h - 16 - top), h, at + (ptrdiff_t)15 * stride, -(ptrdiff_t)stride);
      else turn_square(d + (size_t)(w - 1 - left) * h + top, -(ptrdiff_t)h, at, stride);
      continue;
    }
    for (int x = left; x < side; x++) {
      const uint8_t *from = s + (ptrdiff_t)(top - first) * stride + x;
      if (turn == 1) { uint8_t *to = d + (size_t)x * h + (h - 1 - top); for (int y = top; y < end; y++, from += stride) *to-- = *from; }
      else { uint8_t *to = d + (size_t)(w - 1 - x) * h + top; for (int y = top; y < end; y++, from += stride) *to++ = *from; }
    }
  }
}

static void turn_plane(uint8_t *d, const uint8_t *s, int stride, int w, int h, int turn) { turn_rows(d, s, stride, w, h, turn, 0, h); }

// The brightest light in a picture, in hundreds of candelas, as the file says it.
static float brightest(const AVFrame *f) {
  float most = 0;
  const AVFrameSideData *s = av_frame_get_side_data(f, AV_FRAME_DATA_CONTENT_LIGHT_LEVEL);
  if (s) most = ((const AVContentLightMetadata *)s->data)->MaxCLL / 100.0f;
  if (!most && (s = av_frame_get_side_data(f, AV_FRAME_DATA_MASTERING_DISPLAY_METADATA)) && ((const AVMasteringDisplayMetadata *)s->data)->has_luminance) most = av_q2d(((const AVMasteringDisplayMetadata *)s->data)->max_luminance) / 100.0f;
  return most ? most : 10;
}
// Hable's curve over the brightest of red, green and blue: ffmpeg's `tonemap=hable:desat=0`, which takes one pixel at a time, on many at once.
// A multiplication and an addition in one step round differently, so they stay apart.
static inline float hable(float x) {
#pragma STDC FP_CONTRACT OFF
  return (x * (x * 0.15f + 0.50f * 0.10f) + 0.20f * 0.02f) / (x * (x * 0.15f + 0.50f) + 0.20f * 0.30f) - 0.02f / 0.30f;
}
#ifdef __x86_64__
__attribute__((target("avx2")))
#endif
static void squeeze(float *restrict r, float *restrict g, float *restrict b, int n, float most) {
  float top = hable(most);
  for (int i = 0; i < n; i++) {
    float x = r[i] > g[i] ? r[i] : g[i];
    x = x > b[i] ? x : b[i]; x = x > 1e-6f ? x : 1e-6f;
    float k = hable(x) / top / x;
    r[i] *= k; g[i] *= k; b[i] *= k;
  }
}

// HDR colours squeezed into what BT.709 can show, written to `px`. The steps on the way hold floats, 300 MB of them for a whole picture in 4K, so
// it's done in strips. Colours are spread over neighbouring rows, so each strip is worked out with a few more on both sides. 1 when it worked.
enum { STRIP = 144, BESIDE = 8 };
static int tone_map(Video *v, AVFrame *f, int w, int g, uint8_t *px) {
  int rows = STRIP + 2 * BESIDE + (f->height & 1);
  if (rows > f->height) rows = f->height;
  if (!v->tone) {
    char a[1200];
    snprintf(a, sizeof a, "buffer@in=video_size=%dx%d:pix_fmt=%d:time_base=1/1000:pixel_aspect=1/1:colorspace=%d:range=%d,zscale=t=linear:npl=100:p=bt709,format=gbrpf32le,buffersink@light;"
             "buffer@lit=video_size=%dx%d:pix_fmt=gbrpf32le:time_base=1/1000:pixel_aspect=1/1:colorspace=%d:range=%d,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,buffersink@out",
             f->width, rows, f->format, f->colorspace, f->color_range, f->width, rows, AVCOL_SPC_RGB, AVCOL_RANGE_JPEG);
    v->tone = avfilter_graph_alloc();
    v->tone->nb_threads = 1;  // with more, the filters cut each strip up again and their seams show, by a shade or two
    if (avfilter_graph_parse_ptr(v->tone, a, NULL, NULL, NULL) < 0 || avfilter_graph_config(v->tone, NULL) < 0 || !(v->in = avfilter_graph_get_filter(v->tone, "buffer@in")) || !(v->light = avfilter_graph_get_filter(v->tone, "buffersink@light")) ||
        !(v->lit = avfilter_graph_get_filter(v->tone, "buffer@lit")) || !(v->out = avfilter_graph_get_filter(v->tone, "buffersink@out"))) {
      avfilter_graph_free(&v->tone);
      return 0;
    }
  }
  float most = brightest(f);
  int down = av_pix_fmt_desc_get(f->format)->log2_chroma_h, ok = 1;
  size_t a = (size_t)w * g;
  AVFrame *o = av_frame_alloc();
  for (int from = 0; ok && from < g; from += STRIP) {
    int to = from + STRIP < g ? from + STRIP : g, top = from > BESIDE ? from - BESIDE : 0;
    if (top > f->height - rows) top = f->height - rows;
    AVFrame *s = av_frame_clone(f);
    if (!s) { ok = 0; break; }
    s->height = rows;
    for (int i = 0; i < 4 && s->data[i]; i++) s->data[i] += (ptrdiff_t)(i == 1 || i == 2 ? top >> down : top) * s->linesize[i];
    ok = av_buffersrc_add_frame_flags(v->in, s, 0) >= 0 && av_buffersink_get_frame(v->light, s) >= 0 && av_frame_make_writable(s) >= 0;
    for (int y = 0; ok && y < rows; y++) squeeze((float *)(s->data[2] + (ptrdiff_t)y * s->linesize[2]), (float *)(s->data[0] + (ptrdiff_t)y * s->linesize[0]), (float *)(s->data[1] + (ptrdiff_t)y * s->linesize[1]), f->width, most);
    ok = ok && av_buffersrc_add_frame_flags(v->lit, s, 0) >= 0 && av_buffersink_get_frame(v->out, o) >= 0;
    av_frame_free(&s);
    if (!ok) break;
    int skip = from - top;
    turn_rows(px, o->data[0] + (ptrdiff_t)skip * o->linesize[0], o->linesize[0], w, g, v->turn, from, to);
    for (int i = 1; i < 3; i++) turn_rows(px + a + (i - 1) * (a / 4), o->data[i] + (ptrdiff_t)(skip / 2) * o->linesize[i], o->linesize[i], w / 2, g / 2, v->turn, from / 2, to / 2);
    av_frame_unref(o);
  }
  av_frame_free(&o);
  return ok;
}

static int32_t anim_frame(Video *v, double t, uint8_t *px, size_t n, uint8_t *al, size_t an) {
  Anim *a = v->anim;
  int ms = (int)(t * 1000 + .5), w = a->info.w & ~1, g = a->info.h & ~1;
  size_t k = (size_t)w * g;
  if (n < k * 3 / 2) FAIL("no room for the picture");
  if (ms >= a->length) ms = a->length - 1;
  if (a->shown >= 0 && ms >= a->from && ms < a->to) return 0;
  if (a->shown < 0 || ms < a->from) { a->reset(a->d); a->to = 0; }
  uint8_t *p = NULL;
  do { a->from = a->to; if (!a->next(a->d, &p, &a->to)) FAIL("this WebP is damaged"); } while (ms >= a->to);
  a->shown = 1;
  if (!v->sws) {
    v->sws = sws_getContext(w, g, AV_PIX_FMT_RGBA, w, g, AV_PIX_FMT_YUVA420P, SWS_BICUBIC | SWS_ACCURATE_RND | SWS_FULL_CHR_H_INP, NULL, NULL, NULL);
    sws_setColorspaceDetails(v->sws, sws_getCoefficients(SWS_CS_ITU709), 1, sws_getCoefficients(SWS_CS_ITU709), 0, 0, 1 << 16, 1 << 16);
    v->conv->format = AV_PIX_FMT_YUVA420P; v->conv->width = w; v->conv->height = g;
    av_frame_get_buffer(v->conv, 0);
  }
  const uint8_t *s[4] = {p};
  int ls[4] = {(int)a->info.w * 4};
  sws_scale(v->sws, s, ls, 0, g, v->conv->data, v->conv->linesize);
  AVFrame *f = v->conv;
  turn_plane(px, f->data[0], f->linesize[0], w, g, 0);
  turn_plane(px + k, f->data[1], f->linesize[1], w / 2, g / 2, 0);
  turn_plane(px + k + k / 4, f->data[2], f->linesize[2], w / 2, g / 2, 0);
  if (an >= k) turn_plane(al, f->data[3], f->linesize[3], w, g, 0);
  return 1;
}

// Starts to decode at the last keyframe before `to`, or at the start of the file. 1 with a picture in `cur` that can be trusted.
static int video_land(Video *v, int64_t to, int start) {
  if (!start && av_seek_frame(v->f, v->st, to, AVSEEK_FLAG_BACKWARD) < 0) start = 1;
  // Decoding times can lie before the first picture. Some files don't take a time from before they start, and a few only take a place in bytes.
  if (start && av_seek_frame(v->f, v->st, v->start - (int64_t)(10 / v->tb), AVSEEK_FLAG_BACKWARD) < 0 && av_seek_frame(v->f, v->st, v->start, AVSEEK_FLAG_BACKWARD) < 0) av_seek_frame(v->f, -1, 0, AVSEEK_FLAG_BYTE);
  avcodec_flush_buffers(v->c);
  v->eof = 0; v->due = -INFINITY; v->left = 0; v->landed = v->last = AV_NOPTS_VALUE; v->clean = INFINITY; v->jumped = !start;
  do if (!pull(v, v->cur)) return 0; while (v->jumped && when(v, v->cur) < v->clean);
  if (start) v->head = when(v, v->cur);
  return 1;
}

// Moves the decoder until `cur` is the picture on screen at `t` seconds. 1 when that's another one than before.
static int video_reach(Video *v, double t) {
  const double slack = 1e-4;
  int fresh = 0, jump = 0;
  double step = t + slack - v->goal;
  if (step != 0) { v->steady = fabs(step - v->step) < 1e-6 ? v->steady + 1 : 0; v->step = step; v->goal = t + slack; }
  if (v->have_cur && v->goal < when(v, v->cur)) jump = when(v, v->cur) > v->head;
  else if (v->have_next && t > when(v, v->next) + 1.0) jump = scar_video_key(H(v), t) > when(v, v->next);
  else if (!v->have_cur) jump = t > 0.5;
again:
  if (jump) {
    // Files are searched by when pictures are decoded, or only roughly, so the keyframe found can be shown after `t`. Then an earlier one
    // is needed: from before the last place, and further back each time, because not every file says where its keyframes are.
    v->have_cur = v->have_next = 0; v->landed = AV_NOPTS_VALUE;
    for (double back = 0;; back = back ? back * 2 : 0.25) {
      int64_t to = (int64_t)((t - back) / v->tb) + v->start;
      if (v->landed != AV_NOPTS_VALUE && v->landed <= to) to = v->landed - 1;
      if (video_land(v, to, to <= v->start || v->goal <= v->head) && (!v->jumped || when(v, v->cur) <= v->goal)) break;
      av_frame_unref(v->cur);
      if (!v->jumped) FAIL("no picture at %.3f s", t);
    }
    v->have_cur = 1; fresh = 1;
  } else if (!v->have_cur) {
    if (!pull(v, v->cur)) FAIL("no picture at %.3f s", t);
    v->have_cur = 1; fresh = 1; v->eof = 0; v->head = when(v, v->cur);
  }
  while (!v->eof) {
    if (!v->have_next) { if (!pull(v, v->next)) { v->eof = 1; break; } v->have_next = 1; }
    if (when(v, v->next) > t + slack) break;
    AVFrame *x = v->cur; v->cur = v->next; v->next = x;
    av_frame_unref(v->next); v->have_next = 0; fresh = 1;
  }
  // The pace changed and this moment shows a picture that was left out: back to where it can be decoded, and no more guessing.
  double now = when(v, v->cur);
  int kept = 0;
  for (int i = 0; i < v->left; i++) {
    if (v->gone[i] > now && v->gone[i] <= v->goal) { v->have_cur = v->have_next = 0; v->thrifty = 1; jump = 1; goto again; }
    if (v->gone[i] > now) v->gone[kept++] = v->gone[i];
  }
  v->left = kept;
  return fresh != 0;
}

// Whether a picture is what the video needs but for its extra bits, as most footage in ten bits is.
static int only_deeper(int format, int range, int matrix, int curve, int h) {
  return (format == AV_PIX_FMT_YUV420P10LE || format == AV_PIX_FMT_YUV420P12LE) && range != AVCOL_RANGE_JPEG && curve != AVCOL_TRC_SMPTE2084 && curve != AVCOL_TRC_ARIB_STD_B67 &&
         matrix != AVCOL_SPC_BT470BG && matrix != AVCOL_SPC_SMPTE170M && (matrix != AVCOL_SPC_UNSPECIFIED || h >= 720);
}

// Takes the extra bits off a plane, `w` by `h`, with the pattern ffmpeg spreads the rounding by. The same numbers as its converter gives, three times as fast.
static void fewer_bits(uint8_t *d, int out, const uint8_t *s, int stride, int w, int h, int bits) {
  static const uint8_t two[2][4] = {{1, 2, 1, 2}, {3, 0, 3, 0}}, four[4][4] = {{4, 8, 7, 11}, {12, 0, 15, 3}, {6, 10, 5, 9}, {14, 2, 13, 1}};
  for (int y = 0; y < h; y++) {
    const uint16_t *restrict from = (const uint16_t *)(s + (ptrdiff_t)y * stride); uint8_t *restrict to = d + (ptrdiff_t)y * out;
    const uint8_t *q = bits == 2 ? two[y & 1] : four[y & 3];
    uint16_t add[16]; for (int i = 0; i < 16; i++) add[i] = q[i & 3];
    int x = 0;
    for (; x + 16 <= w; x += 16) for (int i = 0; i < 16; i++) { uint16_t v = (uint16_t)(from[x + i] + add[i]) >> bits; to[x + i] = v - (v >> 8); }
    for (; x < w; x++) { uint16_t v = (uint16_t)(from[x] + add[x & 15]) >> bits; to[x] = v - (v >> 8); }
  }
}
static void fewer_bits_all(uint8_t *const d[], const int out[], const AVFrame *f, int w, int h) {
  int bits = f->format == AV_PIX_FMT_YUV420P10LE ? 2 : 4;
  for (int i = 0; i < 3; i++) fewer_bits(d[i], out[i], f->data[i], f->linesize[i], i ? w / 2 : w, i ? h / 2 : h, bits);
}

// A decoded picture as planar 4:2:0, BT.709, limited range, plus its transparency when there's room for it.
// `v` only needs its size, turn, transparency and converters here, not a decoder.
static int32_t video_pixels(Video *v, AVFrame *f, int w, int g, uint8_t *px, size_t n, uint8_t *al, size_t an) {
  w &= ~1; g &= ~1;
  if (n < (size_t)w * g * 3 / 2) FAIL("no room for the picture");
  int full = f->color_range == AVCOL_RANGE_JPEG || f->format == AV_PIX_FMT_YUVJ420P;
  int rgb = (av_pix_fmt_desc_get(f->format)->flags & AV_PIX_FMT_FLAG_RGB) != 0;
  int old = f->colorspace == AVCOL_SPC_BT470BG || f->colorspace == AVCOL_SPC_SMPTE170M || (f->colorspace == AVCOL_SPC_UNSPECIFIED && g < 720 && !rgb);
  // Footage can change its size on the way, and the last pictures of the old one come out after the decoder has the new one. Such a picture
  // isn't as large as what's asked for, so it gets a converter of its own.
  int odd = (f->width & ~1) != w || (f->height & ~1) != g;
  if (v->sws && (odd || v->conv->width != w || v->conv->height != g)) { sws_freeContext(v->sws); v->sws = NULL; }
  if (!odd && (f->color_trc == AVCOL_TRC_SMPTE2084 || f->color_trc == AVCOL_TRC_ARIB_STD_B67) && !v->alpha && tone_map(v, f, w, g, px)) return 1;
  if (!odd && !v->turn && !v->alpha && !(f->width & 1) && !(f->height & 1) && only_deeper(f->format, f->color_range, f->colorspace, f->color_trc, g)) {
    size_t a = (size_t)w * g;
    fewer_bits_all((uint8_t *const[]){px, px + a, px + a + a / 4}, (const int[]){w, w / 2, w / 2}, f, w, g);
    return 1;
  }
  if ((f->format != AV_PIX_FMT_YUV420P && f->format != AV_PIX_FMT_YUVA420P) || full || old || odd) {
    enum AVPixelFormat to = v->alpha ? AV_PIX_FMT_YUVA420P : AV_PIX_FMT_YUV420P;
    if (!v->sws) {
      v->sws = sws_getContext(f->width, f->height, f->format, w, g, to, SWS_BICUBIC | SWS_ACCURATE_RND | SWS_FULL_CHR_H_INP, NULL, NULL, NULL);
      if (!v->sws) FAIL("cannot convert this pixel format");
      sws_setColorspaceDetails(v->sws, sws_getCoefficients(old ? SWS_CS_ITU601 : SWS_CS_ITU709), full || rgb, sws_getCoefficients(SWS_CS_ITU709), 0, 0, 1 << 16, 1 << 16);
      av_frame_unref(v->conv);
      v->conv->format = to; v->conv->width = w; v->conv->height = g;
      if (av_frame_get_buffer(v->conv, 0) < 0) FAIL("out of memory");
    }
    sws_scale(v->sws, (const uint8_t *const *)f->data, f->linesize, 0, f->height, v->conv->data, v->conv->linesize);
    f = v->conv;
    if (odd) { sws_freeContext(v->sws); v->sws = NULL; }
  }
  size_t a = (size_t)w * g;
  turn_plane(px, f->data[0], f->linesize[0], w, g, v->turn);
  turn_plane(px + a, f->data[1], f->linesize[1], w / 2, g / 2, v->turn);
  turn_plane(px + a + a / 4, f->data[2], f->linesize[2], w / 2, g / 2, v->turn);
  if (v->alpha && an >= a) { if (f->data[3]) turn_plane(al, f->data[3], f->linesize[3], w, g, v->turn); else memset(al, 255, a); }
  return 1;
}

// Copies the picture on screen at `t` seconds. Returns 1 for a new picture, 0 when it's the same one as last time and nothing was copied.
int32_t scar_video_frame(int64_t h, double t, uint8_t *px, size_t n, uint8_t *al, size_t an) {
  Video *v = P(h);
  if (v->anim) return anim_frame(v, t, px, n, al, an);
  int r = video_reach(v, t);
  return r <= 0 ? r : video_pixels(v, v->cur, v->c->width, v->c->height, px, n, al, an);
}

// The picture on screen at `t` seconds as it was decoded, for other parts written in C. It stays the decoder's. NULL when there's none.
AVFrame *scar_video_at(int64_t h, double t) { Video *v = P(h); return !v->anim && video_reach(v, t > 0 ? t : 0) >= 0 ? v->cur : NULL; }

void scar_video_close(int64_t h) { video_free(P(h)); }

// ---------------------------------------------------------------- writing video

// What the file says about its colours: 0 for BT.709, 1 for BT.601, 2 for BT.2020. Only the numbers change, not the colours seen.
static int space;
int32_t scar_space(int32_t k) { space = k; return 0; }
static enum AVColorSpace space_tag(int rgb) { return rgb ? AVCOL_SPC_RGB : space == 1 ? AVCOL_SPC_SMPTE170M : space == 2 ? AVCOL_SPC_BT2020_NCL : AVCOL_SPC_BT709; }

// Whether an encoder is there and starts, for hardware ones that need the right card.
int32_t scar_enc_works(const uint8_t *name, size_t n, const uint8_t *pix, size_t pn, int32_t w, int32_t h) {
  char *t = text_of(name, n), *pf = text_of(pix, pn);
  if (strstr(t, "_chip")) { int ok = !strcmp(pf, "yuv420p") && chip_free(*t != 'h' || t[1] != '2', w, h); free(t); free(pf); return ok; }
  enum AVPixelFormat fm = av_get_pix_fmt(pf);
  free(pf);
  const AVCodec *k = avcodec_find_encoder_by_name(t);
  free(t);
  if (!k) return 0;
  AVCodecContext *c = avcodec_alloc_context3(k);
  c->width = w; c->height = h; c->time_base = (AVRational){1, 30}; c->pix_fmt = fm;
  int e = avcodec_open2(c, k, NULL);
  avcodec_free_context(&c);
  return e >= 0;
}

typedef struct { AVCodecContext *c; AVFrame *f; AVPacket *p; struct SwsContext *sws; FILE *out; int w, h, alpha; int64_t base; Chip *chip; int h265, told, fps, every; } Enc;

static void put_nothing(void *o, uint8_t *d) { (void)o; (void)d; }

static int enc_flush(Enc *e) {
  for (;;) {
    int r = avcodec_receive_packet(e->c, e->p);
    if (r == AVERROR(EAGAIN) || r == AVERROR_EOF) return 0;
    if (r < 0) FAIL("encoding failed: %s", av_err2str(r));
    // WebM keeps transparency beside the picture.
    size_t extra = 0;
    const uint8_t *side = av_packet_get_side_data(e->p, AV_PKT_DATA_MATROSKA_BLOCKADDITIONAL, &extra);
    int64_t m[5] = {e->p->pts, e->p->dts, e->p->flags, e->p->size, side ? (int64_t)extra : 0};
    if (fwrite(m, sizeof m, 1, e->out) != 1 || fwrite(e->p->data, 1, e->p->size, e->out) != (size_t)e->p->size || (m[4] && fwrite(side, 1, extra, e->out) != extra)) FAIL("cannot write the video: %s", strerror(errno));
    av_packet_unref(e->p);
  }
}

// Writes what the video chip made as an encoder of ffmpeg's would have: the settings once, up front, and then only pictures.
static int chip_wrote(void *with, const uint8_t *b, size_t n, int64_t pts, int key) {
  Enc *e = with;
  uint8_t *sets = malloc(n + 64), *rest = malloc(n + 64); size_t ns = 0, nr = 0;
  if (!sets || !rest) { free(sets); free(rest); FAIL("out of memory"); }
  size_t i = 0;
  while (i + 3 <= n && (b[i] || b[i + 1] || b[i + 2] != 1)) i++;
  while (i + 3 < n) {
    size_t from = i + 3, to = from;
    while (to < n && !(to + 3 <= n && !b[to] && !b[to + 1] && b[to + 2] == 1)) to++;
    size_t end = to; while (to < n && end > from && !b[end - 1]) end--;
    int kind = e->h265 ? b[from] >> 1 & 63 : b[from] & 31, set = e->h265 ? kind >= 32 && kind <= 34 : kind == 7 || kind == 8;
    // Three bytes before each become four, so there may be one more for every unit than there was.
    uint8_t **d = set ? &sets : &rest; size_t *k = set ? &ns : &nr;
    uint8_t *more = realloc(*d, *k + 4 + end - from + 64);
    if (!more) { free(sets); free(rest); FAIL("out of memory"); }
    *d = more;
    memcpy(more + *k, "\0\0\0\1", 4); memcpy(more + *k + 4, b + from, end - from); *k += 4 + end - from;
    i = to;
  }
  int bad = 0;
  if (!e->told) {
    if (ns < 9) bad = 1;
    // Where the profile and the level stand, behind the first start code.
    int64_t m[11] = {e->h265 ? AV_CODEC_ID_HEVC : AV_CODEC_ID_H264, e->w, e->h, AV_PIX_FMT_YUV420P, e->h265 ? 1 : sets[5], e->h265 ? 0 : sets[7], ns, e->fps, 0, 24, e->every};
    if (!bad) bad = fwrite(m, sizeof m, 1, e->out) != 1 || fwrite(sets, 1, ns, e->out) != ns;
    e->told = 1;
  }
  int64_t m[5] = {pts, pts, key ? AV_PKT_FLAG_KEY : 0, nr, 0};
  if (!bad) bad = fwrite(m, sizeof m, 1, e->out) != 1 || fwrite(rest, 1, nr, e->out) != nr;
  free(sets); free(rest);
  if (bad) FAIL("cannot write the video: %s", strerror(errno));
  return 0;
}
// The number behind `key` in `a=1:b=20M`, or `other`.
static int number_of(const char *opts, const char *key, int other) {
  size_t k = strlen(key);
  for (const char *at = opts; at && *at; at = strchr(at, ':'), at = at ? at + 1 : NULL) if (!strncmp(at, key, k)) {
    char *end; double v = strtod(at + k, &end) * (*end == 'M' ? 1e6 : *end == 'k' || *end == 'K' ? 1e3 : 1);
    return v < 0 ? 0 : v > 1e9 ? 1000000000 : (int)v;
  }
  return other;
}

// Opens an encoder whose packets go to `part`, to be joined by `scar_join`. `opts` is ffmpeg's own `key=value:key=value`.
int64_t scar_enc_open(const uint8_t *part, size_t pn, const uint8_t *codec, size_t cn, const uint8_t *pix, size_t xn, const uint8_t *opts, size_t on,
                      int32_t w, int32_t h, int32_t fps, int32_t every, int32_t threads, int32_t alpha) {
  char *path = text_of(part, pn), *name = text_of(codec, cn), *pf = text_of(pix, xn), *o = text_of(opts, on);
  Enc *e = calloc(1, sizeof *e);
  if (strstr(name, "_chip")) {
    ChipWish wish = {.quality = number_of(o, "quality=", 62), .bitrate = number_of(o, "b=", 0), .gop = number_of(o, "g=", 250)};
    e->w = w; e->h = h; e->fps = fps; e->every = every; e->h265 = !strncmp(name, "hevc", 4);
    e->chip = chip_open(e->h265, w, h, fps, every, &wish);
    if (e->chip && !(e->out = fopen(path, "wb"))) { chip_close(e->chip); e->chip = NULL; scar_say("cannot write %.300s: %s", path, strerror(errno)); }
    free(path); free(name); free(pf); free(o);
    if (!e->chip) { free(e); return -1; }
    setvbuf(e->out, NULL, _IOFBF, 1 << 20);
    return H(e);
  }
  const AVCodec *k = avcodec_find_encoder_by_name(name);
  if (!k) FAIL("this ffmpeg has no encoder called %.60s", name);
  e->w = w; e->h = h; e->alpha = alpha;
  e->c = avcodec_alloc_context3(k);
  e->c->width = w; e->c->height = h;
  e->c->time_base = (AVRational){every, fps}; e->c->framerate = (AVRational){fps, every};
  e->c->pix_fmt = av_get_pix_fmt(pf);
  if (e->c->pix_fmt == AV_PIX_FMT_NONE) FAIL("unknown pixel format %.60s", pf);
  int rgb = (av_pix_fmt_desc_get(e->c->pix_fmt)->flags & AV_PIX_FMT_FLAG_RGB) != 0;
  e->c->colorspace = space_tag(rgb);
  e->c->color_primaries = AVCOL_PRI_BT709; e->c->color_trc = AVCOL_TRC_BT709;
  e->c->color_range = rgb ? AVCOL_RANGE_JPEG : AVCOL_RANGE_MPEG;
  e->c->thread_count = threads;
  e->c->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
  if (!strncmp(name, "prores", 6)) e->c->flags |= AV_CODEC_FLAG_BITEXACT;
  AVDictionary *d = NULL;
  av_dict_parse_string(&d, o, "=", ":", 0);
  int r = avcodec_open2(e->c, k, &d);
  if (r < 0) FAIL("the %.60s encoder refused its settings (%.200s): %s", name, o, av_err2str(r));
  const AVDictionaryEntry *left = av_dict_get(d, "", NULL, AV_DICT_IGNORE_SUFFIX);
  if (left) FAIL("the %.60s encoder has no option %.60s", name, left->key);
  av_dict_free(&d);
  e->f = av_frame_alloc(); e->p = av_packet_alloc();
  e->f->format = e->c->pix_fmt; e->f->width = w; e->f->height = h;
  e->f->colorspace = e->c->colorspace; e->f->color_range = e->c->color_range; e->f->color_primaries = e->c->color_primaries; e->f->color_trc = e->c->color_trc;
  enum AVPixelFormat have = alpha ? AV_PIX_FMT_YUVA420P : AV_PIX_FMT_YUV420P;
  if (e->c->pix_fmt != have || (space && !rgb)) {
    e->sws = sws_getContext(w, h, have, w, h, e->c->pix_fmt, SWS_BICUBIC | SWS_ACCURATE_RND | SWS_FULL_CHR_H_INT, NULL, NULL, NULL);
    if (!e->sws) FAIL("cannot turn pictures into %.60s", pf);
    const int *m = sws_getCoefficients(SWS_CS_ITU709), *to = space == 1 ? sws_getCoefficients(SWS_CS_ITU601) : space == 2 ? sws_getCoefficients(SWS_CS_BT2020) : m;
    sws_setColorspaceDetails(e->sws, m, 0, to, rgb, 0, 1 << 16, 1 << 16);
  }
  if (!(e->out = fopen(path, "wb"))) FAIL("cannot write %.300s: %s", path, strerror(errno));
  setvbuf(e->out, NULL, _IOFBF, 1 << 20);
  int64_t m[11] = {k->id, w, h, e->c->pix_fmt, e->c->profile, e->c->level, e->c->extradata_size, fps, e->c->codec_tag, e->c->bits_per_coded_sample, every};
  fwrite(m, sizeof m, 1, e->out);
  if (e->c->extradata_size) fwrite(e->c->extradata, 1, e->c->extradata_size, e->out);
  free(path); free(name); free(pf); free(o);
  return H(e);
}

int32_t scar_enc_frame(int64_t h, const uint8_t *px, size_t n, const uint8_t *al, size_t an, int64_t pts) {
  Enc *e = P(h);
  size_t a = (size_t)e->w * e->h;
  if (n < a * 3 / 2 || (e->alpha && an < a)) FAIL("the picture is too small");
  if (e->chip) return chip_frame(e->chip, px, pts - e->base, chip_wrote, e);
  uint8_t *d[4] = {(uint8_t *)px, (uint8_t *)px + a, (uint8_t *)px + a + a / 4, e->alpha ? (uint8_t *)al : NULL};
  int ls[4] = {e->w, e->w / 2, e->w / 2, e->alpha ? e->w : 0};
  AVFrame *f = e->f;
  if (e->sws) {
    // Encoders with frame threads keep a picture for a while, so each gets its own.
    av_frame_unref(f);
    f->format = e->c->pix_fmt; f->width = e->w; f->height = e->h;
    f->colorspace = e->c->colorspace; f->color_range = e->c->color_range; f->color_primaries = e->c->color_primaries; f->color_trc = e->c->color_trc;
    if (av_frame_get_buffer(f, 0) < 0) FAIL("out of memory");
    sws_scale(e->sws, (const uint8_t *const *)d, ls, 0, e->h, f->data, f->linesize);
  } else {
    memcpy(f->data, d, sizeof d); memcpy(f->linesize, ls, sizeof ls);
    // x264 and x265 copy the picture before they return. Everyone else is handed a copy by ffmpeg.
    if (!strncmp(e->c->codec->name, "libx26", 6)) f->buf[0] = av_buffer_create(d[0], a * 3 / 2, put_nothing, NULL, AV_BUFFER_FLAG_READONLY);
  }
  f->pts = pts - e->base;
  f->pict_type = AV_PICTURE_TYPE_NONE;
  int r = avcodec_send_frame(e->c, f);
  if (!e->sws) av_buffer_unref(&f->buf[0]);
  if (r < 0) FAIL("encoding failed: %s", av_err2str(r));
  return enc_flush(e);
}

// Counts pictures from `n` on, so a piece is the same wherever it goes in the video.
void scar_enc_base(int64_t h, int64_t n) { ((Enc *)P(h))->base = n; }

int32_t scar_enc_close(int64_t h) {
  Enc *e = P(h);
  if (e->chip) {
    int r = chip_end(e->chip, chip_wrote, e);
    chip_close(e->chip);
    if (fclose(e->out) && !r) { snprintf(why, sizeof why, "cannot finish the video: %s", strerror(errno)); r = -1; }
    free(e);
    return r;
  }
  avcodec_send_frame(e->c, NULL);
  int r = enc_flush(e);
  if (fclose(e->out)) { snprintf(why, sizeof why, "cannot finish the video: %s", strerror(errno)); r = -1; }
  avcodec_free_context(&e->c); av_frame_free(&e->f); av_packet_free(&e->p); sws_freeContext(e->sws); free(e);
  malloc_trim(0);  // the next encoder may come from the same process, and memory may be short
  return r;
}

// The number of pictures a piece keeps back before it gives out the first, which its first packet tells.
static int64_t held_back(FILE *in) {
  int64_t q[5]; long at = ftell(in);
  int64_t r = fread(q, sizeof q, 1, in) == 1 && !scar_piece_ends(q[0]) ? q[0] - q[1] : 0;
  fseek(in, at, SEEK_SET);
  return r;
}

// ---------------------------------------------------------------- writing sound

// Encoded sound waits in a file of its own until the video is done, so both can be made at the same time.
typedef struct { int64_t id, tag, format, bits, coded, raw, profile, level, rate, align, frame, before, after, roll, extra; } Said;
static int sound_put(const AVPacket *p, FILE *o) {
  int64_t q[6] = {p->pts, p->dts, p->flags, p->size, p->duration, p->side_data_elems};
  if (fwrite(q, sizeof q, 1, o) != 1 || fwrite(p->data, 1, p->size, o) != (size_t)p->size) return -1;
  for (int i = 0; i < p->side_data_elems; i++) { int64_t d[2] = {p->side_data[i].type, p->side_data[i].size}; if (fwrite(d, sizeof d, 1, o) != 1 || fwrite(p->side_data[i].data, 1, d[1], o) != (size_t)d[1]) return -1; }
  return 0;
}
static int sound_flush(AVCodecContext *a, AVPacket *p, FILE *o) {
  while (avcodec_receive_packet(a, p) == 0) { int r = sound_put(p, o); av_packet_unref(p); if (r < 0) return -1; }
  return 0;
}
static int sound_says(FILE *in, AVCodecParameters *c) {
  Said s;
  if (fread(&s, sizeof s, 1, in) != 1) return -1;
  c->codec_type = AVMEDIA_TYPE_AUDIO; c->codec_id = s.id; c->codec_tag = s.tag; c->format = s.format; c->bit_rate = s.bits; c->bits_per_coded_sample = s.coded; c->bits_per_raw_sample = s.raw; c->profile = s.profile; c->level = s.level;
  c->sample_rate = s.rate; c->block_align = s.align; c->frame_size = s.frame; c->initial_padding = s.before; c->trailing_padding = s.after; c->seek_preroll = s.roll;
  av_channel_layout_default(&c->ch_layout, 2);
  if (s.extra) { c->extradata = av_mallocz(s.extra + AV_INPUT_BUFFER_PADDING_SIZE); c->extradata_size = s.extra; if (fread(c->extradata, 1, s.extra, in) != (size_t)s.extra) return -1; }
  return 0;
}
// 1 with the next packet, 0 behind the last.
static int sound_next(FILE *in, AVPacket *p) {
  int64_t q[6], d[2];
  if (fread(q, sizeof *q * 5, 1, in) != 1 || scar_piece_ends(q[0]) || fread(q + 5, sizeof *q, 1, in) != 1) return 0;
  if (av_new_packet(p, q[3]) < 0 || fread(p->data, 1, q[3], in) != (size_t)q[3]) return 0;
  p->pts = q[0]; p->dts = q[1]; p->flags = q[2]; p->duration = q[4];
  for (int64_t i = 0; i < q[5]; i++) { if (fread(d, sizeof d, 1, in) != 1) return 0; uint8_t *x = av_packet_new_side_data(p, d[0], d[1]); if (!x || fread(x, 1, d[1], in) != (size_t)d[1]) return 0; }
  return 1;
}
// Hands the encoder the samples from `at` on, as many as it takes at once. `zero` is where its own time starts. How many they were.
static int sound_feed(AVCodecContext *a, const float *audio, size_t samples, size_t at, size_t zero) {
  int want = a->frame_size ? a->frame_size : 1024;
  size_t left = samples - at;
  AVFrame *af = av_frame_alloc();
  af->nb_samples = left < (size_t)want ? (int)left : want; af->format = a->sample_fmt; af->sample_rate = a->sample_rate;
  av_channel_layout_copy(&af->ch_layout, &a->ch_layout);
  av_frame_get_buffer(af, 0);
  for (int i = 0; i < af->nb_samples; i++) for (int c = 0; c < 2; c++) {
    float s = audio[(at + i) * 2 + c];
    s = s > 1 ? 1 : s < -1 ? -1 : s;
    switch (a->sample_fmt) {
      case AV_SAMPLE_FMT_FLTP: ((float *)af->data[c])[i] = s; break;
      case AV_SAMPLE_FMT_FLT: ((float *)af->data[0])[i * 2 + c] = s; break;
      case AV_SAMPLE_FMT_S16: ((int16_t *)af->data[0])[i * 2 + c] = lrintf(s * 32767); break;
      case AV_SAMPLE_FMT_S16P: ((int16_t *)af->data[c])[i] = lrintf(s * 32767); break;
      case AV_SAMPLE_FMT_S32: ((int32_t *)af->data[0])[i * 2 + c] = (int32_t)lrint(s * 2147483647.0); break;
      case AV_SAMPLE_FMT_S32P: ((int32_t *)af->data[c])[i] = (int32_t)lrint(s * 2147483647.0); break;
      default: av_frame_free(&af); return -1;
    }
  }
  af->pts = at - zero;
  int n = af->nb_samples, r = avcodec_send_frame(a, af);
  av_frame_free(&af);
  return r < 0 ? -1 : n;
}

// ffmpeg's AAC encoder is slow and works on one core, so long sounds are encoded in spans side by side. Each packet overlaps with the one before,
// and both have to bend their edges the same way. So a span starts a little early, and takes over at the first packet where that's so.
enum { SPAN = 256, EARLY = 24 };
typedef struct { AVPacket **p; int64_t first; int n, bad; } Spanned;
typedef struct { const AVCodecContext *like; const float *audio; size_t samples; int spans, next; Spanned *out; } Spans;
static void span_encode(Spans *w, int k) {
  Spanned *o = &w->out[k];
  // Packet `i` starts 1024 samples before sample `i * 1024`.
  int64_t from = k ? (int64_t)k * SPAN - EARLY : 0, all = (w->samples + 1023) / 1024 + 1, to = k + 1 < w->spans ? (int64_t)(k + 1) * SPAN : all + 1;
  AVCodecContext *a = avcodec_alloc_context3(w->like->codec);
  a->sample_rate = w->like->sample_rate; a->bit_rate = w->like->bit_rate; a->sample_fmt = w->like->sample_fmt; a->time_base = w->like->time_base; a->flags = w->like->flags; a->strict_std_compliance = w->like->strict_std_compliance;
  av_channel_layout_copy(&a->ch_layout, &w->like->ch_layout);
  o->p = calloc(to - from + 4, sizeof *o->p); o->first = from;
  if (avcodec_open2(a, w->like->codec, NULL) < 0) { o->bad = 1; avcodec_free_context(&a); return; }
  AVPacket *p = av_packet_alloc();
  size_t at = from * 1024, zero = at; int ended = 0;
  while (!o->bad && o->n < to - from) {
    int r = avcodec_receive_packet(a, p);
    if (r == 0) { p->pts += zero; p->dts += zero; o->p[o->n++] = p; p = av_packet_alloc(); continue; }
    if (r != AVERROR(EAGAIN)) { if (r != AVERROR_EOF) o->bad = 1; break; }
    if (at < w->samples) { int n = sound_feed(a, w->audio, w->samples, at, zero); if (n < 0) o->bad = 1; at += n > 0 ? n : 0; }
    else if (!ended) ended = 1, avcodec_send_frame(a, NULL); else break;
  }
  av_packet_free(&p); avcodec_free_context(&a);
}
static void *span_worker(void *o) { Spans *w = o; int k; while ((k = __atomic_fetch_add(&w->next, 1, __ATOMIC_SEQ_CST)) < w->spans) span_encode(w, k); return NULL; }
// The window of a packet, which both channels share, or -1 when each has its own.
static int window_of(const AVPacket *p) { if (p->size < 2 || p->data[0] >> 5 != 1 || !(p->data[0] & 1)) return -1; return p->data[1] >> 4 & 7; }
// 1 when the sound is in `f`, 0 when it has to be done in one go after all, -1 when it can't be written.
static int sound_side_by_side(const AVCodecContext *like, const float *audio, size_t samples, FILE *f) {
  Spans w = {like, audio, samples, (int)(((samples + 1023) / 1024 + SPAN - 1) / SPAN), 0, NULL};
  w.out = calloc(w.spans, sizeof *w.out);
  pthread_t t[16]; int many = 0, ok = 1;
  long cores = sysconf(_SC_NPROCESSORS_ONLN);
  while (many < 15 && many + 1 < w.spans && many + 1 < cores && !pthread_create(&t[many], NULL, span_worker, &w)) many++;
  span_worker(&w);
  for (int i = 0; i < many; i++) pthread_join(t[i], NULL);
  int *begin = calloc(w.spans + 1, sizeof *begin);
  for (int k = 0; k < w.spans; k++) if (w.out[k].bad || !w.out[k].n) ok = 0;
  for (int k = 1; ok && k < w.spans; k++) {
    // The packet before the change has to have the same window in both spans, and by then the later one has settled.
    Spanned *l = &w.out[k - 1], *r = &w.out[k]; int found = 0;
    for (int i = 8; i < r->n && !found; i++) {
      int64_t q = r->first + i - 1 - l->first;
      if (q < 0 || q >= l->n) break;
      int x = window_of(r->p[i - 1]);
      if (x >= 0 && x == window_of(l->p[q]) && r->p[i - 1]->pts == l->p[q]->pts) found = i;
    }
    if (!found) ok = 0;
    begin[k] = found;
  }
  for (int k = 0; ok > 0 && k < w.spans; k++) {
    int end = k + 1 < w.spans ? (int)(w.out[k + 1].first + begin[k + 1] - w.out[k].first) : w.out[k].n;
    for (int i = begin[k]; i < end; i++) if (sound_put(w.out[k].p[i], f) < 0) { ok = -1; break; }
  }
  for (int k = 0; k < w.spans; k++) { for (int i = 0; i < w.out[k].n; i++) av_packet_free(&w.out[k].p[i]); free(w.out[k].p); }
  free(w.out); free(begin);
  return ok;
}

// A number for a sound, to know it by.
int64_t scar_sound_sum(const float *audio, size_t n, int32_t seed) { return scar_sum(audio, n * sizeof *audio, seed) >> 1; }

// Encodes stereo floats at `rate` for the file `out`, into `part`. The number of packets' worth of samples it took.
int64_t scar_sound(const uint8_t *part, size_t tn, const uint8_t *out, size_t on, const float *audio, size_t an, uint64_t samples, int32_t rate, const uint8_t *acodec, size_t kn, int64_t abits, const uint8_t *comment, size_t mn) {
  if (an < samples * 2) FAIL("the sound is shorter than it says");
  char *path = text_of(out, on), *ac = text_of(acodec, kn), *note = text_of(comment, mn), *at_path = text_of(part, tn);
  float *made = NULL;
  // The last line that sets it, as the cache reads it for the sound's name. Other lines may hold the same word.
  const char *hz = NULL;
  for (const char *q = note; (q = strstr(q, "\n-rate=")); q++) hz = q + 1;
  if (hz && samples && atoi(hz + 6) > 0 && atoi(hz + 6) != rate) {
    // Another sample rate than the one sounds are mixed at.
    int to = atoi(hz + 6);
    SwrContext *s = NULL;
    AVChannelLayout two = AV_CHANNEL_LAYOUT_STEREO;
    int64_t room = av_rescale_rnd(samples, to, rate, AV_ROUND_UP) + 4096;
    made = malloc(room * 2 * sizeof(float));
    if (swr_alloc_set_opts2(&s, &two, AV_SAMPLE_FMT_FLT, to, &two, AV_SAMPLE_FMT_FLT, rate, 0, NULL) < 0 || swr_init(s) < 0 || !made) FAIL("cannot change the sample rate");
    uint8_t *o = (uint8_t *)made;
    const uint8_t *in = (const uint8_t *)audio;
    int got = swr_convert(s, &o, (int)room, &in, (int)samples);
    o = (uint8_t *)(made + (size_t)got * 2);
    got += swr_convert(s, &o, (int)(room - got), NULL, 0);
    swr_free(&s);
    audio = made; samples = got; rate = to;
  }
  const AVOutputFormat *to = av_guess_format(NULL, path, NULL);
  AVCodecContext *a = NULL;
  int e;
  const AVCodec *k = avcodec_find_encoder_by_name(ac);
  if (!k) FAIL("this ffmpeg has no encoder called %.60s", ac);
  a = avcodec_alloc_context3(k);
  a->sample_rate = rate; a->bit_rate = abits;
  const enum AVSampleFormat *fm = NULL;
#if LIBAVCODEC_VERSION_INT >= AV_VERSION_INT(61, 13, 100)
  avcodec_get_supported_config(a, k, AV_CODEC_CONFIG_SAMPLE_FORMAT, 0, (const void **)&fm, NULL);
#else
  fm = k->sample_fmts; // ffmpeg before 7.1, such as Ubuntu 24.04's
#endif
  a->sample_fmt = fm ? fm[0] : AV_SAMPLE_FMT_FLTP;
  av_channel_layout_default(&a->ch_layout, 2);
  a->time_base = (AVRational){1, rate};
  if (!to || to->flags & AVFMT_GLOBALHEADER) a->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
  a->strict_std_compliance = FF_COMPLIANCE_EXPERIMENTAL;
  if ((e = avcodec_open2(a, k, NULL)) < 0) FAIL("the sound encoder would not start: %s", av_err2str(e));
  AVCodecParameters *c = avcodec_parameters_alloc();
  avcodec_parameters_from_context(c, a);
  FILE *o = fopen(at_path, "wb");
  if (!o) FAIL("cannot write %.300s: %s", at_path, strerror(errno));
  Said s = {c->codec_id, c->codec_tag, c->format, c->bit_rate, c->bits_per_coded_sample, c->bits_per_raw_sample, c->profile, c->level, c->sample_rate, c->block_align, c->frame_size, c->initial_padding, c->trailing_padding, c->seek_preroll, c->extradata_size};
  int bad = fwrite(&s, sizeof s, 1, o) != 1 || (s.extra && fwrite(c->extradata, 1, s.extra, o) != (size_t)s.extra);
  int split = !strcmp(k->name, "aac") && a->frame_size == 1024 && samples > 2 * SPAN * 1024 ? sound_side_by_side(a, audio, samples, o) : 0;
  if (split < 0) bad = 1;
  if (!split && !bad) {
    AVPacket *p = av_packet_alloc();
    for (size_t at = 0; at < samples && !bad;) {
      int n = sound_feed(a, audio, samples, at, 0);
      if (n < 0) FAIL("the sound could not be encoded");
      at += n;
      if (at >= samples) avcodec_send_frame(a, NULL);
      bad = sound_flush(a, p, o) < 0;
    }
    av_packet_free(&p);
  }
  if (fclose(o) || bad) FAIL("cannot write the sound: %s", strerror(errno));
  avcodec_parameters_free(&c); avcodec_free_context(&a);
  free(path); free(ac); free(note); free(at_path); free(made);
  return samples;
}

// The number a parameter set goes by: the first in a picture's, and behind three bytes in a sequence's. They're small, so no byte is ever escaped.
static int set_number(const uint8_t *b, size_t n) {
  size_t at = ((b[0] & 31) == 7 ? 4 : 1) * 8, end = n * 8; int z = 0, v = 1;
  while (at < end && !(b[at >> 3] >> (7 - (at & 7)) & 1)) z++, at++;
  if (z > 12) return -1;
  for (at++; z-- > 0 && at < end; at++) v = v << 1 | (b[at >> 3] >> (7 - (at & 7)) & 1);
  return v - 1;
}
// Adds the parameter sets of `x` (H.264 with start codes) that `o` doesn't have yet. -1 when one goes by a number that another has: players would
// take the one for the other.
static int add_sets(uint8_t **o, size_t *n, const uint8_t *x, size_t len) {
  for (size_t i = 0; i + 4 < len;) {
    if (x[i] || x[i + 1] || x[i + 2] != 1) { i++; continue; }
    size_t from = i + 3, to = from;
    while (to < len && !(to + 2 < len && !x[to] && !x[to + 1] && x[to + 2] <= 1)) to++;
    size_t k = to - from; int kind = x[from] & 31, had = 0;
    for (size_t q = 0; q + 4 + k <= *n && !had; q++) had = !memcmp(*o + q, "\0\0\0\1", 4) && !memcmp(*o + q + 4, x + from, k) && (q + 4 + k == *n || !memcmp(*o + q + 4 + k, "\0\0\0\1", 4));
    if ((kind == 7 || kind == 8) && !had) {
      for (size_t q = 0; q + 5 < *n; q++) if (!memcmp(*o + q, "\0\0\0\1", 4) && ((*o)[q + 4] & 31) == kind) {
        size_t e = q + 5; while (e < *n && !(e + 4 <= *n && !memcmp(*o + e, "\0\0\0\1", 4))) e++;
        if (set_number(*o + q + 4, e - q - 4) == set_number(x + from, k)) return -1;
      }
      // The set that asks most of a player goes first, because that one names the file's level.
      int first = kind == 7 && *n > 8 && k > 3 && x[from + 3] > (*o)[7];
      *o = av_realloc(*o, *n + 4 + k + AV_INPUT_BUFFER_PADDING_SIZE);
      if (first) memmove(*o + 4 + k, *o, *n);
      uint8_t *at = first ? *o : *o + *n;
      memcpy(at, "\0\0\0\1", 4); memcpy(at + 4, x + from, k);
      *n += 4 + k; memset(*o + *n, 0, AV_INPUT_BUFFER_PADDING_SIZE);
    }
    i = to;
  }
  return 0;
}
// The list of parts: for each the frame it begins at, a tab, its path and a zero, because a path can hold anything else. Goes past the number.
static int64_t part_from(char **one) { char *end; int64_t n = strtoll(*one, &end, 10); if (*end == '\t') *one = end + 1; return n; }

// Joins parts (a list as `part_from` reads it, in order) and the sound (a file from `scar_sound`, or nothing) into one file.
int64_t scar_join(const uint8_t *out, size_t on, const uint8_t *parts, size_t pn, const uint8_t *heard, size_t hn, const uint8_t *comment, size_t mn) {
  char *path = text_of(out, on), *list = text_of(parts, pn), *said = text_of(heard, hn), *note = text_of(comment, mn);
  AVFormatContext *f = NULL;
  int e = avformat_alloc_output_context2(&f, NULL, NULL, path);
  if (e < 0) FAIL("cannot tell what kind of file %.300s should be", path);
  AVStream *vs = NULL, *as = NULL;
  FILE *sound = NULL;
  AVPacket *p = av_packet_alloc(), *ap = NULL;
  int64_t shift = 0, seen = 0, vend = 0, hold = 0;
  int rate = 1, uneven = 0; uint8_t *sets = NULL; size_t set_bytes = 0;  // whether parts keep back different numbers of pictures, and all their parameter sets
  double fps = 1;
  AVRational tick = {1, 1};
  if (*list) vs = avformat_new_stream(f, NULL);
  if (*list) {
    // Copied footage comes from other encoders, so look at all parts before the first is written.
    uint8_t *was = NULL; int64_t bytes = -1;
    for (char *next = list, *q; next < list + pn;) {
      q = next; next += strlen(next) + 1;
      int64_t m[11]; part_from(&q);
      FILE *in = fopen(q, "rb");
      if (!in || fread(m, sizeof m, 1, in) != 1) FAIL("a part of the video is missing: %.300s", q);
      uint8_t *x = av_mallocz(m[6] + AV_INPUT_BUFFER_PADDING_SIZE);
      if (m[6] && fread(x, 1, m[6], in) != (size_t)m[6]) FAIL("a part of the video is cut short");
      int64_t back = held_back(in);
      fclose(in);
      if (bytes >= 0 && back != hold) uneven = 1;
      if (back > hold) hold = back;
      if (m[0] == AV_CODEC_ID_H264 && (bytes < 0 || bytes != m[6] || memcmp(was, x, bytes)) && add_sets(&sets, &set_bytes, x, m[6]) < 0) FAIL("parts of the video were encoded with different settings");
      if (bytes < 0) was = x, bytes = m[6];
      else { if (m[0] != AV_CODEC_ID_H264 || (bytes == m[6] && !memcmp(was, x, bytes))) {} else uneven = 1; av_free(x); }
    }
    av_free(was);
  }
  if (*said) {
    if (!(sound = fopen(said, "rb"))) FAIL("the sound is missing");
    setvbuf(sound, NULL, _IOFBF, 1 << 18);
    as = avformat_new_stream(f, NULL);
    if (sound_says(sound, as->codecpar) < 0) FAIL("the sound is cut short");
    rate = as->codecpar->sample_rate; as->time_base = (AVRational){1, rate};
    ap = av_packet_alloc();
    if (!sound_next(sound, ap)) av_packet_free(&ap);
  }
  int open = 0;
  char *one = *list ? list : NULL, *after = list;
  do {
    FILE *in = NULL;
    int64_t m[11];
    if (one) {
      after = one + strlen(one) + 1;
      shift = part_from(&one);
      if (!(in = fopen(one, "rb")) || fread(m, sizeof m, 1, in) != 1) FAIL("a part of the video is missing: %.300s", one);
      setvbuf(in, NULL, _IOFBF, 1 << 20);
      uint8_t *x = av_mallocz(m[6] + AV_INPUT_BUFFER_PADDING_SIZE);
      if (m[6] && fread(x, 1, m[6], in) != (size_t)m[6]) FAIL("a part of the video is cut short");
      if (!open) {
        AVCodecParameters *c = vs->codecpar;
        c->codec_type = AVMEDIA_TYPE_VIDEO; c->codec_id = m[0]; c->width = m[1]; c->height = m[2]; c->format = m[3]; c->profile = m[4]; c->level = m[5];
        c->codec_tag = av_codec_get_id(f->oformat->codec_tag, m[8]) == (enum AVCodecID)m[0] ? m[8] : 0;
        if (c->codec_id == AV_CODEC_ID_HEVC) c->codec_tag = MKTAG('h', 'v', 'c', '1');
        c->bits_per_coded_sample = m[9];
        int rgb = (av_pix_fmt_desc_get(m[3])->flags & AV_PIX_FMT_FLAG_RGB) != 0;
        c->color_space = space_tag(rgb); c->color_primaries = AVCOL_PRI_BT709; c->color_trc = AVCOL_TRC_BT709; c->color_range = rgb ? AVCOL_RANGE_JPEG : AVCOL_RANGE_MPEG;
        if (uneven && set_bytes) { av_free(x); x = sets; m[6] = set_bytes; sets = NULL; }
        c->extradata = x; c->extradata_size = m[6];
        tick = (AVRational){(int)m[10], (int)m[7]};
        fps = av_q2d(av_inv_q(tick));
        vs->time_base = tick; vs->avg_frame_rate = vs->r_frame_rate = av_inv_q(tick);
        if (strchr(av_get_pix_fmt_name(m[3]), 'a') && (c->codec_id == AV_CODEC_ID_VP9 || c->codec_id == AV_CODEC_ID_VP8)) av_dict_set(&vs->metadata, "alpha_mode", "1", 0);
      } else av_free(x);
    }
    if (!open) {
      // Lines of key=value. Those that start with a dash are for us.
      char *keep = NULL;
      for (char *q = strtok_r(note, "\n", &keep); q; q = strtok_r(NULL, "\n", &keep)) {
        char *v = strchr(q, '=');
        if (!v) continue;
        *v = 0;
        if (*q != '-') av_dict_set(&f->metadata, q, v + 1, 0);
      }
      if (!(f->oformat->flags & AVFMT_NOFILE) && (e = avio_open(&f->pb, path, AVIO_FLAG_WRITE)) < 0) FAIL("cannot write %.300s: %s", path, av_err2str(e));
      scar_begun(path);
      AVDictionary *d = NULL;
      if (!strcmp(f->oformat->name, "mp4") || !strcmp(f->oformat->name, "mov")) av_dict_set(&d, "movflags", "+faststart+use_metadata_tags", 0);
      if ((e = avformat_write_header(f, &d)) < 0) FAIL("%.300s can't hold this video: %s", path, av_err2str(e));
      av_dict_free(&d);
      open = 1;
    }
    for (;;) {
      int64_t q[5];
      int got = in && fread(q, sizeof q, 1, in) == 1 && !scar_piece_ends(q[0]);
      if (got) { q[0] += shift; q[1] = uneven ? seen - hold : q[1] + shift; }
      double vt = got ? (double)q[1] / fps : in ? (double)vend / fps : 1e18;
      // Sound goes in just ahead of the pictures it belongs to.
      while (ap && (double)ap->pts / rate <= vt + .5) {
        ap->stream_index = as->index;
        av_packet_rescale_ts(ap, (AVRational){1, rate}, as->time_base);
        if ((e = av_interleaved_write_frame(f, ap)) < 0) FAIL("cannot write the sound: %s", av_err2str(e));
        if (!sound_next(sound, ap)) av_packet_free(&ap);
      }
      if (!got) break;
      if (av_new_packet(p, q[3]) < 0 || fread(p->data, 1, q[3], in) != (size_t)q[3]) FAIL("a part of the video is cut short");
      if (q[4]) { uint8_t *x = av_packet_new_side_data(p, AV_PKT_DATA_MATROSKA_BLOCKADDITIONAL, q[4]); if (!x || fread(x, 1, q[4], in) != (size_t)q[4]) FAIL("a part of the video is cut short"); }
      p->pts = q[0]; p->dts = q[1]; p->flags = q[2]; p->duration = 1; p->stream_index = vs->index;
      if (q[0] + 1 > vend) vend = q[0] + 1;
      av_packet_rescale_ts(p, tick, vs->time_base);
      if ((e = av_interleaved_write_frame(f, p)) < 0) FAIL("cannot write the video: %s", av_err2str(e));
      seen++;
    }
    if (in) fclose(in);
    one = one && after < list + pn ? after : NULL;
  } while (one);
  if ((e = av_write_trailer(f)) < 0) FAIL("cannot finish %.300s: %s", path, av_err2str(e));
  if (f->pb) avio_closep(&f->pb);
  avformat_free_context(f); av_packet_free(&p); av_packet_free(&ap);
  if (sound) fclose(sound);
  free(path); free(list); free(said); free(note); av_free(sets);
  return seen;
}

// Writes one picture as PNG, JPEG or WebP, by the file's ending. Returns the bytes written into `mem` when there's no path.
int64_t scar_still(const uint8_t *path, size_t pn, const uint8_t *kind, size_t kn, const uint8_t *px, size_t n, const uint8_t *al, size_t an, int32_t w, int32_t h, int32_t quality, uint8_t *mem, size_t cap) {
  char *p = text_of(path, pn), *k = text_of(kind, kn);
  int jpg = !strcmp(k, "jpeg") || !strcmp(k, "jpg"), webp = !strcmp(k, "webp");
  int alpha = an > 0 && !jpg;
  const AVCodec *c = avcodec_find_encoder_by_name(jpg ? "mjpeg" : webp ? "libwebp" : "png");
  if (!c) FAIL("this ffmpeg can't write %.20s", k);
  AVCodecContext *x = avcodec_alloc_context3(c);
  x->width = w; x->height = h; x->time_base = (AVRational){1, 1};
  x->pix_fmt = jpg ? AV_PIX_FMT_YUVJ420P : webp ? (alpha ? AV_PIX_FMT_YUVA420P : AV_PIX_FMT_YUV420P) : alpha ? AV_PIX_FMT_RGBA : AV_PIX_FMT_RGB24;
  x->thread_count = 1;
  if (jpg) { x->flags |= AV_CODEC_FLAG_QSCALE; x->global_quality = FF_QP2LAMBDA * (quality >= 100 ? 1 : 1 + (100 - quality) * 30 / 100); x->color_range = AVCOL_RANGE_JPEG; }
  if (webp) av_opt_set_double(x->priv_data, "quality", quality, 0);
  if (!jpg && !webp) x->compression_level = 3;
  int e = avcodec_open2(x, c, NULL);
  if (e < 0) FAIL("cannot write %.20s: %s", k, av_err2str(e));
  AVFrame *f = av_frame_alloc();
  f->format = x->pix_fmt; f->width = w; f->height = h;
  if (jpg) f->quality = x->global_quality;
  av_frame_get_buffer(f, 0);
  enum AVPixelFormat have = alpha ? AV_PIX_FMT_YUVA420P : AV_PIX_FMT_YUV420P;
  struct SwsContext *s = sws_getContext(w, h, have, w, h, x->pix_fmt, SWS_BICUBIC | SWS_ACCURATE_RND | SWS_FULL_CHR_H_INT, NULL, NULL, NULL);
  const int *m = sws_getCoefficients(SWS_CS_ITU709), *old = sws_getCoefficients(SWS_CS_ITU601);
  // JPEG and WebP readers assume the older colour matrix.
  sws_setColorspaceDetails(s, m, 0, jpg || webp ? old : m, !webp, 0, 1 << 16, 1 << 16);
  size_t a = (size_t)w * h;
  const uint8_t *d[4] = {px, px + a, px + a + a / 4, alpha ? al : NULL};
  int ls[4] = {w, w / 2, w / 2, alpha ? w : 0};
  if (n < a * 3 / 2) FAIL("the picture is too small");
  sws_scale(s, d, ls, 0, h, f->data, f->linesize);
  AVPacket *q = av_packet_alloc();
  if ((e = avcodec_send_frame(x, f)) < 0 || (e = avcodec_send_frame(x, NULL)) < 0 || (e = avcodec_receive_packet(x, q)) < 0) FAIL("cannot write %.20s: %s", k, av_err2str(e));
  int64_t size = q->size;
  if (*p) {
    FILE *o = fopen(p, "wb");
    if (!o || fwrite(q->data, 1, size, o) != (size_t)size || fclose(o)) FAIL("cannot write %.300s: %s", p, strerror(errno));
  } else if ((size_t)size > cap) FAIL("the picture doesn't fit");
  else memcpy(mem, q->data, size);
  av_packet_free(&q); av_frame_free(&f); avcodec_free_context(&x); sws_freeContext(s); free(p); free(k);
  return size;
}

// ---------------------------------------------------------------- reading sound

typedef struct { float *s; size_t n, cap; } Sound;
static int broke_off;  // whether reading a sound ever stopped before its end
int32_t scar_sound_whole(void) { return !broke_off; }

static int sink_all(AVFilterContext *sink, AVFrame *o, Sound *out) {
  int e;
  while ((e = av_buffersink_get_frame(sink, o)) >= 0) {
    size_t k = (size_t)o->nb_samples * 2;
    if (out->n + k > out->cap) { out->cap = (out->n + k) * 2; out->s = realloc(out->s, out->cap * sizeof(float)); if (!out->s) return -1; }
    memcpy(out->s + out->n, o->data[0], k * sizeof(float));
    out->n += k;
    av_frame_unref(o);
  }
  return e == AVERROR(EAGAIN) || e == AVERROR_EOF ? 0 : e;
}

// Reads sound from `from` for `len` seconds (all of it when below zero) as stereo floats at `rate`, through ffmpeg's `filter` when it isn't empty.
int64_t scar_audio_open(const uint8_t *path, size_t n, const uint8_t *filter, size_t fn, double from, double len, int32_t rate) {
  char *p = checked_text(path, n, 0); if (!p) return -1;
  char *fl = text_of(filter, fn);
  AVFormatContext *f = NULL;
  const AVCodec *d = NULL;
  int e, st;
  if ((e = scar_open_media(&f, p)) < 0 || (e = avformat_find_stream_info(f, NULL)) < 0) FAIL("cannot open sound %.300s: %s", p, av_err2str(e));
  if ((st = av_find_best_stream(f, AVMEDIA_TYPE_AUDIO, -1, -1, &d, 0)) < 0) { avformat_close_input(&f); FAIL("%.300s has no sound", p); }
  for (unsigned i = 0; i < f->nb_streams; i++) if ((int)i != st) f->streams[i]->discard = AVDISCARD_ALL;
  AVStream *s = f->streams[st];
  AVCodecContext *c = avcodec_alloc_context3(d);
  avcodec_parameters_to_context(c, s->codecpar);
  c->pkt_timebase = s->time_base;
  if ((e = avcodec_open2(c, d, NULL)) < 0) FAIL("cannot decode sound %.300s: %s", p, av_err2str(e));
  if (from > 1) av_seek_frame(f, st, (int64_t)((from - .5) / av_q2d(s->time_base)) + (s->start_time == AV_NOPTS_VALUE ? 0 : s->start_time), AVSEEK_FLAG_BACKWARD);
  AVFilterGraph *g = avfilter_graph_alloc();
  g->nb_threads = 1;
  AVFilterContext *src = NULL, *sink = NULL;
  char lay[128], arg[512], chain[1400], cut[128] = "";
  if (c->ch_layout.order == AV_CHANNEL_ORDER_UNSPEC) av_channel_layout_default(&c->ch_layout, c->ch_layout.nb_channels);
  av_channel_layout_describe(&c->ch_layout, lay, sizeof lay);
  snprintf(arg, sizeof arg, "time_base=1/%d:sample_rate=%d:sample_fmt=%s:channel_layout=%s", c->sample_rate, c->sample_rate, av_get_sample_fmt_name(c->sample_fmt), lay);
  if (len >= 0) snprintf(cut, sizeof cut, ":duration=%.6f", len);
  // A file whose sound starts late keeps its silence, so times stay true.
  snprintf(chain, sizeof chain, "aresample=async=1:first_pts=0,atrim=start=%.6f%s,asetpts=PTS-STARTPTS%s%s,aresample=%d,aformat=sample_fmts=flt:channel_layouts=stereo", from, cut, *fl ? "," : "", fl, rate);
  if (from > 1) snprintf(chain, sizeof chain, "atrim=start=%.6f%s,asetpts=PTS-STARTPTS%s%s,aresample=%d,aformat=sample_fmts=flt:channel_layouts=stereo", from, cut, *fl ? "," : "", fl, rate);
  if (avfilter_graph_create_filter(&src, avfilter_get_by_name("abuffer"), "in", arg, NULL, g) < 0 || avfilter_graph_create_filter(&sink, avfilter_get_by_name("abuffersink"), "out", NULL, NULL, g) < 0) FAIL("cannot set up the sound");
  AVFilterInOut *in = avfilter_inout_alloc(), *ou = avfilter_inout_alloc();
  ou->name = av_strdup("in"); ou->filter_ctx = src; in->name = av_strdup("out"); in->filter_ctx = sink;
  if ((e = avfilter_graph_parse_ptr(g, chain, &in, &ou, NULL)) < 0 || (e = avfilter_graph_config(g, NULL)) < 0) FAIL("ffmpeg refused the sound filter %.200s: %s", fl, av_err2str(e));
  AVPacket *pk = av_packet_alloc();
  AVFrame *a = av_frame_alloc(), *o = av_frame_alloc();
  Sound *out = calloc(1, sizeof *out);
  double base = s->start_time == AV_NOPTS_VALUE ? 0 : s->start_time * av_q2d(s->time_base);
  if (f->start_time != AV_NOPTS_VALUE && f->start_time / 1e6 < base) base = f->start_time / 1e6;
  int done = 0;
  while (!done) {
    e = av_read_frame(f, pk);
    if (e >= 0 && pk->stream_index != st) { av_packet_unref(pk); continue; }
    if (e < 0 && e != AVERROR_EOF) broke_off = 1;
    if (avcodec_send_packet(c, e < 0 ? NULL : pk) == AVERROR(ENOMEM)) broke_off = 1;
    av_packet_unref(pk);
    int got;
    while ((got = avcodec_receive_frame(c, a)) == 0) {
      double t = a->best_effort_timestamp == AV_NOPTS_VALUE ? 0 : a->best_effort_timestamp * av_q2d(s->time_base) - base;
      a->pts = llround(t * c->sample_rate);
      if (len >= 0 && t > from + len + 1) done = 1;
      // The filters say that they have reached the end as soon as they've heard enough.
      int fed = av_buffersrc_add_frame(src, a), out_of = fed < 0 ? 0 : sink_all(sink, o, out);
      if ((fed < 0 && fed != AVERROR_EOF) || out_of < 0) broke_off = 1;
      if (fed < 0 || out_of < 0) { done = 1; break; }
    }
    if (got == AVERROR(ENOMEM)) broke_off = 1;
    if (e < 0) done = 1;
  }
  int last = av_buffersrc_add_frame(src, NULL);
  if ((last < 0 && last != AVERROR_EOF) || (last >= 0 && sink_all(sink, o, out) < 0)) broke_off = 1;
  av_packet_free(&pk); av_frame_free(&a); av_frame_free(&o);
  avfilter_graph_free(&g); avcodec_free_context(&c); avformat_close_input(&f);
  avfilter_inout_free(&in); avfilter_inout_free(&ou);
  free(p); free(fl);
  return H(out);
}

uint64_t scar_audio_len(int64_t h) { return ((Sound *)P(h))->n / 2; }

void scar_audio_take(int64_t h, float *out, size_t n) {
  Sound *s = P(h);
  memcpy(out, s->s, (n < s->n ? n : s->n) * sizeof(float));
  free(s->s); free(s);
}

// ---------------------------------------------------------------- workers

// Counters that parent and children share.
int64_t scar_shared(void) {
  int64_t *m = mmap(NULL, 4096, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
  if (m == MAP_FAILED) FAIL("no shared memory: %s", strerror(errno));
  return H(m);
}
int64_t scar_add(int64_t h, uint32_t slot, int64_t by) { return slot < 512 ? __atomic_fetch_add((int64_t *)P(h) + slot, by, __ATOMIC_SEQ_CST) : -1; }

static pid_t helper[1024]; static int helpers;
// 0 in the child. A child dies with its parent.
int64_t scar_fork(void) {
  fflush(NULL);
  pid_t me = getpid(), p = fork();
  if (p < 0) FAIL("no worker process: %s", strerror(errno));
  if (p == 0) { prctl(PR_SET_PDEATHSIG, SIGTERM); if (getppid() != me) _exit(1); }
  else if (helpers < 1024) helper[helpers++] = p;
  return p;
}
void scar_leave(int32_t code) { fflush(NULL); _exit(code); }

// ---------------------------------------------------------------- the line
// Workers draw, one encoder takes their pictures in order, one reader decodes footage once for everybody.
// An encoder keeps about twenty pictures, so one for each worker would hold most of the memory a render takes.

enum { LANES = 8, SLOTS = 64, SHOWN = 16, PICS = 512, CLIPS = 512, WORKERS = 512 };
typedef struct { int32_t clip, pic; double at; } Shown;
// `nits` is the brightest light the file speaks of. There's no gap between the parts, because kinds are compared byte by byte.
typedef struct { int32_t refs, w, h, format, cw, ch, turn, alpha, range, space, trc, prim, nits, spare; int64_t serial; } Shot;
typedef struct {
  int64_t from, to, draw, enc, read, seg; int32_t closed;
  int64_t hungry; uint64_t used; uint8_t at[SLOTS]; // since when the encoder waits, and which places hold pictures: the lowest free one is taken next
  int64_t ready[SLOTS]; int32_t shows[SLOTS]; Shown shown[SLOTS][SHOWN]; Shot shot[PICS];
} Lane;
typedef struct {
  pthread_mutex_t mu; pthread_cond_t cv[2 * LANES], nap[WORKERS]; // for each lane's encoder and reader, and for each worker
  // The workers that wait, and how many ever drew. Each keeps buffers of its own from its first picture on, so the one that waited least is woken
  // first, and a new one only when the encoders go hungry for `hunger` nanoseconds.
  // Of `warm` workers that keep buffers now, `busy` ones draw, and no more than `limit` may. `joined` counts all that ever drew.
  int32_t idle[WORKERS], idles, workers, warm, enough, busy, limit, joined; uint8_t asleep[WORKERS], drew[WORKERS]; int64_t hunger;
  int32_t dead, lanes, slots, pics, reads; int64_t count, serial; size_t frame, pic, all;
  Lane lane[LANES];
} Line;
static Line *line;
static pid_t first; __attribute__((constructor)) static void note_first(void) { first = getpid(); }
// Whether this process decodes for everybody: the line's reader, or a program that never split up.
static int only_reader(void) { return line || getpid() == first; }
static int lined_up(void) { return line != NULL; }
static int lane_now = -1; static int64_t n_now = -1;
static size_t page_up(size_t n) { return (n + 4095) & ~(size_t)4095; }
static uint8_t *line_same(void) { return (uint8_t *)line + page_up(sizeof(Line)); }
static uint8_t *line_slot(int l, int64_t n) { return line_same() + page_up(line->count + 1) + ((size_t)l * line->slots + line->lane[l].at[n % line->slots]) * line->frame; }
static uint8_t *line_pic(int l, int k) { return line_same() + page_up(line->count + 1) + (size_t)line->lanes * line->slots * line->frame + ((size_t)l * line->pics + k) * line->pic; }
static int64_t line_now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1000000000ll + t.tv_nsec; }
// Waits at `c` for a while. Nobody is woken for nothing: a worker for each picture that can be drawn, the encoder for the one it needs.
static int line_wait(pthread_cond_t *c, int64_t most) {
  int64_t n = line_now() + most;
  struct timespec t = {n / 1000000000, n % 1000000000};
  pthread_cond_timedwait(c, &line->mu, &t);
  return line->dead;
}
#define LOCK pthread_mutex_lock(&line->mu)
#define OPEN pthread_mutex_unlock(&line->mu)
#define ENCODER(l) (2 * (l))
#define READER(l) (1 + 2 * (l))
#define TELL(c) pthread_cond_signal(&line->cv[c])
#define A_WHILE 250000000ll
#define WAIT_FOR(c, ok) while (!(ok)) if (line_wait(&line->cv[c], A_WHILE)) { OPEN; FAIL("another worker stopped"); }

// How far ahead of its encoder a lane is drawn: enough for the workers that are at it.
static int line_ahead(void) {
  int at_it = 0; for (int l = 0; l < line->lanes; l++) at_it += line->lane[l].seg && !line->lane[l].closed;  // x264 may never join the chip
  int n = (line->warm < line->limit ? line->warm : line->limit) / (at_it ? at_it : 1) + 3; return n < line->slots ? n : line->slots; }
// The lane whose next picture is needed soonest, or -1. `open` is set when there's more to come.
static int line_next(int *open) {
  int best = -1; int64_t near = INT64_MAX;
  *open = 0;
  for (int l = 0; l < line->lanes; l++) {
    Lane *a = &line->lane[l];
    while (a->draw < a->to && a->draw > a->from && line_same()[a->draw]) a->draw++;
    if (!a->closed || a->draw < a->to) *open = 1;
    if (a->seg && a->draw < a->to && a->draw < a->enc + line_ahead() && (!line->reads || a->draw < a->read) && a->draw - a->enc < near) best = l, near = a->draw - a->enc;
  }
  return best;
}
// Fifteen milliseconds that encoders waited for pictures earn one more worker.
#define EARNS 15000000ll
static int line_earned(void) {
  if (line->warm >= line->limit) return 0;
  if (line->warm < line->enough) return 1;
  int64_t sum = line->hunger, now = line_now();
  for (int l = 0; l < line->lanes; l++) if (line->lane[l].hungry) sum += now - line->lane[l].hungry;
  return sum >= EARNS;
}
static void line_joined(int id) {
  if (line->warm++ >= line->enough) {
    int64_t now = line_now();
    for (int l = 0; l < line->lanes; l++) if (line->lane[l].hungry) line->hunger += now - line->lane[l].hungry, line->lane[l].hungry = now;
    line->hunger -= EARNS;
    if (line->hunger > 4 * EARNS) line->hunger = 4 * EARNS;
  }
  line->drew[id] = 1; line->joined++;
  for (int l = 0; l < line->lanes; l++) TELL(READER(l));
}
// Wakes a worker when there's something for it.
static void line_wake(void) {
  int open;
  if (!line->idles || line->busy >= line->limit || line_next(&open) < 0) return;
  int id = line->idle[line->idles - 1];
  if (!line->drew[id] && !line_earned()) return;
  line->idles--; line->asleep[id] = 0;
  pthread_cond_signal(&line->nap[id]);
}
static void line_wake_all(void) { while (line->idles) { int id = line->idle[--line->idles]; line->asleep[id] = 0; pthread_cond_signal(&line->nap[id]); } }

// How many workers may draw from now on. A worker that was killed may have held the line for good, and whoever asks here also has to end the render,
// so this doesn't wait for ever.
void scar_line_limit(int32_t n) {
  if (!line) return;
  struct timespec t; clock_gettime(CLOCK_REALTIME, &t); t.tv_sec++;
  if (pthread_mutex_timedlock(&line->mu, &t)) return;
  line->limit = n;
  line_wake();
  for (int l = 0; l < line->lanes; l++) TELL(READER(l));
  OPEN;
}

// `frame` bytes for a drawn picture, `pic` for a decoded one, or 0 without footage. Memory is only taken once it's touched.
int32_t scar_line_open(int32_t lanes, int32_t slots, int64_t count, int64_t frame, int32_t pics, int64_t pic, int32_t jobs) {
  if (lanes < 1 || lanes > LANES || slots < 2 || slots > SLOTS || pics > PICS) FAIL("the line can't be that long");
  frame = page_up(frame); pic = page_up(pic);
  size_t all = page_up(sizeof(Line)) + page_up(count + 1) + (size_t)lanes * (slots * (size_t)frame + pics * (size_t)pic);
  line = mmap(NULL, all, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
  if (line == MAP_FAILED) { line = NULL; FAIL("no shared memory: %s", strerror(errno)); }
  line->lanes = lanes; line->slots = slots; line->count = count; line->frame = frame; line->pics = pics; line->pic = pic; line->reads = pic > 0; line->all = all;
  pthread_mutexattr_t m; pthread_mutexattr_init(&m); pthread_mutexattr_setpshared(&m, PTHREAD_PROCESS_SHARED); pthread_mutex_init(&line->mu, &m);
  pthread_condattr_t c; pthread_condattr_init(&c); pthread_condattr_setpshared(&c, PTHREAD_PROCESS_SHARED); pthread_condattr_setclock(&c, CLOCK_MONOTONIC); for (int i = 0; i < 2 * LANES; i++) pthread_cond_init(&line->cv[i], &c); for (int i = 0; i < WORKERS; i++) pthread_cond_init(&line->nap[i], &c);
  // A worker keeps about ten bytes for every pixel, and one is often enough for plain pages, so the others join when the encoders wait.
  line->enough = lanes + 1; line->limit = jobs;
  return 0;
}
// Picture `n` looks just like the one before.
void scar_line_same(int64_t n) { if (n >= 0 && n < line->count) line_same()[n] = 1; }

// An encoder starts on a stretch.
int32_t scar_line_begin(int32_t l, int64_t from, int64_t to) {
  Lane *a = &line->lane[l];
  LOCK; a->from = a->draw = a->enc = a->read = from; a->to = to; a->seg++; a->used = 0; line_wake(); TELL(READER(l)); OPEN;
  return 0;
}
int32_t scar_line_close(int32_t l) { LOCK; line->lane[l].closed = 1; line_wake_all(); TELL(READER(l)); OPEN; return 0; }

// Whether encoder `l`, which is x264, should take a stretch off the first one, which is the video chip. Drawing comes first, because the chip takes no
// work from the processor: only when workers stand around is there room for x264. 1 when there is, and 0 once there's nothing left to help with.
int32_t scar_line_helps(int32_t l) {
  Lane *a = &line->lane[0];
  LOCK;
  for (int seen = 0, busy = 0;;) {
    if (a->closed) { OPEN; return 0; }
    if (line_wait(&line->cv[ENCODER(l)], 20000000ll)) { OPEN; FAIL("another worker stopped"); }
    // At the start all wait for the first pictures.
    if (a->seg < 2 && a->enc < a->from + 6) continue;
    busy += line->busy;
    if (++seen < 6) continue;
    if (busy * 10 < seen * line->limit * 6) { OPEN; return 1; }
    seen = busy = 0;
  }
}

// A worker asks what to draw next, where the encoder will need it soonest. Below zero: -2 when all is drawn, -1 when something broke.
int64_t scar_line_take(void) {
  static int me = -1;
  LOCK;
  if (me < 0) { if (line->workers == WORKERS) { OPEN; return -2; } me = line->workers++; }
  for (;;) {
    int open, l = line_next(&open);
    // One too many: going away gives its memory back, as long as there are fresh ones to take its place later.
    if (line->drew[me] && line->warm > line->limit && line->workers > line->joined) { line->warm--; line_wake(); OPEN; return -2; }
    if (l >= 0 && line->busy < line->limit && (line->drew[me] || line_earned())) {
      if (!line->drew[me]) line_joined(me);
      Lane *a = &line->lane[l];
      lane_now = l; n_now = a->draw++;
      int at = __builtin_ctzll(~a->used);
      a->used |= 1ull << at; a->at[n_now % line->slots] = at;
      line->busy++;
      line_wake(); OPEN;
      return n_now;
    }
    if (!open) { line_wake_all(); OPEN; return -2; }
    // Those that never drew wait at the bottom.
    line->asleep[me] = 1;
    if (line->drew[me]) line->idle[line->idles++] = me; else { memmove(line->idle + 1, line->idle, line->idles++ * sizeof *line->idle); line->idle[0] = me; }
    while (line->asleep[me]) if (line_wait(&line->nap[me], A_WHILE)) { OPEN; FAIL("another worker stopped"); }
  }
}
// The worker hands its picture over.
int32_t scar_line_give(const uint8_t *px, size_t n) {
  if (n > line->frame) FAIL("the picture is too large");
  memcpy(line_slot(lane_now, n_now), px, n);
  Lane *a = &line->lane[lane_now];
  int s = n_now % line->slots;
  LOCK;
  a->ready[s] = n_now + 1; line->busy--;
  if (line->reads) { for (int i = 0; i < a->shows[s]; i++) a->shot[a->shown[s][i].pic].refs--; a->shows[s] = 0; TELL(READER(lane_now)); }
  if (n_now == a->enc) TELL(ENCODER(lane_now));
  line_wake();
  OPEN;
  return 0;
}

// The reader waits for the encoder's next stretch. 0 when there's none left.
int64_t scar_line_stretch(int32_t l, int64_t seen, int64_t *out, size_t n) {
  Lane *a = &line->lane[l];
  if (n < 2) return -1;
  LOCK; WAIT_FOR(READER(l), a->seg > seen || a->closed);
  int64_t r = a->seg > seen ? a->seg : 0; out[0] = a->from; out[1] = a->to;
  OPEN; return r;
}
// The reader waits until picture `n` is close enough to the encoder.
int32_t scar_line_room(int32_t l, int64_t n) { Lane *a = &line->lane[l]; LOCK; WAIT_FOR(READER(l), n < a->enc + line_ahead()); a->shows[n % line->slots] = 0; OPEN; return 0; }
int32_t scar_line_read(int32_t l, int64_t n) { LOCK; line->lane[l].read = n + 1; line_wake(); OPEN; return 0; }
// Bytes one decoded picture takes, or 0 for files that every worker reads by itself, such as animated WebP.
int64_t scar_video_size(int64_t h) {
  Video *v = P(h);
  if (v->anim) return 0;
  const AVCodecParameters *p = v->f->streams[v->st]->codecpar;
  int w = v->c->width, g = v->c->height, deeper = !(w & 1) && !(g & 1) && only_deeper(p->format, p->color_range, p->color_space, p->color_trc, g);
  return av_image_get_buffer_size(deeper ? AV_PIX_FMT_YUV420P : p->format, w, g, 32);
}
// Decodes what `h` shows at `t` and gives it to picture `n`, as clip `clip` at `at`.
int32_t scar_line_show(int32_t l, int64_t n, int32_t clip, double at, int64_t h, double t) {
  Video *v = P(h); Lane *a = &line->lane[l];
  int s = n % line->slots;
  if (v->anim) return 0;
  int r = video_reach(v, t > 0 ? t : 0);
  if (r < 0) return -1;
  AVFrame *f = v->cur;
  // Extra bits come off here, once for everybody. That's about as quick as copying them, and what's kept is half as large.
  int deeper = !(f->width & 1) && !(f->height & 1) && !v->alpha && only_deeper(f->format, f->color_range, f->colorspace, f->color_trc, f->height);
  enum AVPixelFormat as = deeper ? AV_PIX_FMT_YUV420P : f->format;
  int size = av_image_get_buffer_size(as, f->width, f->height, 32);
  if (size < 0 || (size_t)size > line->pic || a->shows[s] >= SHOWN) return 0;
  int k = v->pic - 1;
  if (r || k < 0) {
    LOCK;
    if (k >= 0) { a->shot[k].refs--; v->pic = 0; }
    for (;;) { for (k = 0; k < line->pics && a->shot[k].refs; k++) {} if (k < line->pics) break; if (line_wait(&line->cv[READER(l)], A_WHILE)) { OPEN; FAIL("another worker stopped"); } }
    Shot *q = &a->shot[k];
    *q = (Shot){1, f->width, f->height, as, v->c->width, v->c->height, v->turn, v->alpha, f->color_range, f->colorspace, f->color_trc, f->color_primaries, (int32_t)(brightest(f) * 100 + 0.5f), 0, ++line->serial};
    OPEN;
    if (deeper) {
      uint8_t *d[4]; int ls[4];
      av_image_fill_arrays(d, ls, line_pic(l, k), as, f->width, f->height, 32);
      fewer_bits_all(d, ls, f, f->width, f->height);
    } else av_image_copy_to_buffer(line_pic(l, k), line->pic, (const uint8_t *const *)f->data, f->linesize, f->format, f->width, f->height, 32);
    v->pic = k + 1;
  }
  LOCK; a->shot[k].refs++; a->shown[s][a->shows[s]++] = (Shown){clip, k, at}; OPEN;
  return 1;
}
// The reader lets go of the picture it kept of a clip. Kept pictures would fill the pool when clips change fast.
void scar_line_drop(int32_t l, int64_t h) { Video *v = P(h); if (v->pic) { LOCK; line->lane[l].shot[v->pic - 1].refs--; v->pic = 0; OPEN; } }
void scar_line_shut(int32_t l, int64_t h) { scar_line_drop(l, h); video_free(P(h)); }

// What turns decoded pictures of one kind into the video's. Clips of the same kind share it, because one for HDR footage keeps about 40 MB.
static Video *converts(const Shot *q) {
  static struct { Shot like; Video *v; } own[4]; static int oldest;
  // How bright a clip is doesn't matter here, since that's looked up for every picture.
  Shot k = *q; k.refs = k.turn = k.nits = 0; k.serial = 0;
  int i = 0;
  while (i < 4 && !(own[i].v && !memcmp(&own[i].like, &k, sizeof k))) i++;
  if (i == 4) {
    i = oldest; oldest = (oldest + 1) % 4;
    video_free(own[i].v);
    if ((own[i].v = calloc(1, sizeof(Video)))) own[i].v->conv = av_frame_alloc();
    own[i].like = k;
  }
  return own[i].v;
}
// The decoded picture of clip `clip` at `at` for the picture being drawn. 1 new, 0 the same as last time, -2 nobody read it.
// `empty` says that `px` doesn't hold the last one any more.
int32_t scar_line_clip(int32_t clip, double at, int32_t empty, uint8_t *px, size_t n, uint8_t *al, size_t an) {
  static int64_t had[CLIPS];
  if (!line || !line->reads || lane_now < 0 || clip < 0 || clip >= CLIPS) return -2;
  Lane *a = &line->lane[lane_now];
  int s = n_now % line->slots;
  // Nobody changes this entry until the picture is handed over.
  for (int i = 0; i < a->shows[s]; i++) if (a->shown[s][i].clip == clip && a->shown[s][i].at == at) {
    int k = a->shown[s][i].pic; Shot q = a->shot[k];
    if (had[clip] == q.serial && !empty) return 0;
    Video *v = converts(&q);
    if (!v) FAIL("out of memory");
    v->turn = q.turn; v->alpha = q.alpha;
    AVFrame *f = av_frame_alloc();
    f->width = q.w; f->height = q.h; f->format = q.format; f->color_range = q.range; f->colorspace = q.space; f->color_trc = q.trc; f->color_primaries = q.prim;
    AVFrameSideData *lit = av_frame_new_side_data(f, AV_FRAME_DATA_CONTENT_LIGHT_LEVEL, sizeof(AVContentLightMetadata));
    if (lit) { memset(lit->data, 0, sizeof(AVContentLightMetadata)); ((AVContentLightMetadata *)lit->data)->MaxCLL = (unsigned)q.nits; }
    av_image_fill_arrays(f->data, f->linesize, line_pic(lane_now, k), q.format, q.w, q.h, 32);
    f->buf[0] = av_buffer_create(f->data[0], line->pic, put_nothing, NULL, AV_BUFFER_FLAG_READONLY);
    int r = video_pixels(v, f, q.cw, q.ch, px, n, al, an);
    av_frame_free(&f);
    had[clip] = r > 0 ? q.serial : 0;
    return r;
  }
  return -2;
}

// The encoder waits for picture `n` and encodes it where it lies.
int32_t scar_line_encode(int32_t l, int64_t n, int64_t h) {
  Enc *e = P(h); Lane *a = &line->lane[l];
  size_t size = (size_t)e->w * e->h * 3 / 2;
  const uint8_t *same = line_same(), *px;
  static uint8_t *held;  // the encoder can change between two pictures that look the same
  int own = !(n > a->from && same[n]);
  if (!own) px = held;
  else {
    LOCK;
    if (a->ready[n % line->slots] != n + 1) {
      a->hungry = line_now();
      // Looks up often, so that workers join in when pictures take long.
      while (a->ready[n % line->slots] != n + 1) { if (line_wait(&line->cv[ENCODER(l)], line->warm < line->workers ? EARNS : A_WHILE)) { OPEN; FAIL("another worker stopped"); } line_wake(); }
      line->hunger += line_now() - a->hungry; a->hungry = 0;
    }
    OPEN;
    px = line_slot(l, n);
    if (n + 1 < a->to && same[n + 1]) { if (!held && !(held = malloc(size))) FAIL("out of memory"); memcpy(held, px, size); }
  }
  int r = scar_enc_frame(h, px, size, NULL, 0, n);
  LOCK; a->enc = n + 1; if (own) a->used &= ~(1ull << a->at[n % line->slots]); line_wake(); if (line->reads) TELL(READER(l)); OPEN;
  return r;
}

// Whether a worker was stopped because the memory ran out.
static int starved;
int32_t scar_starved(void) { return starved; }
// Waits for every worker. The number that failed.
int32_t scar_gather(void) {
  int s, bad = 0;
  pid_t p;
  starved = 0;
  while ((p = waitpid(-1, &s, 0)) > 0 || errno == EINTR) if (p > 0 && !(WIFEXITED(s) && WEXITSTATUS(s) == 0)) { bad++; if (WIFSIGNALED(s) && WTERMSIG(s) == SIGKILL && scar_out_of_memory()) starved = 1; if (line && bad == 1) for (int i = 0; i < helpers; i++) kill(helper[i], SIGTERM); }
  scar_load_rest();
  if (line) { munmap(line, line->all); line = NULL; }
  helpers = 0;
  return bad;
}

// Those this program may use, which can be fewer than the computer has.
uint32_t scar_cores(void) { cpu_set_t s; if (!sched_getaffinity(0, sizeof s, &s) && CPU_COUNT(&s) > 0) return CPU_COUNT(&s); long n = sysconf(_SC_NPROCESSORS_ONLN); return n > 0 ? n : 1; }
int64_t scar_me(void) { return getpid(); }
double scar_clock(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }

int64_t scar_number_in(const char *path, const char *key) {
  char line[256];
  int64_t v = -1;
  FILE *f = fopen(path, "r");
  if (!f) return -1;
  while (fgets(line, sizeof line, f)) {
    if (!key) { v = strncmp(line, "max", 3) ? atoll(line) : INT64_MAX; break; }
    if (!strncmp(line, key, strlen(key))) { v = atoll(line + strlen(key)); break; }
  }
  fclose(f);
  return v;
}

// Bytes this program can still use: what the machine has free, or what its container or control group allows, whichever is less.
int64_t scar_memory(void) {
  int64_t least = scar_number_in("/proc/meminfo", "MemAvailable:") * 1024;
  if (least <= 0) return INT64_MAX;
  char own[400] = "";
  FILE *f = fopen("/proc/self/cgroup", "r");
  if (f) { char line[400]; while (fgets(line, sizeof line, f)) if (!strncmp(line, "0::", 3)) { line[strcspn(line, "\n")] = 0; snprintf(own, sizeof own, "%s", line + 3); } fclose(f); }
  // Every group above counts too.
  for (;;) {
    char p[520];
    snprintf(p, sizeof p, "/sys/fs/cgroup%s/memory.max", own);
    int64_t most = scar_number_in(p, NULL);
    if (most > 0 && most < INT64_MAX) {
      snprintf(p, sizeof p, "/sys/fs/cgroup%s/memory.current", own);
      int64_t used = scar_number_in(p, NULL);
      snprintf(p, sizeof p, "/sys/fs/cgroup%s/memory.stat", own);
      int64_t files = scar_number_in(p, "inactive_file ");
      int64_t left = most - (used > 0 ? used : 0) + (files > 0 ? files : 0);
      if (left < least) least = left > 0 ? left : 0;
    }
    char *cut = strrchr(own, '/');
    if (!cut || !own[0]) break;
    *cut = 0;
  }
  return least;
}

void scar_unlink(const uint8_t *path, size_t n) { char *p = text_of(path, n); if (remove(p)) { /* already gone */ } free(p); }

// ---------------------------------------------------------------- preview server, for this computer only

#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
static int door = -1, caller = -1;

// Sixteen random letters, so only who started the preview can open it.
int32_t scar_secret(uint8_t *out, size_t n) {
  if (getentropy(out, n > 256 ? 256 : n)) FAIL("no random numbers: %s", strerror(errno));
  for (size_t i = 0; i < n; i++) out[i] = "abcdefghijklmnopqrstuvwxyz234567"[out[i] & 31];
  return 0;
}

int32_t scar_serve(uint32_t port) {
  signal(SIGPIPE, SIG_IGN);
  int on = 1;
  struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(port), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
  door = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0);
  setsockopt(door, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
  if (door < 0 || bind(door, (struct sockaddr *)&a, sizeof a) || listen(door, 16)) FAIL("cannot listen on port %u: %s", port, strerror(errno));
  return 0;
}

// Waits for a request and returns the path it asks for.
int64_t scar_request(uint8_t *out, size_t cap) {
  for (;;) {
    caller = accept4(door, NULL, NULL, SOCK_CLOEXEC);
    if (caller < 0) { if (errno == EINTR) continue; FAIL("the preview stopped: %s", strerror(errno)); }
    struct timeval t = {.tv_sec = 2};
    setsockopt(caller, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
    char b[4096];
    size_t n = 0;
    while (n < sizeof b - 1) {
      ssize_t r = recv(caller, b + n, sizeof b - 1 - n, 0);
      if (r <= 0) break;
      n += r; b[n] = 0;
      if (strstr(b, "\r\n\r\n")) break;
    }
    b[n] = 0;
    char *p = strncmp(b, "GET ", 4) ? NULL : b + 4, *e = p ? strchr(p, ' ') : NULL;
    if (e && (size_t)(e - p) <= cap) { memcpy(out, p, e - p); return e - p; }
    close(caller);
  }
}

void scar_reply(const uint8_t *kind, size_t kn, const uint8_t *body, size_t n) {
  char h[300];
  int k = snprintf(h, sizeof h, "HTTP/1.1 %s\r\nContent-Type: %.*s\r\nContent-Length: %zu\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", kn ? "200 OK" : "404 Not Found", (int)(kn ? kn : 10), kn ? (const char *)kind : "text/plain", n);
  const struct { const char *p; size_t n; } part[2] = {{h, k}, {(const char *)body, n}};
  for (int i = 0; i < 2; i++) for (size_t at = 0; at < part[i].n;) {
    ssize_t r = send(caller, part[i].p + at, part[i].n - at, 0);
    if (r <= 0) { close(caller); return; }
    at += r;
  }
  close(caller);
}
