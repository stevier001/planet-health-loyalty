
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getStaffId } from "../../../lib/staff-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_LOCATIONS = [
  "Liverpool · Fazakerley",
  "Liverpool · Crosby",
  "Birmingham · Oldbury",
];

function errorResponse(message: string, status = 400) {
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

function parseNonNegativeInteger(value: unknown, label: string) {
  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Customer has invalid ${label}`);
  }

  return parsed;
}

async function getShopifySettings() {
  const shop = process.env.SHOPIFY_SHOP;
  const clientId = process.env.SHOPIFY_API_KEY;
  const clientSecret = process.env.SHOPIFY_API_SECRET;

  if (!shop || !clientId || !clientSecret) {
    throw new Error("Shopify settings are missing");
  }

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
    throw new Error("Shopify authentication failed");
  }

  return {
    token: data.access_token as string,
    endpoint: `https://${shop}/admin/api/2026-04/graphql.json`,
  };
}

async function recordRedemption(
  customerId: string,
  staffId: number,
  location: string,
  cardStampsBefore: number,
  cardStampsAfter: number,
  allowance: number,
  used: number,
  available: number
) {
  const { baseUrl, key } = getDatabaseSettings();
  const headers = databaseHeaders(key);
  const timestamp = new Date().toISOString();

  const loyaltyResponse = await fetch(
    `${baseUrl}/rest/v1/loyalty_activity`,
    {
      method: "POST",
      headers: {
        ...headers,
        Prefer: "return=minimal",
      },
      body: JSON.stringify([
        {
          customer_id: customerId,
          event_type: "reward_redeemed",
          metadata: {
            source: "staff_portal",
            staff_id: staffId,
            location,
            stamps_before: cardStampsBefore,
            stamps_after: cardStampsAfter,
            stamps_deducted: 6,
            card_stamps_before: cardStampsBefore,
            card_stamps_after: cardStampsAfter,
            allowance,
            used,
            available,
            occurred_at: timestamp,
          },
        },
      ]),
      cache: "no-store",
    }
  );

  if (!loyaltyResponse.ok) {
    console.error(
      "Reward redemption activity logging failed:",
      await loyaltyResponse.text()
    );
  }

  const staffResponse = await fetch(
    `${baseUrl}/rest/v1/staff_activity`,
    {
      method: "POST",
      headers: {
        ...headers,
        Prefer: "return=minimal",
      },
      body: JSON.stringify([
        {
          staff_id: staffId,
          customer_id: customerId,
          action_type: "reward_redeemed",
          location,
          source_event_id: `loyalty:${randomUUID()}`,
          details: {
            source: "staff_portal",
            stamps_deducted: 6,
            card_stamps_before: cardStampsBefore,
            card_stamps_after: cardStampsAfter,
            allowance,
            used,
            available,
            occurred_at: timestamp,
          },
        },
      ]),
      cache: "no-store",
    }
  );

  if (!staffResponse.ok) {
    console.error(
      "Staff redemption audit logging failed:",
      await staffResponse.text()
    );
  }

  return loyaltyResponse.ok && staffResponse.ok;
}

export async function POST(request: NextRequest) {
  try {
    // 1. Verify staff session.
    const staffId = getStaffId(request);

    if (!staffId) {
      return errorResponse("Staff access required", 401);
    }

    // 2. Validate customer ID.
    const body = await request.json();
    const customerId = body.customerId;

    if (
      typeof customerId !== "string" ||
      !/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId)
    ) {
      return errorResponse("Invalid customer ID");
    }

    // 3. Verify active staff account and assigned location.
    const { baseUrl, key } = getDatabaseSettings();

    const staffUrl = new URL(
      `${baseUrl}/rest/v1/staff_accounts`
    );

    staffUrl.searchParams.set(
      "select",
      "staff_id,is_active,location"
    );
    staffUrl.searchParams.set("staff_id", `eq.${staffId}`);
    staffUrl.searchParams.set("limit", "1");

    const staffResponse = await fetch(staffUrl.toString(), {
      headers: databaseHeaders(key),
      cache: "no-store",
    });

    if (!staffResponse.ok) {
      throw new Error("Unable to verify staff account");
    }

    const staffAccounts = await staffResponse.json();
    const staffAccount = staffAccounts[0];

    if (!staffAccount || !staffAccount.is_active) {
      return errorResponse("Staff account is inactive", 403);
    }

    const location = staffAccount.location;

    if (
      typeof location !== "string" ||
      !ALLOWED_LOCATIONS.includes(location)
    ) {
      return errorResponse(
        "Staff member has no valid assigned location",
        403
      );
    }

    // 4. Authenticate with Shopify.
    const { token, endpoint } = await getShopifySettings();

    const headers = {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    };

    // 5. Read reward-card progress and the separate allowance fields.
    const customerResponse = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `
          query GetCustomerRewardData($id: ID!) {
            customer(id: $id) {
              id
              allowance: metafield(
                namespace: "loyalty",
                key: "allowance"
              ) {
                value
              }
              used: metafield(
                namespace: "loyalty",
                key: "used"
              ) {
                value
              }
              stamps: metafield(
                namespace: "loyalty",
                key: "stamps"
              ) {
                value
              }
              cardStamps: metafield(
                namespace: "loyalty",
                key: "card_stamps"
              ) {
                value
              }
            }
          }
        `,
        variables: { id: customerId },
      }),
      cache: "no-store",
    });

    const customerData = await customerResponse.json();
    const customer = customerData.data?.customer;

    if (
      !customerResponse.ok ||
      customerData.errors ||
      !customer
    ) {
      throw new Error("Unable to retrieve customer");
    }

    if (
      customer.allowance?.value == null ||
      customer.used?.value == null
    ) {
      return errorResponse(
        "This customer's loyalty balance needs to be migrated before redeeming a reward.",
        409
      );
    }

    const allowance = parseNonNegativeInteger(
      customer.allowance.value,
      "allowance"
    );

    const used = parseNonNegativeInteger(
      customer.used.value,
      "used stamp count"
    );

    if (![6, 9, 12].includes(allowance) || used > allowance) {
      throw new Error("Customer has invalid loyalty allowance data");
    }

    const available = allowance - used;

    const cardStamps = parseNonNegativeInteger(
      customer.cardStamps?.value ?? 0,
      "reward card progress"
    );

    // 6. Check that a reward is available.
    if (cardStamps < 6) {
      return errorResponse(
        "This customer needs six reward-card stamps before redeeming a reward.",
        409
      );
    }

    const newCardStamps = cardStamps - 6;

    // 7. Deduct six reward-card stamps only.
    // Allowance, used and available remain unchanged.
    const saveResponse = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `
          mutation RedeemCustomerReward(
            $metafields: [MetafieldsSetInput!]!
          ) {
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
        variables: {
          metafields: [
            {
              ownerId: customerId,
              namespace: "loyalty",
              key: "card_stamps",
              type: "number_integer",
              value: String(newCardStamps),
            },
          ],
        },
      }),
      cache: "no-store",
    });

    const saveData = await saveResponse.json();
    const saveResult = saveData.data?.metafieldsSet;

    if (
      !saveResponse.ok ||
      saveData.errors ||
      !saveResult ||
      saveResult.userErrors?.length
    ) {
      console.error(
        "Shopify reward redemption failed:",
        saveData.errors || saveResult?.userErrors || saveData
      );

      throw new Error("Unable to redeem customer reward");
    }

    // 8. Record the reward redemption and staff member.
    const auditLogged = await recordRedemption(
      customerId,
      staffId,
      location,
      cardStamps,
      newCardStamps,
      allowance,
      used,
      available
    );

    return NextResponse.json({
      success: true,
      allowance,
      used,
      available,
      stamps: available,
      cardStamps: newCardStamps,
      stampsDeducted: 6,
      auditLogged,
      message: "Reward successfully redeemed.",
    });
  } catch (error) {
    console.error("Redeem reward API error:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to redeem reward. Please try again.",
      },
      { status: 500 }
    );
  }
}
