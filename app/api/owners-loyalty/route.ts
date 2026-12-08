
import * as crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifyOwnerSession } from "../../../lib/owners-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REWARD_STAMPS = 6;
const MAX_BULK_CUSTOMERS = 500;
const ALLOWED_ADJUSTMENTS = [6, 9, 12];

type Adjustment = "add" | "deduct";

type LoyaltyState = {
  allowance: number;
  used: number;
  available: number;
  cardStamps: number;
};

function jsonError(message: string, status = 400) {
  return NextResponse.json({ success: false, message }, { status });
}

function getDatabaseSettings() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) throw new Error("Supabase settings are missing");

  return { baseUrl: url.replace(/\/$/, ""), key };
}

function databaseHeaders(key: string) {
  return {
    "Content-Type": "application/json",
    apikey: key,
    Authorization: `Bearer ${key}`,
  };
}

function getShopifySettings() {
  const shop = process.env.SHOPIFY_SHOP;
  const clientId = process.env.SHOPIFY_API_KEY;
  const clientSecret = process.env.SHOPIFY_API_SECRET;

  if (!shop || !clientId || !clientSecret) {
    throw new Error("Shopify settings are missing");
  }

  return { shop, clientId, clientSecret };
}

async function getShopifyAccessToken() {
  const { shop, clientId, clientSecret } = getShopifySettings();

  const response = await fetch(
    `https://${shop}/admin/oauth/access_token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
    console.error("Shopify authentication failed:", data);
    throw new Error("Shopify authentication failed");
  }

  return data.access_token as string;
}

function getShopifyEndpoint() {
  const { shop } = getShopifySettings();
  return `https://${shop}/admin/api/2026-04/graphql.json`;
}

async function shopifyGraphQL(
  query: string,
  variables: Record<string, unknown>,
  accessToken?: string
) {
  const token = accessToken || await getShopifyAccessToken();

  const response = await fetch(getShopifyEndpoint(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });

  const data = await response.json();

  if (!response.ok || data.errors) {
    console.error("Shopify GraphQL error:", data.errors || data);
    throw new Error("Shopify request failed");
  }

  return data.data;
}

function validCustomerId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^gid:\/\/shopify\/Customer\/\d+$/.test(value)
  );
}

function validAmount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    ALLOWED_ADJUSTMENTS.includes(value)
  );
}

function parseNonNegativeInteger(value: unknown, label: string) {
  if (
    value == null ||
    (typeof value === "string" && value.trim() === "")
  ) {
    throw new Error(`Customer has invalid ${label}.`);
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Customer has invalid ${label}.`);
  }

  return parsed;
}

async function getCustomerLoyalty(
  customerId: string,
  accessToken: string
): Promise<LoyaltyState> {
  const data = await shopifyGraphQL(
    `
      query GetCustomerLoyalty($id: ID!) {
        customer(id: $id) {
          id
          allowance: metafield(namespace: "loyalty", key: "allowance") {
            value
          }
          used: metafield(namespace: "loyalty", key: "used") {
            value
          }
          stamps: metafield(namespace: "loyalty", key: "stamps") {
            value
          }
          cardStamps: metafield(namespace: "loyalty", key: "card_stamps") {
            value
          }
        }
      }
    `,
    { id: customerId },
    accessToken
  );

  const customer = data?.customer;

  if (!customer) throw new Error("Customer not found");

  const allowanceRaw = customer.allowance?.value;
  const usedRaw = customer.used?.value;

  // Do not guess how the old single stamp balance should be migrated.
  if (allowanceRaw == null || usedRaw == null) {
    throw new Error(
      "This customer's loyalty balance needs to be migrated before it can be adjusted. Existing stamp data has been left untouched."
    );
  }

  const allowance = parseNonNegativeInteger(
    allowanceRaw,
    "allowance"
  );

  const used = parseNonNegativeInteger(
    usedRaw,
    "used stamp count"
  );

  if (
    !ALLOWED_ADJUSTMENTS.includes(allowance) ||
    used > allowance
  ) {
    throw new Error("Customer has invalid loyalty allowance data.");
  }

  // A missing or blank reward-card metafield means zero progress.
  // An invalid non-empty value must be flagged, never silently reset.
  const rawCardStamps = customer.cardStamps?.value;

  const cardStamps =
    rawCardStamps == null ||
    (typeof rawCardStamps === "string" &&
      rawCardStamps.trim() === "")
      ? 0
      : parseNonNegativeInteger(
          rawCardStamps,
          "reward card progress"
        );

  return {
    allowance,
    used,
    available: allowance - used,
    cardStamps,
  };
}

async function saveCustomerLoyalty(
  customerId: string,
  allowance: number,
  used: number,
  accessToken: string
) {
  if (
    !ALLOWED_ADJUSTMENTS.includes(allowance) ||
    !Number.isSafeInteger(used) ||
    used < 0 ||
    used > allowance
  ) {
    throw new Error(
      "The selected allowance cannot be lower than the stamps already used."
    );
  }

  const available = allowance - used;

  const data = await shopifyGraphQL(
    `
      mutation SaveCustomerLoyalty($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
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
    `,
    {
      metafields: [
        {
          ownerId: customerId,
          namespace: "loyalty",
          key: "allowance",
          type: "number_integer",
          value: String(allowance),
        },
        {
          ownerId: customerId,
          namespace: "loyalty",
          key: "used",
          type: "number_integer",
          value: String(used),
        },
        {
          // Keep the existing field in sync as available stamps.
          ownerId: customerId,
          namespace: "loyalty",
          key: "stamps",
          type: "number_integer",
          value: String(available),
        },
      ],
    },
    accessToken
  );

  const result = data?.metafieldsSet;

  if (!result || result.userErrors?.length) {
    console.error("Shopify loyalty update errors:", result?.userErrors);
    throw new Error("Unable to save customer loyalty balance.");
  }

  return available;
}

async function recordActivity(
  customerId: string,
  eventType: string,
  metadata: Record<string, unknown>
) {
  try {
    const { baseUrl, key } = getDatabaseSettings();

    const response = await fetch(
      `${baseUrl}/rest/v1/loyalty_activity`,
      {
        method: "POST",
        headers: {
          ...databaseHeaders(key),
          Prefer: "return=minimal",
        },
        body: JSON.stringify([
          {
            customer_id: customerId,
            event_type: eventType,
            metadata,
          },
        ]),
        cache: "no-store",
      }
    );

    if (!response.ok) {
      console.error(
        "Loyalty activity logging failed:",
        await response.text()
      );
      return false;
    }

    return true;
  } catch (error) {
    console.error("Loyalty activity logging error:", error);
    return false;
  }
}

/**
 * GET
 * Retrieve the six owner-controlled rewards.
 */
export async function GET(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return jsonError("Owner access required", 401);
    }

    const { baseUrl, key } = getDatabaseSettings();

    const response = await fetch(
      `${baseUrl}/rest/v1/loyalty_rewards?select=*&order=stamp_number.asc`,
      {
        headers: databaseHeaders(key),
        cache: "no-store",
      }
    );

    if (!response.ok) {
      console.error("Rewards lookup failed:", await response.text());
      throw new Error("Unable to load rewards");
    }

    return NextResponse.json({
      success: true,
      rewards: await response.json(),
    });
  } catch (error) {
    console.error("Owners loyalty GET error:", error);

    return NextResponse.json(
      { success: false, message: "Unable to load loyalty rewards." },
      { status: 500 }
    );
  }
}

/**
 * PATCH
 * Update one of the six rewards.
 */
export async function PATCH(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return jsonError("Owner access required", 401);
    }

    const body = await request.json();

    const stampNumber = Number(body.stampNumber);
    const rewardName = body.rewardName;
    const rewardDescription = body.rewardDescription;
    const isActive = body.isActive;

    if (
      !Number.isInteger(stampNumber) ||
      stampNumber < 1 ||
      stampNumber > MAX_REWARD_STAMPS
    ) {
      return jsonError("Invalid stamp number");
    }

    if (typeof rewardName !== "string" || rewardName.length > 120) {
      return jsonError("Reward name must be 120 characters or fewer");
    }

    if (
      typeof rewardDescription !== "string" ||
      rewardDescription.length > 500
    ) {
      return jsonError(
        "Reward description must be 500 characters or fewer"
      );
    }

    if (typeof isActive !== "boolean") {
      return jsonError("Invalid reward status");
    }

    const { baseUrl, key } = getDatabaseSettings();

    const updateUrl = new URL(`${baseUrl}/rest/v1/loyalty_rewards`);
    updateUrl.searchParams.set("stamp_number", `eq.${stampNumber}`);

    const response = await fetch(updateUrl.toString(), {
      method: "PATCH",
      headers: {
        ...databaseHeaders(key),
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        reward_name: rewardName.trim(),
        reward_description: rewardDescription.trim(),
        is_active: isActive,
        updated_at: new Date().toISOString(),
        updated_by: "owners_dashboard",
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      console.error("Reward update failed:", await response.text());
      throw new Error("Unable to update reward");
    }

    const updatedRewards = await response.json();

    if (!updatedRewards.length) {
      return jsonError("Reward not found", 404);
    }

    return NextResponse.json({
      success: true,
      reward: updatedRewards[0],
      message: "Reward updated successfully.",
    });
  } catch (error) {
    console.error("Owners loyalty PATCH error:", error);

    return NextResponse.json(
      { success: false, message: "Unable to update reward." },
      { status: 500 }
    );
  }
}

/**
 * POST
 *
 * Individual:
 * {
 *   customerId,
 *   adjustment: "add" | "deduct",
 *   amount: 6 | 9 | 12,
 *   reason
 * }
 *
 * Bulk:
 * {
 *   action: "bulk_add" | "bulk_deduct",
 *   customerIds: [...],
 *   amount: 6 | 9 | 12,
 *   reason
 * }
 *
 * In both cases amount is the NEW TOTAL ALLOWANCE,
 * not an amount to add to or subtract from the old allowance.
 *
 * Reward-card progress is preserved when the target changes.
 * If the new target means the customer has reached an additional
 * reward threshold, a reward_unlocked activity event is recorded.
 */
export async function POST(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return jsonError("Owner access required", 401);
    }

    const body = await request.json();
    const amount = body.amount;

    const reason =
      typeof body.reason === "string" ? body.reason.trim() : "";

    if (!validAmount(amount)) {
      return jsonError("Allowance must be exactly 6, 9 or 12 stamps.");
    }

    if (!reason) {
      return jsonError("A reason is required for every stamp adjustment.");
    }

    if (reason.length > 500) {
      return jsonError("Reason must be 500 characters or fewer.");
    }

    const isBulk =
      body.action === "bulk_add" || body.action === "bulk_deduct";

    const customerIds: string[] = isBulk
      ? body.customerIds
      : [body.customerId];

    if (
      !Array.isArray(customerIds) ||
      customerIds.length < 1 ||
      customerIds.length > (isBulk ? MAX_BULK_CUSTOMERS : 1) ||
      !customerIds.every(validCustomerId)
    ) {
      return jsonError(
        isBulk
          ? `Choose between 1 and ${MAX_BULK_CUSTOMERS} valid customers.`
          : "Invalid Shopify customer ID."
      );
    }

    const uniqueIds = Array.from(new Set(customerIds));

    if (uniqueIds.length !== customerIds.length) {
      return jsonError("Duplicate customers were included.");
    }

    const accessToken = await getShopifyAccessToken();
    const campaignId = isBulk ? crypto.randomUUID() : undefined;
    const adjustedAt = new Date().toISOString();

    const results: Array<{
      customerId: string;
      previousAllowance?: number;
      used?: number;
      available?: number;
      allowance?: number;
      cardStamps?: number;
      cardStampTarget?: number;
      rewardUnlocked?: boolean;
      newlyUnlockedRewards?: number;
      success: boolean;
      message?: string;
      auditLogged?: boolean;
      rewardAuditLogged?: boolean;
    }> = [];

    // Process sequentially to avoid flooding Shopify.
    for (const customerId of uniqueIds) {
      try {
        const previous = await getCustomerLoyalty(
          customerId,
          accessToken
        );

        if (previous.used > amount) {
          throw new Error(
            `Cannot set allowance to ${amount}: this customer has already used ${previous.used} stamps.`
          );
        }

        // Preserve the customer's existing reward-card progress.
        // Only the allowance/target and separate available balance change.
        const available = await saveCustomerLoyalty(
          customerId,
          amount,
          previous.used,
          accessToken
        );

        // Compare completed reward thresholds before and after
        // the target change. This prevents repeat unlock events
        // when the customer has not crossed a new threshold.
        const previousRewardCount = Math.floor(
          previous.cardStamps / previous.allowance
        );

        const newRewardCount = Math.floor(
          previous.cardStamps / amount
        );

        const newlyUnlockedRewards = Math.max(
          0,
          newRewardCount - previousRewardCount
        );

        const rewardUnlocked = newlyUnlockedRewards > 0;

        const allowanceAuditLogged = await recordActivity(
          customerId,
          "stamp_allowance_set_by_owner",
          {
            source: isBulk
              ? "owners_bulk_adjustment"
              : "owners_dashboard",
            campaign_id: campaignId,
            adjustment: amount >= previous.allowance ? "increase" : "decrease",
            previous_allowance: previous.allowance,
            new_allowance: amount,
            used: previous.used,
            previous_available: previous.available,
            new_available: available,
            card_stamps: previous.cardStamps,
            previous_card_stamp_target: previous.allowance,
            new_card_stamp_target: amount,
            reason,
            adjusted_at: adjustedAt,
          }
        );

        let rewardAuditLogged = true;

        if (rewardUnlocked) {
          rewardAuditLogged = await recordActivity(
            customerId,
            "reward_unlocked",
            {
              source: isBulk
                ? "owners_bulk_adjustment"
                : "owners_dashboard",
              campaign_id: campaignId,
              card_stamps: previous.cardStamps,
              previous_card_stamp_target: previous.allowance,
              card_stamp_target: amount,
              newly_unlocked_rewards: newlyUnlockedRewards,
              previous_reward_count: previousRewardCount,
              new_reward_count: newRewardCount,
              reason,
              adjusted_at: adjustedAt,
            }
          );
        }

        results.push({
          customerId,
          previousAllowance: previous.allowance,
          allowance: amount,
          used: previous.used,
          available,
          cardStamps: previous.cardStamps,
          cardStampTarget: amount,
          rewardUnlocked,
          newlyUnlockedRewards,
          success: true,
          auditLogged: allowanceAuditLogged,
          rewardAuditLogged,
        });
      } catch (error) {
        results.push({
          customerId,
          success: false,
          message:
            error instanceof Error
              ? error.message
              : "Unable to update this customer.",
        });
      }
    }

    const succeeded = results.filter((item) => item.success).length;
    const failed = results.length - succeeded;

    const rewardsUnlocked = results.reduce(
      (total, item) => total + (item.newlyUnlockedRewards || 0),
      0
    );

    return NextResponse.json({
      success: failed === 0,
      campaignId,
      allowance: amount,
      totalCustomers: results.length,
      succeeded,
      failed,
      rewardsUnlocked,
      results,
      message:
        failed === 0
          ? `Complete. ${succeeded} customer(s) now have an allowance of ${amount} stamps. Existing reward-card progress and used stamps have been preserved.${rewardsUnlocked > 0 ? ` ${rewardsUnlocked} additional reward(s) unlocked.` : ""}`
          : `Partially completed. ${succeeded} succeeded and ${failed} failed. Check the results before retrying.`,
    });
  } catch (error) {
    console.error("Owners loyalty POST error:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to update customer loyalty. Please try again.",
      },
      { status: 500 }
    );
  }
}
