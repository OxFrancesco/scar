// Sets type with FreeType and HarfBuzz. It knows nothing of ffmpeg, workers or disks, so the web editor builds this same file for the browser.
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
#include <hb-ot.h>

// From native.c, or from web/core/shelf.c in a browser: why the last call failed, and the path to open for a font, or null when it may not be opened.
void scar_say(const char *format, ...) __attribute__((format(printf, 1, 2)));
char *scar_checked_font(const uint8_t *path, size_t n);

#define FAIL(...) do { scar_say(__VA_ARGS__); return -1; } while (0)
#define P(h) ((void *)(intptr_t)(h))
#define H(p) ((int64_t)(intptr_t)(p))

static FT_Library ft;
typedef struct { FT_Face face; hb_font_t *hb; double size, weight, optical, slant, bold; double set; char tune[256], had[128]; hb_feature_t tags[24]; unsigned count; int back; } Face;

// The browser's FreeType can't read the PNGs in a font of pictures, nor say how large they are. There HarfBuzz does, out of the same table.
#ifdef __wasm__
#define PNGLESS(f) (!FT_IS_SCALABLE((f)->face) && FT_HAS_FIXED_SIZES((f)->face))
#else
#define PNGLESS(f) 0
#endif

int64_t scar_font_open(const uint8_t *path, size_t n) {
  if (!ft && FT_Init_FreeType(&ft)) FAIL("FreeType would not start");
  char *p = scar_checked_font(path, n); if (!p) return -1;
  Face *f = calloc(1, sizeof *f);
  if (FT_New_Face(ft, p, 0, &f->face)) FAIL("cannot open font %.300s", p);
  free(p);
  f->hb = hb_ft_font_create_referenced(f->face);
  hb_ft_font_set_load_flags(f->hb, FT_IS_SCALABLE(f->face) ? FT_LOAD_NO_HINTING | FT_LOAD_NO_BITMAP : FT_LOAD_COLOR);
  if (PNGLESS(f)) hb_ot_font_set_funcs(f->hb);
  return H(f);
}

// Size in pixels, and a weight for fonts that hold a range of them.
static void face_set(Face *f, double size, double weight) {
  double optical = f->optical > 0 ? f->optical : size;
  const char *axes = strchr(f->tune, '|');
  axes = axes ? axes + 1 : "";
  if (f->size == size && f->weight == weight && f->set == optical && !strcmp(f->had, axes)) return;
  if (!FT_IS_SCALABLE(f->face) && FT_HAS_FIXED_SIZES(f->face)) FT_Select_Size(f->face, f->face->num_fixed_sizes - 1);
  if (FT_IS_SCALABLE(f->face)) FT_Set_Char_Size(f->face, 0, (FT_F26Dot6)lround(size * 64), 72, 72);
  FT_MM_Var *mm = NULL;
  hb_variation_t set[16];
  unsigned sets = 0;
  if ((weight > 0 || *axes || *f->had) && FT_HAS_MULTIPLE_MASTERS(f->face) && !FT_Get_MM_Var(f->face, &mm)) {
    FT_Fixed at[16];
    for (FT_UInt i = 0; i < mm->num_axis && i < 16; i++) {
      FT_Var_Axis *x = &mm->axis[i];
      at[i] = x->def;
      double v = x->tag == FT_MAKE_TAG('w', 'g', 'h', 't') && weight > 0 ? weight : x->tag == FT_MAKE_TAG('o', 'p', 's', 'z') ? optical : x->def / 65536.0;
      // An axis asked for by name, as in `wdth=80,`.
      char tag[6] = {(char)(x->tag >> 24), (char)(x->tag >> 16), (char)(x->tag >> 8), (char)x->tag, '=', 0};
      const char *own = strstr(axes, tag);
      if (own) v = strtod(own + 5, NULL);
      FT_Fixed w = (FT_Fixed)(v * 65536);
      at[i] = w < x->minimum ? x->minimum : w > x->maximum ? x->maximum : w;
      set[sets++] = (hb_variation_t){(hb_tag_t)x->tag, (float)(at[i] / 65536.0)};
    }
    FT_Set_Var_Design_Coordinates(f->face, mm->num_axis, at);
    FT_Done_MM_Var(ft, mm);
  }
  hb_ft_font_changed(f->hb);
  if (PNGLESS(f)) { int k = f->face->size->metrics.y_ppem * 64; hb_font_set_scale(f->hb, k, k); }
  // HarfBuzz 10 gets the space between letters of another weight out of what FreeType tells it. Newer ones don't, and a line would be wider in the browser.
  if (sets) hb_font_set_variations(f->hb, set, sets);
  f->size = size; f->weight = weight; f->set = optical;
  snprintf(f->had, sizeof f->had, "%s", axes);
}

// Font features in HarfBuzz's words, then a bar and axes: `tnum=1,ss01=1,|wdth=80,`. `back` shapes from right to left.
int32_t scar_tune(int64_t h, const uint8_t *s, size_t n, int32_t back) {
  Face *f = P(h);
  f->back = back;
  if (n >= sizeof f->tune) n = sizeof f->tune - 1;
  if (strlen(f->tune) == n && !memcmp(f->tune, s, n)) return 0;
  memcpy(f->tune, s, n); f->tune[n] = 0; f->count = 0;
  for (char *p = f->tune; *p && *p != '|' && f->count < 24;) {
    size_t k = strcspn(p, ",|");
    if (k && hb_feature_from_string(p, (int)k, &f->tags[f->count])) f->count++;
    p += k; if (*p == ',') p++;
  }
  return 0;
}

// How much a font that only holds pictures at one size has to grow. 1 for the others.
static double face_scale(Face *f, double size) { return FT_IS_SCALABLE(f->face) || !f->face->size->metrics.y_ppem ? 1 : size / f->face->size->metrics.y_ppem; }

// What the next calls draw with: the optical size (0 for the real one), a lean for fonts without an italic, and extra weight for fonts without a bold.
int32_t scar_dress(int64_t h, double optical, double slant, double bold) {
  Face *f = P(h);
  f->optical = optical; f->slant = slant; f->bold = bold;
  return 0;
}
static void face_dress(Face *f, double size) {
  FT_Outline *o = &f->face->glyph->outline;
  // As thick as browsers make it: a 24th of a small size, a 32nd of a large one.
  if (f->bold > 0) { double k = size <= 9 ? 1.0 / 24 : size >= 36 ? 1.0 / 32 : 1.0 / 24 + (size - 9) / 27 * (1.0 / 32 - 1.0 / 24), g = size * k * 64; FT_Outline_Embolden(o, lround(g)); FT_Outline_Translate(o, -lround(g / 2), -lround(g / 2)); }
  if (f->slant > 0) { FT_Matrix m = {65536, (FT_Fixed)(f->slant * 65536), 0, 65536}; FT_Outline_Transform(o, &m); }
}

// Ascent and descent in pixels.
int32_t scar_font_box(int64_t h, double size, double weight, double *out, size_t n) {
  Face *f = P(h);
  if (n < 3) return -1;
  face_set(f, size, weight);
  if (n >= 5) { double u = f->face->units_per_EM ? size / f->face->units_per_EM : 0; out[3] = -f->face->underline_position * u; out[4] = f->face->underline_thickness * u; }
  double k = f->face->units_per_EM ? size / f->face->units_per_EM : 0;
  out[0] = f->face->ascender * k; out[1] = -f->face->descender * k; out[2] = f->face->height * k;
  if (n >= 6) { TT_OS2 *t = FT_Get_Sfnt_Table(f->face, FT_SFNT_OS2); out[5] = t && t->version >= 2 && t->sxHeight > 0 ? t->sxHeight * k : size / 2; }
  return 0;
}

// Whether a font holds coloured pictures rather than outlines.
int32_t scar_in_color(int64_t h) { FT_Face f = ((Face *)P(h))->face; return FT_HAS_COLOR(f) && !FT_IS_SCALABLE(f); }

// What a file says about its own letters. `out` gets the lightest and the boldest weight of a file that holds a range, 0 and 0 from the others, and then
// the weight its letters have. Returns 1 when they lean. The same places as Skia looks in, so that they count as in Chrome.
int32_t scar_font_looks(int64_t h, double *out, size_t n) {
  FT_Face f = ((Face *)P(h))->face; FT_MM_Var *mm = NULL; TT_OS2 *t = FT_Get_Sfnt_Table(f, FT_SFNT_OS2);
  int leans = (f->style_flags & FT_STYLE_FLAG_ITALIC) != 0;
  if (n < 3) return 0;
  out[0] = out[1] = 0; out[2] = t && t->version != 0xFFFF ? t->usWeightClass : f->style_flags & FT_STYLE_FLAG_BOLD ? 700 : 400;
  if (FT_HAS_MULTIPLE_MASTERS(f) && !FT_Get_MM_Var(f, &mm)) {
    for (FT_UInt i = 0; i < mm->num_axis; i++) {
      FT_Var_Axis *x = &mm->axis[i];
      if (x->tag == FT_MAKE_TAG('w', 'g', 'h', 't')) { out[0] = x->minimum / 65536.0; out[1] = x->maximum / 65536.0; out[2] = x->def / 65536.0; }
      if (x->tag == FT_MAKE_TAG('s', 'l', 'n', 't') && x->def < 0) leans = 1;
    }
    FT_Done_MM_Var(ft, mm);
  }
  return leans;
}

// Whether a font can draw a character.
int32_t scar_covers(int64_t h, uint32_t c) { return FT_Get_Char_Index(((Face *)P(h))->face, c) != 0; }

// Shapes a line. For every glyph: its number, x, y and the byte of the text it came from. Returns how many, and the line's width in the last slot.
static int64_t shape_new(int64_t h, double size, double weight, double tracking, const uint8_t *s, size_t n, double *out, size_t cap) {
  Face *f = P(h);
  face_set(f, size, weight);
  hb_buffer_t *b = hb_buffer_create();
  hb_buffer_add_utf8(b, (const char *)s, (int)n, 0, (int)n);
  hb_buffer_guess_segment_properties(b);
  hb_buffer_set_direction(b, f->back ? HB_DIRECTION_RTL : HB_DIRECTION_LTR);
  // CSS turns ligatures off when letters are spaced.
  hb_feature_t off[26] = {{HB_TAG('l', 'i', 'g', 'a'), 0, 0, (unsigned)-1}, {HB_TAG('c', 'l', 'i', 'g'), 0, 0, (unsigned)-1}};
  unsigned m = tracking != 0 ? 2 : 0;
  for (unsigned i = 0; i < f->count; i++) off[m++] = f->tags[i];
  hb_shape(f->hb, b, off, m);
  unsigned k = 0;
  hb_glyph_info_t *g = hb_buffer_get_glyph_infos(b, &k);
  hb_glyph_position_t *p = hb_buffer_get_glyph_positions(b, &k);
  if (cap < (size_t)k * 4 + 1) { hb_buffer_destroy(b); FAIL("the line is too long"); }
  double x = 0, z = face_scale(f, size) / 64;
  for (unsigned i = 0; i < k; i++) {
    out[i * 4] = g[i].codepoint;
    out[i * 4 + 1] = x + p[i].x_offset * z;
    out[i * 4 + 2] = -p[i].y_offset * z;
    out[i * 4 + 3] = g[i].cluster;
    x += (PNGLESS(f) ? round(p[i].x_advance / 64.0) * 64 : p[i].x_advance) * z;
    if (i + 1 == k || g[i + 1].cluster != g[i].cluster) x += tracking;
  }
  out[cap - 1] = x;
  hb_buffer_destroy(b);
  return k;
}

#ifdef scar_shape
// The web editor renames this one and keeps shaped lines itself, in shelf.c.
int64_t scar_shape(int64_t h, double size, double weight, double tracking, const uint8_t *s, size_t n, double *out, size_t cap) { return shape_new(h, size, weight, tracking, s, n, out, cap); }
#else
// The lines shaped lately. A page that moves asks for the same words again on every frame. They lie one after the other in one block, which starts
// over when it's full, so they never take more than that and leave no gaps among other memory.
#define SHAPED 1024
typedef struct { int64_t h; double set[4]; uint32_t back, tuned, n, count; double *out; uint8_t *text; } Shaped;
static Shaped shaped[SHAPED];
static _Alignas(double) uint8_t shaped_room[512 << 10];
static size_t shaped_end;
static uint64_t shape_stir(uint64_t h, const void *p, size_t n) { const uint8_t *b = p; for (size_t i = 0; i < n; i++) h = (h ^ b[i]) * 0x100000001b3; return h ^ h >> 29; }
int64_t scar_shape(int64_t h, double size, double weight, double tracking, const uint8_t *s, size_t n, double *out, size_t cap) {
  Face *f = P(h);
  size_t t = strlen(f->tune);
  // Everything that decides how a line comes out: the font, its axes and features, the direction and the text.
  double set[4] = {size, weight, tracking, f->optical};
  Shaped *k = &shaped[shape_stir(shape_stir(0xcbf29ce484222325 ^ (uint64_t)h, set, sizeof set), s, n) >> 7 & (SHAPED - 1)];
  if (k->out && k->h == h && k->n == n && k->tuned == t && k->back == (uint32_t)f->back && cap >= (size_t)k->count * 4 + 1 && !memcmp(k->set, set, sizeof set) && !memcmp(k->text, s, n) && !memcmp(k->text + n, f->tune, t)) {
    memcpy(out, k->out, (size_t)k->count * 4 * sizeof *out);
    out[cap - 1] = k->out[(size_t)k->count * 4];
    return k->count;
  }
  int64_t c = shape_new(h, size, weight, tracking, s, n, out, cap);
  if (c < 0 || n > 128 || c > 128) return c;
  size_t wide = ((size_t)c * 4 + 1) * sizeof *out, need = (wide + n + t + 7) & ~(size_t)7;
  if (shaped_end + need > sizeof shaped_room) { memset(shaped, 0, sizeof shaped); shaped_end = 0; }
  *k = (Shaped){h, {size, weight, tracking, f->optical}, f->back, t, n, c, (double *)(shaped_room + shaped_end), shaped_room + shaped_end + wide};
  shaped_end += need;
  memcpy(k->out, out, wide - sizeof *out); k->out[c * 4] = out[cap - 1];
  memcpy(k->text, s, n); memcpy(k->text + n, f->tune, t);
  return c;
}
#endif

// Adds one glyph's coverage to a mask, its origin at (x, y).
int32_t scar_glyph(int64_t h, double size, double weight, uint32_t glyph, double x, double y, uint8_t *mask, size_t n, uint32_t w, uint32_t hh) {
  Face *f = P(h);
  face_set(f, size, weight);
  if ((size_t)w * hh > n || FT_Load_Glyph(f->face, glyph, FT_LOAD_NO_HINTING | FT_LOAD_NO_BITMAP)) return -1;
  if (f->face->glyph->format != FT_GLYPH_FORMAT_OUTLINE) return -1;
  FT_Outline *o = &f->face->glyph->outline;
  face_dress(f, size);
  double fx = floor(x), fy = floor(y);
  FT_Outline_Translate(o, lround((x - fx) * 64), -lround((y - fy) * 64));
  if (FT_Render_Glyph(f->face->glyph, FT_RENDER_MODE_NORMAL)) return -1;
  FT_Bitmap *b = &f->face->glyph->bitmap;
  int left = (int)fx + f->face->glyph->bitmap_left, top = (int)fy - f->face->glyph->bitmap_top;
  for (int j = 0; j < (int)b->rows; j++) {
    int r = top + j;
    if (r < 0 || r >= (int)hh) continue;
    for (int i = 0; i < (int)b->width; i++) {
      int c = left + i;
      if (c < 0 || c >= (int)w) continue;
      unsigned v = mask[(size_t)r * w + c] + b->buffer[j * b->pitch + i];
      mask[(size_t)r * w + c] = v > 255 ? 255 : v;
    }
  }
  return 0;
}

typedef struct { double *d; size_t n, cap; double x, y; int over; } Pen;
static void pen(Pen *p, int k, const FT_Vector *a, const FT_Vector *b, const FT_Vector *c) {
  if (p->n + 7 > p->cap) { p->over = 1; return; }
  double *d = p->d + p->n;
  const FT_Vector *v[3] = {a, b, c};
  d[0] = k;
  for (int i = 0; i < 3; i++) { d[1 + i * 2] = v[i] ? p->x + v[i]->x / 64.0 : 0; d[2 + i * 2] = v[i] ? p->y - v[i]->y / 64.0 : 0; }
  p->n += 7;
}
static int pen_m(const FT_Vector *a, void *u) { pen(u, 0, a, 0, 0); return 0; }
static int pen_l(const FT_Vector *a, void *u) { pen(u, 1, a, 0, 0); return 0; }
static int pen_q(const FT_Vector *a, const FT_Vector *b, void *u) { pen(u, 2, a, b, 0); return 0; }
static int pen_c(const FT_Vector *a, const FT_Vector *b, const FT_Vector *c, void *u) { pen(u, 3, a, b, c); return 0; }

// A glyph's outline as steps of seven numbers: move 0, line 1, quad 2 or cubic 3, then up to three points.
int64_t scar_outline(int64_t h, double size, double weight, uint32_t glyph, double x, double y, double *out, size_t cap) {
  Face *f = P(h);
  face_set(f, size, weight);
  if (FT_Load_Glyph(f->face, glyph, FT_LOAD_NO_HINTING | FT_LOAD_NO_BITMAP) || f->face->glyph->format != FT_GLYPH_FORMAT_OUTLINE) return 0;
  face_dress(f, size);
  FT_Outline_Funcs fn = {pen_m, pen_l, pen_q, pen_c, 0, 0};
  Pen p = {out, 0, cap, x, y, 0};
  FT_Outline_Decompose(&f->face->glyph->outline, &fn, &p);
  if (p.over) FAIL("the outline is too long");
  return p.n / 7;
}

// The picture of a colour glyph as the font has it, a PNG, and its place.
static int64_t emoji_file(Face *f, uint32_t glyph, uint8_t *out, size_t cap, int32_t *dim) {
  int k = f->face->size->metrics.y_ppem * 64;
  hb_font_t *o = hb_font_create(hb_font_get_face(f->hb));
  hb_ot_font_set_funcs(o); hb_font_set_scale(o, k, k);
  hb_glyph_extents_t e = {0};
  hb_blob_t *b = hb_ot_color_glyph_reference_png(o, glyph);
  unsigned n = 0;
  const char *s = hb_blob_get_data(b, &n);
  if (n > cap || !hb_font_get_glyph_extents(o, glyph, &e)) n = 0;
  if (n) memcpy(out, s, n);
  hb_blob_destroy(b); hb_font_destroy(o);
  if (!n) return -1;
  dim[0] = lround(e.width / 64.0); dim[1] = lround(-e.height / 64.0); dim[2] = lround(e.x_bearing / 64.0); dim[3] = lround(e.y_bearing / 64.0); dim[4] = k / 64; dim[5] = 1;
  return n;
}

// A colour glyph, such as an emoji, as straight RGBA at the size the font holds. Writes width, height, left and top into `dim`, the size, and then 1 when
// what's in `out` is a PNG instead.
int64_t scar_emoji(int64_t h, uint32_t glyph, uint8_t *out, size_t cap, int32_t *dim, size_t dn) {
  Face *f = P(h);
  if (dn < 6) return -1;
  dim[5] = 0;
  if (FT_HAS_FIXED_SIZES(f->face)) FT_Select_Size(f->face, f->face->num_fixed_sizes - 1); else FT_Set_Pixel_Sizes(f->face, 0, 128);
  f->size = -1;
  if (PNGLESS(f) || FT_Load_Glyph(f->face, glyph, FT_LOAD_COLOR | FT_LOAD_RENDER)) {
    int64_t n = emoji_file(f, glyph, out, cap, dim);
    if (n < 0) FAIL("the font can't draw this emoji");
    return n;
  }
  FT_GlyphSlot g = f->face->glyph;
  if (g->bitmap.pixel_mode != FT_PIXEL_MODE_BGRA) FAIL("this font has no colour");
  size_t w = g->bitmap.width, r = g->bitmap.rows;
  if (w * r * 4 > cap) FAIL("the emoji is too large");
  for (size_t j = 0; j < r; j++) for (size_t i = 0; i < w; i++) {
    const uint8_t *s = g->bitmap.buffer + j * g->bitmap.pitch + i * 4;
    uint8_t *d = out + (j * w + i) * 4;
    unsigned a = s[3];
    for (int c = 0; c < 3; c++) d[c] = a ? (s[2 - c] * 255 + a / 2) / a : 0;
    d[3] = a;
  }
  dim[0] = w; dim[1] = r; dim[2] = g->bitmap_left; dim[3] = g->bitmap_top; dim[4] = f->face->size->metrics.y_ppem;
  return w * r * 4;
}
