import { createNeoService, NeoError } from "@/lib/neo";

// API 키는 서버 환경 변수로만 읽고, 응답에는 싣지 않는다.
const service = createNeoService({
  apiKey: process.env.NASA_API_KEY || "DEMO_KEY",
  baseUrl: process.env.NEOWS_BASE_URL || undefined,
});

export async function GET() {
  try {
    return Response.json(await service.getTodayFeed());
  } catch (error) {
    if (error instanceof NeoError) {
      return Response.json(
        { error: error.code },
        { status: error.code === "rate_limited" ? 429 : 502 },
      );
    }
    return Response.json({ error: "upstream_error" }, { status: 502 });
  }
}
