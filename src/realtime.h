#ifndef GERECHT_REALTIME_H
#define GERECHT_REALTIME_H
#include <stddef.h>
#include <stdint.h>
#define KEY_CAP 520
#define TOKEN_CAP 16384
void clear_bytes(void *memory, size_t length);
int voice_open(void);
int voice_submit(uint64_t owner, const char *key, const char *title, const char *language);
typedef void (*voice_receiver)(uint64_t owner, int status, const char *body);
void voice_collect(voice_receiver receive);
#endif
