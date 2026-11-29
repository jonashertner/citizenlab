#include "reactor.h"
#include <fcntl.h>
#include <unistd.h>

int nonblocking(int fd) {
    int flags = fcntl(fd, F_GETFL);
    return flags < 0 || fcntl(fd, F_SETFL, flags | O_NONBLOCK) < 0 ? -1 : 0;
}

#if defined(__APPLE__)
#include <sys/event.h>
int reactor_open(void) { return kqueue(); }
int reactor_add(int q, int fd, uint64_t tag) {
    struct kevent change;
    EV_SET(&change, fd, EVFILT_READ, EV_ADD, 0, 0, (void *)(uintptr_t)tag);
    return kevent(q, &change, 1, NULL, 0, NULL);
}
int reactor_pause(int q, int fd, uint64_t tag) {
    struct kevent change;
    EV_SET(&change, fd, EVFILT_READ, EV_DISABLE, 0, 0, (void *)(uintptr_t)tag);
    return kevent(q, &change, 1, NULL, 0, NULL);
}
int reactor_writable(int q, int fd, uint64_t tag) {
    struct kevent changes[2];
    EV_SET(&changes[0], fd, EVFILT_READ, EV_DELETE, 0, 0, NULL);
    EV_SET(&changes[1], fd, EVFILT_WRITE, EV_ADD, 0, 0, (void *)(uintptr_t)tag);
    return kevent(q, changes, 2, NULL, 0, NULL);
}
int reactor_wait(int q, ready_event *out) {
    struct kevent events[EVENT_BATCH];
    struct timespec timeout = {1, 0};
    int n = kevent(q, NULL, 0, events, EVENT_BATCH, &timeout);
    for (int i = 0; i < n; ++i) {
        out[i].tag = (uintptr_t)events[i].udata;
        out[i].failed = (events[i].flags & EV_ERROR) != 0;
    }
    return n;
}
#elif defined(__linux__)
#include <sys/epoll.h>
int reactor_open(void) { return epoll_create1(EPOLL_CLOEXEC); }
int reactor_add(int q, int fd, uint64_t tag) {
    struct epoll_event ev = {.events = EPOLLIN, .data.u64 = tag};
    return epoll_ctl(q, EPOLL_CTL_ADD, fd, &ev);
}
int reactor_pause(int q, int fd, uint64_t tag) {
    struct epoll_event ev = {.events = 0, .data.u64 = tag};
    return epoll_ctl(q, EPOLL_CTL_MOD, fd, &ev);
}
int reactor_writable(int q, int fd, uint64_t tag) {
    struct epoll_event ev = {.events = EPOLLOUT, .data.u64 = tag};
    return epoll_ctl(q, EPOLL_CTL_MOD, fd, &ev);
}
int reactor_wait(int q, ready_event *out) {
    struct epoll_event events[EVENT_BATCH];
    int n = epoll_wait(q, events, EVENT_BATCH, 1000);
    for (int i = 0; i < n; ++i) {
        out[i].tag = events[i].data.u64;
        out[i].failed = (events[i].events & EPOLLERR) != 0;
    }
    return n;
}
#else
#error GERECHT supports macOS (kqueue) and Linux (epoll).
#endif
