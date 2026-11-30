
import { NextRequest, NextResponse } from "next/server";
import { verifyStaffSession } from "../../../lib/staff-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    // Verify the individual staff session.
    if (!verifyStaffSession(request)) {
      return NextResponse.json(
        { success: false, message: "Staff access required" },
        { status: 401 }
      );
    }

    // Check the scanned Shopify customer ID.
    const body = await request.json();
    const customerId = body.customer_id;

    if (
      typeof customerId !== "string" ||
      !/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId)
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid customer ID" },
        { status: 400 }
      );
    }

    // Connect to Supabase.
    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      throw new Error("Supabase settings are missing");
    }

    // Record the QR scan only. No stamp is awarded here.
    const activityResponse = await fetch(
      `${supabaseUrl.replace(/\/$/, "")}/rest/v1/loyalty_activity`,
      {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          customer_id: customerId,
          event_type: "qr_scan",
          metadata: {
            source: "staff_portal",
          },
        }),
        cache: "no-store",
      }
    );

    if (!activityResponse.ok) {
      const error = await activityResponse.text();
      console.error("QR scan logging error:", error);
      throw new Error("Unable to record QR scan");
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("QR scan API error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to record QR scan",
      },
      { status: 500 }
    );
  }
}
