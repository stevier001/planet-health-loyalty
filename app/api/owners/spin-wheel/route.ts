
import { NextRequest, NextResponse } from "next/server";
import { verifyOwnerSession } from "../../../../lib/owners-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SpinWheelConfig = {
  id: string;
  is_active: boolean;
  daily_free_spins: number;
  cooldown_days: number;
  better_luck_weight: number;
};

type Prize = {
  id: string;
  slot_number: number;
  prize_name: string;
  prize_description: string | null;
  is_active: boolean;
  probability_weight: number;
  prize_stock: number | null;
  max_winners: number | null;
  prize_value: number;
};

type Attempt = {
  id: string;
  customer_id: string;
  spun_at: string;
  spin_date: string;
  section_number: number;
  outcome_type: "prize" | "no_win";
  prize_name_snapshot: string | null;
  prize_value_snapshot: number;
  eligible_again_at: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
};

type PrizeInput = {
  slot_number: number;
  prize_name: string;
  prize_description: string | null;
  is_active: boolean;
  probability_weight: number;
  prize_stock: number | null;
  max_winners: number | null;
  prize_value: number;
};

type ShopifyCustomer = {
  id: string;
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
};

type ShopifyCustomerDetails = {
  name: string | null;
  email: string | null;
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
    console.error("Spin Wheel Supabase error:", details);
    throw new Error("Unable to retrieve or update Spin Wheel data");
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
    console.error("Spin Wheel count error:", details);
    throw new Error("Unable to retrieve Spin Wheel statistics");
  }

  const contentRange = response.headers.get("content-range");
  const total = Number(contentRange?.split("/")[1]);

  if (!Number.isFinite(total)) {
    throw new Error("Unable to read Spin Wheel statistics");
  }

  return total;
}

async function getConfig(): Promise<SpinWheelConfig | null> {
  const rows = await supabaseRequest<SpinWheelConfig[]>(
    "spin_wheel_config" +
      "?select=id,is_active,daily_free_spins,cooldown_days,better_luck_weight" +
      "&singleton=eq.true&limit=1"
  );

  return rows[0] || null;
}

async function getPrizes(): Promise<Prize[]> {
  const rows = await supabaseRequest<Prize[]>(
    "spin_wheel_prizes" +
      "?select=id,slot_number,prize_name,prize_description,is_active," +
      "probability_weight,prize_stock,max_winners,prize_value" +
      "&order=slot_number.asc"
  );

  return Array.from({ length: 10 }, (_, index) => {
    const slotNumber = index + 1;

    const existing = rows.find(
      (prize) => prize.slot_number === slotNumber
    );

    return existing || {
      id: "",
      slot_number: slotNumber,
      prize_name: "",
      prize_description: null,
      is_active: false,
      probability_weight: 1,
      prize_stock: null,
      max_winners: null,
      prize_value: 0,
    };
  });
}

function getNumericCustomerId(value: string): string | null {
  const id = String(value || "").trim();

  if (!id) {
    return null;
  }

  const numericId = id.includes("/")
    ? id.split("/").pop()
    : id;

  if (!numericId || !/^\d+$/.test(numericId)) {
    return null;
  }

  return numericId;
}

function normalizeShopDomain(shop: string): string {
  return shop
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
}

async function getShopifyAccessToken(): Promise<string> {
  const shop = process.env.SHOPIFY_SHOP;
  const clientId = process.env.SHOPIFY_API_KEY;
  const clientSecret = process.env.SHOPIFY_API_SECRET;

  if (!shop || !clientId || !clientSecret) {
    throw new Error("Shopify settings are missing");
  }

  const shopDomain = normalizeShopDomain(shop);

  const response = await fetch(
    `https://${shopDomain}/admin/oauth/access_token`,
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

  const data = await response.json();

  if (!response.ok || !data.access_token) {
    console.error("Shopify token request failed:", data);
    throw new Error("Shopify authentication failed");
  }

  return data.access_token;
}

async function getShopifyCustomerDetails(
  customerIds: string[]
): Promise<Map<string, ShopifyCustomerDetails>> {
  const customerMap = new Map<string, ShopifyCustomerDetails>();

  const uniqueIds = Array.from(
    new Set(
      customerIds
        .map(getNumericCustomerId)
        .filter((id): id is string => Boolean(id))
    )
  );

  if (uniqueIds.length === 0) {
    return customerMap;
  }

  const shop = process.env.SHOPIFY_SHOP;

  if (!shop) {
    console.error("SHOPIFY_SHOP is missing");
    return customerMap;
  }

  try {
    const accessToken = await getShopifyAccessToken();
    const shopDomain = normalizeShopDomain(shop);
    const apiVersion =
      process.env.SHOPIFY_API_VERSION || "2026-04";

    const response = await fetch(
      `https://${shopDomain}/admin/api/${apiVersion}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": accessToken,
        },
        body: JSON.stringify({
          query: `
            query SpinWheelCustomers($ids: [ID!]!) {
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
            ids: uniqueIds.map(
              (id) => `gid://shopify/Customer/${id}`
            ),
          },
        }),
        cache: "no-store",
      }
    );

    const data = await response.json();

    if (!response.ok || data.errors) {
      console.error(
        "Spin Wheel Shopify customer lookup failed:",
        data.errors || data
      );

      return customerMap;
    }

    const customers: (ShopifyCustomer | null)[] =
      data.data?.nodes || [];

    for (const customer of customers) {
      if (!customer?.id) {
        continue;
      }

      const numericId = getNumericCustomerId(customer.id);

      if (!numericId) {
        continue;
      }

      const firstAndLastName = [
        customer.firstName,
        customer.lastName,
      ]
        .filter(Boolean)
        .join(" ")
        .trim();

      customerMap.set(numericId, {
        name:
          customer.displayName?.trim() ||
          firstAndLastName ||
          null,
        email: customer.email || null,
      });
    }
  } catch (error) {
    console.error(
      "Spin Wheel Shopify customer lookup error:",
      error
    );
  }

  return customerMap;
}

async function enrichAttemptsWithShopifyCustomers(
  attempts: Attempt[]
): Promise<Attempt[]> {
  if (attempts.length === 0) {
    return attempts;
  }

  const customerDetails = await getShopifyCustomerDetails(
    attempts.map((attempt) => attempt.customer_id)
  );

  return attempts.map((attempt) => {
    const numericId = getNumericCustomerId(
      attempt.customer_id
    );

    const customer = numericId
      ? customerDetails.get(numericId)
      : undefined;

    return {
      ...attempt,
      customer_name: customer?.name || null,
      customer_email: customer?.email || null,
    };
  });
}

function validatePrizes(value: unknown): PrizeInput[] | null {
  if (!Array.isArray(value) || value.length !== 10) {
    return null;
  }

  const prizes = value as Record<string, unknown>[];

  const slots = prizes.map((prize) => prize.slot_number);

  if (
    slots.some(
      (slot) =>
        !Number.isInteger(slot) ||
        Number(slot) < 1 ||
        Number(slot) > 10
    ) ||
    new Set(slots).size !== 10
  ) {
    return null;
  }

  const validated: PrizeInput[] = [];

  for (const prize of prizes) {
    const {
      slot_number,
      prize_name,
      prize_description,
      is_active,
      probability_weight,
      prize_stock,
      max_winners,
      prize_value,
    } = prize;

    if (
      typeof prize_name !== "string" ||
      prize_name.trim().length > 100 ||
      (is_active === true && !prize_name.trim())
    ) {
      return null;
    }

    if (
      prize_description !== null &&
      typeof prize_description !== "string"
    ) {
      return null;
    }

    if (
      typeof prize_description === "string" &&
      prize_description.length > 1000
    ) {
      return null;
    }

    if (typeof is_active !== "boolean") {
      return null;
    }

    if (
      typeof probability_weight !== "number" ||
      !Number.isFinite(probability_weight) ||
      probability_weight <= 0 ||
      probability_weight > 1000000
    ) {
      return null;
    }

    if (
      prize_stock !== null &&
      (!Number.isInteger(prize_stock) ||
        Number(prize_stock) < 0)
    ) {
      return null;
    }

    if (
      max_winners !== null &&
      (!Number.isInteger(max_winners) ||
        Number(max_winners) < 0)
    ) {
      return null;
    }

    if (
      typeof prize_value !== "number" ||
      !Number.isFinite(prize_value) ||
      prize_value < 0 ||
      prize_value > 1000000
    ) {
      return null;
    }

    validated.push({
      slot_number: Number(slot_number),
      prize_name: prize_name.trim(),
      prize_description:
        typeof prize_description === "string"
          ? prize_description.trim() || null
          : null,
      is_active,
      probability_weight,
      prize_stock:
        prize_stock === null ? null : Number(prize_stock),
      max_winners:
        max_winners === null ? null : Number(max_winners),
      prize_value: Number(prize_value.toFixed(2)),
    });
  }

  return validated.sort(
    (a, b) => a.slot_number - b.slot_number
  );
}

// GET: Load owner settings, statistics and recent activity.

export async function GET(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return jsonError("Owner access required", 401);
    }

    const config = await getConfig();

    if (!config) {
      return jsonError(
        "Spin Wheel configuration could not be found.",
        404
      );
    }

    const [
      prizes,
      totalAttempts,
      totalWinners,
      rawRecentAttempts,
      rawRecentWinners,
    ] = await Promise.all([
      getPrizes(),

      getExactCount("spin_wheel_attempts?select=id"),

      getExactCount(
        "spin_wheel_attempts?select=id&outcome_type=eq.prize"
      ),

      supabaseRequest<Attempt[]>(
        "spin_wheel_attempts" +
          "?select=id,customer_id,spun_at,spin_date,section_number," +
          "outcome_type,prize_name_snapshot,prize_value_snapshot," +
          "eligible_again_at" +
          "&order=spun_at.desc&limit=50"
      ),

      supabaseRequest<Attempt[]>(
        "spin_wheel_attempts" +
          "?select=id,customer_id,spun_at,spin_date,section_number," +
          "outcome_type,prize_name_snapshot,prize_value_snapshot," +
          "eligible_again_at" +
          "&outcome_type=eq.prize" +
          "&order=spun_at.desc&limit=100"
      ),
    ]);

    const [recentAttempts, recentWinners] = await Promise.all([
      enrichAttemptsWithShopifyCustomers(rawRecentAttempts),
      enrichAttemptsWithShopifyCustomers(rawRecentWinners),
    ]);

    return NextResponse.json(
      {
        success: true,
        config,
        prizes,
        stats: {
          totalAttempts,
          totalWinners,
          totalNoWins: totalAttempts - totalWinners,
        },
        recentAttempts,
        recentWinners,
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (error) {
    console.error("Spin Wheel owner GET error:", error);

    return jsonError(
      "Unable to load Spin Wheel management data.",
      500
    );
  }
}

// PATCH: Save owner settings securely through Supabase.

export async function PATCH(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return jsonError("Owner access required", 401);
    }

    const body = await request.json();

    if (typeof body.is_active !== "boolean") {
      return jsonError("Choose whether the Spin Wheel is active.");
    }

    if (
      !Number.isSafeInteger(body.daily_free_spins) ||
      body.daily_free_spins < 1 ||
      body.daily_free_spins > 2147483647
    ) {
      return jsonError(
        "Daily free spins must be a whole number of at least 1."
      );
    }

    if (
      !Number.isSafeInteger(body.cooldown_days) ||
      body.cooldown_days < 0 ||
      body.cooldown_days > 2147483647
    ) {
      return jsonError(
        "Win cooldown must be a whole number of 0 or more."
      );
    }

    const prizes = validatePrizes(body.prizes);

    if (!prizes) {
      return jsonError(
        "Check all ten prize slots. Active prizes need a valid name, and every slot needs valid prize settings."
      );
    }

    const result = await supabaseRequest<{
      success: boolean;
      message: string;
    }>(
      "rpc/save_spin_wheel_owner_settings",
      {
        method: "POST",
        body: JSON.stringify({
          p_is_active: body.is_active,
          p_prizes: prizes,
        }),
      }
    );

    if (!result?.success) {
      throw new Error(
        "Supabase did not confirm the prize settings save"
      );
    }

    const currentConfig = await getConfig();

    if (!currentConfig) {
      throw new Error(
        "Spin Wheel configuration could not be found"
      );
    }

    const updatedConfig = await supabaseRequest<SpinWheelConfig[]>(
      "spin_wheel_config" +
        `?id=eq.${encodeURIComponent(currentConfig.id)}` +
        "&select=id,is_active,daily_free_spins,cooldown_days,better_luck_weight",
      {
        method: "PATCH",
        headers: {
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          daily_free_spins: body.daily_free_spins,
          cooldown_days: body.cooldown_days,
        }),
      }
    );

    if (!updatedConfig || updatedConfig.length !== 1) {
      throw new Error(
        "Daily spins and cooldown settings were not confirmed"
      );
    }

    const [config, savedPrizes] = await Promise.all([
      getConfig(),
      getPrizes(),
    ]);

    if (!config) {
      throw new Error(
        "Saved configuration could not be retrieved"
      );
    }

    if (
      config.daily_free_spins !== body.daily_free_spins ||
      config.cooldown_days !== body.cooldown_days
    ) {
      throw new Error(
        "Saved Spin Wheel settings do not match the submitted values"
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Spin Wheel settings saved successfully.",
        config,
        prizes: savedPrizes,
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (error) {
    console.error("Spin Wheel owner PATCH error:", error);

    return jsonError(
      "Unable to save Spin Wheel settings. Please check your entries and try again.",
      500
    );
  }
}
