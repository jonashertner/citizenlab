#define _POSIX_C_SOURCE 200809L
#include "gerecht.h"
#include "editions.h"
#include "reactor.h"
#include "realtime.h"
#include <ui_bundle.h>
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define CLIENTS 256
#define LISTEN_TAG UINT64_C(1)
#define VOICE_TAG UINT64_C(2)
typedef enum { FREE, READING, WAITING, WRITING } phase_t;
typedef struct {
    int fd;
    phase_t phase;
    uint64_t tag;
    time_t deadline;
    size_t received, header_len, body_len, sent;
    const unsigned char *body;
    char request[8192], header[512], output[TOKEN_CAP + 512];
} client_t;
static client_t clients[CLIENTS];
static const gerecht_db_t *db;
static int queue_fd, listen_fd, listen_port;
static char catalog[384 * 1024];
static size_t catalog_len;
static uint64_t generation = 0;
static volatile sig_atomic_t stopping;
static void stop(int sig) {
    (void)sig;
    stopping = 1;
}
static time_t now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec;
}
static int again(void) { return errno == EAGAIN || errno == EWOULDBLOCK; }
static void release(client_t *c) {
    close(c->fd);
    clear_bytes(c->request, sizeof(c->request));
    clear_bytes(c->output, sizeof(c->output));
    c->phase = FREE;
    c->body = NULL;
}
static const char *reason(int status) {
    switch (status) {
    case 200:
        return "OK";
    case 400:
        return "Bad Request";
    case 401:
        return "Unauthorized";
    case 403:
        return "Forbidden";
    case 404:
        return "Not Found";
    case 405:
        return "Method Not Allowed";
    case 429:
        return "Too Many Requests";
    case 431:
        return "Request Header Fields Too Large";
    case 502:
        return "Bad Gateway";
    case 503:
        return "Service Unavailable";
    case 504:
        return "Gateway Timeout";
    default:
        return "Internal Server Error";
    }
}
static void respond(client_t *c, int status, const char *type, const void *body, size_t len,
                    const char *extra) {
    int n = snprintf(c->header, sizeof(c->header),
                     "HTTP/1.1 %d %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\nCache-Control: "
                     "no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: "
                     "nosniff\r\nX-Frame-Options: DENY\r\nPermissions-Policy: camera=(), geolocation=(), microphone=(self)\r\n%sConnection: close\r\n\r\n",
                     status, reason(status), type, len, extra);
    if (n < 0 || n >= (int)sizeof(c->header) || reactor_writable(queue_fd, c->fd, c->tag) < 0) {
        release(c);
        return;
    }
    c->header_len = (size_t)n;
    c->body = body;
    c->body_len = len;
    c->sent = 0;
    c->deadline = now() + 20;
    c->phase = WRITING;
}
static void json(client_t *c, int status, const char *body) {
    respond(c, status, "application/json; charset=utf-8", body, strlen(body), "");
}
static void method_error(client_t *c, const char *allow) {
    const char *body = "{\"error\":\"method_not_allowed\"}";
    respond(c, 405, "application/json", body, strlen(body), allow);
}
/* Names arrive through CSV. JSON-escape them even for locally supplied images. */
static void escape(const char *in, char *out) {
    for (; *in; ++in) {
        if (*in == '"' || *in == '\\')
            *out++ = '\\';
        *out++ = *in;
    }
    *out = '\0';
}
static int load_db(const char *path) {
    int fd = open(path, O_RDONLY);
    struct stat st;
    if (fd < 0) {
        perror(path);
        return 0;
    }
    const size_t legacy_size = sizeof(*db) - (MAX_DOSSIERS - LEGACY_DOSSIERS) * sizeof(dossier_record_t);
    if (fstat(fd, &st) < 0 || (st.st_size != (off_t)sizeof(*db) && st.st_size != (off_t)legacy_size)) {
        close(fd);
        return 0;
    }
    db = mmap(NULL, (size_t)st.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
    close(fd);
    if (db == MAP_FAILED) return 0;
    int legacy = st.st_size == (off_t)legacy_size;
    if ((legacy ? (db->magic != GERECHT_MAGIC_V7 && db->magic != GERECHT_MAGIC_V8) : db->magic != GERECHT_MAGIC) ||
        db->dossier_count != (legacy ? LEGACY_DOSSIERS : MAX_DOSSIERS) ||
        db->fnv1a_hash != gerecht_checksum_bytes(db, (size_t)st.st_size) ||
        !db->muni_count || db->muni_count > MAX_MUNIS)
        return 0;
    for (size_t i = 0; i < MAX_AGES; ++i)
        if (!memchr(db->ages[i].json, 0, sizeof(db->ages[i].json)))
            return 0;
    for (size_t i = 0; i < db->dossier_count; ++i) {
        const dossier_record_t *d = &db->dossiers[i];
        if (!memchr(d->title, 0, sizeof(d->title)))
            return 0;
        if (db->magic == GERECHT_MAGIC_V7) {
            for (int t = 0; t < TIERS; ++t)
                if (!memchr(d->v7_tier_json[t], 0, sizeof(d->v7_tier_json[t])))
                    return 0;
        } else {
            if (d->lesson.shared[0] != '{' || !memchr(d->lesson.shared, 0, sizeof(d->lesson.shared)))
                return 0;
            for (int t = 0; t < TIERS; ++t)
                if (d->lesson.stories[t][0] != '"' || !memchr(d->lesson.stories[t], 0, sizeof(d->lesson.stories[t])))
                    return 0;
        }
    }
    catalog[catalog_len++] = '[';
    for (uint32_t i = 0; i < db->muni_count; ++i) {
        const muni_record_t *m = &db->munis[i];
        if (!m->bfs_id || m->bfs_id >= MAX_BFS_ID || db->bfs_to_idx[m->bfs_id] != i + 1 ||
            !memchr(m->name, 0, sizeof(m->name)) || m->lang[2] || m->canton[2])
            return 0;
        char name[80], lang[6], canton[6];
        escape(m->name, name);
        escape(m->lang, lang);
        escape(m->canton, canton);
        int n = snprintf(catalog + catalog_len, sizeof(catalog) - catalog_len,
                         "%s[%u,\"%s\",\"%s\",\"%s\",%u,%u,%u,%u]", i ? "," : "", m->bfs_id, name,
                         canton, lang, m->yes, m->valid, m->canton_yes, m->canton_valid);
        if (n < 0 || (size_t)n + 2 >= sizeof(catalog) - catalog_len)
            return 0;
        catalog_len += (size_t)n;
    }
    catalog[catalog_len++] = ']';
    catalog[catalog_len] = 0;
    for (int i = 0; i < MAX_BFS_ID; ++i)
        if (db->bfs_to_idx[i] &&
            (db->bfs_to_idx[i] > db->muni_count || db->munis[db->bfs_to_idx[i] - 1].bfs_id != i))
            return 0;
    return 1;
}
static void percent(char *out, uint32_t yes, uint32_t valid) {
    if (!valid) {
        strcpy(out, "null");
        return;
    }
    snprintf(out, 16, "%.1f", 100.0 * yes / valid);
}
static const char *const languages[] = {"de", "fr", "it", "rm", "en"};
static void state(client_t *c, int bfs, int age, int dossier, int language) {
    uint16_t ix = (bfs > 0 && bfs < MAX_BFS_ID) ? db->bfs_to_idx[bfs] : 0;
    if (!ix) {
        json(c, 404, "{\"error\":\"unknown_municipality\"}");
        return;
    }
    const muni_record_t *m = &db->munis[ix - 1];
    int tier = age < 8 ? 4 : age == 19 ? 5 : age <= 9 ? 0 : age <= 12 ? 1 : age <= 15 ? 2 : 3;
    int age_index = age < 8 ? 10 : age == 19 ? 11 : age <= 9 ? 0 : age - 9;
    const char *a = (!language && age_index < MAX_AGES) ? db->ages[age_index].json : translated[language].ages[age_index];
    const char *lesson = translated[language].tiers[dossier][tier];
    char assembled[sizeof(db->dossiers[0].lesson.shared) + sizeof(db->dossiers[0].lesson.stories[0]) + 16];
    if (!language && tier < TIERS && dossier < (int)db->dossier_count && db->magic == GERECHT_MAGIC) {
        const dossier_record_t *d = &db->dossiers[dossier];
        snprintf(assembled, sizeof(assembled), "{\"story\":%s,%s", d->lesson.stories[tier], d->lesson.shared + 1);
        lesson = assembled;
    }
    char local[16], ct[16], ch[16], name[80], canton[6], lang[6];
    percent(local, m->yes, dossier == 1 ? m->valid : 0);
    percent(ct, m->canton_yes, dossier == 1 ? m->canton_valid : 0);
    percent(ch, CH_YES, dossier == 1 ? CH_VALID : 0);
    escape(m->name, name);
    escape(m->canton, canton);
    escape(m->lang, lang);
    const char *env = getenv("OPENAI_API_KEY");
    int n = snprintf(
        c->output, sizeof(c->output),
        "{\"engine\":\"gerecht-c11-mmap\",\"fnv1a\":\"0x%016llx\",\"server_key_available\":%s,"
        "\"municipality\":{\"bfs_id\":%u,\"name\":\"%s\",\"canton\":\"%s\",\"lang\":\"%s\",\"muni_"
        "yes\":%s,\"canton_yes\":%s,\"ch_yes\":%s},\"age_status\":{\"age\":%d,%s,\"dossier\":%s}",
        (unsigned long long)db->fnv1a_hash, (env && *env) ? "true" : "false", m->bfs_id, name,
        canton, lang, local, ct, ch, age, a + 1, lesson);
    if (n < 0 || (size_t)n >= sizeof(c->output))
        json(c, 500, "{\"error\":\"response_size\"}");
    else
        json(c, 200, c->output);
}
static int integer(const char *value, int *out) {
    if (!value || !*value)
        return 0;
    int n = 0;
    for (const char *s = value; *s; ++s) {
        if (*s < '0' || *s > '9' || n > 100000)
            return 0;
        n = n * 10 + (*s - '0');
    }
    *out = n;
    return 1;
}
typedef struct {
    int bfs, age, dossier, language;
} choice;
static int query_params(char *s, choice *pick) {
    char *save = NULL;
    for (char *pair = s ? strtok_r(s, "&", &save) : NULL; pair; pair = strtok_r(NULL, "&", &save)) {
        char *value = strchr(pair, '=');
        if (!value)
            return 0;
        *value++ = 0;
        if (!strcmp(pair, "lang")) {
            size_t i = 0;
            size_t count = sizeof(languages) / sizeof(*languages);
            while (i < count && strcmp(value, languages[i]))
                ++i;
            if (i == count)
                return 0;
            pick->language = (int)i;
            continue;
        }
        int *target = !strcmp(pair, "bfs")       ? &pick->bfs
                      : !strcmp(pair, "age")     ? &pick->age
                      : !strcmp(pair, "dossier") ? &pick->dossier
                                                 : NULL;
        if (target && !integer(value, target))
            return 0;
    }
    return pick->age >= 4 && pick->age <= 19 && pick->dossier >= 0 && pick->dossier < MAX_DOSSIERS;
}
static int local_host(const char *host) {
    char ip[40], local[40];
    snprintf(ip, sizeof(ip), "127.0.0.1:%d", listen_port);
    snprintf(local, sizeof(local), "localhost:%d", listen_port);
    return host &&
           (!strcasecmp(host, ip) || !strcasecmp(host, local) ||
            (listen_port == 80 && (!strcasecmp(host, "localhost") || !strcmp(host, "127.0.0.1"))));
}
static void dispatch(client_t *c) {
    char *end = strstr(c->request, "\r\n");
    if (!end) {
        json(c, 400, "{\"error\":\"request\"}");
        return;
    }
    *end = 0;
    char *method = c->request, *url = strchr(method, ' '),
         *version = url ? strchr(url + 1, ' ') : NULL;
    if (!version || (strcmp(version + 1, "HTTP/1.1") && strcmp(version + 1, "HTTP/1.0"))) {
        json(c, 400, "{\"error\":\"request\"}");
        return;
    }
    *url++ = 0;
    *version = 0;
    char *query = strchr(url, '?');
    if (query)
        *query++ = 0;
    char *host = NULL, *origin = NULL, *auth = NULL, *intent = NULL;
    for (char *line = end + 2; *line && strncmp(line, "\r\n", 2); line = end + 2) {
        end = strstr(line, "\r\n");
        if (!end) {
            json(c, 400, "{\"error\":\"header\"}");
            return;
        }
        *end = 0;
        char *v = strchr(line, ':');
        if (!v) {
            json(c, 400, "{\"error\":\"header\"}");
            return;
        }
        *v++ = 0;
        while (*v == ' ' || *v == '\t')
            ++v;
        char **field = !strcasecmp(line, "Host")              ? &host
                       : !strcasecmp(line, "Origin")          ? &origin
                       : !strcasecmp(line, "Authorization")   ? &auth
                       : !strcasecmp(line, "X-Gerecht-Voice") ? &intent
                                                              : NULL;
        if (field) {
            if (*field) {
                json(c, 400, "{\"error\":\"duplicate_header\"}");
                return;
            }
            *field = v;
        }
    }
    if (!local_host(host)) {
        json(c, 403, "{\"error\":\"local_host_required\"}");
        return;
    }
    choice pick = {db->bfs_to_idx[2701] ? 2701 : db->munis[0].bfs_id, 11, 0, 0};
    if (!strcmp(url, "/api/realtime/session")) {
        if (strcmp(method, "POST")) {
            method_error(c, "Allow: POST\r\n");
            return;
        }
        if (!intent || strcmp(intent, "1") || !origin || strncmp(origin, "http://", 7) ||
            strcasecmp(origin + 7, host)) {
            json(c, 403, "{\"error\":\"same_origin_required\"}");
            return;
        }
        if (!query_params(query, &pick)) {
            json(c, 400, "{\"error\":\"invalid_selection\"}");
            return;
        }
        if (pick.age < 16 || pick.age > 18) {
            json(c, 403, "{\"error\":\"voice_age\"}");
            return;
        }
        const char *key = getenv("OPENAI_API_KEY");
        if (auth) {
            if (strncmp(auth, "Bearer ", 7)) {
                json(c, 401, "{\"error\":\"invalid_key\"}");
                return;
            }
            key = auth + 7;
        }
        if (!key || !*key) {
            json(c, 503, "{\"error\":\"key_required\"}");
            return;
        }
        if (strlen(key) >= KEY_CAP || strlen(key) < 8 ||
            strspn(key, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-_") !=
                strlen(key)) {
            json(c, 401, "{\"error\":\"invalid_key\"}");
            return;
        }
        if (!voice_submit(c->tag, key, debate_payload[pick.language][pick.dossier])) {
            json(c, 429, "{\"error\":\"voice_busy\"}");
            return;
        }
        c->phase = WAITING;
        c->deadline = now() + 16;
        if (reactor_pause(queue_fd, c->fd, c->tag) < 0)
            release(c);
        return;
    }
    if (strcmp(method, "GET")) {
        method_error(c, "Allow: GET\r\n");
        return;
    }
    if (!strcmp(url, "/") || !strcmp(url, "/index.html"))
        respond(c, 200, "text/html; charset=utf-8", public_index_html, public_index_html_len, "");
    else if (!strcmp(url, "/api/municipalities"))
        respond(c, 200, "application/json; charset=utf-8", catalog, catalog_len, "");
    else if (!strcmp(url, "/api/state")) {
        if (query_params(query, &pick))
            state(c, pick.bfs, pick.age, pick.dossier, pick.language);
        else
            json(c, 400, "{\"error\":\"invalid_selection\"}");
    } else
        json(c, 404, "{\"error\":\"not_found\"}");
}
static void incoming(client_t *c) {
    for (;;) {
        ssize_t n = recv(c->fd, c->request + c->received, sizeof(c->request) - c->received - 1, 0);
        if (n < 0 && errno == EINTR)
            continue;
        if (n < 0 && again())
            return;
        if (n <= 0) {
            release(c);
            return;
        }
        c->received += (size_t)n;
        c->request[c->received] = 0;
        if (strstr(c->request, "\r\n\r\n")) {
            dispatch(c);
            clear_bytes(c->request, sizeof(c->request));
            return;
        }
        if (c->received >= sizeof(c->request) - 1) {
            json(c, 431, "{\"error\":\"headers_too_large\"}");
            return;
        }
    }
}
static void outgoing(client_t *c) {
    while (c->sent < c->header_len + c->body_len) {
        const void *part;
        size_t count;
        if (c->sent < c->header_len) {
            part = c->header + c->sent;
            count = c->header_len - c->sent;
        } else {
            part = c->body + (c->sent - c->header_len);
            count = c->body_len - (c->sent - c->header_len);
        }
        ssize_t n = send(c->fd, part, count, 0);
        if (n < 0 && errno == EINTR)
            continue;
        if (n < 0 && again())
            return;
        if (n <= 0)
            break;
        c->sent += (size_t)n;
    }
    release(c);
}
static void new_clients(void) {
    for (int budget = 0; budget < 32; ++budget) {
        int fd = accept(listen_fd, NULL, NULL);
        if (fd < 0) {
            if (errno == EINTR)
                continue;
            return;
        }
        int i = 0;
        while (i < CLIENTS && clients[i].phase != FREE)
            ++i;
        uint64_t tag = (++generation << 16) | (unsigned)i;
        if (i == CLIENTS || nonblocking(fd) < 0 || reactor_add(queue_fd, fd, tag) < 0) {
            close(fd);
            continue;
        }
        client_t *c = &clients[i];
        c->tag = tag;
        c->fd = fd;
        c->phase = READING;
        c->deadline = now() + 10;
        c->received = 0;
    }
}
static void voice_done(uint64_t tag, int status, const char *body) {
    client_t *c = &clients[tag & 65535u];
    if (c->tag != tag || c->phase != WAITING)
        return;
    if (status == 200) {
        snprintf(c->output, sizeof(c->output), "%s", body);
        json(c, 200, c->output);
    } else
        json(c, status, "{\"error\":\"voice_provider_error\"}");
}
int main(int argc, char **argv) {
    const char *path = argc > 1 ? argv[1] : "build/gerecht.mmap";
    listen_port = 8080;
    if (argc > 3 || (argc > 2 && (!integer(argv[2], &listen_port) || listen_port > 65535))) {
        fprintf(stderr, "Usage: gerecht [IMAGE [PORT]]\n");
        return 2;
    }
    if (!load_db(path)) {
        fprintf(stderr, "Invalid or old database image. Rebuild with make all.\n");
        return 1;
    }
    signal(SIGPIPE, SIG_IGN);
    struct sigaction action = {0};
    action.sa_handler = stop;
    sigaction(SIGTERM, &action, NULL);
    sigaction(SIGINT, &action, NULL);
    queue_fd = reactor_open();
    listen_fd = socket(AF_INET, SOCK_STREAM, 0);
    int opt = 1;
    struct sockaddr_in addr = {0};
    addr.sin_family = AF_INET;
    inet_pton(AF_INET, "127.0.0.1", &addr.sin_addr);
    addr.sin_port = htons((uint16_t)listen_port);
    if (queue_fd < 0 || listen_fd < 0 ||
        setsockopt(listen_fd, SOL_SOCKET, SO_REUSEADDR, &opt, sizeof(opt)) < 0 ||
        bind(listen_fd, (struct sockaddr *)&addr, sizeof(addr)) < 0 || listen(listen_fd, 256) < 0 ||
        nonblocking(listen_fd) < 0 || reactor_add(queue_fd, listen_fd, LISTEN_TAG) < 0) {
        perror("listen");
        return 1;
    }
    socklen_t len = sizeof(addr);
    if (getsockname(listen_fd, (struct sockaddr *)&addr, &len) < 0)
        return 1;
    listen_port = ntohs(addr.sin_port);
    int notice = voice_open();
    if (notice < 0 || reactor_add(queue_fd, notice, VOICE_TAG) < 0) {
        fprintf(stderr, "Could not initialise voice worker pool\n");
        return 1;
    }
    printf("GERECHT? http://127.0.0.1:%d (%u municipalities, %u dossiers)\n", listen_port,
           db->muni_count, db->dossier_count);
    fflush(stdout);
    time_t swept = now();
    while (!stopping) {
        ready_event events[EVENT_BATCH];
        int n = reactor_wait(queue_fd, events);
        if (n < 0) {
            if (errno == EINTR)
                continue;
            perror("event loop");
            return 1;
        }
        for (int i = 0; i < n; ++i) {
            uint64_t tag = events[i].tag;
            if (tag == LISTEN_TAG) {
                new_clients();
                continue;
            }
            if (tag == VOICE_TAG) {
                voice_collect(voice_done);
                continue;
            }
            client_t *c = &clients[tag & 65535u];
            if (c->phase == FREE || c->tag != tag)
                continue;
            if (events[i].failed || c->phase == WAITING)
                release(c);
            else if (c->phase == READING)
                incoming(c);
            else
                outgoing(c);
        }
        time_t t = now();
        if (t != swept) {
            swept = t;
            for (int i = 0; i < CLIENTS; ++i)
                if (clients[i].phase != FREE && clients[i].deadline <= t)
                    release(&clients[i]);
        }
    }
    close(listen_fd);
    close(queue_fd);
    return 0;
}
