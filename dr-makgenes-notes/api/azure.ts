import { allowed, env, json, refuse, relay } from "./_guard";

export const config = { runtime: "edge" };

/** Microsoft's South African voices: GET /api/azure?op=voices, POST /api/azure?op=tts (SSML). */
export default async function handler(req: Request): Promise<Response> {
  const key = env("AZURE_SPEECH_KEY");
  const region = env("AZURE_SPEECH_REGION") || "southafricanorth";
  if (!key)
    return json(
      {
        error: { message: "The practice has no Microsoft Speech key set up." },
      },
      503,
    );
  const op = new URL(req.url).searchParams.get("op");
  const refused = refuse(req, 200_000);
  if (refused) return refused;
  const denied = await allowed(req);
  if (denied) return denied;
  const base = `https://${region}.tts.speech.microsoft.com/cognitiveservices`;
  if (op === "voices" && req.method === "GET")
    return relay(
      await fetch(`${base}/voices/list`, {
        headers: { "Ocp-Apim-Subscription-Key": key },
      }),
    );
  if (op === "tts" && req.method === "POST")
    return relay(
      await fetch(`${base}/v1`, {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": key,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat":
            req.headers.get("x-microsoft-outputformat") ??
            "audio-24khz-48kbitrate-mono-mp3",
        },
        body: await req.text(),
      }),
    );
  return json({ error: { message: "Unknown service." } }, 404);
}
