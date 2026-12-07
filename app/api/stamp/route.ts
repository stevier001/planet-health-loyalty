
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

function parseStamps(value: unknown): number {
  if (value === null || value === undefined || value === "") {
    return 0;
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error("Customer has an invalid stamp balance");
  }

  return parsed;
}

async function recordActivity(
  customerId: string,
  stamps: number,
  cardStamps: number,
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

  const loyaltyRows = eventTypes.map((eventType) => ({
    customer_id: customerId,
    event_type: eventType,
    metadata: {
      stamps,
      card_stamps: cardStamps,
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
      card_stamps: cardStamps,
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

    const staffUrl = new URL(`${baseUrl}/rest/v1/staff_accounts`);

    staffUrl.searchParams.set("select", "staff_id,is_active,location");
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

    // 5. Retrieve the numerical balance and card progress separately.
    const customerResponse = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `
          query GetCustomerStamps($id: ID!) {
            customer(id: $id) {
              id
              metafields(identifiers: [
                { namespace: "loyalty", key: "stamps" }
                { namespace: "loyalty", key: "card_stamps" }
              ]) {
                namespace
                key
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
      console.error("Shopify customer lookup failed:", customerData);
      throw new Error("Unable to retrieve customer");
    }

    const metafields = customerData.data.customer.metafields || [];

    const balanceMetafield = metafields.find(
      (item: { key: string }) => item.key === "stamps"
    );

    const cardMetafield = metafields.find(
      (item: { key: string }) => item.key === "card_stamps"
    );

    const currentStamps = parseStamps(balanceMetafield?.value);

    // Existing customers are initialised from their current balance.
    // Once created, card_stamps is maintained independently.
    const currentCardStamps =
      cardMetafield?.value === null ||
      cardMetafield?.value === undefined ||
      cardMetafield?.value === ""
        ? currentStamps
        : parseStamps(cardMetafield.value);

    // 6. Award one staff stamp to both values.
    const newStamps = currentStamps + 1;
    const newCardStamps = currentCardStamps + 1;

    if (
      !Number.isSafeInteger(newStamps) ||
      !Number.isSafeInteger(newCardStamps)
    ) {
      throw new Error("Resulting stamp balance is too large");
    }

    // 7. Save both values to Shopify.
    const saveResponse = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `
          mutation SaveCustomerStamps($metafields: [MetafieldsSetInput!]!) {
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
              key: "stamps",
              type: "number_integer",
              value: String(newStamps),
            },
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

    if (
      !saveResponse.ok ||
      saveData.errors ||
      saveData.data?.metafieldsSet?.userErrors?.length
    ) {
      console.error(
        "Shopify stamp save failed:",
        saveData.errors ||
          saveData.data?.metafieldsSet?.userErrors ||
          saveData
      );
      throw new Error("Unable to save customer stamps");
    }

    // 8. Record the successful stamp and any newly unlocked reward.
    const events = ["stamp_awarded"];

    const previousRewardThreshold = Math.floor(currentCardStamps / 6);
    const newRewardThreshold = Math.floor(newCardStamps / 6);

    if (newRewardThreshold > previousRewardThreshold) {
      events.push("reward_unlocked");
    }

    const auditLogged = await recordActivity(
      customerId,
      newStamps,
      newCardStamps,
      events,
      staffId,
      staffLocation
    );

    const rewardUnlocked = events.includes("reward_unlocked");

    return NextResponse.json({
      success: true,
      stamps: newStamps,
      cardStamps: newCardStamps,
      reward: newCardStamps >= 6,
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
