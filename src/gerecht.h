#ifndef GERECHT_H
#define GERECHT_H
#include <stddef.h>
#include <stdint.h>

#define GERECHT_MAGIC UINT64_C(0x4745524348543039)
#define GERECHT_MAGIC_V8 UINT64_C(0x4745524348543038)
#define GERECHT_MAGIC_V7 UINT64_C(0x4745524348543037)
#define MAX_MUNIS 2500
#define MAX_BFS_ID 7000
#define MAX_AGES 10
#define MAX_DOSSIERS 24
#define LEGACY_DOSSIERS 12
#define TIERS 4
#define CH_YES 981425u
#define CH_VALID 1349072u

typedef struct __attribute__((aligned(64))) {
    uint16_t bfs_id;
    char canton[3], lang[3], name[40];
    uint32_t yes, valid, canton_yes, canton_valid;
} muni_record_t;
_Static_assert(sizeof(muni_record_t) == 64, "One municipality per cache line");

typedef struct {
    char json[1024];
} age_milestone_t;
typedef struct {
    char title[112];
    union {
        char v7_tier_json[TIERS][8192];
        struct {
            char shared[12288];
            char stories[TIERS][4096];
        } lesson;
    };
} dossier_record_t;
_Static_assert(sizeof(dossier_record_t) == 112 + TIERS * 8192, "Preserve v7 record offsets");
typedef struct {
    uint64_t magic, fnv1a_hash;
    uint32_t muni_count, dossier_count;
    uint16_t bfs_to_idx[MAX_BFS_ID];
    age_milestone_t ages[MAX_AGES];
    muni_record_t munis[MAX_MUNIS];
    dossier_record_t dossiers[MAX_DOSSIERS];
} gerecht_db_t;

static inline uint64_t gerecht_checksum_bytes(const gerecht_db_t *db, size_t length) {
    const unsigned char *bytes = (const unsigned char *)db;
    uint64_t hash = UINT64_C(14695981039346656037);
    for (size_t i = offsetof(gerecht_db_t, muni_count); i < length; ++i) {
        hash ^= bytes[i];
        hash *= UINT64_C(1099511628211);
    }
    return hash;
}
static inline uint64_t gerecht_checksum(const gerecht_db_t *db) {
    return gerecht_checksum_bytes(db, sizeof(*db));
}
#endif
