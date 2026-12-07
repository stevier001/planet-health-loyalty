
import * as crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifyOwnerSession } from "../../../lib/owners-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REWARD_STAMPS = 6;
const MAX_BULK_CUSTOMERS = 500;
const ALLOWED_ADJUSTMENTS = [6, 9, 12];

type Adjustment = "add" | "deduct";

function jsonError(message: string, status = 400) {
  return NextResponse.json(
    { success: false, message },
    { status }
  );
}

function getDatabaseSettings() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("Supabase settings are missing");
  }

  return {
    baseUrl: url.replace(/\/$/, ""),
    key,
  };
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

async function getCustomerStamps(
  customerId: string,
  accessToken: string
) {
  const data = await shopifyGraphQL(
    `
      query GetCustomerStamps($id: ID!) {
        customer(id: $id) {
          id
          metafield(namespace: "loyalty", key: "stamps") {
            value
          }
        }
      }
    `,
    { id: customerId },
    accessToken
  );

  const customer = data?.customer;

  if (!customer) {
    throw new Error("Customer not found");
  }

  const raw = customer.metafield?.value;

  const stamps =
    raw === null || raw === undefined || raw === ""
      ? 0
      : Number(raw);

  if (!Number.isSafeInteger(stamps) || stamps < 0) {
    throw new Error("Customer has an invalid stamp balance");
  }

  return stamps;
}

async function saveCustomerStamps(
  customerId: string,
  stamps: number,
  accessToken: string
) {
  const data = await shopifyGraphQL(
    `
      mutation SaveCustomerStamp($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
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
          key: "stamps",
          type: "number_integer",
          value: String(stamps),
        },
      ],
    },
    accessToken
  );

  const result = data?.metafieldsSet;

  if (!result || result.userErrors?.length) {
    console.error(
      "Shopify stamp update errors:",
      result?.userErrors
    );
    throw new Error("Unable to save customer stamps");
  }
}

async function recordActivity(
  customerId: string,
  eventType: string,
  metadata: Record<string, unknown>
) {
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
      console.error(
        "Rewards lookup failed:",
        await response.text()
      );
      throw new Error("Unable to load rewards");
    }

    return NextResponse.json({
      success: true,
      rewards: await response.json(),
    });
  } catch (error) {
    console.error("Owners loyalty GET error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to load loyalty rewards.",
      },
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

    if (
      typeof rewardName !== "string" ||
      rewardName.length > 120
    ) {
      return jsonError(
        "Reward name must be 120 characters or fewer"
      );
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

    const updateUrl = new URL(
      `${baseUrl}/rest/v1/loyalty_rewards`
    );

    updateUrl.searchParams.set(
      "stamp_number",
      `eq.${stampNumber}`
    );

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
      console.error(
        "Reward update failed:",
        await response.text()
      );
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
      {
        success: false,
        message: "Unable to update reward.",
      },
      { status: 500 }
    );
  }
}

/**
 * POST
 *
 * Individual adjustment:
 * {
 *   customerId,
 *   adjustment: "add" | "deduct",
 *   amount: 6 | 9 | 12,
 *   reason
 * }
 *
 * Bulk adjustment:
 * {
 *   action: "bulk_add" | "bulk_deduct",
 *   customerIds: [...],
 *   amount: 6 | 9 | 12,
 *   reason
 * }
 */
export async function POST(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return jsonError("Owner access required", 401);
    }

    const body = await request.json();

    const amount = body.amount;
    const reason =
      typeof body.reason === "string"
        ? body.reason.trim()
        : "";

    if (!validAmount(amount)) {
      return jsonError(
        "Amount must be exactly 6, 9 or 12 stamps."
      );
    }

    if (!reason) {
      return jsonError(
        "A reason is required for every stamp adjustment."
      );
    }

    if (reason.length > 500) {
      return jsonError(
        "Reason must be 500 characters or fewer."
      );
    }

    // BULK ADD OR DEDUCT
    if (
      body.action === "bulk_add" ||
      body.action === "bulk_deduct"
    ) {
      const adjustment: Adjustment =
        body.action === "bulk_add" ? "add" : "deduct";

      const customerIds = body.customerIds;

      if (
        !Array.isArray(customerIds) ||
        customerIds.length < 1 ||
        customerIds.length > MAX_BULK_CUSTOMERS ||
        !customerIds.every(validCustomerId)
      ) {
        return jsonError(
          `Choose between 1 and ${MAX_BULK_CUSTOMERS} valid customers.`
        );
      }

      const uniqueIds = Array.from(new Set(customerIds));

      if (uniqueIds.length !== customerIds.length) {
        return jsonError(
          "Duplicate customers were included."
        );
      }

      const accessToken = await getShopifyAccessToken();
      const campaignId = crypto.randomUUID();
      const campaignAt = new Date().toISOString();

      const results: Array<{
        customerId: string;
        previousStamps?: number;
        stamps?: number;
        success: boolean;
        message?: string;
        auditLogged?: boolean;
      }> = [];

      // Process sequentially to avoid flooding Shopify.
      for (const customerId of uniqueIds) {
        try {
          const previousStamps = await getCustomerStamps(
            customerId,
            accessToken
          );

          const newStamps =
            adjustment === "add"
              ? previousStamps + amount
              : previousStamps - amount;

          if (!Number.isSafeInteger(newStamps)) {
            throw new Error(
              "Resulting stamp balance is invalid."
            );
          }

          if (newStamps < 0) {
            throw new Error(
              "Customer does not have enough stamps for this deduction."
            );
          }

          await saveCustomerStamps(
            customerId,
            newStamps,
            accessToken
          );

          const auditLogged = await recordActivity(
            customerId,
            adjustment === "add"
              ? "stamp_added_by_owner"
              : "stamp_deducted_by_owner",
            {
              source: "owners_bulk_adjustment",
              campaign_id: campaignId,
              campaign_at: campaignAt,
              adjustment,
              amount,
              previous_stamps: previousStamps,
              new_stamps: newStamps,
              reason,
            }
          );

          results.push({
            customerId,
            previousStamps,
            stamps: newStamps,
            success: true,
            auditLogged,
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

      const succeeded = results.filter(
        (item) => item.success
      ).length;

      const failed = results.length - succeeded;

      return NextResponse.json({
        success: failed === 0,
        campaignId,
        adjustment,
        amount,
        totalCustomers: results.length,
        succeeded,
        failed,
        results,
        message:
          failed === 0
            ? `Complete. ${succeeded} customers had ${amount} stamps ${adjustment === "add" ? "added" : "deducted"}.`
            : `Partially completed. ${succeeded} succeeded and ${failed} failed. Check the results before retrying.`,
      });
    }

    // INDIVIDUAL ADD OR DEDUCT
    const customerId = body.customerId;
    const adjustment = body.adjustment as Adjustment;

    if (!validCustomerId(customerId)) {
      return jsonError("Invalid Shopify customer ID");
    }

    if (
      adjustment !== "add" &&
      adjustment !== "deduct"
    ) {
      return jsonError("Invalid adjustment type");
    }

    const accessToken = await getShopifyAccessToken();

    const currentStamps = await getCustomerStamps(
      customerId,
      accessToken
    );

    const newStamps =
      adjustment === "add"
        ? currentStamps + amount
        : currentStamps - amount;

    if (!Number.isSafeInteger(newStamps)) {
      return jsonError(
        "Resulting stamp balance is invalid."
      );
    }

    if (newStamps < 0) {
      return jsonError(
        "This customer does not have enough stamps for this deduction."
      );
    }

    await saveCustomerStamps(
      customerId,
      newStamps,
      accessToken
    );

    const adjustedAt = new Date().toISOString();

    const auditLogged = await recordActivity(
      customerId,
      adjustment === "add"
        ? "stamp_added_by_owner"
        : "stamp_deducted_by_owner",
      {
        source: "owners_dashboard",
        adjustment,
        amount,
        previous_stamps: currentStamps,
        new_stamps: newStamps,
        reason,
        adjusted_at: adjustedAt,
      }
    );

    return NextResponse.json({
      success: true,
      customerId,
      previousStamps: currentStamps,
      stamps: newStamps,
      adjustment,
      amount,
      auditLogged,
      message: "Customer stamps updated successfully.",
    });
  } catch (error) {
    console.error("Owners loyalty POST error:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to update customer stamps. Please try again.",
      },
      { status: 500 }
    );
  }
}
