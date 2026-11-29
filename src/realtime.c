#define _POSIX_C_SOURCE 200809L
#include "realtime.h"
#include "reactor.h"
#include <curl/curl.h>
#include <errno.h>
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

/* The test build replaces this constant with a loopback fixture at compile time. */
#ifndef GERECHT_TOKEN_URL
#define GERECHT_TOKEN_URL "https://api.openai.com/v1/realtime/client_secrets"
#endif
#define WORKERS 3

typedef struct {
    enum { IDLE, QUEUED, RUNNING, DONE } phase;
    uint64_t owner;
    int status;
    size_t received;
    const char *language;
    char key[KEY_CAP], title[256], response[TOKEN_CAP];
} voice_job;
static voice_job jobs[WORKERS];
static int notice[2];
static pthread_mutex_t mutex = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t pending = PTHREAD_COND_INITIALIZER;

void clear_bytes(void *memory, size_t length) {
    volatile unsigned char *p = memory;
    while (length--)
        *p++ = 0;
}
static size_t append_response(void *data, size_t size, size_t count, void *opaque) {
    voice_job *j = opaque;
    if (size && count > (sizeof(j->response) - 1 - j->received) / size)
        return 0;
    size_t n = size * count;
    memcpy(j->response + j->received, data, n);
    j->received += n;
    j->response[j->received] = '\0';
    return n;
}

static void exchange(voice_job *j) {
    j->status = 502;
    CURL *curl = curl_easy_init();
    if (!curl)
        return;
    char auth[KEY_CAP + 32];
    snprintf(auth, sizeof(auth), "Authorization: Bearer %s", j->key);
    struct curl_slist *headers = curl_slist_append(NULL, "Content-Type: application/json");
    struct curl_slist *with_auth = headers ? curl_slist_append(headers, auth) : NULL;
    clear_bytes(auth, sizeof(auth));
    clear_bytes(j->key, sizeof(j->key));
    if (with_auth) {
        /* Titles come from the compiled curriculum. Escape JSON metacharacters. */
        char title[512];
        size_t n = 0;
        for (const char *c = j->title; *c; ++c) {
            if (*c == '"' || *c == '\\')
                title[n++] = '\\';
            title[n++] = *c;
        }
        title[n] = '\0';
        char payload[1536];
        snprintf(payload, sizeof(payload),
                 "{\"expires_after\":{\"anchor\":\"created_at\",\"seconds\":60},\"session\":{"
                 "\"type\":\"realtime\",\"model\":\"gpt-realtime\",\"audio\":{\"output\":{"
                 "\"voice\":\"marin\"}},\"instructions\":\"Du führst mit einer erwachsenen Person "
                 "ein kurzes Schweizer Unterrichtsgespräch zum erfundenen Fall «%s». Stelle nach "
                 "jedem Beitrag genau eine offene, faire Gegenfrage auf %s. Frage nach einer "
                 "konkreten Folge für eine andere Person. Frage nie nach persönlichen Daten. Verzichte auf politische "
                 "Überzeugungsversuche und Noten. Erfinde keine Gesetze, Urteile oder Messwerte.\"}}",
                 title, j->language);
        curl_easy_setopt(curl, CURLOPT_URL, GERECHT_TOKEN_URL);
        curl_easy_setopt(curl, CURLOPT_HTTPHEADER, with_auth);
        curl_easy_setopt(curl, CURLOPT_POSTFIELDS, payload);
        curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, append_response);
        curl_easy_setopt(curl, CURLOPT_WRITEDATA, j);
        curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
        curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, 5L);
        curl_easy_setopt(curl, CURLOPT_TIMEOUT, 12L);
        curl_easy_setopt(curl, CURLOPT_NOPROXY, "*");
        CURLcode result = curl_easy_perform(curl);
        long status = 0;
        curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
        if (result == CURLE_OK) {
            if (status >= 200 && status < 300 && j->received)
                j->status = 200;
            else if (status == 401 || status == 403 || status == 429)
                j->status = (int)status;
        } else if (result == CURLE_OPERATION_TIMEDOUT)
            j->status = 504;
        struct curl_slist *last = with_auth->next;
        if (last && last->data)
            clear_bytes(last->data, strlen(last->data));
    }
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
}

static void *worker(void *unused) {
    (void)unused;
    for (;;) {
        voice_job *j = NULL;
        pthread_mutex_lock(&mutex);
        while (!j) {
            for (size_t i = 0; i < WORKERS; ++i)
                if (jobs[i].phase == QUEUED) {
                    j = &jobs[i];
                    break;
                }
            if (!j)
                pthread_cond_wait(&pending, &mutex);
        }
        j->phase = RUNNING;
        pthread_mutex_unlock(&mutex);
        exchange(j);
        clear_bytes(j->key, sizeof(j->key));
        pthread_mutex_lock(&mutex);
        j->phase = DONE;
        pthread_mutex_unlock(&mutex);
        ssize_t result;
        do {
            result = write(notice[1], "v", 1);
        } while (result < 0 && errno == EINTR);
    }
    return NULL;
}
int voice_open(void) {
    if (curl_global_init(CURL_GLOBAL_DEFAULT) != CURLE_OK || pipe(notice) < 0 ||
        nonblocking(notice[0]) < 0 || nonblocking(notice[1]) < 0)
        return -1;
    for (int i = 0; i < WORKERS; ++i) {
        pthread_t t;
        if (pthread_create(&t, NULL, worker, NULL))
            return -1;
        pthread_detach(t);
    }
    return notice[0];
}
int voice_submit(uint64_t owner, const char *key, const char *title, const char *language) {
    int accepted = 0;
    pthread_mutex_lock(&mutex);
    for (size_t i = 0; i < WORKERS; ++i) {
        voice_job *j = &jobs[i];
        if (j->phase != IDLE)
            continue;
        j->owner = owner;
        j->language = language;
        j->phase = QUEUED;
        snprintf(j->key, sizeof(j->key), "%s", key);
        snprintf(j->title, sizeof(j->title), "%s", title);
        accepted = 1;
        pthread_cond_signal(&pending);
        break;
    }
    pthread_mutex_unlock(&mutex);
    return accepted;
}
void voice_collect(voice_receiver receive) {
    char bytes[32];
    while (read(notice[0], bytes, sizeof(bytes)) > 0) {
    }
    pthread_mutex_lock(&mutex);
    for (size_t i = 0; i < WORKERS; ++i) {
        voice_job *j = &jobs[i];
        if (j->phase != DONE)
            continue;
        receive(j->owner, j->status, j->response);
        clear_bytes(j, sizeof(*j));
    }
    pthread_mutex_unlock(&mutex);
}
