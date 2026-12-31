// The computer's own video chip, spoken to through the kernel (V4L2, a stateful encoder). ffmpeg's `v4l2m2m` can do that too, but it has no way to
// ask for a quality, and it makes files without their settings up front. Made for Apple's encoder in M1 and later. Any other that takes NV12 and a
// constant quality works the same way. One that doesn't isn't used.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/utsname.h>
#include <unistd.h>
#include <linux/videodev2.h>
#if defined __aarch64__
#include <arm_neon.h>
#elif defined __SSE2__
#include <emmintrin.h>
#endif

#include "keep.h"
#include "chip.h"

#define FAIL(...) do { scar_say(__VA_ARGS__); return -1; } while (0)
#define IN V4L2_BUF_TYPE_VIDEO_OUTPUT_MPLANE    // pictures, which the kernel calls output
#define OUT V4L2_BUF_TYPE_VIDEO_CAPTURE_MPLANE  // the video

enum { MOST = 8, PATIENCE = 5000 };
struct Chip {
  int fd, w, h, stride, tall, ins, outs, sent, free_in[MOST], frees, over, begun, gone;
  size_t in_size[MOST], out_size[MOST];
  uint8_t *in[MOST], *out[MOST];
  uint32_t kind;
};

static int ask(int fd, unsigned long what, void *with) { int r; do r = ioctl(fd, what, with); while (r < 0 && errno == EINTR); return r; }
static int has_format(int fd, uint32_t type, uint32_t f) { for (struct v4l2_fmtdesc d = {.type = type}; !ask(fd, VIDIOC_ENUM_FMT, &d); d.index++) if (d.pixelformat == f) return 1; return 0; }
static int has_control(int fd, uint32_t id) { struct v4l2_queryctrl q = {.id = id}; return !ask(fd, VIDIOC_QUERYCTRL, &q) && !(q.flags & V4L2_CTRL_FLAG_DISABLED); }
static int set(int fd, uint32_t id, int v) { struct v4l2_ext_control c = {.id = id, .value = v}; struct v4l2_ext_controls all = {.which = V4L2_CTRL_WHICH_CUR_VAL, .count = 1, .controls = &c}; return ask(fd, VIDIOC_S_EXT_CTRLS, &all); }

// An encoder for `kind`, open, or -1.
static int find(uint32_t kind) {
  char path[32];
  for (int i = 0; i < 64; i++) {
    snprintf(path, sizeof path, "/dev/video%d", i);
    int fd = open(path, O_RDWR | O_NONBLOCK | O_CLOEXEC);
    if (fd < 0) continue;
    struct v4l2_capability c = {0};
    if (!ask(fd, VIDIOC_QUERYCAP, &c)) {
      uint32_t can = c.capabilities & V4L2_CAP_DEVICE_CAPS ? c.device_caps : c.capabilities;
      if (can & V4L2_CAP_VIDEO_M2M_MPLANE && has_format(fd, OUT, kind) && has_format(fd, IN, V4L2_PIX_FMT_NV12) && has_control(fd, V4L2_CID_MPEG_VIDEO_CONSTANT_QUALITY)) return fd;
    }
    close(fd);
  }
  return -1;
}

static int buffers(Chip *c, uint32_t type, int want, uint8_t **at, size_t *size) {
  struct v4l2_requestbuffers r = {.count = want, .type = type, .memory = V4L2_MEMORY_MMAP};
  if (ask(c->fd, VIDIOC_REQBUFS, &r) < 0 || !r.count) return -1;
  int n = r.count < MOST ? (int)r.count : MOST;
  for (int i = 0; i < n; i++) {
    struct v4l2_plane p[VIDEO_MAX_PLANES] = {0};
    struct v4l2_buffer b = {.type = type, .memory = V4L2_MEMORY_MMAP, .index = i, .m.planes = p, .length = VIDEO_MAX_PLANES};
    if (ask(c->fd, VIDIOC_QUERYBUF, &b) < 0) return -1;
    void *m = mmap(NULL, p[0].length, PROT_READ | PROT_WRITE, MAP_SHARED, c->fd, p[0].m.mem_offset);
    if (m == MAP_FAILED) return -1;
    at[i] = m; size[i] = p[0].length;
  }
  return n;
}
static int give_out(Chip *c, int i) {
  struct v4l2_plane p = {.length = c->out_size[i]};
  struct v4l2_buffer b = {.type = OUT, .memory = V4L2_MEMORY_MMAP, .index = i, .m.planes = &p, .length = 1};
  return ask(c->fd, VIDIOC_QBUF, &b);
}

void chip_close(Chip *c) {
  if (!c) return;
  int t = IN; ask(c->fd, VIDIOC_STREAMOFF, &t); t = OUT; ask(c->fd, VIDIOC_STREAMOFF, &t);
  for (int i = 0; i < MOST; i++) { if (c->in[i]) munmap(c->in[i], c->in_size[i]); if (c->out[i]) munmap(c->out[i], c->out_size[i]); }
  close(c->fd);
  free(c);
}

Chip *chip_open(int h265, int w, int h, int fps, int every, const ChipWish *wish) {
  uint32_t kind = h265 ? V4L2_PIX_FMT_HEVC : V4L2_PIX_FMT_H264;
  int fd = find(kind);
  if (fd < 0) { scar_say("no video chip here can encode this"); return NULL; }
  Chip *c = calloc(1, sizeof *c);
  c->fd = fd; c->w = w; c->h = h; c->kind = kind;
#define OR(ok, what) if (!(ok)) { scar_say("the video chip refused %s: %s", what, strerror(errno)); chip_close(c); return NULL; }
  struct v4l2_format o = {.type = OUT};
  o.fmt.pix_mp = (struct v4l2_pix_format_mplane){.width = w, .height = h, .pixelformat = kind, .num_planes = 1};
  // Room for a picture that hardly gets smaller.
  o.fmt.pix_mp.plane_fmt[0].sizeimage = (size_t)w * h * 3 / 2 + (1 << 16);
  OR(!ask(fd, VIDIOC_S_FMT, &o) && o.fmt.pix_mp.pixelformat == kind, "this codec");
  struct v4l2_format i = {.type = IN};
  i.fmt.pix_mp = (struct v4l2_pix_format_mplane){.width = w, .height = h, .pixelformat = V4L2_PIX_FMT_NV12, .num_planes = 1, .field = V4L2_FIELD_NONE,
    .colorspace = V4L2_COLORSPACE_REC709, .xfer_func = V4L2_XFER_FUNC_709, .ycbcr_enc = V4L2_YCBCR_ENC_709, .quantization = V4L2_QUANTIZATION_LIM_RANGE};
  OR(!ask(fd, VIDIOC_S_FMT, &i) && i.fmt.pix_mp.pixelformat == V4L2_PIX_FMT_NV12 && i.fmt.pix_mp.num_planes == 1, "these pixels");
  c->stride = i.fmt.pix_mp.plane_fmt[0].bytesperline; c->tall = i.fmt.pix_mp.height;
  errno = EINVAL;
  OR(c->stride >= w && c->tall >= h && (int)i.fmt.pix_mp.width >= w && (size_t)c->stride * c->tall * 3 / 2 <= i.fmt.pix_mp.plane_fmt[0].sizeimage, "this size");
  if ((int)i.fmt.pix_mp.width != w || c->tall != h) {
    struct v4l2_selection s = {.type = V4L2_BUF_TYPE_VIDEO_OUTPUT, .target = V4L2_SEL_TGT_CROP, .r = {0, 0, w, h}};
    OR(!ask(fd, VIDIOC_S_SELECTION, &s) && (int)s.r.width == w && (int)s.r.height == h, "this size");
  }
  struct v4l2_streamparm rate = {.type = IN};
  rate.parm.output.timeperframe = (struct v4l2_fract){every, fps};
  ask(fd, VIDIOC_S_PARM, &rate);  // only a bitrate depends on it
  if (!h265) set(fd, V4L2_CID_MPEG_VIDEO_H264_PROFILE, V4L2_MPEG_VIDEO_H264_PROFILE_HIGH);
  // Pictures that wait for later ones save next to nothing here, and without them each comes out at once.
  if (has_control(fd, V4L2_CID_MPEG_VIDEO_B_FRAMES)) OR(!set(fd, V4L2_CID_MPEG_VIDEO_B_FRAMES, 0), "pictures in order");
  OR(!set(fd, V4L2_CID_MPEG_VIDEO_GOP_SIZE, wish->gop), "this distance between keyframes");
  if (wish->bitrate > 0) { OR(!set(fd, V4L2_CID_MPEG_VIDEO_BITRATE_MODE, V4L2_MPEG_VIDEO_BITRATE_MODE_VBR) && !set(fd, V4L2_CID_MPEG_VIDEO_BITRATE, wish->bitrate), "this bitrate"); }
  else OR(!set(fd, V4L2_CID_MPEG_VIDEO_BITRATE_MODE, V4L2_MPEG_VIDEO_BITRATE_MODE_CQ) && !set(fd, V4L2_CID_MPEG_VIDEO_CONSTANT_QUALITY, wish->quality), "this quality");
  OR((c->ins = buffers(c, IN, 4, c->in, c->in_size)) > 0 && (c->outs = buffers(c, OUT, 4, c->out, c->out_size)) > 0, "memory");
  for (int k = 0; k < c->outs; k++) OR(!give_out(c, k), "memory");
  for (int k = 0; k < c->ins; k++) c->free_in[c->frees++] = k;
  // It takes one video at a time. Here is where a second one hears about it.
  int t = OUT; OR(!ask(fd, VIDIOC_STREAMON, &t), "to start, so another program may be using it");
  t = IN; OR(!ask(fd, VIDIOC_STREAMON, &t), "to start, so another program may be using it");
  return c;
#undef OR
}

// Takes back what the chip is done with. Hands every piece of video to `sink`. With `wait`, stays until there's something.
static int turn(Chip *c, int wait, ChipSink sink, void *with) {
  int got = 0;
  for (;;) {
    struct v4l2_plane p[VIDEO_MAX_PLANES] = {0};
    struct v4l2_buffer b = {.type = IN, .memory = V4L2_MEMORY_MMAP, .m.planes = p, .length = VIDEO_MAX_PLANES};
    while (!ask(c->fd, VIDIOC_DQBUF, &b)) { c->free_in[c->frees++] = b.index; got = 1; b.length = VIDEO_MAX_PLANES; }
    if (errno != EAGAIN && errno != EPIPE) FAIL("the video chip lost a picture: %s", strerror(errno));
    memset(p, 0, sizeof p);
    b = (struct v4l2_buffer){.type = OUT, .memory = V4L2_MEMORY_MMAP, .m.planes = p, .length = VIDEO_MAX_PLANES};
    while (!c->over && !ask(c->fd, VIDIOC_DQBUF, &b)) {
      got = 1;
      if (b.flags & V4L2_BUF_FLAG_ERROR) FAIL("the video chip failed on a picture");
      size_t from = p[0].data_offset, n = p[0].bytesused > from ? p[0].bytesused - from : 0;
      if (n) { c->gone++; if (sink(with, c->out[b.index] + from, n, b.timestamp.tv_sec, (b.flags & V4L2_BUF_FLAG_KEYFRAME) != 0) < 0) return -1; }
      if (b.flags & V4L2_BUF_FLAG_LAST) { c->over = 1; break; }
      if (give_out(c, b.index) < 0) FAIL("the video chip stopped: %s", strerror(errno));
      b.length = VIDEO_MAX_PLANES;
    }
    if (!c->over && errno == EPIPE) c->over = 1;
    else if (!c->over && errno != EAGAIN) FAIL("the video chip stopped: %s", strerror(errno));
    if (got || !wait || c->over) return 0;
    struct pollfd f = {c->fd, POLLIN | POLLOUT, 0};
    int r = poll(&f, 1, PATIENCE);
    if (r == 0) FAIL("the video chip doesn't answer");
    if (r < 0 && errno != EINTR) FAIL("the video chip stopped: %s", strerror(errno));
  }
}

static void side_by_side(uint8_t *d, const uint8_t *u, const uint8_t *v, int n) {
  int i = 0;
#if defined __aarch64__
  for (; i + 16 <= n; i += 16) vst2q_u8(d + 2 * i, ((uint8x16x2_t){{vld1q_u8(u + i), vld1q_u8(v + i)}}));
#elif defined __SSE2__
  for (; i + 16 <= n; i += 16) {
    __m128i a = _mm_loadu_si128((const __m128i *)(u + i)), b = _mm_loadu_si128((const __m128i *)(v + i));
    _mm_storeu_si128((__m128i *)(d + 2 * i), _mm_unpacklo_epi8(a, b)); _mm_storeu_si128((__m128i *)(d + 2 * i + 16), _mm_unpackhi_epi8(a, b));
  }
#endif
  for (; i < n; i++) d[2 * i] = u[i], d[2 * i + 1] = v[i];
}

int chip_frame(Chip *c, const uint8_t *px, int64_t pts, ChipSink sink, void *with) {
  if (turn(c, 0, sink, with) < 0) return -1;
  while (!c->frees && !c->over) if (turn(c, 1, sink, with) < 0) return -1;
  if (c->over) FAIL("the video chip stopped too early");
  int k = c->free_in[--c->frees], w = c->w, h = c->h;
  uint8_t *d = c->in[k];
  const uint8_t *u = px + (size_t)w * h, *v = u + (size_t)w * h / 4;
  if (c->stride == w) memcpy(d, px, (size_t)w * h); else for (int y = 0; y < h; y++) memcpy(d + (size_t)y * c->stride, px + (size_t)y * w, w);
  d += (size_t)c->stride * c->tall;
  for (int y = 0; y < h / 2; y++) side_by_side(d + (size_t)y * c->stride, u + (size_t)y * (w / 2), v + (size_t)y * (w / 2), w / 2);
  struct v4l2_plane p = {.length = c->in_size[k], .bytesused = (size_t)c->stride * c->tall * 3 / 2};
  struct v4l2_buffer b = {.type = IN, .memory = V4L2_MEMORY_MMAP, .index = k, .m.planes = &p, .length = 1, .field = V4L2_FIELD_NONE, .timestamp = {.tv_sec = pts}};
  if (ask(c->fd, VIDIOC_QBUF, &b) < 0) FAIL("the video chip refused a picture: %s", strerror(errno));
  c->sent++;
  return 0;
}

int chip_end(Chip *c, ChipSink sink, void *with) {
  struct v4l2_encoder_cmd stop = {.cmd = V4L2_ENC_CMD_STOP};
  if (c->sent) {
    if (ask(c->fd, VIDIOC_ENCODER_CMD, &stop) < 0) FAIL("the video chip can't finish: %s", strerror(errno));
    while (!c->over) if (turn(c, 1, sink, with) < 0) return -1;
  }
  if (c->gone != c->sent) FAIL("the video chip gave back %d of %d pictures", c->gone, c->sent);
  return 0;
}

// A number for the chip's encoder. It's a part of the kernel, so another version of that may make other pieces of the same video.
int64_t scar_chip_mark(void) {
  struct v4l2_capability c = {0}; struct utsname u = {0};
  int fd = find(V4L2_PIX_FMT_H264);
  if (fd >= 0) { ask(fd, VIDIOC_QUERYCAP, &c); close(fd); }
  uname(&u);
  uint64_t v = 1469598103934665603u;
  const uint8_t *b[] = {c.driver, c.card, (const uint8_t *)&c.version, (const uint8_t *)u.release, (const uint8_t *)u.version};
  const size_t n[] = {sizeof c.driver, sizeof c.card, sizeof c.version, sizeof u.release, sizeof u.version};
  for (int i = 0; i < 5; i++) for (size_t k = 0; k < n[i]; k++) v = (v ^ b[i][k]) * 1099511628211u;
  return v >> 1;
}

// Whether there's a chip for it that's free, for as long as this program runs: whoever asks first keeps it, so two renders don't meet later.
int chip_free(int h265, int w, int h) {
  static int mine = -1;
  if (mine < 0) {
    int fd = find(h265 ? V4L2_PIX_FMT_HEVC : V4L2_PIX_FMT_H264);
    if (fd < 0) return 0;
    if (flock(fd, LOCK_EX | LOCK_NB)) { close(fd); return 0; }
    mine = fd;
  }
  ChipWish plain = {.quality = 50, .gop = 30};
  Chip *c = chip_open(h265, w, h, 30, 1, &plain);
  if (!c) return 0;
  chip_close(c);
  return 1;
}
