
import { NextRequest, NextResponse } from "next/server";
import { getStaffId } from "../../../../lib/staff-auth";

export const runtime = "nodejs";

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

    // 2. Read the fields sent by the staff portal.
    const body = await request.json();

    const customerId = body.customerId;
    const transactionType = body.type;
    const amountPence = body.amount;
    const description = body.description;
    const idempotencyKey = body.requestId;

    if (
      typeof customerId !== "string" ||
      !/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId)
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid customer ID" },
        { status: 400 }
      );
    }

    if (
      transactionType !== "credit" &&
      transactionType !== "debit"
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid transaction type" },
        { status: 400 }
      );
    }

    if (
      typeof amountPence !== "number" ||
      !Number.isSafeInteger(amountPence) ||
      amountPence <= 0 ||
      amountPence > 1000000
    ) {
      return NextResponse.json(
        { success: false, message: "Enter a valid amount up to £10,000" },
        { status: 400 }
      );
    }

    if (
      typeof idempotencyKey !== "string" ||
      idempotencyKey.length < 16 ||
      idempotencyKey.length > 200
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid transaction key" },
        { status: 400 }
      );
    }

    if (
      description !== undefined &&
      (typeof description !== "string" ||
        description.length > 200)
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid transaction description" },
        { status: 400 }
      );
    }

    // 3. Check Shopify customer exists.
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
            query ValidateWalletCustomer($id: ID!) {
              customer(id: $id) {
                id
              }
            }
          `,
          variables: { id: customerId },
        }),
        cache: "no-store",
      }
    );

    const customerData = await customerResponse.json();

    if (
      !customerResponse.ok ||
      customerData.errors ||
      customerData.data?.customer?.id !== customerId
    ) {
      return NextResponse.json(
        { success: false, message: "Shopify customer not found" },
        { status: 404 }
      );
    }

    // 4. Connect to Supabase.
    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      throw new Error("Supabase settings are missing");
    }

    const baseUrl = supabaseUrl.replace(/\/$/, "");

    const databaseHeaders = {
      "Content-Type": "application/json",
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    };

    // 5. Retrieve the staff member's assigned location.
    // The staff ID comes from the signed session, not the browser.
    const staffLookupUrl = new URL(
      `${baseUrl}/rest/v1/staff_accounts`
    );

    staffLookupUrl.searchParams.set(
      "select",
      "staff_id,is_active,location"
    );
    staffLookupUrl.searchParams.set("staff_id", `eq.${staffId}`);
    staffLookupUrl.searchParams.set("limit", "1");

    const staffResponse = await fetch(staffLookupUrl.toString(), {
      headers: databaseHeaders,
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

    if (
      typeof staffAccount.location !== "string" ||
      !staffAccount.location
    ) {
      throw new Error("Staff member has no assigned location");
    }

    const staffLocation = staffAccount.location;

    // 6. Process the wallet transaction.
    // The existing Supabase function remains unchanged.
    const walletResponse = await fetch(
      `${baseUrl}/rest/v1/rpc/process_wallet_transaction`,
      {
        method: "POST",
        headers: databaseHeaders,
        body: JSON.stringify({
          p_customer_id: customerId,
          p_transaction_type: transactionType,
          p_amount_pence: amountPence,
          p_description:
            description ||
            (transactionType === "credit"
              ? "Wallet top-up"
              : "Wallet purchase"),
          p_reference: `PH-${idempotencyKey}`,
          p_idempotency_key: idempotencyKey,
          p_created_by: "staff_portal",
        }),
        cache: "no-store",
      }
    );

    const walletData = await walletResponse.json();

    if (!walletResponse.ok) {
      const message = String(
        walletData.message ||
          walletData.details ||
          walletData.hint ||
          ""
      );

      if (message.includes("Insufficient wallet balance")) {
        return NextResponse.json(
          {
            success: false,
            message: "Insufficient wallet balance",
          },
          { status: 409 }
        );
      }

      console.error("Wallet transaction failed:", walletData);

      throw new Error("Unable to process wallet transaction");
    }

    // 7. Confirm the transaction has an ID for audit tracking.
    if (
      walletData.transaction_id === undefined ||
      walletData.transaction_id === null
    ) {
      console.error("Wallet response missing transaction ID:", walletData);
      throw new Error("Wallet transaction ID missing");
    }

    const transactionId = String(walletData.transaction_id);

    // 8. Record the successful action in the staff audit history.
    // The unique source_event_id prevents duplicate audit records
    // when an idempotent wallet request is retried.
    const activityResponse = await fetch(
      `${baseUrl}/rest/v1/staff_activity?on_conflict=source_event_id`,
      {
        method: "POST",
        headers: {
          ...databaseHeaders,
          Prefer: "resolution=ignore-duplicates,return=minimal",
        },
        body: JSON.stringify({
          staff_id: staffId,
          customer_id: customerId,
          action_type:
            transactionType === "credit"
              ? "wallet_top_up"
              : "wallet_spending",
          amount_pence: amountPence,
          balance_after_pence: walletData.balance_pence,
          location: staffLocation,
          source_event_id: `wallet:${transactionId}`,
          details: {
            description:
              description ||
              (transactionType === "credit"
                ? "Wallet top-up"
                : "Wallet purchase"),
            transaction_type: transactionType,
            transaction_id: transactionId,
            source: "staff_portal",
          },
        }),
        cache: "no-store",
      }
    );

    if (!activityResponse.ok) {
      const error = await activityResponse.text();
      console.error("Staff wallet audit logging failed:", error);

      throw new Error(
        "Wallet processed but staff activity could not be recorded"
      );
    }

    // 9. Return the updated wallet balance.
    return NextResponse.json({
      success: true,
      transactionId: walletData.transaction_id,
      customerId,
      transactionType,
      amountPence,
      balancePence: walletData.balance_pence,
      currency: "GBP",
      message:
        transactionType === "credit"
          ? "Money successfully added to wallet."
          : "Wallet payment successfully processed.",
    });
  } catch (error) {
    console.error("Wallet transaction API error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to process wallet transaction. Please try again.",
      },
      { status: 500 }
    );
  }
}
