import { calendarStatus } from "./calendar-clock.mjs";
import debate from "./debate.json" with { type: "json" };

const OPEN = Date.parse("2026-11-29T23:00:00Z");
const CLOSE = Date.parse("2026-12-31T23:00:00Z");
const DAY = 86_400_000;
const SESSION_MS = 300_000;
const TURN_MS = 35_000;
const MIN_TIME_TO_START = 4_000;
const MAX_TURNS = 12;
const MIN_TURN_INTERVAL = 4_000;
const MAX_STARTS_PER_MINUTE = 30;
const MAX_AUDIO = 15 * 16000 * 2;
const MIN_AUDIO = 8000; // A quarter-second of mono PCM16 at 16 kHz.
const DAILY_MICRO_USD = 10_000_000;
const MAX_REPLY_BYTES = 360;
const OUTPUT_TOKENS = 128;
// Standard API prices checked 2026-11-30. All bounds are in micro-USD.
// https://developers.openai.com/api/docs/models/whisper-1        $0.006/min
// https://developers.openai.com/api/docs/models/gpt-4o-mini    $0.15/$0.60 per 1M input/output tokens
// https://developers.openai.com/api/docs/models/tts-1          $15 per 1M characters
// A WAV constructed by this Worker contains at most 15s. Reserve one full minute.
// Count the text model's ENTIRE published context window as input, plus the
// explicit output cap, so the invariant does not depend on estimated tokenization
// or message framing. TTS input has at most 360 UTF-8 bytes (thus at most 360
// billed characters, even under UTF-16 counting). One request per stage, no retries.
// A transaction charges this complete worst case before the first provider call.
// Failed, interrupted and ambiguous calls keep their full reservation.
const TURN_MICRO_USD =
  6000 +
  Math.ceil((128000 * 15) / 100) +
  Math.ceil((OUTPUT_TOKENS * 60) / 100) +
  MAX_REPLY_BYTES * 15;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const localOrigins = new Set([
  "https://citizenlab.ch",
  "https://www.citizenlab.ch",
]);
const sessionPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const routes = new Set(["status", "start", "turn", "stop"]);

class Failure extends Error {
  constructor(code, status) {
    super(code);
    this.status = status;
  }
}
const fail = (code, status) => {
  throw new Failure(code, status);
};

// All dates in this finite campaign are CET, UTC+1. Day zero starts at
// midnight in Zürich on November 30. End is midnight after December 31.
function campaign(now) {
  if (now < OPEN || now >= CLOSE) return null;
  const day = Math.floor((now - OPEN) / DAY);
  return { day, midnight: OPEN + (day + 1) * DAY };
}

function responseHeaders(origin) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    Vary: "Origin",
    "X-Content-Type-Options": "nosniff",
    "Strict-Transport-Security": "max-age=31536000",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Referrer-Policy": "no-referrer",
  });
  if (localOrigins.has(origin))
    headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}
function json(headers, body, status = 200) {
  return Response.json(body, { status, headers });
}

export async function sponsoredRequest(request, env = {}) {
  const url = new URL(request.url),
    origin = request.headers.get("Origin");
  const headers = responseHeaders(origin);
  const route = url.pathname.replace(/^\/api\/sponsored\//, "");
  if (url.protocol !== "https:")
    return json(headers, { error: "https_required" }, 400);
  if (!localOrigins.has(origin)) return json(headers, { error: "origin" }, 403);
  if (!routes.has(route)) return json(headers, { error: "not_found" }, 404);
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set(
      "Access-Control-Allow-Headers",
      "authorization, content-type, x-gerecht-voice, x-sponsor-context",
    );
    headers.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== (route === "status" ? "GET" : "POST"))
    return json(headers, { error: "method" }, 405);
  if (route !== "status" && request.headers.get("X-Gerecht-Voice") !== "1")
    return json(headers, { error: "request" }, 400);
  if (
    env.SPONSOR_ENABLED !== "1" ||
    !env.SPONSOR_OPENAI_API_KEY ||
    !env.SPONSOR_LEDGER
  ) {
    return route === "status"
      ? json(headers, { available: false, reason: "sponsor_unavailable" })
      : json(headers, { error: "sponsor_unavailable" }, 503);
  }
  const id = env.SPONSOR_LEDGER.idFromName("citizenlab-sponsor-2026-global");
  try {
    const inner = await env.SPONSOR_LEDGER.get(id).fetch(request);
    headers.set("Content-Type", "application/json");
    return new Response(inner.body, { status: inner.status, headers });
  } catch {
    return json(headers, { error: "sponsor_unavailable" }, 503);
  }
}

function clipped(input, max) {
  if (typeof input !== "string") return "";
  // Bound CPU and bytes before placing the text in a prompt, cookie or billable
  // speech request. A code point occupies at least one UTF-8 byte.
  let output = "",
    bytes = 0;
  for (const point of input
    .trim()
    .slice(0, max)
    .replace(/[\u0000-\u001f\u007f]/g, " ")) {
    const next = textEncoder.encode(point).length;
    if (bytes + next > max) break;
    output += point;
    bytes += next;
  }
  return output.trim();
}
function wav(pcm) {
  const data = new Uint8Array(44 + pcm.length),
    view = new DataView(data.buffer);
  const label = (i, s) => data.set(textEncoder.encode(s), i);
  label(0, "RIFF");
  view.setUint32(4, pcm.length + 36, true);
  label(8, "WAVE");
  label(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, pcm.length, true);
  data.set(pcm, 44);
  return new Blob([data], { type: "audio/wav" });
}
function base64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
function fromBase64(string) {
  return Uint8Array.from(atob(string), (char) => char.charCodeAt(0));
}
async function boundedBody(entity, limit, code, status, signal) {
  const length = entity.headers.get("Content-Length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))
    fail(code, status);
  const reader = entity.body?.getReader();
  if (!reader) fail(code, status);
  const chunks = [];
  let total = 0;
  const cancel = () => {
    reader.cancel().catch(() => {});
  };
  if (signal?.aborted) {
    cancel();
    fail(code, status);
  }
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal?.aborted) fail(code, status);
      if (done) break;
      total += value.length;
      if (total > limit) {
        cancel();
        fail(code, status);
      }
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  const output = new Uint8Array(total);
  let i = 0;
  for (const chunk of chunks) {
    output.set(chunk, i);
    i += chunk.length;
  }
  return output;
}
function authorization(request) {
  const value = request.headers.get("Authorization") || "";
  const token = value.startsWith("Bearer ") ? value.slice(7) : "";
  if (!sessionPattern.test(token)) fail("session_expired", 410);
  return token;
}
function selection(url) {
  const age = url.searchParams.get("age"),
    lang = url.searchParams.get("lang"),
    index = url.searchParams.get("dossier");
  if (!["16", "17", "18"].includes(age)) fail("voice_age", 403);
  if (!Object.hasOwn(debate.cases, lang)) fail("language", 400);
  if (
    !/^(?:0|[1-9]\d?)$/.test(index || "") ||
    !debate.cases[lang][Number(index)]
  )
    fail("dossier", 400);
  return { lang, index: Number(index) };
}

// Legacy fetch-handler Durable Object, also usable with a real SQLite fixture.
// Every edge location addresses just one named instance. Persistent data consists
// of aggregate counters, random bearer IDs, public case/language choices, limits
// and a random key. Audio, conversation and remote responses are never written.
export class SponsoredVoiceLedger {
  constructor(state, env) {
    this.storage = state.storage;
    this.sql = state.storage.sql;
    this.env = env;
    this.running = new Map();
    this.now = () => Date.now();
    this.send = (...args) => fetch(...args);
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS daily (day INTEGER PRIMARY KEY, charged INTEGER NOT NULL)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS starts (slot INTEGER PRIMARY KEY, amount INTEGER NOT NULL)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, lang TEXT NOT NULL, dossier INTEGER NOT NULL, expires INTEGER NOT NULL, turns INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, busy INTEGER NOT NULL DEFAULT 0)",
    );
    this.sql.exec(
      "CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, secret TEXT NOT NULL)",
    );
    this.sql.exec(
      "INSERT OR IGNORE INTO settings VALUES (1,?)",
      base64(crypto.getRandomValues(new Uint8Array(32))),
    );
    const raw = this.first("SELECT secret FROM settings WHERE id=1").secret;
    this.key = crypto.subtle.importKey(
      "raw",
      fromBase64(raw),
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
  }
  first(query, ...values) {
    return this.sql.exec(query, ...values).toArray()[0];
  }
  hasRoom(day) {
    return (
      (this.first("SELECT charged FROM daily WHERE day=?", day)?.charged || 0) +
        TURN_MICRO_USD <=
      DAILY_MICRO_USD
    );
  }
  requireSession(id, now) {
    const row = this.first("SELECT * FROM sessions WHERE id=?", id);
    if (!row || now >= row.expires) fail("session_expired", 410);
    return row;
  }
  start(url, now, c) {
    const { lang, index } = selection(url);
    if (index >= calendarStatus(now).openDoors) fail("door_locked", 423);
    return this.storage.transactionSync(() => {
      if (c.midnight - now <= MIN_TIME_TO_START) fail("sponsor_closed", 410);
      if (!this.hasRoom(c.day)) fail("daily_limit", 429);
      const slot = Math.floor(now / 60000);
      this.sql.exec("DELETE FROM sessions WHERE expires<=?", now);
      this.sql.exec("DELETE FROM starts WHERE slot<?", slot);
      if (
        (this.first("SELECT amount FROM starts WHERE slot=?", slot)?.amount ||
          0) >= MAX_STARTS_PER_MINUTE
      )
        fail("rate_limit", 429);
      this.sql.exec(
        "INSERT INTO starts VALUES (?,1) ON CONFLICT(slot) DO UPDATE SET amount=amount+1",
        slot,
      );
      const session = crypto.randomUUID(),
        expiresAt = Math.min(now + SESSION_MS, c.midnight);
      this.sql.exec(
        "INSERT INTO sessions(id,lang,dossier,expires) VALUES (?,?,?,?)",
        session,
        lang,
        index,
        expiresAt,
      );
      return { session, expiresAt, maxSeconds: 15 };
    });
  }
  charge(id, now) {
    return this.storage.transactionSync(() => {
      const c = campaign(now);
      if (!c) fail("sponsor_closed", 410);
      const row = this.requireSession(id, now);
      if (row.expires - now < MIN_TIME_TO_START) fail("session_expired", 410);
      if (row.busy) fail("turn_busy", 409);
      if (row.turns >= MAX_TURNS) fail("turn_limit", 429);
      if (row.turns && now - row.last < MIN_TURN_INTERVAL)
        fail("rate_limit", 429);
      if (!this.hasRoom(c.day)) fail("daily_limit", 429);
      this.sql.exec(
        "INSERT INTO daily VALUES (?,?) ON CONFLICT(day) DO UPDATE SET charged=charged+excluded.charged",
        c.day,
        TURN_MICRO_USD,
      );
      this.sql.exec(
        "UPDATE sessions SET busy=1,turns=turns+1,last=? WHERE id=?",
        now,
        id,
      );
      return row;
    });
  }
  async encodeContext(id, transcript, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = textEncoder.encode(
      JSON.stringify([clipped(transcript, 600), text]),
    );
    const sealed = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: textEncoder.encode(id) },
        await this.key,
        bytes,
      ),
    );
    const output = new Uint8Array(iv.length + sealed.length);
    output.set(iv);
    output.set(sealed, iv.length);
    return base64(output);
  }
  async decodeContext(id, token) {
    if (!token) return [];
    if (token.length > 3072) fail("invalid_context", 400);
    try {
      const bytes = fromBase64(token),
        plain = await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: bytes.subarray(0, 12),
            additionalData: textEncoder.encode(id),
          },
          await this.key,
          bytes.subarray(12),
        );
      const [prior, reply] = JSON.parse(textDecoder.decode(plain));
      return [
        { role: "user", content: prior },
        { role: "assistant", content: reply },
      ];
    } catch {
      fail("invalid_context", 400);
    }
  }
  async turn(request, id) {
    const first = this.requireSession(id, this.now());
    if (first.busy) fail("turn_busy", 409);
    if (
      request.headers.get("Content-Type") !== "application/octet-stream" ||
      request.headers.has("Content-Encoding")
    )
      fail("invalid_audio", 400);
    const readDeadline = AbortSignal.timeout(
      Math.min(8000, Math.max(1, first.expires - this.now())),
    );
    const pcm = await boundedBody(
      request,
      MAX_AUDIO,
      "invalid_audio",
      400,
      readDeadline,
    );
    if (
      pcm.length < MIN_AUDIO ||
      pcm.length % 2 ||
      (textDecoder.decode(pcm.subarray(0, 4)) === "RIFF" &&
        textDecoder.decode(pcm.subarray(8, 12)) === "WAVE")
    )
      fail("invalid_audio", 400);
    const prior = await this.decodeContext(
      id,
      request.headers.get("X-Sponsor-Context"),
    );
    const now = this.now(),
      row = this.charge(id, now);
    const controller = new AbortController();
    this.running.set(id, controller);
    const deadline = Math.min(row.expires, now + TURN_MS);
    const timer = setTimeout(
      () => controller.abort(),
      Math.max(1, deadline - this.now()),
    );
    const check = () => {
      if (controller.signal.aborted || this.now() >= deadline)
        fail("session_expired", 410);
    };
    const provider = async (path, body, isForm, limit) => {
      check();
      const headers = new Headers({
        Authorization: "Bearer " + this.env.SPONSOR_OPENAI_API_KEY,
      });
      if (!isForm) headers.set("Content-Type", "application/json");
      const response = await this.send("https://api.openai.com/v1/" + path, {
        method: "POST",
        headers,
        body: isForm ? body : JSON.stringify(body),
        redirect: "manual",
        signal: controller.signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        fail("voice_provider_error", 502);
      }
      return boundedBody(
        response,
        limit,
        "voice_provider_error",
        502,
        controller.signal,
      );
    };
    try {
      const form = new FormData();
      form.set("model", "whisper-1");
      form.set("file", wav(pcm), "turn.wav");
      form.set("response_format", "json");
      if (row.lang === "rm") form.set("prompt", "Rumantsch Grischun.");
      else form.set("language", row.lang);
      const speech = JSON.parse(
        textDecoder.decode(
          await provider("audio/transcriptions", form, true, 16384),
        ),
      );
      const transcript = clipped(speech.text, 1200);
      if (!transcript) fail("no_speech", 422);
      const messages = [
        {
          role: "system",
          content:
            debate.method +
            "\n" +
            debate.cases[row.lang][row.dossier] +
            "\nAnswer in one short spoken response, at most two sentences and one question. Do not ask for personal information.",
        },
        ...prior,
        { role: "user", content: transcript },
      ];
      const chat = JSON.parse(
        textDecoder.decode(
          await provider(
            "chat/completions",
            {
              model: "gpt-4o-mini-2024-07-18",
              messages,
              max_completion_tokens: OUTPUT_TOKENS,
              store: false,
              n: 1,
              service_tier: "default",
            },
            false,
            16384,
          ),
        ),
      );
      const text = clipped(
        chat.choices?.[0]?.message?.content,
        MAX_REPLY_BYTES,
      );
      if (!text) fail("voice_provider_error", 502);
      const sound = await provider(
        "audio/speech",
        { model: "tts-1", voice: "nova", input: text, response_format: "mp3" },
        false,
        768000,
      );
      if (!sound.length) fail("voice_provider_error", 502);
      const context = await this.encodeContext(id, transcript, text);
      check();
      return {
        text,
        transcript,
        audio: base64(sound),
        context,
        expiresAt: row.expires,
      };
    } catch (error) {
      if (error instanceof Failure) throw error;
      if (controller.signal.aborted) fail("session_expired", 410);
      fail("voice_provider_error", 502);
    } finally {
      clearTimeout(timer);
      this.running.delete(id);
      this.sql.exec("UPDATE sessions SET busy=0 WHERE id=?", id);
    }
  }
  async fetch(request) {
    const url = new URL(request.url),
      route = url.pathname.split("/").pop();
    try {
      if ((route === "start" || route === "stop") && request.body) {
        await boundedBody(
          request,
          0,
          "request",
          400,
          AbortSignal.timeout(2000),
        );
      }
      const now = this.now(),
        c = campaign(now);
      if (route === "status") {
        const reason =
          !c || c.midnight - now < MIN_TIME_TO_START
            ? "sponsor_closed"
            : !this.hasRoom(c.day)
              ? "daily_limit"
              : null;
        return Response.json({ available: !reason, reason });
      }
      if (route === "stop") {
        const id = authorization(request);
        this.running.get(id)?.abort();
        this.sql.exec("DELETE FROM sessions WHERE id=?", id);
        return Response.json({ stopped: true });
      }
      if (!c) fail("sponsor_closed", 410);
      if (route === "start") {
        return Response.json(this.start(url, now, c));
      }
      if (route === "turn")
        return Response.json(await this.turn(request, authorization(request)));
      fail("not_found", 404);
    } catch (error) {
      if (error instanceof Failure)
        return Response.json(
          { error: error.message },
          { status: error.status },
        );
      return Response.json({ error: "sponsor_unavailable" }, { status: 503 });
    }
  }
}

export const limits = Object.freeze({
  OPEN,
  CLOSE,
  DAILY_MICRO_USD,
  TURN_MICRO_USD,
  MAX_AUDIO,
  MAX_TURNS,
});
