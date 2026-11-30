
import { NextRequest, NextResponse } from "next/server";
import { verifyOwnerSession } from "../../../lib/owners-auth";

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
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
}

export async function GET(request: NextRequest) {
  try {
    // Only authenticated owners can access staff activity.
    if (!(await verifyOwnerSession(request))) {
      return NextResponse.json(
        { success: false, message: "Owner access required" },
        { status: 401 }
      );
    }

    const { baseUrl, key } = getDatabaseSettings();
    const headers = databaseHeaders(key);

    // Retrieve the latest 500 wallet and loyalty audit records.
    const activityUrl = new URL(
      `${baseUrl}/rest/v1/staff_activity`
    );

    activityUrl.searchParams.set(
      "select",
      [
        "id",
        "staff_id",
        "customer_id",
        "action_type",
        "amount_pence",
        "balance_after_pence",
        "location",
        "details",
        "source_event_id",
        "created_at",
      ].join(",")
    );

    activityUrl.searchParams.set("order", "created_at.desc");
    activityUrl.searchParams.set("limit", "500");

    // Retrieve staff accounts for the dashboard filters.
    const staffUrl = new URL(
      `${baseUrl}/rest/v1/staff_accounts`
    );

    staffUrl.searchParams.set(
      "select",
      "staff_id,location,is_active"
    );
    staffUrl.searchParams.set("order", "staff_id.asc");

    const [activityResponse, staffResponse] = await Promise.all([
      fetch(activityUrl.toString(), {
        headers,
        cache: "no-store",
      }),
      fetch(staffUrl.toString(), {
        headers,
        cache: "no-store",
      }),
    ]);

    if (!activityResponse.ok) {
      const error = await activityResponse.text();
      console.error("Staff activity retrieval failed:", error);
      throw new Error("Unable to retrieve staff activity");
    }

    if (!staffResponse.ok) {
      const error = await staffResponse.text();
      console.error("Staff directory retrieval failed:", error);
      throw new Error("Unable to retrieve staff directory");
    }

    const activity = await activityResponse.json();
    const staff = await staffResponse.json();

    return NextResponse.json({
      success: true,
      activity,
      staff,
      limit: 500,
    });
  } catch (error) {
    console.error("Owners staff activity API error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to load staff activity history.",
      },
      { status: 500 }
    );
  }
}
