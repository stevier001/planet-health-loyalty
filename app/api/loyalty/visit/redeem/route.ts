
import { NextRequest, NextResponse } from "next/server";
import { getStaffId } from "../../../../../lib/staff-auth";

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
    const rewardInstanceId = body.rewardInstanceId;

    if (
      typeof rewardInstanceId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        rewardInstanceId
      )
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid reward ID" },
        { status: 400 }
      );
    }

    const { baseUrl, key } = getDatabaseSettings();
    const headers = databaseHeaders(key);

    // Verify the staff account and obtain its assigned location.
    const staffResponse = await fetch(
      `${baseUrl}/rest/v1/staff_accounts?staff_id=eq.${staffId}&select=staff_id,is_active,location&limit=1`,
      {
        headers,
        cache: "no-store",
      }
    );

    if (!staffResponse.ok) {
      throw new Error("Unable to verify staff account");
    }

    const staffAccounts = await staffResponse.json();
    const staff = staffAccounts[0];

    if (!staff || staff.is_active !== true) {
      return NextResponse.json(
        { success: false, message: "Staff account is inactive or invalid" },
        { status: 403 }
      );
    }

    if (!staff.location || !staff.location.trim()) {
      return NextResponse.json(
        { success: false, message: "Staff location is missing" },
        { status: 403 }
      );
    }

    // Only an available reward can be redeemed.
    // The status filter prevents a second redemption.
    const redemptionResponse = await fetch(
      `${baseUrl}/rest/v1/loyalty_reward_instances?id=eq.${encodeURIComponent(rewardInstanceId)}&status=eq.available&select=id,customer_id,cycle_id,milestone,reward_name_snapshot,reward_description_snapshot,status,unlocked_at,redeemed_at,redeemed_by_staff_id,redeemed_at_location`,
      {
        method: "PATCH",
        headers: {
          ...headers,
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          status: "redeemed",
          redeemed_at: new Date().toISOString(),
          redeemed_by_staff_id: staffId,
          redeemed_at_location: staff.location,
        }),
        cache: "no-store",
      }
    );

    const redemptionText = await redemptionResponse.text();

    if (!redemptionResponse.ok) {
      console.error("Reward redemption failed:", redemptionText);
      throw new Error("Unable to redeem reward");
    }

    const redeemedRewards = redemptionText
      ? JSON.parse(redemptionText)
      : [];

    if (!redeemedRewards.length) {
      return NextResponse.json(
        {
          success: false,
          message: "This reward has already been redeemed or does not exist.",
        },
        { status: 409 }
      );
    }

    const reward = redeemedRewards[0];

    return NextResponse.json({
      success: true,
      message: "Visit reward successfully redeemed.",
      reward: {
        id: reward.id,
        customerId: reward.customer_id,
        cycleId: reward.cycle_id,
        milestone: reward.milestone,
        name: reward.reward_name_snapshot,
        description: reward.reward_description_snapshot,
        status: reward.status,
        redeemedAt: reward.redeemed_at,
        redeemedByStaffId: reward.redeemed_by_staff_id,
        redeemedAtLocation: reward.redeemed_at_location,
      },
    });
  } catch (error) {
    console.error("Visit reward redemption API error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to redeem visit reward. Please try again.",
      },
      { status: 500 }
    );
  }
}
