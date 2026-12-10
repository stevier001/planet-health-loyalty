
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

const VALID_ALLOWANCES = [6, 9, 12];
const REWARD_CARD_TARGET = 6;

function getDatabaseSettings() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("Supabase settings are missing");
  }

  return { baseUrl: url.replace(/\/$/, ""), key };
}

function databaseHeaders(key: string) {
  return {
    "Content-Type": "application/json",
    apikey: key,
    Authorization: `Bearer ${key}`,
  };
}

function parseNonNegativeInteger(value: unknown, label: string) {
  if (
    value == null ||
    (typeof value === "string" && value.trim() === "")
  ) {
    throw new Error(`Customer has invalid ${label}`);
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Customer has invalid ${label}`);
  }

  return parsed;
}

async function recordActivity(
  customerId: string,
  allowance: number | null,
  used: number | null,
  available: number | null,
  cardStamps: number,
  cardStampTarget: number,
  eventTypes: string[],
  staffId: number,
  location: string
): Promise<boolean> {
  const { baseUrl, key } = getDatabaseSettings();
  const headers = databaseHeaders(key);
  const timestamp = new Date().toISOString();

  const loyaltyRows = eventTypes.map((eventType) => ({
    customer_id: customerId,
    event_type: eventType,
    metadata: {
      allowance,
      used,
      available,
      stamps: available,
      card_stamps: cardStamps,
      card_stamp_target: cardStampTarget,
      source: "staff_portal",
      staff_id: staffId,
      location,
      occurred_at: timestamp,
    },
  }));

  let loyaltyLogged = false;

  try {
    const response = await fetch(
      `${baseUrl}/rest/v1/loyalty_activity`,
      {
        method: "POST",
        headers: {
          ...headers,
          Prefer: "return=minimal",
        },
        body: JSON.stringify(loyaltyRows),
        cache: "no-store",
      }
    );

    loyaltyLogged = response.ok;

    if (!response.ok) {
      console.error(
        "Supabase loyalty activity logging failed:",
        await response.text()
      );
    }
  } catch (error) {
    console.error("Supabase loyalty activity logging error:", error);
  }

  const staffRows = eventTypes.map((eventType) => ({
    staff_id: staffId,
    customer_id: customerId,
    action_type: eventType,
    location,
    source_event_id: `loyalty:${randomUUID()}`,
    details: {
      allowance,
      used,
      available,
      stamps: available,
      card_stamps: cardStamps,
      card_stamp_target: cardStampTarget,
      event_type: eventType,
      source: "staff_portal",
      occurred_at: timestamp,
    },
  }));

  let staffLogged = false;

  try {
    const response = await fetch(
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

    staffLogged = response.ok;

    if (!response.ok) {
      console.error(
        "Staff activity logging failed:",
        await response.text()
      );
    }
  } catch (error) {
    console.error("Staff activity logging error:", error);
  }

  return loyaltyLogged && staffLogged;
}

export async function POST(request: NextRequest) {
  try {
    const staffId = getStaffId(request);

    if (!staffId) {
      return NextResponse.json(
        { success: false, message: "Staff access required" },
        { status: 401 }
      );
    }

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

    // Verify staff account and assigned location.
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

    // Shopify authentication.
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

    // Read the customer's loyalty fields.
    const customerResponse = await fetch(endpoint, {
      method: "POST",
      headers,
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

    // The six-stamp reward card is independent of the stamp allowance.
    // Missing allowance fields must not prevent a reward-card stamp.

    let allowance: number | null = null;
    let used: number | null = null;
    let available: number | null = null;

    const hasAllowanceData =
      customer.allowance?.value != null &&
      customer.used?.value != null;

    if (hasAllowanceData) {
      allowance = parseNonNegativeInteger(
        customer.allowance.value,
        "allowance"
      );

      used = parseNonNegativeInteger(
        customer.used.value,
        "used stamp count"
      );

      if (
        !VALID_ALLOWANCES.includes(allowance) ||
        used > allowance
      ) {
        throw new Error("Customer has invalid loyalty allowance data");
      }

      available = allowance - used;
    }

    // The reward card is ALWAYS fixed at six stamps.
    const cardStampTarget = REWARD_CARD_TARGET;

    // Missing reward-card progress means zero collected stamps.
    // Invalid existing values are rejected, never silently reset.
    const rawCardStamps = customer.cardStamps?.value;

    const currentCardStamps =
      rawCardStamps == null || rawCardStamps.trim() === ""
        ? 0
        : parseNonNegativeInteger(
            rawCardStamps,
            "reward card progress"
          );

    const newCardStamps = currentCardStamps + 1;

    if (!Number.isSafeInteger(newCardStamps)) {
      throw new Error("Resulting reward card progress is too large");
    }

    // Always save the six-stamp reward-card progress.
    // Only update the compatibility stamps field when the customer's
    // separate allowance data is available and valid.
    const metafieldsToSave: Array<{
      ownerId: string;
      namespace: string;
      key: string;
      type: string;
      value: string;
    }> = [
      {
        ownerId: customerId,
        namespace: "loyalty",
        key: "card_stamps",
        type: "number_integer",
        value: String(newCardStamps),
      },
    ];

    if (available !== null) {
      metafieldsToSave.push({
        ownerId: customerId,
        namespace: "loyalty",
        key: "stamps",
        type: "number_integer",
        value: String(available),
      });
    }

    const saveResponse = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `
          mutation SaveCustomerStamp(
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
          metafields: metafieldsToSave,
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
        "Shopify stamp save failed:",
        saveData.errors || saveResult?.userErrors || saveData
      );

      throw new Error("Unable to save customer stamp");
    }

    // Detect a newly unlocked reward at each six-stamp milestone.
    const events = ["stamp_awarded"];

    const previousRewardCount = Math.floor(
      currentCardStamps / cardStampTarget
    );

    const newRewardCount = Math.floor(
      newCardStamps / cardStampTarget
    );

    if (newRewardCount > previousRewardCount) {
      events.push("reward_unlocked");
    }

    const auditLogged = await recordActivity(
      customerId,
      allowance,
      used,
      available,
      newCardStamps,
      cardStampTarget,
      events,
      staffId,
      staffLocation
    );

    const rewardUnlocked = events.includes("reward_unlocked");

    return NextResponse.json({
      success: true,
      allowance,
      used,
      available,
      stamps: available,
      cardStamps: newCardStamps,
      cardStampTarget,
      reward: rewardUnlocked,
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
