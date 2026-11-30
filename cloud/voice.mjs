import { calendarRequest } from "./calendar.mjs";
import { calendarStatus } from "./calendar-clock.mjs";
import debate from "./debate.json" with { type: "json" };

import { sponsoredRequest } from "./sponsor.mjs";
export { SponsoredVoiceLedger } from "./sponsor.mjs";

const origins = new Set(["https://citizenlab.ch", "https://www.citizenlab.ch"]);
const provider = "https://api.openai.com/v1/realtime/client_secrets";

export async function handle(request, send = fetch, now = Date.now()) {
  const url = new URL(request.url),
    origin = request.headers.get("Origin");
  const headers = new Headers({
    "Cache-Control": "no-store",
    Vary: "Origin",
    "Strict-Transport-Security": "max-age=31536000",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  function json(body, status = 200) {
    return Response.json(body, { status, headers });
  }
  if (url.protocol !== "https:") return json({ error: "https_required" }, 400);
  if (url.pathname === "/health" && request.method === "GET")
    return json({ service: "citizenlab-voice", cases: debate.cases.de.length, languages: Object.keys(debate.cases), ageRange: [16, 18] });
  if (url.pathname !== "/api/realtime/session")
    return json({ error: "not_found" }, 404);
  if (!origins.has(origin)) return json({ error: "origin" }, 403);
  headers.set("Access-Control-Allow-Origin", origin);
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set(
      "Access-Control-Allow-Headers",
      "authorization, x-gerecht-voice",
    );
    headers.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "POST") return json({ error: "method" }, 405);
  if (request.headers.get("X-Gerecht-Voice") !== "1")
    return json({ error: "request" }, 400);
  if (!["16", "17", "18"].includes(url.searchParams.get("age")))
    return json({ error: "voice_age" }, 403);
  const selected = url.searchParams.get("dossier");
  if (
    !selected ||
    !/^\d{1,2}$/.test(selected) ||
    Number(selected) >= debate.cases.de.length
  )
    return json({ error: "dossier" }, 400);
  if (Number(selected) >= calendarStatus(now).openDoors) return json({error:"door_locked"}, 423);
  const lang = url.searchParams.get("lang") ?? "de";
  if (!Object.hasOwn(debate.cases, lang)) return json({ error: "language" }, 400);
  const authorization = request.headers.get("Authorization") || "";
  if (!/^Bearer [A-Za-z0-9._-]{6,512}$/.test(authorization))
    return json({ error: "key_required" }, 401);
  try {
    const remote = await send(provider, {
      method: "POST",
      redirect: "manual",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        expires_after: { anchor: "created_at", seconds: 60 },
        session: {
          type: "realtime",
          model: "gpt-realtime",
          audio: { output: { voice: "marin" } },
          instructions: debate.method + "\n" + debate.cases[lang][Number(selected)],
        },
      }),
    });
    if (!remote.ok) {
      await remote.body?.cancel();
      return json(
        { error: "voice_provider_error" },
        [401, 403, 429].includes(remote.status) ? remote.status : 502,
      );
    }
    const reader = remote.body?.getReader();
    if (!reader) return json({ error: "voice_provider_error" }, 502);
    let length = 0;
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 32768) {
        await reader.cancel();
        return json({ error: "voice_provider_error" }, 502);
      }
      chunks.push(value);
    }
    const decoded = JSON.parse(await new Blob(chunks).text());
    if (
      typeof decoded.value !== "string" ||
      !decoded.value ||
      decoded.value.length > 4096
    )
      return json({ error: "voice_provider_error" }, 502);
    return json({ value: decoded.value });
  } catch {
    return json({ error: "voice_provider_error" }, 502);
  }
}
export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/api/calendar/") || path.startsWith("/api/lab/")) return calendarRequest(request);
    if (path.startsWith("/api/sponsored/")) {
      return sponsoredRequest(request, env);
    }
    return handle(request);
  },
};
