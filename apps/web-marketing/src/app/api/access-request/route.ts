import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function apiBase(): string | null {
  const port = process.env.AEGIS_API_PORT?.trim();
  const raw =
    process.env.AEGIS_API_URL?.trim() ||
    process.env.NEXT_PUBLIC_AEGIS_API_URL?.trim() ||
    (port ? `http://127.0.0.1:${port}` : "") ||
    "";
  if (!raw) return null;
  return raw.replace(/\/$/, "");
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 422 });
  }
  // Prefer AEGIS_API_URL; in local dev also accept NEXT_PUBLIC / default :8080
  const base =
    apiBase() ??
    (process.env.NODE_ENV === "development"
      ? (process.env.NEXT_PUBLIC_AEGIS_API_URL?.trim().replace(/\/$/, "") || "http://127.0.0.1:8080")
      : null);
  if (!base) {
    return NextResponse.json(
      {
        error: "access_request_unavailable",
        message:
          "Access requests are not configured on this site. Set AEGIS_API_URL on the marketing deployment, or POST to the Aegis API /v1/public/access-request directly (staging: staging-api.salanor.com).",
      },
      { status: 503 },
    );
  }
  try {
    const res = await fetch(`${base}/v1/public/access-request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ error: "Empty response" }));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json(
      {
        error: "access_request_unavailable",
        message: `Could not reach the access-request API at ${base}.`,
      },
      { status: 502 },
    );
  }
}
