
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

async function getShopifyAccessToken() {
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

async function recordStaffUse(
  customerId: string,
  staffId: number,
  location: string,
  allowance: number,
  used: number,
  available: number
) {
  const { baseUrl, key } = getDatabaseSettings();
  const headers = databaseHeaders(key);
  const eventId = `loyalty:${randomUUID()}`;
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
          event_type: "stamp_used",
          metadata: {
            source: "staff_portal",
            staff_id: staffId,
            location,
            allowance,
            used,
            available,
            stamps_used: 1,
            occurred_at: timestamp,
          },
        },
      ]),
      cache: "no-store",
    }
  );

  if (!loyaltyResponse.ok) {
    console.error(
      "Loyalty activity logging failed:",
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
          action_type: "stamp_used",
          location,
          source_event_id: eventId,
          details: {
            source: "staff_portal",
            allowance,
            used,
            available,
            stamps_used: 1,
            occurred_at: timestamp,
          },
        },
      ]),
      cache: "no-store",
    }
  );

  if (!staffResponse.ok) {
    console.error(
      "Staff activity logging failed:",
      await staffResponse.text()
    );
  }

  return loyaltyResponse.ok && staffResponse.ok;
}

export async function POST(request: NextRequest) {
  try {
    // Verify the staff session.
    const staffId = getStaffId(request);

    if (!staffId) {
      return errorResponse("Staff access required", 401);
    }

    const body = await request.json();
    const customerId = body.customerId;

    if (
      typeof customerId !== "string" ||
      !/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId)
    ) {
      return errorResponse("Invalid customer ID");
    }

    // Verify the staff account is active and has a valid location.
    const { baseUrl, key } = getDatabaseSettings();
    const staffUrl = new URL(`${baseUrl}/rest/v1/staff_accounts`);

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

    // Authenticate with Shopify.
    const { token, endpoint } = await getShopifyAccessToken();

    const shopifyHeaders = {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    };

    // Read the new allowance and used fields.
    const customerResponse = await fetch(endpoint, {
      method: "POST",
      headers: shopifyHeaders,
      body: JSON.stringify({
        query: `
          query GetCustomerLoyalty($id: ID!) {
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
      throw new Error("Unable to retrieve customer loyalty data");
    }

    const allowanceRaw = customer.allowance?.value;
    const usedRaw = customer.used?.value;

    // Never guess or overwrite an unmigrated customer's balance.
    if (allowanceRaw == null || usedRaw == null) {
      return errorResponse(
        "This customer's loyalty balance needs to be migrated before a stamp can be used.",
        409
      );
    }

    const allowance = Number(allowanceRaw);
    const currentUsed = Number(usedRaw);

    if (
      ![6, 9, 12].includes(allowance) ||
      !Number.isSafeInteger(currentUsed) ||
      currentUsed < 0 ||
      currentUsed > allowance
    ) {
      throw new Error("Customer has invalid loyalty balance data");
    }

    const currentAvailable = allowance - currentUsed;

    if (currentAvailable < 1) {
      return errorResponse(
        "This customer has no available stamps to use.",
        409
      );
    }

    const newUsed = currentUsed + 1;
    const newAvailable = allowance - newUsed;

    // Save the updated used count and keep the legacy balance in sync.
    const saveResponse = await fetch(endpoint, {
      method: "POST",
      headers: shopifyHeaders,
      body: JSON.stringify({
        query: `
          mutation UseCustomerStamp(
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
              key: "used",
              type: "number_integer",
              value: String(newUsed),
            },
            {
              ownerId: customerId,
              namespace: "loyalty",
              key: "stamps",
              type: "number_integer",
              value: String(newAvailable),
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
        "Shopify stamp-use save failed:",
        saveData.errors || saveResult?.userErrors || saveData
      );

      throw new Error("Unable to save stamp usage");
    }

    // Record the individual staff action.
    const auditLogged = await recordStaffUse(
      customerId,
      staffId,
      location,
      allowance,
      newUsed,
      newAvailable
    );

    return NextResponse.json({
      success: true,
      allowance,
      used: newUsed,
      available: newAvailable,
      stamps: newAvailable,
      auditLogged,
      message: "One stamp successfully used.",
    });
  } catch (error) {
    console.error("Use stamp API error:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to use stamp. Please try again.",
      },
      { status: 500 }
    );
  }
}
