
import * as crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHOPIFY_API_VERSION = "2026-04";
const SESSION_COOKIE = "__Host-myplanet_session";

function getStoreDomain(): string {
  const shop = process.env.SHOPIFY_SHOP;

  if (!shop) {
    throw new Error("SHOPIFY_SHOP environment variable is missing");
  }

  return shop.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function parseNonNegativeInteger(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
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

  const response = await fetch(
    `${baseUrl}/rest/v1/customer_sessions?token_hash=eq.${tokenHash}&revoked_at=is.null&expires_at=gt.${encodeURIComponent(now)}&select=customer_gid`,
    {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error("Could not verify customer session");
  }

  const sessions = await response.json();

  if (!Array.isArray(sessions) || sessions.length !== 1) {
    return null;
  }

  return sessions[0].customer_gid;
}

async function getShopifyAccessToken(): Promise<string> {
  const storeDomain = getStoreDomain();
  const apiKey = process.env.SHOPIFY_API_KEY;
  const apiSecret = process.env.SHOPIFY_API_SECRET;

  if (!apiKey || !apiSecret) {
    throw new Error("Shopify credentials are missing");
  }

  const response = await fetch(
    `https://${storeDomain}/admin/oauth/access_token`,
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

  const data = await response.json();

  if (!response.ok || !data.access_token) {
    throw new Error("Could not authenticate with Shopify");
  }

  return data.access_token;
}

export async function GET(request: NextRequest) {
  try {
    // 1. Verify the customer's secure My Planet session.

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
    const storeDomain = getStoreDomain();

    const supabaseHeaders = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    };

    // 2. Retrieve customer details and separate loyalty metafields.

    const accessToken = await getShopifyAccessToken();

    const customerQuery = `
      query GetMyPlanetCustomer($id: ID!) {
        customer(id: $id) {
          firstName
          lastName
          email

          loyaltyAllowance: metafield(
            namespace: "loyalty"
            key: "allowance"
          ) {
            value
          }

          loyaltyUsed: metafield(
            namespace: "loyalty"
            key: "used"
          ) {
            value
          }

          loyaltyStamps: metafield(
            namespace: "loyalty"
            key: "stamps"
          ) {
            value
          }

          loyaltyCardStamps: metafield(
            namespace: "loyalty"
            key: "card_stamps"
          ) {
            value
          }

          dateOfBirth: metafield(
            namespace: "custom"
            key: "date_of_birth"
          ) {
            value
          }
        }
      }
    `;

    const shopifyResponse = await fetch(
      `https://${storeDomain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": accessToken,
        },
        body: JSON.stringify({
          query: customerQuery,
          variables: {
            id: customerGid,
          },
        }),
        cache: "no-store",
      }
    );

    if (!shopifyResponse.ok) {
      throw new Error("Could not retrieve Shopify customer");
    }

    const shopifyData = await shopifyResponse.json();

    if (shopifyData.errors?.length) {
      console.error("My Planet Shopify errors:", shopifyData.errors);
      throw new Error("Shopify customer lookup failed");
    }

    const customer = shopifyData.data?.customer;

    if (!customer) {
      return NextResponse.json(
        {
          success: false,
          error: "Your Planet Health customer account could not be found.",
        },
        { status: 404 }
      );
    }

    // 3. Calculate the allowance balance.
    // Never guess or migrate existing customer balances here.

    const allowance = parseNonNegativeInteger(
      customer.loyaltyAllowance?.value
    );

    const used = parseNonNegativeInteger(
      customer.loyaltyUsed?.value
    );

    const validAllowance =
      allowance !== null &&
      [6, 9, 12].includes(allowance);

    const validUsed =
      used !== null &&
      allowance !== null &&
      used <= allowance;

    const needsMigration = !validAllowance || !validUsed;

    const available = needsMigration
      ? null
      : allowance! - used!;

    // 4. Keep the legacy card data temporarily compatible
    // while the customer-facing page is updated separately.

    const parsedCardStamps = parseNonNegativeInteger(
      customer.loyaltyCardStamps?.value
    );

    const cardStamps = parsedCardStamps ?? 0;
    const stamps = cardStamps;

    const legacyStamps = parseNonNegativeInteger(
      customer.loyaltyStamps?.value
    );

    // 5. Retrieve the existing legacy rewards temporarily.
    // The old card display will be removed from the page in the next step.

    const rewardsResponse = await fetch(
      `${baseUrl}/rest/v1/loyalty_rewards?select=stamp_number,reward_name,reward_description,is_active&order=stamp_number.asc`,
      {
        headers: supabaseHeaders,
        cache: "no-store",
      }
    );

    if (!rewardsResponse.ok) {
      console.error(
        "My Planet rewards lookup failed:",
        await rewardsResponse.text()
      );
      throw new Error("Could not retrieve loyalty rewards");
    }

    const rewardsData = await rewardsResponse.json();

    const rewards = Array.isArray(rewardsData)
      ? rewardsData.map((reward: {
          stamp_number: number;
          reward_name: string;
          reward_description: string;
          is_active: boolean;
        }) => ({
          stampNumber: Number(reward.stamp_number),
          name: reward.reward_name || "",
          description: reward.reward_description || "",
          active: Boolean(reward.is_active),
        }))
      : [];

    // 6. Retrieve the customer's Visit Rewards cycle history.

    const cyclesResponse = await fetch(
      `${baseUrl}/rest/v1/loyalty_visit_cycles?customer_id=eq.${encodeURIComponent(customerGid)}&select=id,cycle_number,visits_count,started_at,completed_at&order=cycle_number.desc`,
      {
        headers: supabaseHeaders,
        cache: "no-store",
      }
    );

    if (!cyclesResponse.ok) {
      console.error(
        "My Planet Visit Rewards cycles lookup failed:",
        await cyclesResponse.text()
      );
      throw new Error("Could not retrieve Visit Rewards progress");
    }

    const cyclesData = await cyclesResponse.json();

    const cycles = Array.isArray(cyclesData)
      ? cyclesData
      : [];

    const activeCycleRow = cycles.find(
      (cycle: {
        completed_at: string | null;
      }) => cycle.completed_at === null
    );

    const activeVisits = activeCycleRow
      ? Number(activeCycleRow.visits_count) || 0
      : 0;

    const activeCycle = {
      id: activeCycleRow?.id || null,
      cycleNumber: activeCycleRow
        ? Number(activeCycleRow.cycle_number) || 0
        : 0,
      visitsCount: activeVisits,
      visitsRemaining: Math.max(0, 9 - activeVisits),
      startedAt: activeCycleRow?.started_at || null,
    };

    // 7. Retrieve all earned Visit Rewards for this customer's cycles.

    const cycleIds = cycles
      .map((cycle: { id: string }) => cycle.id)
      .filter((id: string) => typeof id === "string" && id.length > 0);

    let visitRewardsData: unknown[] = [];

    if (cycleIds.length > 0) {
      const cycleFilter = `in.(${cycleIds.join(",")})`;

      const visitRewardsResponse = await fetch(
        `${baseUrl}/rest/v1/loyalty_reward_instances?cycle_id=${encodeURIComponent(cycleFilter)}&select=id,cycle_id,visit_id,milestone,reward_name_snapshot,reward_description_snapshot,status,unlocked_at,redeemed_at,redeemed_by_staff_id,redeemed_at_location&order=unlocked_at.asc`,
        {
          headers: supabaseHeaders,
          cache: "no-store",
        }
      );

      if (!visitRewardsResponse.ok) {
        console.error(
          "My Planet Visit Rewards lookup failed:",
          await visitRewardsResponse.text()
        );
        throw new Error("Could not retrieve earned Visit Rewards");
      }

      const result = await visitRewardsResponse.json();

      visitRewardsData = Array.isArray(result)
        ? result
        : [];
    }

    // Map each reward to its cycle number.

    const cycleNumberById = new Map(
      cycles.map((cycle: {
        id: string;
        cycle_number: number;
      }) => [
        cycle.id,
        Number(cycle.cycle_number) || 0,
      ])
    );

    const visitRewards = visitRewardsData.map((reward: {
      id: string;
      cycle_id: string;
      visit_id: string;
      milestone: number;
      reward_name_snapshot: string;
      reward_description_snapshot: string;
      status: string;
      unlocked_at: string;
      redeemed_at: string | null;
      redeemed_by_staff_id: number | null;
      redeemed_at_location: string | null;
    }) => ({
      id: reward.id,
      cycleId: reward.cycle_id,
      cycleNumber: cycleNumberById.get(reward.cycle_id) || 0,
      visitId: reward.visit_id,
      milestone: Number(reward.milestone),
      name: reward.reward_name_snapshot || "",
      description: reward.reward_description_snapshot || "",
      status: reward.status,
      unlockedAt: reward.unlocked_at,
      redeemedAt: reward.redeemed_at,
      redeemedByStaffId: reward.redeemed_by_staff_id,
      redeemedAtLocation: reward.redeemed_at_location,
    }));

    const availableRewards = visitRewards.filter(
      (reward: { status: string }) => reward.status === "available"
    );

    const redeemedRewards = visitRewards.filter(
      (reward: { status: string }) => reward.status === "redeemed"
    );

    // 8. Retrieve the existing wallet account.

    const accountResponse = await fetch(
      `${baseUrl}/rest/v1/wallet_accounts?customer_id=eq.${encodeURIComponent(customerGid)}&select=balance_pence,currency`,
      {
        headers: supabaseHeaders,
        cache: "no-store",
      }
    );

    if (!accountResponse.ok) {
      throw new Error("Could not retrieve customer wallet");
    }

    const accounts = await accountResponse.json();

    const account = accounts[0] || {
      balance_pence: 0,
      currency: "GBP",
    };

    // 9. Retrieve the customer's recent wallet transactions.

    const transactionsResponse = await fetch(
      `${baseUrl}/rest/v1/wallet_transactions?customer_id=eq.${encodeURIComponent(customerGid)}&select=id,transaction_type,amount_pence,balance_after_pence,description,reference,created_at&order=created_at.desc&limit=50`,
      {
        headers: supabaseHeaders,
        cache: "no-store",
      }
    );

    if (!transactionsResponse.ok) {
      throw new Error("Could not retrieve wallet transactions");
    }

    const transactions = await transactionsResponse.json();

    // 10. Return the customer's complete dashboard information.

    return NextResponse.json(
      {
        success: true,
        authenticated: true,

        customer: {
          firstName: customer.firstName || "",
          lastName: customer.lastName || "",
          email: customer.email || "",
          dateOfBirth: customer.dateOfBirth?.value || null,
        },

        loyalty: {
          allowance,
          used,
          available,
          needsMigration,

          // Temporary compatibility fields.
          // These will no longer be displayed when the page is updated.
          cardStamps,
          stamps,
          target: 6,
          rewardUnlocked: cardStamps >= 6,
          legacyStamps,
          rewards,
        },

        visitRewards: {
          activeCycle,
          rewards: visitRewards,
          availableRewards,
          redeemedRewards,
        },

        wallet: {
          balancePence: Number(account.balance_pence) || 0,
          currency: account.currency || "GBP",
          transactions,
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
    console.error("MY PLANET: Dashboard error", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to load your Planet Health dashboard.",
      },
      { status: 500 }
    );
  }
}
