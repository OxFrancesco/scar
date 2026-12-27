// What native.c, keep.c and copy.c tell each other.
#pragma once
#include <libavformat/avformat.h>
#include <stdint.h>

void scar_say(const char *format, ...) __attribute__((format(printf, 1, 2)));  // why the last call failed
char *scar_checked(const char *path);                                           // the path to open for a file, or null when it may not be opened
int scar_open_media(AVFormatContext **f, const char *path);
void scar_look(const char *path);                                               // sees a file that a page names, if it may be opened

void scar_saw(const char *path, int font);
int64_t scar_number_in(const char *path, const char *key);                      // the number behind `key` in one of the kernel's files
int64_t scar_memory(void);
void scar_line_limit(int32_t workers);
int32_t scar_out_of_memory(void);
void scar_load_rest(void);

void scar_begun(const char *path);                                              // a result that's being written
int scar_piece_ends(int64_t first);
uint64_t scar_sum(const void *at, size_t n, uint64_t seed);
