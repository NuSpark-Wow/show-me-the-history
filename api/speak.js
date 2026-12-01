// Show Me the History: voices (ElevenLabs text-to-speech)
// Five voices: Mr. Paul (host, Paul's own cloned voice) plus the four era experts.
// Env: ELEVENLABS_API_KEY (required for voices; without it the page uses the browser voice)
// Optional Vercel settings to swap any voice: VOICE_HOST, VOICE_ORIGINS, VOICE_EARLY, VOICE_LATER, VOICE_TODAY
// Optional: ELEVENLABS_MODEL (default eleven_flash_v2_5), HOST_MODEL (model for Mr. Paul's voice only)

const VOICES = {
  host:    { env: "VOICE_HOST",    id: "sumSx72mO93d2i8Wl5q0", name: "Mr. Paul (Paul M, newscaster clone)" },
  origins: { env: "VOICE_ORIGINS", id: "nzFihrBIvB34imQBuxub", name: "The Origins Expert (Josh)" },
  early:   { env: "VOICE_EARLY",   id: "c1uwEpPUcC16tq1udqxk", name: "The Early History Expert (Harper)" },
  later:   { env: "VOICE_LATER",   id: "Gfpl8Yo74Is0W6cPUWWT", name: "The Later History Expert (Max)" },
  today:   { env: "VOICE_TODAY",   id: "oAoF4NpW2Aqxplg9HdYB", name: "The Today and Beyond Expert (Stephanie)" }
};
const voiceId = who => process.env[VOICES[who].env] || VOICES[who].id;
const modelFor = who => (who === "host" && process.env.HOST_MODEL) || process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5";
const cache = new Map(); // repeat lines don't cost twice (resets when the server sleeps)

module.exports = async (req, res) => {
  if (!(await require("./_lwgate")(req, res, "show-me-the-history"))) return;
  if (!allowedRequest(req)) return blockRequest(res);
  const key = process.env.ELEVENLABS_API_KEY;

  // Health check you can open in a browser: /api/speak  (never shows the key)
  if (req.method === "GET") {
    const out = { api_key_set: !!key, voices: {} };
    for (const who of Object.keys(VOICES)) {
      const v = { name: VOICES[who].name, voice_id: voiceId(who) };
      if (key) {
        try {
          const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${v.voice_id}?output_format=mp3_22050_32`, {
            method: "POST", headers: { "xi-api-key": key, "content-type": "application/json" },
            body: JSON.stringify({ text: "Hi.", model_id: modelFor(who) })
          });
          v.status = r.ok ? "working" : `error ${r.status}: ${(await r.text()).slice(0, 160)}`;
        } catch (e) { v.status = "error: " + e.message; }
      }
      out.voices[who] = v;
    }
    return res.json(out);
  }
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!key) return res.status(501).json({ error: "voice_off" });

  const b = req.body || {};
  const who = VOICES[b.voice] ? b.voice : "host";
  const text = String(b.text || "").replace(/\[\[|\]\]/g, "").replace(/\s+/g, " ").trim().slice(0, 1500);
  if (!text) return res.status(400).json({ error: "empty" });
  const ck = who + "|" + text;
  if (cache.has(ck)) return res.json(cache.get(ck));

  try {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId(who)}?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        text: speakable(text),
        model_id: modelFor(who),
        voice_settings: { stability: 0.6, similarity_boost: 0.8, style: 0.1 }
      })
    });
    if (!r.ok) return res.status(502).json({ error: "voice_failed" });
    const out = { audio: Buffer.from(await r.arrayBuffer()).toString("base64") };
    if (cache.size > 300) cache.clear();
    cache.set(ck, out);
    return res.json(out);
  } catch (e) {
    return res.status(502).json({ error: "voice_failed" });
  }
};

// Read math out loud the right way: 3 x 4 -> "3 times 4", ° -> "degrees", π -> "pie", ² -> "squared"
function speakable(t) {
  return t
    .replace(/Today\+/g, "Today and Beyond").replace(/\bBC\b/g, "B C").replace(/\bAD\b/g, "A D").replace(/\bBCE\b/g, "B C E").replace(/\bCE\b/g, "C E")
    .replace(/(\d)\s?[x×]\s?(?=\d)/g, "$1 times ")
    .replace(/(\d)\s?°\s?F\b/g, "$1 degrees Fahrenheit").replace(/(\d)\s?°\s?C\b/g, "$1 degrees Celsius").replace(/°/g, " degrees")
    .replace(/π/g, "pie").replace(/²/g, " squared").replace(/³/g, " cubed").replace(/√/g, "the square root of ")
    .replace(/(\d)\s?÷\s?(?=\d)/g, "$1 divided by ").replace(/\bPSI\b/g, "P S I").replace(/\bpH\b/g, "P H");
}

// ---------- website lock ----------
// Only answer this tool's own pages and Paul's websites, so nobody else can run the tool on his credits.
// Add more sites in Vercel with an ALLOWED_SITES setting (comma separated); set LOCK_OFF to 1 to switch the lock off.
function allowedRequest(req) {
  if (String(process.env.LOCK_OFF || "") === "1") return true;
  const sites = ["nusparkpublishing.com", "nusparkmarketing.com", "nusparklearnwow.com"]
    .concat(String(process.env.ALLOWED_SITES || "").split(",").map(s => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(Boolean));
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").toLowerCase().split(":")[0];
  const ok = u => {
    try {
      const h = new URL(u).hostname.toLowerCase();
      return h === host || h === "localhost" || h === "127.0.0.1" || sites.some(d => h === d || h.endsWith("." + d));
    } catch (e) { return false; }
  };
  const origin = req.headers.origin, ref = req.headers.referer || req.headers.referrer;
  if (origin && origin !== "null") return ok(origin);
  if (ref) return ok(ref);
  return req.method === "GET";
}
function blockRequest(res) {
  res.statusCode = 403;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ error: "not_allowed", message: "This tool only works on NuSpark websites." }));
}
