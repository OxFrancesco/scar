// What native.c, keep.c and copy.c tell each other.
#pragma once
#include <libavformat/avformat.h>
#include <stdint.h>

void blot_say(const char *format, ...) __attribute__((format(printf, 1, 2)));  // why the last call failed
char *blot_checked(const char *path);                                           // the path to open for a file, or null when it may not be opened
int blot_open_media(AVFormatContext **f, const char *path);
void blot_look(const char *path);                                               // sees a file that a page names, if it may be opened

void blot_saw(const char *path, int font);
void blot_begun(const char *path);                                              // a result that's being written
int blot_piece_ends(int64_t first);
uint64_t blot_sum(const void *at, size_t n, uint64_t seed);
