# GERECHT? Project instructions

## Build and verify

Build with `make all`. Run `make test` before delivery. For a local session use `make run` and inspect `/api/state?bfs=2701&age=11&dossier=0`. Changes to the UI must also work directly from `public/index.html`, offline. Check narrow and wide layouts and an actual one-page A4 print for each dossier.

## Architecture

Keep the runtime in C11 with Clang, POSIX and system libcurl. The HTTP loop has a bounded connection table and fixed buffers. Use non-blocking `kqueue` on macOS, `epoll` on Linux and the checked, memory-mapped BFS index for municipality lookup. Leave external voice calls on the bounded workers. Preserve partial I/O, idle expiry, disconnect handling and loopback-only key exchange.

Edit `ui/` and `data/labor.json`. `tools/bundle.py` generates both native content tables and the standalone HTML. `xxd -i` embeds the resulting UI into the native binary. The release includes a separate validated data image alongside the executable. Rebuild the data image whenever the native record format changes.

## Classroom content

Write in Swiss Standard German. Link real judgments, parliamentary records and identified ballots at the relevant passage. Label invented settings and roles as classroom material. Distinguish legal reasoning, historical results and a pupil's own proposal. Treat a missing municipal result as missing. Maintain the source and geographic matching rules in `data/SOURCES.md`.

A participant's permanent API key belongs only to a single local key exchange. Keep it out of source, exports, URLs, logs and storage. The microphone starts on a deliberate action and stops on cancellation, disconnect, closing the dialog or changing the case. Test this path with the local provider fixture and synthetic audio.
