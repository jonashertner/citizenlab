import titles from "./titles.json" with { type: "json" };

const origins = new Set(["https://citizenlab.ch", "https://www.citizenlab.ch"]);
const languages = { de: "Schweizer Hochdeutsch", fr: "Französisch", it: "Italienisch", rm: "Rumantsch Grischun", en: "Englisch" };
const provider = "https://api.openai.com/v1/realtime/client_secrets";

export async function handle(request, send = fetch) {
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
    return json({ service: "citizenlab-voice", cases: titles.de.length, languages: Object.keys(titles) });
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
  const selected = url.searchParams.get("dossier");
  if (
    !selected ||
    !/^\d{1,2}$/.test(selected) ||
    Number(selected) >= titles.de.length
  )
    return json({ error: "dossier" }, 400);
  const lang = url.searchParams.get("lang") ?? "de";
  if (!Object.hasOwn(languages, lang)) return json({ error: "language" }, 400);
  const authorization = request.headers.get("Authorization") || "";
  if (!/^Bearer [A-Za-z0-9._-]{6,512}$/.test(authorization))
    return json({ error: "key_required" }, 401);
  try {
    const remote = await send(provider, {
      method: "POST",
      redirect: "error",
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
          instructions:
            "Du führst mit einer erwachsenen Person ein kurzes Schweizer Unterrichtsgespräch zum erfundenen Fall «" +
            titles[lang][Number(selected)] +
            "». Stelle nach jedem Beitrag genau eine offene, faire Gegenfrage auf " + languages[lang] + ". Frage nach einer konkreten Folge für eine andere Person. Frage nie nach persönlichen Daten. Verzichte auf politische Überzeugungsversuche und Noten. Erfinde keine Gesetze, Urteile oder Messwerte.",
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
  fetch(request) {
    return handle(request);
  },
};
