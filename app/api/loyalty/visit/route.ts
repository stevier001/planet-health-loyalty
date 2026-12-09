
import { NextRequest, NextResponse } from "next/server";
import { getStaffId } from "../../../../lib/staff-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

function isValidUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value
    )
  );
}

async function verifyShopifyCustomer(customerId: string) {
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

  const tokenData = await tokenResponse.json();

  if (!tokenResponse.ok || !tokenData.access_token) {
    throw new Error("Shopify authentication failed");
  }

  const customerResponse = await fetch(
    `https://${shop}/admin/api/2026-04/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": tokenData.access_token,
      },
      body: JSON.stringify({
        query: `
          query VerifyLoyaltyVisitCustomer($id: ID!) {
            customer(id: $id) {
              id
            }
          }
        `,
        variables: {
          id: customerId,
        },
      }),
      cache: "no-store",
    }
  );

  const customerData = await customerResponse.json();

  if (
    !customerResponse.ok ||
    customerData.errors ||
    !customerData.data?.customer
  ) {
    return false;
  }

  return customerData.data.customer.id === customerId;
}

export async function POST(request: NextRequest) {
  try {
    // Authenticate the staff member using the existing staff session.
    const staffId = getStaffId(request);

    if (!staffId) {
      return NextResponse.json(
        {
          success: false,
          message: "Staff access required",
        },
        { status: 401 }
      );
    }

    const body = await request.json();

    const customerId = body.customerId;
    const requestId = body.requestId;

    // Validate the Shopify customer ID.
    if (
      typeof customerId !== "string" ||
      !/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid customer ID",
        },
        { status: 400 }
      );
    }

    // The same request ID must be reused if the same visit is retried.
    if (!isValidUuid(requestId)) {
      return NextResponse.json(
        {
          success: false,
          message: "A valid visit request ID is required",
        },
        { status: 400 }
      );
    }

    // Confirm that the customer actually exists in Shopify.
    const customerExists = await verifyShopifyCustomer(customerId);

    if (!customerExists) {
      return NextResponse.json(
        {
          success: false,
          message: "Shopify customer could not be verified",
        },
        { status: 404 }
      );
    }

    // Call the protected database function.
    // The database function independently validates the staff account
    // and obtains their assigned location.
    const { baseUrl, key } = getDatabaseSettings();

    const response = await fetch(
      `${baseUrl}/rest/v1/rpc/record_loyalty_visit`,
      {
        method: "POST",
        headers: {
          ...databaseHeaders(key),
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          p_customer_id: customerId,
          p_staff_id: staffId,
          p_request_id: requestId,
        }),
        cache: "no-store",
      }
    );

    const responseText = await response.text();

    let result: any;

    try {
      result = responseText ? JSON.parse(responseText) : null;
    } catch {
      result = null;
    }

    if (!response.ok) {
      console.error("Visit recording failed:", responseText);

      const message =
        typeof result?.message === "string"
          ? result.message
          : "Unable to record customer visit";

      if (message.includes("Request ID already used")) {
        return NextResponse.json(
          {
            success: false,
            message:
              "This request ID has already been used for another visit.",
          },
          { status: 409 }
        );
      }

      if (
        message.includes("Staff account is inactive") ||
        message.includes("Staff location is missing")
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "Your staff account needs attention. Please contact an owner.",
          },
          { status: 403 }
        );
      }

      return NextResponse.json(
        {
          success: false,
          message: "Unable to record visit. Please try again.",
        },
        { status: 500 }
      );
    }

    if (!result || result.success !== true) {
      throw new Error("Unexpected response from visit recording function");
    }

    return NextResponse.json({
      success: true,
      duplicate: result.duplicate === true,
      visitId: result.visit_id,
      cycleId: result.cycle_id,
      cycleNumber: result.cycle_number,
      visitNumber: result.visit_number,
      rewardUnlocked: result.reward_unlocked === true,
      rewardInstanceId: result.reward_instance_id ?? null,
      createdAt: result.created_at,
      message: result.duplicate
        ? "This visit has already been recorded."
        : result.reward_unlocked
          ? "Visit recorded! A reward has been unlocked."
          : "Customer visit successfully recorded.",
    });
  } catch (error) {
    console.error("Loyalty visit API error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to record customer visit. Please try again.",
      },
      { status: 500 }
    );
  }
}
