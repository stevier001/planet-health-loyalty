
import * as crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function verifyShopifyProxy(request: NextRequest): boolean {
  const params = new URL(request.url).searchParams;
  const signature = params.get("signature");

  const secrets = [
    process.env.SHOPIFY_API_SECRET,
    process.env.SHOPIFY_API_SECRET_OLD,
  ].filter((secret): secret is string => Boolean(secret));

  if (!signature || secrets.length === 0) {
    console.error("LOYALTY AUTH: Missing signature or secrets");
    return false;
  }

  const grouped = new Map<string, string[]>();

  params.forEach((value, key) => {
    if (key === "signature") return;

    const values = grouped.get(key) || [];
    values.push(value);
    grouped.set(key, values);
  });

  const message = Array.from(grouped.entries())
    .map(([key, values]) => `${key}=${values.join(",")}`)
    .sort()
    .join("");

  if (!/^[a-f0-9]{64}$/i.test(signature)) {
    console.error("LOYALTY AUTH: Invalid signature format");
    return false;
  }

  const supplied = Buffer.from(signature, "hex");

  for (const secret of secrets) {
    const calculated = crypto
      .createHmac("sha256", secret)
      .update(message)
      .digest("hex");

    const expected = Buffer.from(calculated, "hex");

    if (
      supplied.length === expected.length &&
      crypto.timingSafeEqual(supplied, expected)
    ) {
      return true;
    }
  }

  console.error("LOYALTY AUTH: Signature mismatch");
  return false;
}

function getVerifiedCustomer(request: NextRequest): string | null {
  const params = new URL(request.url).searchParams;

  if (!verifyShopifyProxy(request)) {
    return null;
  }

  const timestamp = Number(params.get("timestamp"));

  if (
    !Number.isFinite(timestamp) ||
    Math.abs(Date.now() / 1000 - timestamp) > 300
  ) {
    return null;
  }

  const shop = params.get("shop");
  const configuredShop = process.env.SHOPIFY_SHOP;

  if (
    !shop ||
    !configuredShop ||
    shop.toLowerCase() !== configuredShop.toLowerCase()
  ) {
    return null;
  }

  const customerId = params.get("logged_in_customer_id");

  if (!customerId || !/^\d+$/.test(customerId)) {
    return null;
  }

  return `gid://shopify/Customer/${customerId}`;
}

function getSupabaseConfig() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    throw new Error("Supabase settings are missing");
  }

  return {
    baseUrl: supabaseUrl.replace(/\/$/, ""),
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
  };
}

// CUSTOMER WALLET AND VISIT REWARDS: READ ONLY
export async function GET(request: NextRequest) {
  try {
    const customerGid = getVerifiedCustomer(request);

    if (!customerGid) {
      return NextResponse.json(
        { success: false, error: "Customer authentication failed" },
        { status: 401 }
      );
    }

    const { baseUrl, headers } = getSupabaseConfig();

    const encodedCustomerId = encodeURIComponent(customerGid);

    // 1. Retrieve the customer's wallet account.

    const accountUrl =
      `${baseUrl}/rest/v1/wallet_accounts` +
      `?customer_id=eq.${encodedCustomerId}` +
      `&select=balance_pence,currency`;

    // 2. Retrieve the customer's recent wallet transactions.

    const transactionsUrl =
      `${baseUrl}/rest/v1/wallet_transactions` +
      `?customer_id=eq.${encodedCustomerId}` +
      `&select=id,transaction_type,amount_pence,balance_after_pence,description,reference,created_at` +
      `&order=created_at.desc&limit=50`;

    // 3. Retrieve the customer's Visit Rewards cycles.

    const cyclesUrl =
      `${baseUrl}/rest/v1/loyalty_visit_cycles` +
      `?customer_id=eq.${encodedCustomerId}` +
      `&select=id,cycle_number,visits_count,started_at,completed_at` +
      `&order=cycle_number.desc`;

    // 4. Retrieve all Visit Rewards earned by this customer.

    const rewardsUrl =
      `${baseUrl}/rest/v1/loyalty_reward_instances` +
      `?customer_id=eq.${encodedCustomerId}` +
      `&select=id,cycle_id,visit_id,milestone,reward_name_snapshot,reward_description_snapshot,status,unlocked_at,redeemed_at,redeemed_by_staff_id,redeemed_at_location` +
      `&order=unlocked_at.asc`;

    const [
      accountResponse,
      transactionsResponse,
      cyclesResponse,
      rewardsResponse,
    ] = await Promise.all([
      fetch(accountUrl, {
        headers,
        cache: "no-store",
      }),
      fetch(transactionsUrl, {
        headers,
        cache: "no-store",
      }),
      fetch(cyclesUrl, {
        headers,
        cache: "no-store",
      }),
      fetch(rewardsUrl, {
        headers,
        cache: "no-store",
      }),
    ]);

    if (!accountResponse.ok) {
      throw new Error("Could not retrieve customer wallet");
    }

    if (!transactionsResponse.ok) {
      throw new Error("Could not retrieve wallet transactions");
    }

    if (!cyclesResponse.ok) {
      throw new Error("Could not retrieve Visit Rewards cycles");
    }

    if (!rewardsResponse.ok) {
      throw new Error("Could not retrieve Visit Rewards");
    }

    const [
      accounts,
      transactions,
      cycles,
      rewardInstances,
    ] = await Promise.all([
      accountResponse.json(),
      transactionsResponse.json(),
      cyclesResponse.json(),
      rewardsResponse.json(),
    ]);

    // 5. Prepare the wallet response.

    const account = accounts[0] || {
      balance_pence: 0,
      currency: "GBP",
    };

    // 6. Identify the customer's active Visit Rewards cycle.

    const activeCycleRecord = Array.isArray(cycles)
      ? cycles.find(
          (cycle: { completed_at: string | null }) =>
            cycle.completed_at === null
        )
      : null;

    const activeVisits = activeCycleRecord
      ? Number(activeCycleRecord.visits_count) || 0
      : 0;

    const activeCycle = {
      id: activeCycleRecord?.id || null,
      cycleNumber: activeCycleRecord
        ? Number(activeCycleRecord.cycle_number) || 0
        : 0,
      visitsCount: activeVisits,
      visitsRemaining: Math.max(0, 9 - activeVisits),
      startedAt: activeCycleRecord?.started_at || null,
    };

    // 7. Map cycle IDs to their cycle numbers.

    const cycleNumbers = new Map<string, number>();

    if (Array.isArray(cycles)) {
      for (const cycle of cycles) {
        cycleNumbers.set(
          String(cycle.id),
          Number(cycle.cycle_number) || 0
        );
      }
    }

    // 8. Prepare the customer's earned rewards.
    // Reward names and descriptions come from the snapshots saved
    // when the reward was unlocked.

    const visitRewards = Array.isArray(rewardInstances)
      ? rewardInstances.map((reward: {
          id: string;
          cycle_id: string;
          visit_id: string;
          milestone: number;
          reward_name_snapshot: string | null;
          reward_description_snapshot: string | null;
          status: string;
          unlocked_at: string;
          redeemed_at: string | null;
          redeemed_by_staff_id: number | null;
          redeemed_at_location: string | null;
        }) => ({
          id: reward.id,
          cycleId: reward.cycle_id,
          cycleNumber: cycleNumbers.get(String(reward.cycle_id)) || 0,
          visitId: reward.visit_id,
          milestone: Number(reward.milestone),
          name: reward.reward_name_snapshot || "",
          description: reward.reward_description_snapshot || "",
          status: reward.status,
          unlockedAt: reward.unlocked_at,
          redeemedAt: reward.redeemed_at,
          redeemedByStaffId: reward.redeemed_by_staff_id,
          redeemedAtLocation: reward.redeemed_at_location,
        }))
      : [];

    const availableRewards = visitRewards.filter(
      (reward: { status: string }) =>
        reward.status === "available"
    );

    const redeemedRewards = visitRewards.filter(
      (reward: { status: string }) =>
        reward.status === "redeemed"
    );

    // 9. Return wallet and Visit Rewards information together.

    return NextResponse.json(
      {
        success: true,

        // Existing wallet response: preserved.

        balancePence: Number(account.balance_pence) || 0,
        currency: account.currency || "GBP",
        transactions,

        // New Visit Rewards response.

        visitRewards: {
          activeCycle,
          rewards: visitRewards,
          availableRewards,
          redeemedRewards,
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
    console.error("Customer wallet and Visit Rewards error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to retrieve your Planet Health information.",
      },
      { status: 500 }
    );
  }
}

// EXISTING LOYALTY REGISTRATION: PRESERVED

export async function POST(request: NextRequest) {
  try {
    const params = new URL(request.url).searchParams;

    if (!verifyShopifyProxy(request)) {
      return NextResponse.json(
        { success: false, error: "Invalid Shopify signature" },
        { status: 401 }
      );
    }

    const timestamp = Number(params.get("timestamp"));

    if (
      !Number.isFinite(timestamp) ||
      Math.abs(Date.now() / 1000 - timestamp) > 300
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid or expired timestamp" },
        { status: 401 }
      );
    }

    const shop = params.get("shop");
    const configuredShop = process.env.SHOPIFY_SHOP;

    if (
      !shop ||
      !configuredShop ||
      shop.toLowerCase() !== configuredShop.toLowerCase()
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid shop" },
        { status: 401 }
      );
    }

    const customerId = params.get("logged_in_customer_id");

    if (!customerId || !/^\d+$/.test(customerId)) {
      return NextResponse.json(
        { success: false, error: "Customer is not logged in" },
        { status: 401 }
      );
    }

    const apiKey = process.env.SHOPIFY_API_KEY;
    const apiSecret = process.env.SHOPIFY_API_SECRET;

    if (!apiKey || !apiSecret) {
      console.error("LOYALTY REGISTER: Shopify credentials missing");

      return NextResponse.json(
        { success: false, error: "Shopify configuration missing" },
        { status: 500 }
      );
    }

    const tokenResponse = await fetch(
      `https://${configuredShop}/admin/oauth/access_token`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: apiKey,
          client_secret: apiSecret,
          grant_type: "client_credentials",
        }),
        cache: "no-store",
      }
    );

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error("LOYALTY REGISTER: Could not obtain Shopify token");

      return NextResponse.json(
        { success: false, error: "Shopify authentication failed" },
        { status: 502 }
      );
    }

    const customerGid = `gid://shopify/Customer/${customerId}`;

    const mutation = `
      mutation RegisterLoyaltyMember($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
            namespace
            key
            value
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const shopifyResponse = await fetch(
      `https://${configuredShop}/admin/api/2026-04/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": tokenData.access_token,
        },
        body: JSON.stringify({
          query: mutation,
          variables: {
            metafields: [
              {
                ownerId: customerGid,
                namespace: "custom",
                key: "loyalty_member",
                type: "boolean",
                value: "true",
              },
            ],
          },
        }),
        cache: "no-store",
      }
    );

    const result = await shopifyResponse.json();

    if (!shopifyResponse.ok || result.errors) {
      console.error("LOYALTY REGISTER: Shopify GraphQL request failed");

      return NextResponse.json(
        { success: false, error: "Shopify request failed" },
        { status: 502 }
      );
    }

    const userErrors = result.data?.metafieldsSet?.userErrors || [];

    if (userErrors.length > 0) {
      console.error("LOYALTY REGISTER: Metafield update rejected");

      return NextResponse.json(
        { success: false, error: "Could not register loyalty member" },
        { status: 400 }
      );
    }

    console.log("LOYALTY REGISTER: Customer registered successfully");

    return NextResponse.json({
      success: true,
      registered: true,
    });
  } catch (error) {
    console.error("LOYALTY REGISTER: Unexpected server error", error);

    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
