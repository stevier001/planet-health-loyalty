
import { NextRequest, NextResponse } from "next/server";
import { verifyStaffSession } from "../../../lib/staff-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function recordRedemption(
  customerId: string,
  stampsBefore: number,
  stampsAfter: number
) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    console.error("Supabase environment variables are missing");
    return;
  }

  try {
    const response = await fetch(
      `${supabaseUrl.replace(/\/$/, "")}/rest/v1/loyalty_activity`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          customer_id: customerId,
          event_type: "reward_redeemed",
          metadata: {
            stamps_before: stampsBefore,
            stamps_after: stampsAfter,
            stamps_deducted: 6,
            source: "staff_portal",
          },
        }),
        cache: "no-store",
      }
    );

    if (!response.ok) {
      console.error(
        "Redemption activity logging failed:",
        await response.text()
      );
    }
  } catch (error) {
    console.error("Redemption activity logging error:", error);
  }
}

export async function POST(request: NextRequest) {
  try {
    // 1. Verify staff authentication.

    if (!verifyStaffSession(request)) {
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

    // 2. Check Shopify configuration.

    const shop = process.env.SHOPIFY_SHOP;
    const clientId = process.env.SHOPIFY_API_KEY;
    const clientSecret = process.env.SHOPIFY_API_SECRET;

    if (!shop || !clientId || !clientSecret) {
      throw new Error("Shopify settings are missing");
    }

    // 3. Authenticate with Shopify.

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

    // 4. Retrieve the customer's current stamp balance.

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

    const rawStamps =
      customerData.data.customer.metafield?.value ?? "0";

    const parsedStamps = Number(rawStamps);

    if (
      !Number.isSafeInteger(parsedStamps) ||
      parsedStamps < 0
    ) {
      throw new Error("Customer stamp balance is invalid");
    }

    const stampsBefore = parsedStamps;

    // 5. A reward requires at least six stamps.

    if (stampsBefore < 6) {
      return NextResponse.json(
        {
          success: false,
          message: "This customer has not unlocked a reward.",
          stamps: stampsBefore,
        },
        { status: 400 }
      );
    }

    // 6. Deduct six stamps and preserve the remainder.

    const stampsAfter = stampsBefore - 6;

    // 7. Save the remaining balance to Shopify.

    const saveResponse = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `
          mutation UpdateCustomerStamps(
            $metafields: [MetafieldsSetInput!]!
          ) {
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
              value: String(stampsAfter),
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
        "Shopify stamp update failed:",
        saveData.errors ||
          saveData.data?.metafieldsSet?.userErrors
      );

      throw new Error("Unable to update customer stamps");
    }

    // 8. Record the redemption and remaining balance.

    await recordRedemption(
      customerId,
      stampsBefore,
      stampsAfter
    );

    // 9. Return the updated balance.

    return NextResponse.json({
      success: true,
      stamps: stampsAfter,
      reward: stampsAfter >= 6,
      message:
        stampsAfter >= 6
          ? "Reward redeemed successfully. Another reward is available!"
          : "Reward redeemed successfully. Remaining stamps preserved.",
    });

  } catch (error) {
    console.error("Redemption API error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to redeem reward. Please try again.",
      },
      { status: 500 }
    );
  }
}
