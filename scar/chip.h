// chip.c: the computer's own video chip.
#pragma once
#include <stddef.h>
#include <stdint.h>

typedef struct Chip Chip;
typedef struct { int quality, bitrate, gop; } ChipWish;  // `quality` from 0 to 100, or bits a second
// Gets each piece of video as it's done: its bytes with start codes, the number of its picture, and whether a player can start there.
typedef int (*ChipSink)(void *with, const uint8_t *b, size_t n, int64_t pts, int key);

int chip_free(int h265, int w, int h);
Chip *chip_open(int h265, int w, int h, int fps, int every, const ChipWish *wish);
int chip_frame(Chip *c, const uint8_t *px, int64_t pts, ChipSink sink, void *with);
int chip_end(Chip *c, ChipSink sink, void *with);
void chip_close(Chip *c);
