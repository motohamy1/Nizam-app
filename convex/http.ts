import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { organizeAndCleanTranscript, transcribeRawAudioBuffer } from "./audio";
import { runSpongyOrchestration } from "./spongyAI";

const http = httpRouter();

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
    },
  });
}

http.route({
  path: "/api/voice/orchestrate",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
});

http.route({
  path: "/api/voice/orchestrate",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const url = new URL(req.url);
    const userId = url.searchParams.get("userId")?.trim();
    const dayKey = url.searchParams.get("dayKey")?.trim();
    const recordedAtRaw = url.searchParams.get("recordedAt");
    const recordedAt = recordedAtRaw ? Number(recordedAtRaw) : Date.now();
    const languageHint = url.searchParams.get("languageHint") || undefined;
    const localId = url.searchParams.get("localId") || undefined;
    const tzRaw = url.searchParams.get("timeZoneOffsetMins");
    const timeZoneOffsetMins = tzRaw !== null && tzRaw !== "" ? Number(tzRaw) : undefined;
    const audioMimeType =
      url.searchParams.get("mimeType") || req.headers.get("content-type") || "audio/m4a";
    const previewMode = url.searchParams.get("previewMode") === "true";
    const revisingMessageId = url.searchParams.get("revisingMessageId") || undefined;

    if (!userId || !dayKey) {
      return jsonResponse({ success: false, error: "Missing userId or dayKey" }, 400);
    }

    const audioBuffer = await req.arrayBuffer();
    if (!audioBuffer || audioBuffer.byteLength === 0) {
      return jsonResponse({ success: false, error: "Empty audio payload" }, 400);
    }

    try {
      const result = await runSpongyOrchestration(
        ctx,
        {
          userId,
          dayKey,
          recordedAt: Number.isFinite(recordedAt) ? recordedAt : Date.now(),
          audioMimeType,
          languageHint,
          localId,
          timeZoneOffsetMins: Number.isFinite(timeZoneOffsetMins) ? timeZoneOffsetMins : undefined,
          previewMode,
          revisingMessageId,
        },
        audioBuffer
      );
      return jsonResponse(result, 200);
    } catch (err: any) {
      console.error("HTTP /api/voice/orchestrate error:", err);
      return jsonResponse(
        { success: false, error: err?.message || "Voice orchestration failed" },
        500
      );
    }
  }),
});

http.route({
  path: "/api/voice/transcribe",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
});

http.route({
  path: "/api/voice/transcribe",
  method: "POST",
  handler: httpAction(async (_ctx, req) => {
    const url = new URL(req.url);
    const languageHint = url.searchParams.get("languageHint") || undefined;
    const skipCleanup = url.searchParams.get("skipCleanup") === "true";
    const mimeType =
      url.searchParams.get("mimeType") || req.headers.get("content-type") || "audio/m4a";

    const audioBuffer = await req.arrayBuffer();
    if (!audioBuffer || audioBuffer.byteLength === 0) {
      return jsonResponse({ success: false, error: "Empty audio payload" }, 400);
    }

    try {
      let { transcript, detectedLanguage } = await transcribeRawAudioBuffer(audioBuffer, {
        languageHint,
        mimeType,
      });

      if (!transcript) {
        return jsonResponse(
          { success: false, transcript: "", detectedLanguage, error: "No speech detected" },
          200
        );
      }

      if (!skipCleanup) {
        transcript = await organizeAndCleanTranscript(
          transcript,
          process.env.GROQ_API_KEY,
          process.env.GEMINI_API_KEY
        );
      }

      return jsonResponse({
        success: true,
        transcript: transcript.trim(),
        detectedLanguage,
      });
    } catch (err: any) {
      console.error("HTTP /api/voice/transcribe error:", err);
      return jsonResponse(
        { success: false, error: err?.message || "Transcription failed" },
        500
      );
    }
  }),
});

export default http;
