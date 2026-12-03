
import * as crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SESSION_COOKIE = "__Host-myplanet_session";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function getUKDate(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error("Unable to determine UK date");
  }

  return `${year}-${month}-${day}`;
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

function getSupabaseHeaders(serviceKey: string) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };
}

// Count recorded wins for an individual prize.
// Supabase performs an exact count without downloading every attempt.

async function getPrizeWinCount(
  baseUrl: string,
  serviceKey: string,
  prizeId: string
): Promise<number> {
  const params = new URLSearchParams({
    prize_id: `eq.${prizeId}`,
    outcome_type: "eq.prize",
    select: "id",
  });

  const response = await fetch(
    `${baseUrl}/rest/v1/spin_wheel_attempts?${params.toString()}`,
    {
      method: "HEAD",
      headers: {
        ...getSupabaseHeaders(serviceKey),
        Prefer: "count=exact",
        Range: "0-0",
      },
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error(`Unable to check win count for prize ${prizeId}`);
  }

  const contentRange = response.headers.get("content-range");
  const match = contentRange?.match(/\/(\d+|\*)$/);

  if (!match || match[1] === "*") {
    throw new Error(`Unable to read exact win count for prize ${prizeId}`);
  }

  return Number(match[1]);
}

// GET: Load the wheel and the customer's current status.

export async function GET(request: NextRequest) {
  try {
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
    const headers = getSupabaseHeaders(serviceKey);
    const ukDate = getUKDate();

    // 1. Load the wheel configuration.

    const configParams = new URLSearchParams({
      singleton: "eq.true",
      select: "is_active,daily_free_spins,cooldown_days",
      limit: "1",
    });

    const configResponse = await fetch(
      `${baseUrl}/rest/v1/spin_wheel_config?${configParams}`,
      { headers, cache: "no-store" }
    );

    if (!configResponse.ok) {
      throw new Error("Unable to load wheel configuration");
    }

    const configs = await configResponse.json();

    if (!Array.isArray(configs) || configs.length !== 1) {
      throw new Error("Spin Wheel configuration was not found");
    }

    const config = configs[0];

    // 2. Load all active owner-managed prize slots (1–10).

    const prizeParams = new URLSearchParams({
      is_active: "eq.true",
      slot_number: "gte.1",
      select:
        "id,slot_number,prize_name,prize_description,probability_weight,prize_stock,max_winners,prize_value",
      order: "slot_number.asc",
    });

    const prizeResponse = await fetch(
      `${baseUrl}/rest/v1/spin_wheel_prizes?${prizeParams}`,
      { headers, cache: "no-store" }
    );

    if (!prizeResponse.ok) {
      throw new Error("Unable to load wheel prizes");
    }

    const prizes = await prizeResponse.json();

    // 3. Filter out prizes that have reached their stock or winner limit.
    // Unlimited limits are represented by NULL.

    const activePrizes = (
      Array.isArray(prizes) ? prizes : []
    ).filter(
      (prize: { slot_number: number }) =>
        Number(prize.slot_number) >= 1 &&
        Number(prize.slot_number) <= 10
    );

    const availabilityChecks = await Promise.all(
      activePrizes.map(async (prize: {
        id: string;
        prize_stock: number | null;
        max_winners: number | null;
      }) => {
        const hasStockLimit = prize.prize_stock !== null;
        const hasWinnerLimit = prize.max_winners !== null;

        // No limits means the prize is available without a count query.

        if (!hasStockLimit && !hasWinnerLimit) {
          return {
            id: prize.id,
            available: true,
          };
        }

        const wins = await getPrizeWinCount(
          baseUrl,
          serviceKey,
          prize.id
        );

        const stockAvailable =
          !hasStockLimit || wins < Number(prize.prize_stock);

        const winnerLimitAvailable =
          !hasWinnerLimit || wins < Number(prize.max_winners);

        return {
          id: prize.id,
          available: stockAvailable && winnerLimitAvailable,
        };
      })
    );

    const availablePrizeIds = new Set(
      availabilityChecks
        .filter((check) => check.available)
        .map((check) => check.id)
    );

    const availablePrizes = activePrizes.filter(
      (prize: { id: string }) => availablePrizeIds.has(prize.id)
    );

    // 4. Count today's spins for this customer.

    const attemptsParams = new URLSearchParams({
      customer_id: `eq.${customerGid}`,
      spin_date: `eq.${ukDate}`,
      select: "id",
    });

    const attemptsResponse = await fetch(
      `${baseUrl}/rest/v1/spin_wheel_attempts?${attemptsParams}`,
      { headers, cache: "no-store" }
    );

    if (!attemptsResponse.ok) {
      throw new Error("Unable to load daily spin allowance");
    }

    const todayAttempts = await attemptsResponse.json();

    const spinsUsed = Array.isArray(todayAttempts)
      ? todayAttempts.length
      : 0;

    const dailyLimit = Number(config.daily_free_spins);
    const spinsRemaining = Math.max(0, dailyLimit - spinsUsed);

    // 5. Check the customer's latest prize win.

    const winParams = new URLSearchParams({
      customer_id: `eq.${customerGid}`,
      outcome_type: "eq.prize",
      select: "spun_at,eligible_again_at",
      order: "spun_at.desc",
      limit: "1",
    });

    const winResponse = await fetch(
      `${baseUrl}/rest/v1/spin_wheel_attempts?${winParams}`,
      { headers, cache: "no-store" }
    );

    if (!winResponse.ok) {
      throw new Error("Unable to check prize eligibility");
    }

    const wins = await winResponse.json();
    const latestWin = Array.isArray(wins) ? wins[0] : null;

    const eligibleAgainAt = latestWin?.eligible_again_at || null;

    const canWin =
      !eligibleAgainAt ||
      new Date(eligibleAgainAt).getTime() <= Date.now();

    // 6. Return only prizes that are currently available.

    const prizeSections = availablePrizes.map(
      (prize: {
        id: string;
        slot_number: number;
        prize_name: string;
        prize_description: string | null;
        probability_weight: number;
        prize_stock: number | null;
        max_winners: number | null;
        prize_value: number;
      }) => ({
        id: prize.id,
        sectionNumber: Number(prize.slot_number),
        type: "prize",
        prizeName: prize.prize_name,
        description: prize.prize_description,
        probabilityWeight: Number(prize.probability_weight),
        prizeStock: prize.prize_stock,
        maxWinners: prize.max_winners,
        prizeValue: Number(prize.prize_value),
      })
    );

    return NextResponse.json(
      {
        success: true,
        game: {
          isActive: config.is_active,
          dailyLimit,
          cooldownDays: Number(config.cooldown_days),
          ukDate,
        },
        customer: {
          spinsUsed,
          spinsRemaining,
          canSpin:
            Boolean(config.is_active) &&
            spinsRemaining > 0 &&
            prizeSections.length > 0,
          canWin,
          eligibleAgainAt,
        },
        sections: prizeSections,
      },
      {
        headers: {
          "Cache-Control": "no-store, private",
          Pragma: "no-cache",
        },
      }
    );
  } catch (error) {
    console.error("SPIN WHEEL: Load error", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to load the Spin Wheel. Please try again.",
      },
      { status: 500 }
    );
  }
}

// POST: Process a spin securely inside Supabase.

export async function POST(request: NextRequest) {
  try {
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

    const spinResponse = await fetch(
      `${baseUrl}/rest/v1/rpc/process_spin_wheel`,
      {
        method: "POST",
        headers: getSupabaseHeaders(serviceKey),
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
