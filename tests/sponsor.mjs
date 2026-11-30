import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "../cloud/voice.mjs";
import { SponsoredVoiceLedger, limits } from "../cloud/sponsor.mjs";

const base = "https://voice.example/api/sponsored/",
  origin = "https://citizenlab.ch";
const midnight = Date.parse("2026-12-25T23:00:00Z");
const defaultPcm = new Uint8Array(16000).fill(1);
function sqlFixture() {
  const db = new DatabaseSync(":memory:");
  return {
    db,
    sql: {
      exec(query, ...values) {
        const rows = db.prepare(query).all(...values);
        return { toArray: () => rows };
      },
    },
    transactionSync(fn) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = fn();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
function fixture(storage = sqlFixture()) {
  const ids = new Set(),
    external = [];
  const env = {
    SPONSOR_ENABLED: "1",
    SPONSOR_OPENAI_API_KEY: "fixture-server-only",
  };
  let now = midnight - 120000;
  const ledger = new SponsoredVoiceLedger({ storage }, env);
  ledger.now = () => now;
  env.SPONSOR_LEDGER = {
    idFromName(name) {
      ids.add(name);
      return name;
    },
    get() {
      return ledger;
    },
  };
  const mock = async (url, opts) => {
    external.push({ url, opts });
    assert.equal(
      opts.headers.get("Authorization"),
      "Bearer fixture-server-only",
    );
    assert.equal(opts.redirect, "manual");
    if (url.endsWith("/transcriptions"))
      return Response.json({
        text: "I think two people should be able to sit together.",
      });
    if (url.endsWith("/completions"))
      return Response.json({
        choices: [
          { message: { content: "Who might prefer separate tables?" } },
        ],
      });
    if (url.endsWith("/speech"))
      return new Response(new Uint8Array([73, 68, 51, 1, 2]), {
        headers: { "Content-Type": "audio/mpeg" },
      });
    throw Error("Unexpected provider endpoint");
  };
  ledger.send = mock;
  function call(path, { method, token, body, context, headers = {} } = {}) {
    const h = new Headers({
      Origin: origin,
      "X-Gerecht-Voice": "1",
      ...headers,
    });
    if (token) h.set("Authorization", "Bearer " + token);
    if (context) h.set("X-Sponsor-Context", context);
    if (body !== undefined && !h.has("Content-Type"))
      h.set("Content-Type", "application/octet-stream");
    const req = new Request(base + path, {
      method: method || (path === "status" ? "GET" : "POST"),
      headers: h,
      ...(body === undefined ? {} : { body, duplex: "half" }),
    });
    return worker.fetch(req, env);
  }
  async function start(lang = "en", dossier = 23) {
    const res = await call("start?lang=" + lang + "&age=17&dossier=" + dossier);
    assert.equal(res.status, 200);
    return res.json();
  }
  const turn = (session, o = {}) =>
    call("turn", { token: session, body: defaultPcm, ...o });
  return {
    env,
    ledger,
    storage,
    ids,
    external,
    call,
    start,
    turn,
    mock,
    setNow: (n) => (now = n),
    add: (n) => (now += n),
    charged: () =>
      storage.sql.exec("SELECT SUM(charged) AS v FROM daily").toArray()[0].v ||
      0,
  };
}
async function problem(result, status, error) {
  const res = await result;
  assert.equal(res.status, status);
  assert.deepEqual(await res.json(), { error });
}
test("origin, opt-in, payload, eligibility and sponsored window fail closed", async () => {
  const f = fixture();
  let r = await f.call("status");
  assert.deepEqual(await r.json(), { available: true, reason: null });
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), origin);
  await problem(f.call("start?lang=en&dossier=0&age=15"), 403, "voice_age");
  await problem(f.call("start?lang=en&dossier=0&age=19"), 403, "voice_age");
  await problem(f.call("start?lang=x&dossier=0&age=16"), 400, "language");
  await problem(f.call("start?lang=fr&dossier=24&age=18"), 400, "dossier");
  await problem(
    f.call("start?lang=en&dossier=0&age=16", { body: "unexpected" }),
    400,
    "request",
  );
  await problem(
    f.call("start", { headers: { "X-Gerecht-Voice": "0" } }),
    400,
    "request",
  );
  await problem(
    f.call("status", { headers: { Origin: "https://other.example" } }),
    403,
    "origin",
  );
  await problem(f.call("other"), 404, "not_found");
  assert.equal((await f.call("turn", { method: "OPTIONS" })).status, 204);
  f.setNow(limits.OPEN - 1);
  await problem(
    f.call("start?lang=en&dossier=0&age=16"),
    410,
    "sponsor_closed",
  );
  f.setNow(limits.OPEN);
  await problem(f.call("start?lang=en&dossier=0&age=16"), 423, "door_locked");
  f.setNow(Date.parse("2026-12-01T08:00:00Z"));
  assert.ok((await f.start("en",0)).session);
  f.setNow(limits.CLOSE);
  assert.deepEqual(await (await f.call("status")).json(), {
    available: false,
    reason: "sponsor_closed",
  });
  f.env.SPONSOR_ENABLED = "0";
  assert.deepEqual(await (await f.call("status")).json(), {
    available: false,
    reason: "sponsor_unavailable",
  });
  f.env.SPONSOR_ENABLED = "1";
  delete f.env.SPONSOR_OPENAI_API_KEY;
  await problem(f.call("turn"), 503, "sponsor_unavailable");
  assert.equal(f.external.length, 0);
  assert.deepEqual([...f.ids], ["citizenlab-sponsor-2026-global"]);
});
test("server validates PCM duration and actual streamed size before booking spend", async () => {
  const f = fixture(),
    { session } = await f.start();
  for (const bad of [
    new Uint8Array(0),
    new Uint8Array(7999),
    new Uint8Array(8001),
    new Uint8Array(limits.MAX_AUDIO + 2),
  ]) {
    await problem(f.turn(session, { body: bad }), 400, "invalid_audio");
  }
  const fakeWav = defaultPcm.slice();
  fakeWav.set(new TextEncoder().encode("RIFF"), 0);
  fakeWav.set(new TextEncoder().encode("WAVE"), 8);
  await problem(f.turn(session, { body: fakeWav }), 400, "invalid_audio");
  await problem(
    f.turn(session, { headers: { "Content-Type": "audio/webm" } }),
    400,
    "invalid_audio",
  );
  await problem(
    f.turn(session, { headers: { "Content-Encoding": "gzip" } }),
    400,
    "invalid_audio",
  );
  const oversized = new ReadableStream({
    start(c) {
      c.enqueue(new Uint8Array(300000));
      c.enqueue(new Uint8Array(240000));
      c.close();
    },
  });
  await problem(
    f.turn(session, { body: oversized, headers: { "Content-Length": "2" } }),
    400,
    "invalid_audio",
  );
  assert.equal(f.charged(), 0);
  assert.equal(f.external.length, 0);
  assert.equal(
    (await f.turn(session, { body: new Uint8Array(limits.MAX_AUDIO).fill(1) }))
      .status,
    200,
  );
  const form = f.external[0].opts.body,
    wav = new Uint8Array(await form.get("file").arrayBuffer());
  const view = new DataView(wav.buffer);
  assert.equal(wav.length, 480044);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint16(34, true), 16);
});
test("fixed providers preserve an encrypted last exchange across object restart; no pupil text in SQLite", async () => {
  const f = fixture(),
    { session } = await f.start("rm");
  const res = await f.turn(session),
    reply = await res.json();
  assert.equal(res.status, 200);
  assert.equal(reply.audio, "SUQzAQI=");
  assert.ok(reply.context);
  assert.equal(f.external[0].opts.body.get("model"), "whisper-1");
  assert.equal(f.external[0].opts.body.get("prompt"), "Rumantsch Grischun.");
  const chat = JSON.parse(f.external[1].opts.body);
  assert.equal(chat.model, "gpt-4o-mini-2024-07-18");
  assert.equal(chat.max_completion_tokens, 128);
  assert.equal(chat.store, false);
  assert.equal(chat.service_tier, "default");
  const tts = JSON.parse(f.external[2].opts.body);
  assert.equal(tts.model, "tts-1");
  assert.equal(tts.input, reply.text);
  assert.equal(f.charged(), limits.TURN_MICRO_USD);
  assert.equal(reply.context.includes(reply.text), false);
  const f2 = fixture(f.storage);
  f2.add(5000);
  assert.equal(
    (await f2.turn(session, { context: reply.context })).status,
    200,
  );
  const messages = JSON.parse(f2.external[1].opts.body).messages;
  assert.deepEqual(messages.slice(1, 3), [
    { role: "user", content: reply.transcript },
    { role: "assistant", content: reply.text },
  ]);
  const other = await f2.start();
  await problem(
    f2.turn(other.session, { context: reply.context }),
    400,
    "invalid_context",
  );
  const saved = ["daily", "starts", "sessions", "settings"].flatMap((t) =>
    f.storage.sql.exec("SELECT * FROM " + t).toArray(),
  );
  const stored = JSON.stringify(saved);
  assert.ok(
    ![
      reply.transcript,
      reply.text,
      reply.context,
      reply.audio,
      f.env.SPONSOR_OPENAI_API_KEY,
    ].some((x) => stored.includes(x)),
  );
});
test("provider failure and uncertain outcomes keep their entire reservation and never retry", async () => {
  const f = fixture(),
    s = await f.start();
  let attempts = 0;
  f.ledger.send = async () => {
    attempts++;
    throw Error("upstream");
  };
  await problem(f.turn(s.session), 502, "voice_provider_error");
  assert.equal(attempts, 1);
  assert.equal(f.charged(), limits.TURN_MICRO_USD);
  f.add(5000);
  f.ledger.send = async () => Response.json({ text: "" });
  await problem(f.turn(s.session), 422, "no_speech");
  assert.equal(f.charged(), 2 * limits.TURN_MICRO_USD);
});
test("same session cannot overlap; simultaneous final reservations cannot overspend", async () => {
  const f = fixture(),
    first = await f.start(),
    second = await f.start();
  const day = Math.floor((midnight - 120000 - limits.OPEN) / 86400000);
  const previous =
    Math.floor(limits.DAILY_MICRO_USD / limits.TURN_MICRO_USD) - 1;
  f.storage.sql.exec(
    "INSERT INTO daily VALUES (?,?)",
    day,
    previous * limits.TURN_MICRO_USD,
  );
  let release, notify;
  const reached = new Promise((resolve) => (notify = resolve)),
    hold = new Promise((resolve) => (release = resolve));
  f.ledger.send = async (url, opts) => {
    if (url.endsWith("/transcriptions")) {
      notify();
      await hold;
    }
    return f.mock(url, opts);
  };
  const last = f.turn(first.session);
  await reached;
  await problem(f.turn(first.session), 409, "turn_busy");
  await problem(f.turn(second.session), 429, "daily_limit");
  await problem(f.call("start?age=17&lang=en&dossier=0"), 429, "daily_limit");
  assert.deepEqual(await (await f.call("status")).json(), {
    available: false,
    reason: "daily_limit",
  });
  release();
  assert.equal((await last).status, 200);
  assert.equal(f.charged(), (previous + 1) * limits.TURN_MICRO_USD);
  assert.ok(f.charged() <= 10_000_000);
  f.setNow(midnight);
  assert.deepEqual(await (await f.call("status")).json(), {
    available: true,
    reason: null,
  });
  await problem(f.turn(first.session), 410, "session_expired");
  assert.ok((await f.start()).session);
});
test("five minutes, Swiss midnight, cancellation, rate and turn ceilings are enforced on the server", async () => {
  const f = fixture();
  f.setNow(midnight - 1000000);
  const s = await f.start();
  assert.equal(s.expiresAt, midnight - 700000);
  assert.equal(s.maxSeconds, 15);
  f.setNow(s.expiresAt);
  await problem(f.turn(s.session), 410, "session_expired");
  assert.equal(f.charged(), 0);
  f.setNow(midnight - 8000);
  const late = await f.start();
  assert.equal(late.expiresAt, midnight);
  f.ledger.send = async (url, opts) => {
    const result = await f.mock(url, opts);
    f.setNow(midnight);
    return result;
  };
  await problem(f.turn(late.session), 410, "session_expired");
  assert.equal(f.external.length, 1);
  const g = fixture(),
    live = await g.start();
  let notify, release;
  const gate = new Promise((r) => (release = r)),
    reached = new Promise((r) => (notify = r));
  g.ledger.send = async (url, opts) => {
    notify();
    await gate;
    assert.ok(opts.signal.aborted);
    throw Error("cancelled");
  };
  const pending = g.turn(live.session);
  await reached;
  assert.equal((await g.call("stop", { token: live.session })).status, 200);
  release();
  await problem(pending, 410, "session_expired");
  await problem(g.turn(live.session), 410, "session_expired");
  const h = fixture(),
    limited = await h.start();
  assert.equal((await h.turn(limited.session)).status, 200);
  await problem(h.turn(limited.session), 429, "rate_limit");
  for (let i = 1; i < limits.MAX_TURNS; i++) {
    h.add(4000);
    assert.equal((await h.turn(limited.session)).status, 200);
  }
  h.add(4000);
  await problem(h.turn(limited.session), 429, "turn_limit");
  const burst = fixture();
  await Promise.all(Array.from({ length: 30 }, () => burst.start()));
  await problem(
    burst.call("start?age=16&lang=de&dossier=1"),
    429,
    "rate_limit",
  );
});

test("UTF-8 bounds, opaque context and manual redirects remain safe on worst-length model responses", async () => {
  const f = fixture(),
    { session } = await f.start();
  let spoken;
  f.ledger.send = async (url, options) => {
    if (url.endsWith("/transcriptions"))
      return Response.json({ text: "ä".repeat(4000) });
    if (url.endsWith("/completions")) {
      const body = JSON.parse(options.body);
      assert.ok(Buffer.byteLength(body.messages.at(-1).content) <= 1200);
      return Response.json({
        choices: [{ message: { content: "界".repeat(1300) } }],
      });
    }
    spoken = JSON.parse(options.body).input;
    return new Response(new Uint8Array([73, 68, 51]));
  };
  const reply = await (await f.turn(session)).json();
  assert.ok(
    spoken.length > 0 &&
      Buffer.byteLength(spoken) <= 360 &&
      reply.context.length < 3072,
  );
  f.add(5000);
  let count = 0;
  f.ledger.send = async (_url, opts) => {
    count++;
    assert.equal(opts.redirect, "manual");
    return new Response(null, {
      status: 307,
      headers: { Location: "https://example.invalid/" },
    });
  };
  await problem(
    f.turn(session, { context: reply.context }),
    502,
    "voice_provider_error",
  );
  assert.equal(count, 1);
  assert.equal(f.charged(), 2 * limits.TURN_MICRO_USD);
});

test("non-null empty POST stream from workerd is accepted, and meaningful body bytes are rejected", async () => {
  const f = fixture();
  const empty = () =>
    new ReadableStream({
      start(controller) {
        controller.close();
      },
    });
  const res = await f.call("start?age=16&lang=de&dossier=0", { body: empty() });
  assert.equal(res.status, 200);
  const { session } = await res.json();
  await problem(
    f.call("stop", { token: session, body: new Uint8Array([1]) }),
    400,
    "request",
  );
  assert.equal(
    (await f.call("stop", { token: session, body: empty() })).status,
    200,
  );
});
