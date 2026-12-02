
import * as crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SESSION_COOKIE = "__Host-myplanet_session";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function getCustomerGid(
  request: NextRequest
): Promise<string | null> {
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;

  if (!sessionToken || !/^[a-f0-9]{64}$/.test(sessionToken)) {
    return null;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    throw new Error("Supabase configuration is missing");
  }

  const baseUrl = supabaseUrl.replace(/\/$/, "");
  const tokenHash = hashToken(sessionToken);

  const params = new URLSearchParams({
    token_hash: `eq.${tokenHash}`,
    revoked_at: "is.null",
    expires_at: `gt.${new Date().toISOString()}`,
    select: "customer_gid",
  });

  const response = await fetch(
    `${baseUrl}/rest/v1/customer_sessions?${params.toString()}`,
    {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error("Unable to verify customer session");
  }

  const sessions = await response.json();

  if (!Array.isArray(sessions) || sessions.length !== 1) {
    return null;
  }

  return sessions[0].customer_gid;
}

export async function POST(request: NextRequest) {
  try {
    // 1. Verify the existing My Planet customer session.

    const customerGid = await getCustomerGid(request);

    if (!customerGid) {
      return NextResponse.json(
        {
          success: false,
          error: "Please log in to My Planet.",
        },
        { status: 401 }
      );
    }

    // 2. Read and validate the submitted result.

    let body: {
      attemptId?: unknown;
      elapsedMs?: unknown;
    };

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid request.",
        },
        { status: 400 }
      );
    }

    const attemptId = body.attemptId;
    const submittedElapsedMs = body.elapsedMs;

    if (
      typeof attemptId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        attemptId
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid game attempt.",
        },
        { status: 400 }
      );
    }

    if (
      typeof submittedElapsedMs !== "number" ||
      !Number.isFinite(submittedElapsedMs) ||
      submittedElapsedMs < 0 ||
      submittedElapsedMs > 86400000
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid timing result.",
        },
        { status: 400 }
      );
    }

    // Record timing to the nearest millisecond.
    // The exact target remains 10,000 milliseconds.

    const elapsedMs = Math.round(submittedElapsedMs);

    // 3. Connect to Supabase.

    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      throw new Error("Supabase configuration is missing");
    }

    const baseUrl = supabaseUrl.replace(/\/$/, "");

    // 4. Call the database function.
    // The function verifies attempt ownership, pending status,
    // challenge configuration, cooldown and prize availability.

    const response = await fetch(
      `${baseUrl}/rest/v1/rpc/finish_game_attempt`,
      {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_attempt_id: attemptId,
          p_customer_id: customerGid,
          p_elapsed_ms: elapsedMs,
        }),
        cache: "no-store",
      }
    );

    if (!response.ok) {
      const details = await response.text();

      console.error(
        "10 SECOND CHALLENGE: Finish RPC failed",
        response.status,
        details
      );

      if (response.status === 400 || response.status === 404) {
        return NextResponse.json(
          {
            success: false,
            error: "This game attempt could not be completed.",
          },
          { status: 400 }
        );
      }

      throw new Error("Unable to complete game attempt");
    }

    const result = await response.json();

    if (!result || result.success !== true) {
      throw new Error("Unexpected game result");
    }

    // 5. Return the recorded result.

    return NextResponse.json(
      result,
      {
        headers: {
          "Cache-Control": "no-store, private",
          Pragma: "no-cache",
        },
      }
    );

  } catch (error) {
    console.error("10 SECOND CHALLENGE: Finish error", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to record your result. Please try again.",
      },
      { status: 500 }
    );
  }
}
