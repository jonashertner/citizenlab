CC := clang
CFLAGS := -std=c11 -O3 -flto -Wall -Wextra -Wformat=2 -Ibuild -Isrc
LDLIBS := -lcurl -pthread
ifeq ($(shell uname -s),Linux)
LDFLAGS += -fuse-ld=lld
endif
PORT ?= 8080
LOCALES := data/advent-audiences.json data/advent-illustrations.json tools/audiences.py $(wildcard ui/locales/*.json) data/fedlex-languages.json data/source-editions.json tools/editions.py tools/localize_ui.py
DOORS := data/advent-source-trails.json data/advent-rulings.json data/advent-details.json data/advent-briefs.json data/advent-voices.json tools/door_editions.py
UI := $(wildcard public/illustrations/*.webp) $(LOCALES) $(DOORS) ui/bootstrap.js ui/brands.json ui/index.template.html ui/style.css ui/app.js ui/sharing.js ui/sharing.css ui/navigation.js ui/calendar.js ui/visit-navigation.js ui/door.js ui/door.css ui/family.js ui/advent-portrait.webp ui/advent-village.webp ui/advent-stories.webp ui/voice.js ui/sponsored-voice.js ui/rule-language.js ui/workshop.js ui/thought.js ui/workshop.css ui/student.css ui/advent-first.webp ui/fonts/hedvig-letters-serif.woff2 ui/fonts/dm-sans.woff2 $(wildcard ui/fonts/*-OFL.txt)
SERVER := src/server.c src/reactor.c src/realtime.c
.PHONY: all clean run test test-server macos-release
all: build/gerecht build/gerecht.mmap data/RECHERCHE.md cloud/titles.json cloud/debate.json cloud/calendar-cases.json
build:
	mkdir -p $@
build/content.h: data/labor.json data/advent-audiences.json data/advent-illustrations.json tools/audiences.py tools/bundle.py | build
	python3 tools/bundle.py native
public/index.html: $(UI) data/labor.json data/municipalities.csv tools/bundle.py
	python3 tools/bundle.py browser
data/RECHERCHE.md: $(LOCALES) ui/guide-labels.json data/labor.json tools/bundle.py
	python3 tools/bundle.py guide
build/editions.h: $(LOCALES) data/debate-coach.txt data/labor.json tools/bundle.py | build
	python3 tools/bundle.py editions
cloud/debate.json: $(LOCALES) data/debate-coach.txt data/labor.json tools/bundle.py
	python3 tools/bundle.py debate
cloud/titles.json: $(LOCALES) data/labor.json tools/bundle.py
	python3 tools/bundle.py titles
build/ui_bundle.h: public/index.html | build
	xxd -i $< | sed 's/^unsigned/static const unsigned/' > $@.tmp
	mv $@.tmp $@
build/gerecht-compile: src/compiler.c src/gerecht.h build/content.h
	$(CC) $(CPPFLAGS) $(CFLAGS) $(LDFLAGS) src/compiler.c -o $@
build/gerecht.mmap: build/gerecht-compile data/municipalities.csv
	./build/gerecht-compile --swissdd-csv data/municipalities.csv $@
build/gerecht: $(SERVER) src/gerecht.h src/reactor.h src/realtime.h build/editions.h build/ui_bundle.h
	$(CC) $(CPPFLAGS) $(CFLAGS) $(LDFLAGS) $(SERVER) -o $@ $(LDLIBS)
run: all
	./build/gerecht build/gerecht.mmap $(PORT)
test-server: $(SERVER) src/gerecht.h src/reactor.h src/realtime.h build/editions.h build/ui_bundle.h
	$(CC) $(CPPFLAGS) $(CFLAGS) $(LDFLAGS) -DGERECHT_TOKEN_URL='"http://127.0.0.1:$(FIXTURE_PORT)/v1/realtime/client_secrets"' $(SERVER) -o "$(TEST_SERVER)" $(LDLIBS)
test: all
	python3 tests/smoke.py
clean:
	rm -rf build

macos-release: all
	mkdir -p macos
	$(CC) -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 $(CPPFLAGS) $(CFLAGS) $(SERVER) -o macos/gerecht $(LDLIBS)
	codesign --force --sign - macos/gerecht
	cp build/gerecht.mmap macos/gerecht.mmap

cloud/calendar-cases.json: $(LOCALES) $(DOORS) data/labor.json tools/bundle.py
	python3 tools/bundle.py calendar
