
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

export async function GET(request: NextRequest) {
  try {
    // Require an authenticated staff session.
    const staffId = getStaffId(request);

    if (!staffId) {
      return NextResponse.json(
        { success: false, message: "Staff access required" },
        { status: 401 }
      );
    }

    const customerId = new URL(request.url).searchParams.get("customerId");

    if (
      !customerId ||
      !/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId)
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid customer ID" },
        { status: 400 }
      );
    }

    const { baseUrl, key } = getDatabaseSettings();
    const headers = databaseHeaders(key);
    const encodedCustomerId = encodeURIComponent(customerId);

    // Retrieve the customer's active cycle.
    const cycleResponse = await fetch(
      `${baseUrl}/rest/v1/loyalty_visit_cycles?customer_id=eq.${encodedCustomerId}&completed_at=is.null&select=id,cycle_number,visits_count,started_at&order=cycle_number.desc&limit=1`,
      {
        headers,
        cache: "no-store",
      }
    );

    if (!cycleResponse.ok) {
      throw new Error("Could not retrieve customer visit cycle");
    }

    const cycles = await cycleResponse.json();
    const activeCycle = cycles[0] || null;

    // Retrieve every earned reward, including previous cycles.
    const rewardsResponse = await fetch(
      `${baseUrl}/rest/v1/loyalty_reward_instances?customer_id=eq.${encodedCustomerId}&select=id,cycle_id,visit_id,milestone,reward_name_snapshot,reward_description_snapshot,status,unlocked_at,redeemed_at,redeemed_by_staff_id,redeemed_at_location&order=unlocked_at.desc`,
      {
        headers,
        cache: "no-store",
      }
    );

    if (!rewardsResponse.ok) {
      throw new Error("Could not retrieve customer rewards");
    }

    const rewards = await rewardsResponse.json();

    // Retrieve cycle numbers so each reward can be labelled correctly.
    const historyResponse = await fetch(
      `${baseUrl}/rest/v1/loyalty_visit_cycles?customer_id=eq.${encodedCustomerId}&select=id,cycle_number&order=cycle_number.desc`,
      {
        headers,
        cache: "no-store",
      }
    );

    if (!historyResponse.ok) {
      throw new Error("Could not retrieve customer cycle history");
    }

    const history = await historyResponse.json();

    const cycleNumbers = new Map(
      history.map((cycle: { id: string; cycle_number: number }) => [
        cycle.id,
        cycle.cycle_number,
      ])
    );

    const formattedRewards = rewards.map((reward: any) => ({
      id: reward.id,
      cycleId: reward.cycle_id,
      cycleNumber: cycleNumbers.get(reward.cycle_id) ?? null,
      milestone: reward.milestone,
      name: reward.reward_name_snapshot,
      description: reward.reward_description_snapshot,
      status: reward.status,
      unlockedAt: reward.unlocked_at,
      redeemedAt: reward.redeemed_at,
      redeemedByStaffId: reward.redeemed_by_staff_id,
      redeemedAtLocation: reward.redeemed_at_location,
    }));

    return NextResponse.json(
      {
        success: true,
        customerId,
        activeCycle: activeCycle
          ? {
              id: activeCycle.id,
              cycleNumber: activeCycle.cycle_number,
              visitsCount: activeCycle.visits_count,
              visitsRemaining: Math.max(
                0,
                9 - activeCycle.visits_count
              ),
              startedAt: activeCycle.started_at,
            }
          : {
              id: null,
              cycleNumber: 0,
              visitsCount: 0,
              visitsRemaining: 9,
              startedAt: null,
            },
        rewards: formattedRewards,
        availableRewards: formattedRewards.filter(
          (reward: any) => reward.status === "available"
        ).length,
        redeemedRewards: formattedRewards.filter(
          (reward: any) => reward.status === "redeemed"
        ).length,
      },
      {
        headers: {
          "Cache-Control": "no-store, private",
        },
      }
    );
  } catch (error) {
    console.error("Visit rewards status API error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to retrieve customer visit rewards.",
      },
      { status: 500 }
    );
  }
}
