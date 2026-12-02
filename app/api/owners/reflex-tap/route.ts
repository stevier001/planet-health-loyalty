
import { NextRequest, NextResponse } from "next/server";
import { verifyOwnerSession } from "../../../../lib/owners-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Challenge = {
  id: string;
  game_name: string;
  is_active: boolean;
  target_ms: number;
  prize_name: string;
  prize_description: string | null;
  prize_value: number;
  prize_stock: number | null;
  max_winners: number | null;
  cooldown_days: number;
};

type Winner = {
  id: string;
  attempt_id: string;
  customer_id: string;
  prize_name: string;
  won_at: string;
  eligible_again_at: string;
  prize_claimed: boolean;
  prize_claimed_at: string | null;
};

type Attempt = {
  id: string;
  customer_id: string;
  started_at: string;
  stopped_at: string | null;
  elapsed_ms: number | null;
  target_ms: number;
  is_winner: boolean;
  status: string;
};

type ShopifyCustomerDetails = {
  name: string;
  email: string;
};

function jsonError(message: string, status = 400) {
  return NextResponse.json(
    { success: false, message },
    { status }
  );
}

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("Supabase settings are missing");
  }

  return { url, key };
}

async function supabaseRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const { url, key } = getSupabaseConfig();

  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const details = await response.text();
    console.error("Reflex Tap Supabase error:", details);
    throw new Error("Unable to retrieve or update Reflex Tap data");
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

async function getExactCount(path: string): Promise<number> {
  const { url, key } = getSupabaseConfig();

  const response = await fetch(`${url}/rest/v1/${path}`, {
    method: "GET",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Prefer: "count=exact",
      Range: "0-0",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const details = await response.text();
    console.error("Reflex Tap count error:", details);
    throw new Error("Unable to retrieve Reflex Tap statistics");
  }

  const contentRange = response.headers.get("content-range");
  const total = Number(contentRange?.split("/")[1]);

  if (!Number.isFinite(total)) {
    throw new Error("Unable to read Reflex Tap statistics");
  }

  return total;
}

function getChallengePath() {
  return (
    "game_challenges" +
    "?select=id,game_name,is_active,target_ms,prize_name," +
    "prize_description,prize_value,prize_stock,max_winners,cooldown_days" +
    "&singleton=eq.true&limit=1"
  );
}

async function getChallenge(): Promise<Challenge | null> {
  const rows = await supabaseRequest<Challenge[]>(
    getChallengePath()
  );

  return rows[0] || null;
}

/**
 * Converts either a Shopify numeric customer ID or a Shopify GID
 * into the numeric ID used to match the game records.
 */
function normalizeCustomerId(id: string): string {
  return id.startsWith("gid://")
    ? id.split("/").pop() || id
    : id;
}

/**
 * Retrieves Shopify customer names and email addresses
 * for the customers appearing in the recent game records.
 */
async function getShopifyCustomerDetails(
  customerIds: string[]
): Promise<Map<string, ShopifyCustomerDetails>> {
  const result = new Map<string, ShopifyCustomerDetails>();

  const uniqueIds = customerIds
  .filter(Boolean)
  .map(normalizeCustomerId)
  .filter((id, index, ids) => ids.indexOf(id) === index);

  if (uniqueIds.length === 0) {
    return result;
  }

  try {
    const shop = process.env.SHOPIFY_SHOP;
    const clientId = process.env.SHOPIFY_API_KEY;
    const clientSecret = process.env.SHOPIFY_API_SECRET;

    if (!shop || !clientId || !clientSecret) {
      throw new Error("Shopify settings are missing");
    }

    // Get Shopify access token.
    const tokenResponse = await fetch(
      `https://${shop}/admin/oauth/access_token`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "client_credentials",
        }),
        cache: "no-store",
      }
    );

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok || !tokenData.access_token) {
      throw new Error("Shopify authentication failed");
    }

    // Convert stored numeric IDs into Shopify GraphQL IDs.
    const shopifyIds = uniqueIds.map(
      (id) => `gid://shopify/Customer/${id}`
    );

    const endpoint =
      `https://${shop}/admin/api/2026-04/graphql.json`;

    const customerResponse = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": tokenData.access_token,
      },
      body: JSON.stringify({
        query: `
          query GetGameCustomers($ids: [ID!]!) {
            nodes(ids: $ids) {
              ... on Customer {
                id
                displayName
                firstName
                lastName
                email
              }
            }
          }
        `,
        variables: {
          ids: shopifyIds,
        },
      }),
      cache: "no-store",
    });

    const customerData = await customerResponse.json();

    if (!customerResponse.ok || customerData.errors) {
      console.error(
        "Shopify game customer lookup failed:",
        customerData.errors
      );

      throw new Error("Unable to retrieve Shopify customer details");
    }

    for (const customer of customerData.data?.nodes || []) {
      if (!customer) continue;

      const originalId = normalizeCustomerId(customer.id);

      const firstAndLastName = [
        customer.firstName,
        customer.lastName,
      ]
        .filter(Boolean)
        .join(" ")
        .trim();

      const name =
        customer.displayName?.trim() ||
        firstAndLastName ||
        "Unnamed customer";

      result.set(originalId, {
        name,
        email: customer.email || "",
      });
    }

    return result;
  } catch (error) {
    // Do not prevent the game management panel from loading
    // if Shopify customer details are temporarily unavailable.
    console.error(
      "Reflex Tap Shopify customer lookup error:",
      error
    );

    return result;
  }
}

export async function GET(request: NextRequest) {
  try {
    // Verify the existing Owners session.
    if (!verifyOwnerSession(request)) {
      return jsonError("Owner access required", 401);
    }

    const challenge = await getChallenge();

    if (!challenge) {
      return jsonError(
        "The Reflex Tap Challenge configuration could not be found.",
        404
      );
    }

    const challengeFilter = `challenge_id=eq.${encodeURIComponent(
      challenge.id
    )}`;

    // Retrieve statistics, winner records and recent attempts.
    const [
      totalAttempts,
      totalWinners,
      claimedWinners,
      unclaimedWinners,
      recentWinners,
      recentAttempts,
    ] = await Promise.all([
      getExactCount(
        `game_attempts?select=id&${challengeFilter}`
      ),

      getExactCount(
        `game_winners?select=id&${challengeFilter}`
      ),

      getExactCount(
        `game_winners?select=id&${challengeFilter}&prize_claimed=eq.true`
      ),

      getExactCount(
        `game_winners?select=id&${challengeFilter}&prize_claimed=eq.false`
      ),

      supabaseRequest<Winner[]>(
        "game_winners" +
          "?select=id,attempt_id,customer_id,prize_name,won_at," +
          "eligible_again_at,prize_claimed,prize_claimed_at" +
          `&${challengeFilter}` +
          "&order=won_at.desc&limit=100"
      ),

      supabaseRequest<Attempt[]>(
        "game_attempts" +
          "?select=id,customer_id,started_at,stopped_at,elapsed_ms," +
          "target_ms,is_winner,status" +
          `&${challengeFilter}` +
          "&order=started_at.desc&limit=50"
      ),
    ]);

    // Collect customer IDs from both sets of records.
    const customerIds = [
      ...recentWinners.map((winner) => winner.customer_id),
      ...recentAttempts.map((attempt) => attempt.customer_id),
    ];

    // Look up matching Shopify customer details.
    const customerDetails =
      await getShopifyCustomerDetails(customerIds);

    // Attach customer names and emails to winner records.
    const winnersWithCustomers = recentWinners.map((winner) => {
      const customer = customerDetails.get(
        normalizeCustomerId(winner.customer_id)
      );

      return {
        ...winner,
        customer_name:
          customer?.name || "Customer details unavailable",
        customer_email: customer?.email || "",
      };
    });

    // Attach customer names and emails to attempt records.
    const attemptsWithCustomers = recentAttempts.map((attempt) => {
      const customer = customerDetails.get(
        normalizeCustomerId(attempt.customer_id)
      );

      return {
        ...attempt,
        customer_name:
          customer?.name || "Customer details unavailable",
        customer_email: customer?.email || "",
      };
    });

    return NextResponse.json(
      {
        success: true,
        challenge,

        stats: {
          totalAttempts,
          totalWinners,
          claimedWinners,
          unclaimedWinners,
        },

        recentWinners: winnersWithCustomers,
        recentAttempts: attemptsWithCustomers,
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (error) {
    console.error("Reflex Tap owner GET error:", error);

    return jsonError(
      "Unable to load Reflex Tap Challenge management data.",
      500
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return jsonError("Owner access required", 401);
    }

    const body = await request.json();

    const {
      game_name,
      is_active,
      target_ms,
      prize_name,
      prize_description,
      prize_value,
      prize_stock,
      max_winners,
      cooldown_days,
    } = body;

    if (
      typeof game_name !== "string" ||
      !game_name.trim() ||
      game_name.trim().length > 100
    ) {
      return jsonError(
        "Enter a valid game name (maximum 100 characters)."
      );
    }

    if (typeof is_active !== "boolean") {
      return jsonError("Choose whether the game is active.");
    }

    if (
      !Number.isInteger(target_ms) ||
      target_ms < 1 ||
      target_ms > 60000
    ) {
      return jsonError(
        "Target time must be between 1 and 60,000 ms."
      );
    }

    if (
      typeof prize_name !== "string" ||
      !prize_name.trim() ||
      prize_name.trim().length > 100
    ) {
      return jsonError("Enter a valid prize name.");
    }

    if (
      prize_description !== null &&
      prize_description !== undefined &&
      (typeof prize_description !== "string" ||
        prize_description.length > 1000)
    ) {
      return jsonError(
        "Prize description must be 1,000 characters or fewer."
      );
    }

    if (
      typeof prize_value !== "number" ||
      !Number.isFinite(prize_value) ||
      prize_value < 0 ||
      prize_value > 1000000
    ) {
      return jsonError("Enter a valid prize value.");
    }

    if (
      prize_stock !== null &&
      (!Number.isInteger(prize_stock) || prize_stock < 0)
    ) {
      return jsonError(
        "Prize stock must be zero or a positive whole number, or unlimited."
      );
    }

    if (
      max_winners !== null &&
      (!Number.isInteger(max_winners) || max_winners < 0)
    ) {
      return jsonError(
        "Maximum winners must be zero or a positive whole number, or unlimited."
      );
    }

    if (
      !Number.isInteger(cooldown_days) ||
      cooldown_days < 0 ||
      cooldown_days > 3650
    ) {
      return jsonError(
        "Cooldown must be between 0 and 3,650 days."
      );
    }

    const challenge = await getChallenge();

    if (!challenge) {
      return jsonError(
        "The Reflex Tap Challenge configuration could not be found.",
        404
      );
    }

    const updated = await supabaseRequest<Challenge[]>(
      `game_challenges?id=eq.${encodeURIComponent(challenge.id)}`,
      {
        method: "PATCH",
        headers: {
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          game_name: game_name.trim(),
          is_active,
          target_ms,
          prize_name: prize_name.trim(),

          prize_description:
            typeof prize_description === "string"
              ? prize_description.trim() || null
              : null,

          prize_value: Number(prize_value.toFixed(2)),
          prize_stock,
          max_winners,
          cooldown_days,
          updated_at: new Date().toISOString(),
        }),
      }
    );

    if (!updated?.[0]) {
      throw new Error(
        "Supabase did not return the updated challenge"
      );
    }

    return NextResponse.json({
      success: true,
      message: "Reflex Tap Challenge settings saved.",
      challenge: updated[0],
    });
  } catch (error) {
    console.error("Reflex Tap owner PATCH error:", error);

    return jsonError(
      "Unable to save Reflex Tap Challenge settings.",
      500
    );
  }
}
