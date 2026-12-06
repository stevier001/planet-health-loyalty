
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getStaffId } from "../../../lib/staff-auth";

export const runtime = "nodejs";

const ALLOWED_LOCATIONS = [
  "Liverpool · Fazakerley",
  "Liverpool · Crosby",
  "Birmingham · Oldbury",
];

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

async function recordActivity(
  customerId: string,
  stamps: number,
  eventTypes: string[],
  staffId: number,
  location: string
): Promise<boolean> {
  const { baseUrl, key } = getDatabaseSettings();

  const headers = {
    "Content-Type": "application/json",
    apikey: key,
    Authorization: `Bearer ${key}`,
  };

  // Preserve the existing loyalty_activity records.
  const loyaltyRows = eventTypes.map((eventType) => ({
    customer_id: customerId,
    event_type: eventType,
    metadata: {
      stamps,
      source: "staff_portal",
      staff_id: staffId,
      location,
    },
  }));

  try {
    const loyaltyResponse = await fetch(
      `${baseUrl}/rest/v1/loyalty_activity`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(loyaltyRows),
        cache: "no-store",
      }
    );

    if (!loyaltyResponse.ok) {
      console.error(
        "Supabase loyalty activity logging failed:",
        await loyaltyResponse.text()
      );
    }
  } catch (error) {
    console.error("Supabase loyalty activity logging error:", error);
  }

  // Also record the actions in the combined staff audit history.
  const staffRows = eventTypes.map((eventType) => ({
    staff_id: staffId,
    customer_id: customerId,
    action_type:
      eventType === "stamp_awarded"
        ? "stamp_awarded"
        : "reward_unlocked",
    location,
    source_event_id: `loyalty:${randomUUID()}`,
    details: {
      stamps,
      event_type: eventType,
      source: "staff_portal",
    },
  }));

  try {
    const staffResponse = await fetch(
      `${baseUrl}/rest/v1/staff_activity`,
      {
        method: "POST",
        headers: {
          ...headers,
          Prefer: "return=minimal",
        },
        body: JSON.stringify(staffRows),
        cache: "no-store",
      }
    );

    if (!staffResponse.ok) {
      console.error(
        "Staff loyalty audit logging failed:",
        await staffResponse.text()
      );
      return false;
    }

    return true;
  } catch (error) {
    console.error("Staff loyalty audit logging error:", error);
    return false;
  }
}

export async function POST(request: NextRequest) {
  try {
    // 1. Verify the signed-in staff member.
    const staffId = getStaffId(request);

    if (!staffId) {
      return NextResponse.json(
        { success: false, message: "Staff access required" },
        { status: 401 }
      );
    }

    // 2. Validate the customer ID.
    const body = await request.json();
    const customerId = body.customerId;

    if (
      typeof customerId !== "string" ||
      !/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId)
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid customer ID" },
        { status: 400 }
      );
    }

    // 3. Retrieve the staff member's assigned location.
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
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      cache: "no-store",
    });

    if (!staffResponse.ok) {
      console.error(
        "Staff account lookup failed:",
        await staffResponse.text()
      );
      throw new Error("Unable to verify staff account");
    }

    const staffAccounts = await staffResponse.json();
    const staffAccount = staffAccounts[0];

    if (!staffAccount || !staffAccount.is_active) {
      return NextResponse.json(
        { success: false, message: "Staff account is inactive" },
        { status: 403 }
      );
    }

    const staffLocation = staffAccount.location;

    if (
      typeof staffLocation !== "string" ||
      !ALLOWED_LOCATIONS.includes(staffLocation)
    ) {
      throw new Error("Staff member has no valid assigned location");
    }

    // 4. Authenticate with Shopify.
    const shop = process.env.SHOPIFY_SHOP;
    const clientId = process.env.SHOPIFY_API_KEY;
    const clientSecret = process.env.SHOPIFY_API_SECRET;

    if (!shop || !clientId || !clientSecret) {
      throw new Error("Shopify settings are missing");
    }

    const tokenResponse = await fetch(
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

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok || !tokenData.access_token) {
      throw new Error("Shopify authentication failed");
    }

    const endpoint =
      `https://${shop}/admin/api/2026-04/graphql.json`;

    const headers = {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": tokenData.access_token,
    };

    // 5. Retrieve the customer's current stamp count.
    const customerResponse = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `
          query GetCustomerStamps($id: ID!) {
            customer(id: $id) {
              id
              metafield(namespace: "loyalty", key: "stamps") {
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

    if (
      !customerResponse.ok ||
      customerData.errors ||
      !customerData.data?.customer
    ) {
      throw new Error("Unable to retrieve customer");
    }

    const currentStamps = Math.max(
      0,
      Number(customerData.data.customer.metafield?.value || 0) || 0
    );

    // 6. Add one stamp. There is no longer a six-stamp ceiling.
    const newStamps = currentStamps + 1;

    // 7. Save the new stamp to Shopify.
    const saveResponse = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `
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
        variables: {
          metafields: [
            {
              ownerId: customerId,
              namespace: "loyalty",
              key: "stamps",
              type: "number_integer",
              value: String(newStamps),
            },
          ],
        },
      }),
      cache: "no-store",
    });

    const saveData = await saveResponse.json();

    if (
      !saveResponse.ok ||
      saveData.errors ||
      saveData.data?.metafieldsSet?.userErrors?.length
    ) {
      throw new Error("Unable to save customer stamp");
    }

    // 8. Record the successful stamp and any newly unlocked reward.
    const events = ["stamp_awarded"];

    const previousRewardThreshold = Math.floor(currentStamps / 6);
    const newRewardThreshold = Math.floor(newStamps / 6);

    if (newRewardThreshold > previousRewardThreshold) {
      events.push("reward_unlocked");
    }

    // Audit logging is best-effort: Shopify has already saved the stamp.
    const auditLogged = await recordActivity(
      customerId,
      newStamps,
      events,
      staffId,
      staffLocation
    );

    const rewardUnlocked = events.includes("reward_unlocked");

    return NextResponse.json({
      success: true,
      stamps: newStamps,
      reward: newStamps >= 6,
      auditLogged,
      message: rewardUnlocked
        ? "Reward unlocked!"
        : "Stamp successfully added.",
    });
  } catch (error) {
    console.error("Stamp API error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to add stamp. Please try again.",
      },
      { status: 500 }
    );
  }
}
