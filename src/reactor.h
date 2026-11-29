#ifndef GERECHT_REACTOR_H
#define GERECHT_REACTOR_H
#include <stdint.h>
#define EVENT_BATCH 64
typedef struct {
    uint64_t tag;
    int failed;
} ready_event;
int reactor_open(void);
int reactor_add(int queue, int fd, uint64_t tag);
int reactor_pause(int queue, int fd, uint64_t tag);
int reactor_writable(int queue, int fd, uint64_t tag);
int reactor_wait(int queue, ready_event *out);
int nonblocking(int fd);
#endif
