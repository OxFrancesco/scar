// What the edit command asks ffmpeg by itself: what a file holds, and photographs turned the way the camera was held.
#define _GNU_SOURCE
#include <limits.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/display.h>
#include <libavutil/pixdesc.h>
#include <libswscale/swscale.h>

// Blotion's own way to open a file, with its rules about what may be opened.
int blot_open_media(AVFormatContext **f, const char *p);

static _Thread_local char why[512];
#define FAIL(...) do { snprintf(why, sizeof why, __VA_ARGS__); return -1; } while (0)

uint64_t edit_why(uint8_t *out, size_t n) { size_t k = strlen(why); if (k > n) k = n; memcpy(out, why, k); return k; }

static char *text_of(const uint8_t *s, size_t n) { char *t = malloc(n + 1); if (t) { memcpy(t, s, n); t[n] = 0; } return t; }
static int is_picture(const AVFormatContext *f) { const char *n = f->iformat->name; size_t k = strlen(n); return !strcmp(n, "image2") || (k > 5 && !strcmp(n + k - 5, "_pipe")); }
static int64_t micro(int64_t t, AVRational b) { return av_rescale_q(t, b, (AVRational){1, 1000000}); }
static int quarter(const int32_t *m) { double d = av_display_rotation_get(m); return isnan(d) ? 0 : ((int)lround(-d / 90.0) % 4 + 4) % 4; }

// Whether the head of the file says all that a timeline needs. Asking ffmpeg for the rest decodes a picture, which takes forty times as long.
static int says_enough(AVFormatContext *f) {
  if (strncmp(f->iformat->name, "mov,", 4)) return 0;
  int64_t first = INT64_MAX;
  for (unsigned i = 0; i < f->nb_streams; i++) {
    const AVStream *s = f->streams[i]; const AVCodecParameters *c = s->codecpar;
    if (c->codec_type != AVMEDIA_TYPE_VIDEO && c->codec_type != AVMEDIA_TYPE_AUDIO) continue;
    if (s->start_time == AV_NOPTS_VALUE || s->duration == AV_NOPTS_VALUE) return 0;
    // These never carry transparency that Blotion could show.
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
// than Blotion counts the sound from, channels and sample rate. Times are in microseconds. `names` gets the codecs, one a line. `all`
// asks for everything. Without it HDR and the finest frame rate can be missing.
int32_t edit_probe(const uint8_t *path, size_t pn, int32_t all, int64_t *out, size_t n, uint8_t *names, size_t room) {
  if (n < 15) FAIL("no room for the answer");
  memset(out, 0, n * sizeof *out);
  char *p = text_of(path, pn);
  AVFormatContext *f = NULL;
  int e = blot_open_media(&f, p);
  if (e >= 0 && (all || !says_enough(f))) e = avformat_find_stream_info(f, NULL);
  if (e < 0) { snprintf(why, sizeof why, "%s", av_err2str(e)); avformat_close_input(&f); free(p); return -1; }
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
    out[0] = turn & 1 ? h : w; out[1] = turn & 1 ? w : h; out[2] = turn; out[3] = 1;
    out[5] = (d && (d->flags & AV_PIX_FMT_FLAG_ALPHA)) || (t && t->value[0] == '1');
    out[6] = is_picture(f);
    out[7] = c->color_trc == AVCOL_TRC_SMPTE2084 || c->color_trc == AVCOL_TRC_ARIB_STD_B67;
    // Matroska only says how long the whole file is.
    out[8] = s->duration != AV_NOPTS_VALUE ? micro(s->duration, s->time_base) : whole - (s->start_time == AV_NOPTS_VALUE || !whole ? 0 : micro(s->start_time, s->time_base) - begin);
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

// The quarter turns a photograph asks for, 0 to 3, and whether it's mirrored. Newer ffmpegs hand over a matrix, older ones the EXIF number.
static int photo_turn(const AVFrame *o, const AVCodecParameters *c, int *flip) {
  const AVFrameSideData *m = av_frame_get_side_data(o, AV_FRAME_DATA_DISPLAYMATRIX);
  const AVPacketSideData *q = av_packet_side_data_get(c->coded_side_data, c->nb_coded_side_data, AV_PKT_DATA_DISPLAYMATRIX);
  const int32_t *x = m ? (const int32_t *)m->data : q ? (const int32_t *)q->data : NULL;
  *flip = 0;
  if (x) {
    int32_t y[9]; memcpy(y, x, sizeof y);
    if ((double)y[0] * y[4] - (double)y[1] * y[3] < 0) { *flip = 1; y[0] = -y[0]; y[3] = -y[3]; }
    return quarter(y);
  }
  AVDictionaryEntry *t = av_dict_get(o->metadata, "Orientation", NULL, 0);
  static const int turns[9] = {0, 0, 0, 2, 2, 3, 1, 1, 3}, flips[9] = {0, 0, 1, 0, 1, 1, 0, 1, 0};
  int k = t ? atoi(t->value) : 0;
  if (k < 1 || k > 8) return 0;
  *flip = flips[k];
  return turns[k];
}

// Reads a still picture upright, as RGBA, no larger than it takes to cover `mw` by `mh`. `size` gets its width and height as kept, then as stored.
int64_t edit_photo(const uint8_t *path, size_t pn, int32_t mw, int32_t mh, int32_t *size, size_t sn) {
  if (sn < 4) FAIL("no room for the answer");
  char *p = text_of(path, pn);
  AVFormatContext *f = NULL; AVCodecContext *c = NULL; const AVCodec *d = NULL;
  AVPacket *k = av_packet_alloc(); AVFrame *o = av_frame_alloc();
  int e = blot_open_media(&f, p), st = -1, got = 0;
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
    int flip, turn = photo_turn(o, f->streams[st]->codecpar, &flip), side = turn & 1;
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
