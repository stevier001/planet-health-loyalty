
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

    // 2. Process the spin securely inside Supabase.
    // The customer ID comes from the verified session,
    // never from the browser or request body.

    const spinResponse = await fetch(
      `${baseUrl}/rest/v1/rpc/process_spin_wheel`,
      {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_customer_id: customerGid,
        }),
        cache: "no-store",
      }
    );

    if (!spinResponse.ok) {
      const details = await spinResponse.text();

      console.error("Spin Wheel RPC failed:", details);

      throw new Error("Unable to process spin");
    }

    const result = await spinResponse.json();

    // 3. Return the result to the customer app.

    return NextResponse.json(result, {
      headers: {
        "Cache-Control": "no-store, private",
        Pragma: "no-cache",
      },
    });

  } catch (error) {
    console.error("SPIN WHEEL: Processing error", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to spin the wheel. Please try again.",
      },
      { status: 500 }
    );
  }
}
