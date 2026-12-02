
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

    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      throw new Error("Supabase configuration is missing");
    }

    const baseUrl = supabaseUrl.replace(/\/$/, "");

    const headers = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    };

    // 2. Retrieve the active game configuration.

    const challengeParams = new URLSearchParams({
      singleton: "eq.true",
      is_active: "eq.true",
      select: "id,game_name,target_ms,prize_name,cooldown_days",
      limit: "1",
    });

    const challengeResponse = await fetch(
      `${baseUrl}/rest/v1/game_challenges?${challengeParams.toString()}`,
      {
        headers,
        cache: "no-store",
      }
    );

    if (!challengeResponse.ok) {
      throw new Error("Unable to retrieve game configuration");
    }

    const challenges = await challengeResponse.json();

    if (!Array.isArray(challenges) || challenges.length !== 1) {
      return NextResponse.json(
        {
          success: false,
          error: "The challenge is not currently available.",
        },
        { status: 403 }
      );
    }

    const challenge = challenges[0];
    const targetMs = Number(challenge.target_ms);
    const cooldownDays = Number(challenge.cooldown_days);

    if (!Number.isSafeInteger(targetMs) || targetMs <= 0) {
      throw new Error("Invalid challenge target");
    }

    if (!Number.isSafeInteger(cooldownDays) || cooldownDays < 0) {
      throw new Error("Invalid challenge cooldown");
    }

    // 3. Check whether this customer already has a pending attempt.

    const pendingParams = new URLSearchParams({
      customer_id: `eq.${customerGid}`,
      status: "eq.pending",
      select: "id",
      limit: "1",
    });

    const pendingResponse = await fetch(
      `${baseUrl}/rest/v1/game_attempts?${pendingParams.toString()}`,
      {
        headers,
        cache: "no-store",
      }
    );

    if (!pendingResponse.ok) {
      throw new Error("Unable to check existing attempts");
    }

    const pendingAttempts = await pendingResponse.json();

    if (Array.isArray(pendingAttempts) && pendingAttempts.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: "You already have a game in progress.",
        },
        { status: 409 }
      );
    }

    // 4. Create a new pending attempt using server time.

    const serverStartedAt = new Date().toISOString();

    const insertResponse = await fetch(
      `${baseUrl}/rest/v1/game_attempts`,
      {
        method: "POST",
        headers: {
          ...headers,
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          challenge_id: challenge.id,
          customer_id: customerGid,
          started_at: serverStartedAt,
          stopped_at: null,
          elapsed_ms: null,
          target_ms: targetMs,
          is_winner: false,
          status: "pending",
          server_started_at: serverStartedAt,
          server_stopped_at: null,
        }),
        cache: "no-store",
      }
    );

    if (insertResponse.status === 409) {
      return NextResponse.json(
        {
          success: false,
          error: "You already have a game in progress.",
        },
        { status: 409 }
      );
    }

    if (!insertResponse.ok) {
      const details = await insertResponse.text();

      console.error("Game attempt insert failed:", details);

      throw new Error("Unable to start game attempt");
    }

    const insertedAttempts = await insertResponse.json();

    if (
      !Array.isArray(insertedAttempts) ||
      insertedAttempts.length !== 1
    ) {
      throw new Error("Game attempt was not created");
    }

    const attempt = insertedAttempts[0];

    // 5. Return the attempt and current challenge settings.

    return NextResponse.json(
      {
        success: true,
        attempt: {
          id: attempt.id,
          targetMs: attempt.target_ms,
          serverStartedAt: attempt.server_started_at,
        },
        challenge: {
          gameName: challenge.game_name,
          targetMs,
          prizeName: challenge.prize_name,
          cooldownDays,
        },
      },
      {
        headers: {
          "Cache-Control": "no-store, private",
          Pragma: "no-cache",
        },
      }
    );
  } catch (error) {
    console.error("10 SECOND CHALLENGE: Start error", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to start the challenge. Please try again.",
      },
      { status: 500 }
    );
  }
}
