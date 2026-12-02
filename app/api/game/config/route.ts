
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
  const now = new Date().toISOString();

  const params = new URLSearchParams({
    token_hash: `eq.${tokenHash}`,
    revoked_at: "is.null",
    expires_at: `gt.${now}`,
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

export async function GET(request: NextRequest) {
  try {
    // Verify the existing My Planet customer session.
    const customerGid = await getCustomerGid(request);

    if (!customerGid) {
      return NextResponse.json(
        {
          success: false,
          authenticated: false,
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

    const params = new URLSearchParams({
      singleton: "eq.true",
      select:
        "game_name,is_active,target_ms,prize_name,prize_description,prize_stock,max_winners,cooldown_days",
      limit: "1",
    });

    const response = await fetch(
      `${baseUrl}/rest/v1/game_challenges?${params.toString()}`,
      {
        method: "GET",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
        cache: "no-store",
      }
    );

    if (!response.ok) {
      throw new Error("Unable to retrieve game settings");
    }

    const challenges = await response.json();

    if (!Array.isArray(challenges) || challenges.length !== 1) {
      throw new Error("Game configuration could not be found");
    }

    const challenge = challenges[0];

    return NextResponse.json(
      {
        success: true,
        authenticated: true,
        game: {
          name: challenge.game_name,
          active: challenge.is_active,
          targetMs: challenge.target_ms,
          prizeName: challenge.prize_name,
          prizeDescription: challenge.prize_description,
          prizeStock: challenge.prize_stock,
          maxWinners: challenge.max_winners,
          cooldownDays: challenge.cooldown_days,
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
    console.error("10 SECOND CHALLENGE: Config error", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to load the game configuration.",
      },
      { status: 500 }
    );
  }
}
