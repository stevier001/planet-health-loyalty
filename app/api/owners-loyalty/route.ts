
import { NextRequest, NextResponse } from "next/server";
import { verifyOwnerSession } from "../../../lib/owners-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_STAMPS = 6;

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
  const { shop, clientId, clientSecret } =
    getShopifySettings();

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
  variables: Record<string, unknown>
) {
  const accessToken = await getShopifyAccessToken();

  const response = await fetch(getShopifyEndpoint(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": accessToken,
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

    const rewards = await response.json();

    return NextResponse.json({
      success: true,
      rewards,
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
      stampNumber > MAX_STAMPS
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
 * Manually add or deduct customer stamps.
 *
 * Shopify remains the source of truth for the balance.
 * Every successful adjustment is recorded in loyalty_activity.
 * A reason is optional.
 */
export async function POST(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return jsonError("Owner access required", 401);
    }

    const body = await request.json();

    const customerId = body.customerId;
    const adjustment = body.adjustment as Adjustment;
    const amount = Number(body.amount);

    const reason =
      typeof body.reason === "string"
        ? body.reason.trim()
        : "";

    // 1. Validate the customer.
    if (!validCustomerId(customerId)) {
      return jsonError("Invalid Shopify customer ID");
    }

    // 2. Validate the adjustment type.
    if (
      adjustment !== "add" &&
      adjustment !== "deduct"
    ) {
      return jsonError("Invalid adjustment type");
    }

    // 3. Validate the number of stamps.
    if (
      !Number.isInteger(amount) ||
      amount < 1 ||
      amount > MAX_STAMPS
    ) {
      return jsonError(
        "Adjustment must be between 1 and 6 stamps"
      );
    }

    // 4. Validate the optional reason.
    if (reason.length > 500) {
      return jsonError(
        "Reason must be 500 characters or fewer"
      );
    }

    // 5. Retrieve the current Shopify stamp balance.
    const customerData = await shopifyGraphQL(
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
      { id: customerId }
    );

    const customer = customerData?.customer;

    if (!customer) {
      return jsonError("Customer not found", 404);
    }

    const rawStamps = customer.metafield?.value;

    const currentStamps =
      rawStamps === null ||
      rawStamps === undefined ||
      rawStamps === ""
        ? 0
        : Number(rawStamps);

    if (
      !Number.isInteger(currentStamps) ||
      currentStamps < 0 ||
      currentStamps > MAX_STAMPS
    ) {
      throw new Error(
        "Customer has an invalid stamp balance"
      );
    }

    // 6. Calculate the new balance.
    const newStamps =
      adjustment === "add"
        ? currentStamps + amount
        : currentStamps - amount;

    if (newStamps > MAX_STAMPS) {
      return jsonError(
        "This adjustment would exceed the six-stamp reward limit."
      );
    }

    if (newStamps < 0) {
      return jsonError(
        "This adjustment would take the customer below zero stamps."
      );
    }

    if (newStamps === currentStamps) {
      return jsonError(
        "No stamp adjustment is required."
      );
    }

    // 7. Save the new balance to Shopify.
    const saveData = await shopifyGraphQL(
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
            value: String(newStamps),
          },
        ],
      }
    );

    const saveResult = saveData?.metafieldsSet;

    if (
      !saveResult ||
      saveResult.userErrors?.length
    ) {
      console.error(
        "Shopify stamp update errors:",
        saveResult?.userErrors
      );

      throw new Error(
        "Unable to save customer stamps"
      );
    }

    // 8. Record the adjustment in Supabase.
    const { baseUrl, key } = getDatabaseSettings();

    const eventType =
      adjustment === "add"
        ? "stamp_added_by_owner"
        : "stamp_deducted_by_owner";

    const adjustedAt = new Date().toISOString();

    const metadata = {
      source: "owners_dashboard",
      adjustment,
      amount,
      previous_stamps: currentStamps,
      new_stamps: newStamps,
      reason,
      adjusted_at: adjustedAt,
    };

    const activityRows: Array<{
      customer_id: string;
      event_type: string;
      metadata: Record<string, unknown>;
    }> = [
      {
        customer_id: customerId,
        event_type: eventType,
        metadata,
      },
    ];

    // Record a reward unlock when an adjustment
    // takes the customer from below six stamps to six.
    if (
      currentStamps < MAX_STAMPS &&
      newStamps === MAX_STAMPS
    ) {
      activityRows.push({
        customer_id: customerId,
        event_type: "reward_unlocked",
        metadata: {
          ...metadata,
        },
      });
    }

    // 9. Save the activity history.
    let auditLogged = false;

    try {
      const auditResponse = await fetch(
        `${baseUrl}/rest/v1/loyalty_activity`,
        {
          method: "POST",
          headers: {
            ...databaseHeaders(key),
            Prefer: "return=minimal",
          },
          body: JSON.stringify(activityRows),
          cache: "no-store",
        }
      );

      if (!auditResponse.ok) {
        console.error(
          "Owner stamp audit logging failed:",
          await auditResponse.text()
        );
      } else {
        auditLogged = true;
      }
    } catch (auditError) {
      console.error(
        "Owner stamp audit logging error:",
        auditError
      );
    }

    // 10. Return the updated balance.
    return NextResponse.json({
      success: true,
      customerId,
      previousStamps: currentStamps,
      stamps: newStamps,
      adjustment,
      amount,
      reward: newStamps >= MAX_STAMPS,
      auditLogged,
      message:
        newStamps === MAX_STAMPS
          ? "Stamps updated. Reward unlocked!"
          : "Customer stamps updated successfully.",
    });
  } catch (error) {
    console.error("Owners loyalty POST error:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          "Unable to update customer stamps. Please try again.",
      },
      { status: 500 }
    );
  }
}
