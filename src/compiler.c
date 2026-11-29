#define _POSIX_C_SOURCE 200809L
#include "gerecht.h"
#include "content.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

/* One line per record, including quoted names and doubled quotes. */
static int split_csv(char *line, char **fields, int capacity) {
    int count = 0;
    char *read = line, *write = line;
    for (;;) {
        if (count == capacity)
            return -1;
        fields[count++] = write;
        if (*read == '"') {
            ++read;
            for (;;) {
                if (!*read)
                    return -1;
                if (*read == '"') {
                    ++read;
                    if (*read != '"')
                        break;
                }
                *write++ = *read++;
            }
        } else {
            while (*read && *read != ',')
                *write++ = *read++;
        }
        char sep = *read;
        if (sep)
            ++read;
        *write++ = '\0';
        if (!sep)
            return count;
        if (sep != ',')
            return -1;
    }
}

static int number(const char *s, unsigned long limit, uint32_t *value) {
    if (*s < '0' || *s > '9')
        return 0;
    char *end;
    errno = 0;
    unsigned long n = strtoul(s, &end, 10);
    if (errno || *end || n > limit)
        return 0;
    *value = (uint32_t)n;
    return 1;
}

static int add_muni(gerecht_db_t *db, char **v, int n) {
    uint32_t id;
    if ((n != 8 && n != 12) || !number(v[0], MAX_BFS_ID - 1, &id) || !id || db->bfs_to_idx[id] ||
        db->muni_count == MAX_MUNIS)
        return 0;
    muni_record_t *m = &db->munis[db->muni_count];
    if (strlen(v[1]) != 2 || strlen(v[2]) != 2 || !*v[3] || strlen(v[3]) >= sizeof(m->name))
        return 0;
    for (int i = 1; i <= 3; ++i)
        for (const unsigned char *p = (unsigned char *)v[i]; *p; ++p)
            if (*p < 32)
                return 0;
    if (n == 8) {
        if ((*v[4] || *v[5]) &&
            (!number(v[4], UINT32_MAX, &m->yes) || !number(v[5], UINT32_MAX, &m->valid) ||
             !m->valid || m->yes > m->valid))
            return 0;
        if ((*v[6] || *v[7]) && (!number(v[6], UINT32_MAX, &m->canton_yes) ||
                                 !number(v[7], UINT32_MAX, &m->canton_valid) || !m->canton_valid ||
                                 m->canton_yes > m->canton_valid))
            return 0;
    } else {
        /* Original 12-column exports have no ballot provenance. Import identities only. */
        uint32_t unused;
        for (int i = 4; i < n; ++i)
            if (!number(v[i], 1000, &unused))
                return 0;
    }
    m->bfs_id = (uint16_t)id;
    strcpy(m->canton, v[1]);
    strcpy(m->lang, v[2]);
    strcpy(m->name, v[3]);
    db->bfs_to_idx[id] = (uint16_t)(++db->muni_count);
    return 1;
}

static int load_csv(gerecht_db_t *db, const char *path) {
    FILE *fp = fopen(path, "r");
    if (!fp) {
        perror(path);
        return 0;
    }
    char line[1024], *fields[12];
    unsigned line_no = 0;
    int ok = 1;
    while (fgets(line, sizeof(line), fp)) {
        ++line_no;
        size_t len = strcspn(line, "\r\n");
        if (len == sizeof(line) - 1) {
            ok = 0;
            break;
        }
        line[len] = '\0';
        if (!len || *line == '#' || !strncmp(line, "bfs_id,", 7))
            continue;
        if (!add_muni(db, fields, split_csv(line, fields, 12))) {
            ok = 0;
            break;
        }
    }
    if (ferror(fp))
        ok = 0;
    fclose(fp);
    if (!ok || !db->muni_count)
        fprintf(stderr, "Invalid or empty municipality data in %s at line %u\n", path, line_no);
    return ok && db->muni_count;
}

static int write_image(const char *path, const gerecht_db_t *db) {
    char tmp[4096];
    if (snprintf(tmp, sizeof(tmp), "%s.XXXXXX", path) >= (int)sizeof(tmp))
        return 0;
    int fd = mkstemp(tmp);
    if (fd < 0) {
        perror(path);
        return 0;
    }
    FILE *out = fdopen(fd, "wb");
    if (!out) {
        close(fd);
        unlink(tmp);
        return 0;
    }
    int ok = fwrite(db, sizeof(*db), 1, out) == 1;
    if (fclose(out))
        ok = 0;
    if (ok && !rename(tmp, path))
        return 1;
    perror(path);
    unlink(tmp);
    return 0;
}

int main(int argc, char **argv) {
    const char *csv = "data/municipalities.csv", *out = "build/gerecht.mmap";
    if (argc == 2)
        out = argv[1];
    else if (argc == 4 && !strcmp(argv[1], "--swissdd-csv")) {
        csv = argv[2];
        out = argv[3];
    } else if (argc != 1) {
        fprintf(stderr, "Usage: gerecht-compile [--swissdd-csv FILE] [OUTPUT]\n");
        return 2;
    }
    static gerecht_db_t db;
    if (!load_csv(&db, csv))
        return 1;
    db.magic = GERECHT_MAGIC;
    db.dossier_count = MAX_DOSSIERS;
    memcpy(db.ages, lesson_ages, sizeof(db.ages));
    memcpy(db.dossiers, lesson_dossiers, sizeof(db.dossiers));
    db.fnv1a_hash = gerecht_checksum(&db);
    if (!write_image(out, &db))
        return 1;
    printf("%s: %u municipalities, %u dossiers, FNV-1a %016llx\n", out, db.muni_count,
           db.dossier_count, (unsigned long long)db.fnv1a_hash);
    return 0;
}
