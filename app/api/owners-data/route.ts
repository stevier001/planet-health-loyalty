import { NextRequest, NextResponse } from "next/server";
import { verifyOwnerSession } from "../../../lib/owners-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ShopifyCustomer = {
  id: string;
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  legacyStampsMetafield: { value: string } | null;
  allowanceMetafield: { value: string } | null;
  usedMetafield: { value: string } | null;
  cardStampsMetafield: { value: string } | null;
  loyaltyMemberMetafield: { value: string } | null;
  dateOfBirthMetafield: { value: string } | null;
};

type ActivityRecord = {
  customer_id: string;
  event_type: string;
  created_at: string;
  metadata?: {
    stamps?: number;
    stamps_deducted?: number;
    inferred?: boolean;
    source?: string;
    [key: string]: unknown;
  };
};

type StaffVisitRecord = {
  customer_id: string;
  action_type: string;
  created_at: string;
  details: Record<string, unknown> | null;
  staff_id: number | null;
  location: string | null;
  source_event_id: string | null;
};

type EventType =
  | "qr_scan"
  | "stamp_awarded"
  | "stamp_used"
  | "stamp_allowance_set_by_owner"
  | "reward_unlocked"
  | "reward_redeemed"
  | "visit_recorded";

const EVENT_TYPES: EventType[] = [
  "qr_scan",
  "stamp_awarded",
  "stamp_used",
  "stamp_allowance_set_by_owner",
  "reward_unlocked",
  "reward_redeemed",
  "visit_recorded",
];

const VALID_ALLOWANCES = [6, 9, 12];

function parseNonNegativeInteger(value: string | null | undefined) {
  if (value == null || value.trim() === "") return null;

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
}

function getValidAllowance(value: string | null | undefined) {
  const parsed = parseNonNegativeInteger(value);

  if (parsed == null || !VALID_ALLOWANCES.includes(parsed)) {
    return null;
  }

  return parsed;
}

function getMonday(date: Date) {
  const result = new Date(date);
  result.setUTCHours(0, 0, 0, 0);

  const day = result.getUTCDay();
  const daysSinceMonday = (day + 6) % 7;

  result.setUTCDate(result.getUTCDate() - daysSinceMonday);

  return result;
}

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function buildBuckets(
  period: "daily" | "weekly" | "monthly",
  now: Date
) {
  const count = period === "daily" ? 30 : 12;
  const buckets = [];

  for (let i = count - 1; i >= 0; i--) {
    let date: Date;
    let key: string;
    let label: string;

    if (period === "daily") {
      date = new Date(now);
      date.setUTCHours(0, 0, 0, 0);
      date.setUTCDate(date.getUTCDate() - i);

      key = dateKey(date);
      label = date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
    } else if (period === "weekly") {
      date = getMonday(now);
      date.setUTCDate(date.getUTCDate() - i * 7);

      key = dateKey(date);
      label = date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
    } else {
      date = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth() - i,
          1
        )
      );

      key = `${date.getUTCFullYear()}-${String(
        date.getUTCMonth() + 1
      ).padStart(2, "0")}`;

      label = date.toLocaleDateString("en-GB", {
        month: "short",
        year: "2-digit",
        timeZone: "UTC",
      });
    }

    buckets.push({
      key,
      label,
      qr_scan: 0,
      stamp_awarded: 0,
      stamp_used: 0,
      stamp_allowance_set_by_owner: 0,
      reward_unlocked: 0,
      reward_unlocked_inferred: 0,
      reward_redeemed: 0,
      visit_recorded: 0,
    });
  }

  return buckets;
}

function getEventBucketKey(
  date: Date,
  period: "daily" | "weekly" | "monthly"
) {
  if (period === "daily") {
    return dateKey(date);
  }

  if (period === "weekly") {
    return dateKey(getMonday(date));
  }

  return `${date.getUTCFullYear()}-${String(
    date.getUTCMonth() + 1
  ).padStart(2, "0")}`;
}

// A redemption proves a reward was unlocked.
// If there is no matching recorded unlock for that customer,
// add an inferred unlock on the redemption date.
function addInferredUnlocks(records: ActivityRecord[]) {
  const sortedRecords = [...records].sort(
    (a, b) =>
      new Date(a.created_at).getTime() -
      new Date(b.created_at).getTime()
  );

  const pendingUnlocks = new Map<string, number>();
  const result: ActivityRecord[] = [];
  let inferredCount = 0;

  for (const record of sortedRecords) {
    if (record.event_type === "reward_unlocked") {
      const pending =
        pendingUnlocks.get(record.customer_id) || 0;

      pendingUnlocks.set(record.customer_id, pending + 1);
      result.push(record);
      continue;
    }

    if (record.event_type === "reward_redeemed") {
      const pending =
        pendingUnlocks.get(record.customer_id) || 0;

      if (pending > 0) {
        pendingUnlocks.set(
          record.customer_id,
          pending - 1
        );
      } else {
        result.push({
          customer_id: record.customer_id,
          event_type: "reward_unlocked",
          created_at: record.created_at,
          metadata: {
            inferred: true,
            source: "inferred_from_reward_redemption",
          },
        });

        inferredCount++;
      }
    }

    result.push(record);
  }

  return {
    records: result,
    inferredCount,
  };
}

// Returns the actual number of stamps deducted by an activity record.
// A reward redemption is one event but can deduct six stamps.
function getStampsDeducted(record: ActivityRecord): number {
  const metadata = record.metadata || {};

  if (record.event_type === "reward_redeemed") {
    const deducted = Number(metadata.stamps_deducted ?? 0);

    return Number.isSafeInteger(deducted) && deducted > 0
      ? deducted
      : 0;
  }

  if (record.event_type === "stamp_used") {
    const deducted = Number(
      metadata.stamps_deducted ??
      metadata.stamps ??
      1
    );

    return Number.isSafeInteger(deducted) && deducted > 0
      ? deducted
      : 0;
  }

  return 0;
}

function createActivitySummary(
  records: ActivityRecord[],
  now: Date,
  period: "daily" | "weekly" | "monthly"
) {
  const buckets = buildBuckets(period, now);

  const bucketLookup = new Map(
    buckets.map((bucket) => [bucket.key, bucket])
  );

  for (const record of records) {
    if (!EVENT_TYPES.includes(record.event_type as EventType)) {
      continue;
    }

    const eventDate = new Date(record.created_at);

    if (Number.isNaN(eventDate.getTime())) {
      continue;
    }

    const key = getEventBucketKey(eventDate, period);
    const bucket = bucketLookup.get(key);

    if (!bucket) continue;

    const eventType = record.event_type as EventType;

    // Count actual stamps deducted, not just database events.
    if (
      eventType === "stamp_used" ||
      eventType === "reward_redeemed"
    ) {
      bucket.stamp_used += getStampsDeducted(record);

      // A redemption remains one redemption event.
      if (eventType === "reward_redeemed") {
        bucket.reward_redeemed++;
      }

      continue;
    }

    bucket[eventType]++;

    if (
      eventType === "reward_unlocked" &&
      record.metadata?.inferred === true
    ) {
      bucket.reward_unlocked_inferred++;
    }
  }

  return buckets.map(({ key, ...bucket }) => bucket);
}

async function getLifetimeCount(
  supabaseUrl: string,
  serviceKey: string,
  eventType: string
) {
  const response = await fetch(
    `${supabaseUrl.replace(/\/$/, "")}/rest/v1/loyalty_activity?select=id&event_type=eq.${eventType}`,
    {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: "count=exact",
        Range: "0-0",
      },
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error(`Unable to retrieve ${eventType} total`);
  }

  const range = response.headers.get("content-range");

  if (!range) {
    throw new Error(`Unable to read ${eventType} count`);
  }

  const total = Number(range.split("/")[1]);

  if (!Number.isFinite(total)) {
    throw new Error(`Invalid ${eventType} count`);
  }

  return total;
}

// Calculate lifetime stamp usage from actual deductions.
// Includes individual stamp_used events and reward_redemption
// events, where the metadata contains stamps_deducted.
async function getLifetimeStampUsage(
  supabaseUrl: string,
  serviceKey: string
) {
  const baseUrl = supabaseUrl.replace(/\/$/, "");
  const pageSize = 1000;
  let offset = 0;
  let total = 0;

  while (true) {
    const params = new URLSearchParams({
      select: "event_type,metadata",
      event_type: "in.(stamp_used,reward_redeemed)",
      order: "created_at.asc",
    });

    const response = await fetch(
      `${baseUrl}/rest/v1/loyalty_activity?${params.toString()}`,
      {
        method: "GET",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Range: `${offset}-${offset + pageSize - 1}`,
        },
        cache: "no-store",
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Lifetime stamp usage query failed:", errorText);
      throw new Error("Unable to retrieve lifetime stamp usage");
    }

    const records: ActivityRecord[] = await response.json();

    for (const record of records) {
      total += getStampsDeducted(record);
    }

    if (records.length < pageSize) {
      break;
    }

    offset += pageSize;
  }

  return total;
}

async function getLifetimeVisitCount(
  supabaseUrl: string,
  serviceKey: string
) {
  const response = await fetch(
    `${supabaseUrl.replace(/\/$/, "")}/rest/v1/staff_activity?select=id&action_type=eq.visit_recorded`,
    {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: "count=exact",
        Range: "0-0",
      },
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error("Unable to retrieve recorded visit total");
  }

  const range = response.headers.get("content-range");

  if (!range) {
    throw new Error("Unable to read recorded visit count");
  }

  const total = Number(range.split("/")[1]);

  if (!Number.isFinite(total)) {
    throw new Error("Invalid recorded visit count");
  }

  return total;
}

// Keep the actual visit event for the recent activity feed.
function mapStaffVisitToActivity(
  visit: StaffVisitRecord
): ActivityRecord {
  return {
    customer_id: visit.customer_id,
    event_type: "visit_recorded",
    created_at: visit.created_at,
    metadata: {
      ...(visit.details || {}),
      staff_id: visit.staff_id,
      location: visit.location,
      source_event_id: visit.source_event_id,
      source: "staff_activity",
    },
  };
}

// The visit-recording function stores successful visits in
// staff_activity rather than loyalty_activity.
// Each successful recorded visit represents one awarded stamp.
// Create a reporting-only stamp event so the charts count it.
function mapStaffVisitToStampActivity(
  visit: StaffVisitRecord
): ActivityRecord {
  return {
    customer_id: visit.customer_id,
    event_type: "stamp_awarded",
    created_at: visit.created_at,
    metadata: {
      ...(visit.details || {}),
      staff_id: visit.staff_id,
      location: visit.location,
      source_event_id: visit.source_event_id,
      source: "staff_visit_stamp",
    },
  };
}

export async function GET(request: NextRequest) {
  try {
    // Verify the signed 60-minute inactivity-based owner session.
    if (!verifyOwnerSession(request)) {
      return NextResponse.json(
        { success: false, message: "Owner access required" },
        { status: 401 }
      );
    }

    const shop = process.env.SHOPIFY_SHOP;
    const clientId = process.env.SHOPIFY_API_KEY;
    const clientSecret = process.env.SHOPIFY_API_SECRET;

    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!shop || !clientId || !clientSecret) {
      throw new Error("Shopify settings are missing");
    }

    if (!supabaseUrl || !serviceKey) {
      throw new Error("Supabase settings are missing");
    }

    // Get Shopify access token.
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

    const endpoint =
      `https://${shop}/admin/api/2026-04/graphql.json`;

    const headers = {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": tokenData.access_token,
    };

    // Retrieve customers and the separate loyalty metafields.
    const customers: ShopifyCustomer[] = [];
    let cursor: string | null = null;
    let hasNextPage = true;

    while (hasNextPage) {
      const customerResponse = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          query: `
            query GetCustomers($after: String) {
              customers(first: 100, after: $after) {
                edges {
                  cursor
                  node {
                    id
                    displayName
                    firstName
                    lastName
                    email

                    legacyStampsMetafield: metafield(
                      namespace: "loyalty"
                      key: "stamps"
                    ) {
                      value
                    }

                    allowanceMetafield: metafield(
                      namespace: "loyalty"
                      key: "allowance"
                    ) {
                      value
                    }

                    usedMetafield: metafield(
                      namespace: "loyalty"
                      key: "used"
                    ) {
                      value
                    }

                    cardStampsMetafield: metafield(
                      namespace: "loyalty"
                      key: "card_stamps"
                    ) {
                      value
                    }

                    loyaltyMemberMetafield: metafield(
                      namespace: "custom"
                      key: "loyalty_member"
                    ) {
                      value
                    }

                    dateOfBirthMetafield: metafield(
                      namespace: "custom"
                      key: "date_of_birth"
                    ) {
                      value
                    }
                  }
                }
                pageInfo {
                  hasNextPage
                }
              }
            }
          `,
          variables: { after: cursor },
        }),
        cache: "no-store",
      });

      const customerData = await customerResponse.json();

      if (!customerResponse.ok || customerData.errors) {
        console.error(
          "Shopify customer query failed:",
          customerData.errors
        );
        throw new Error("Unable to retrieve Shopify customers");
      }

      const connection = customerData.data?.customers;

      if (!connection) {
        throw new Error("Shopify returned no customer data");
      }

      for (const edge of connection.edges) {
        customers.push(edge.node);
      }

      hasNextPage = connection.pageInfo.hasNextPage;

      if (hasNextPage && connection.edges.length > 0) {
        cursor =
          connection.edges[connection.edges.length - 1].cursor;
      } else {
        hasNextPage = false;
      }
    }

    // Prepare customer data.
    // The reward card target is six stamps.
    const dashboardCustomers = customers.map((customer) => {
      const firstAndLastName = [
        customer.firstName,
        customer.lastName,
      ]
        .filter(Boolean)
        .join(" ")
        .trim();

      const name =
        customer.displayName?.trim() ||
        firstAndLastName ||
        "Unnamed customer";

      const allowance = getValidAllowance(
        customer.allowanceMetafield?.value
      );

      const used = parseNonNegativeInteger(
        customer.usedMetafield?.value
      );

      const legacyStamps = parseNonNegativeInteger(
        customer.legacyStampsMetafield?.value
      );

      const rawCardStampsValue =
        customer.cardStampsMetafield?.value;

      const cardStampsValueMissing =
        rawCardStampsValue == null ||
        rawCardStampsValue.trim() === "";

      const parsedCardStamps = parseNonNegativeInteger(
        rawCardStampsValue
      );

      const needsMigration =
        allowance == null ||
        used == null ||
        (allowance != null &&
          used != null &&
          used > allowance);

      const validAllowanceData = !needsMigration;

      const available = validAllowanceData
        ? allowance! - used!
        : null;

      // Missing card_stamps means zero collected stamps.
      // Invalid existing values still require migration.
      const cardStampsNeedsMigration =
        !cardStampsValueMissing && parsedCardStamps == null;

      const cardStamps = cardStampsValueMissing
        ? 0
        : parsedCardStamps;

      // The reward card always unlocks at six collected stamps.
      // This is independent of the customer's stamp allowance,
      // stamps used, and stamps available.
      const cardStampTarget = 6;

      return {
        id: customer.id,
        name,
        email: customer.email || "",

        // Allowance and usage model.
        allowance: validAllowanceData ? allowance : null,
        used: validAllowanceData ? used : null,
        available,

        // Reward-card progress and target.
        cardStamps,
        cardStampTarget,
        cardStampsNeedsMigration,

        // Compatibility for older dashboard components.
        stamps: available ?? legacyStamps ?? 0,
        legacyStamps,

        needsMigration,

        loyaltyMember:
          customer.loyaltyMemberMetafield?.value === "true",

        dateOfBirth:
          customer.dateOfBirthMetafield?.value || null,
      };
    });

    // Count actual registered loyalty members only.
    const totalLoyaltyMembers = dashboardCustomers.filter(
      (customer) => customer.loyaltyMember
    ).length;

    const customersNeedingMigration =
      dashboardCustomers.filter(
        (customer) => customer.needsMigration
      ).length;

    const customersWithCardMigration =
      dashboardCustomers.filter(
        (customer) => customer.cardStampsNeedsMigration
      ).length;

    const baseUrl = supabaseUrl.replace(/\/$/, "");

    // Retrieve recent activity from the existing loyalty activity table.
    const activityResponse = await fetch(
      `${baseUrl}/rest/v1/loyalty_activity?select=customer_id,event_type,created_at,metadata&order=created_at.desc&limit=100`,
      {
        method: "GET",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
      }
    );

    if (!activityResponse.ok) {
      throw new Error("Unable to retrieve recent loyalty activity");
    }

    const loyaltyActivity: ActivityRecord[] =
      await activityResponse.json();

    // Retrieve visit records from the staff audit table.
    const staffVisitResponse = await fetch(
      `${baseUrl}/rest/v1/staff_activity?select=customer_id,action_type,created_at,details,staff_id,location,source_event_id&action_type=eq.visit_recorded&order=created_at.desc&limit=100`,
      {
        method: "GET",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
      }
    );

    if (!staffVisitResponse.ok) {
      const errorText = await staffVisitResponse.text();
      console.error("Staff visit activity query failed:", errorText);
      throw new Error("Unable to retrieve recorded visit activity");
    }

    const staffVisitRows: StaffVisitRecord[] =
      await staffVisitResponse.json();

    const recentVisitActivity =
      staffVisitRows.map(mapStaffVisitToActivity);

    // Combine both sources and show the newest events first.
    // Do not add synthetic stamp events to this feed.
    const activity: ActivityRecord[] = [
      ...loyaltyActivity,
      ...recentVisitActivity,
    ]
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() -
          new Date(a.created_at).getTime()
      )
      .slice(0, 100);

    // Get all loyalty activity from the last 12 months for reporting.
    const now = new Date();

    const twelveMonthsAgo = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth() - 11,
        1
      )
    );

    const reportParams = new URLSearchParams({
      select: "customer_id,event_type,created_at,metadata",
      created_at: `gte.${twelveMonthsAgo.toISOString()}`,
      event_type:
        "in.(qr_scan,stamp_awarded,stamp_used,stamp_allowance_set_by_owner,reward_unlocked,reward_redeemed)",
      order: "created_at.asc",
    });

    const reportRecords: ActivityRecord[] = [];
    let reportOffset = 0;
    const pageSize = 1000;

    while (true) {
      const reportResponse = await fetch(
        `${baseUrl}/rest/v1/loyalty_activity?${reportParams.toString()}`,
        {
          method: "GET",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            Range: `${reportOffset}-${reportOffset + pageSize - 1}`,
          },
          cache: "no-store",
        }
      );

      if (!reportResponse.ok) {
        throw new Error("Unable to retrieve activity reporting data");
      }

      const page: ActivityRecord[] =
        await reportResponse.json();

      reportRecords.push(...page);

      if (page.length < pageSize) {
        break;
      }

      reportOffset += pageSize;
    }

    // Retrieve recorded visits from the last 12 months as well.
    const visitReportParams = new URLSearchParams({
      select:
        "customer_id,action_type,created_at,details,staff_id,location,source_event_id",
      action_type: "eq.visit_recorded",
      created_at: `gte.${twelveMonthsAgo.toISOString()}`,
      order: "created_at.asc",
    });

    let visitReportOffset = 0;

    while (true) {
      const visitReportResponse = await fetch(
        `${baseUrl}/rest/v1/staff_activity?${visitReportParams.toString()}`,
        {
          method: "GET",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            Range: `${visitReportOffset}-${visitReportOffset + pageSize - 1}`,
          },
          cache: "no-store",
        }
      );

      if (!visitReportResponse.ok) {
        const errorText = await visitReportResponse.text();
        console.error("Visit reporting query failed:", errorText);
        throw new Error("Unable to retrieve visit reporting data");
      }

      const page: StaffVisitRecord[] =
        await visitReportResponse.json();

      // Keep visit history as its own event, and also count
      // each successful visit as one awarded stamp.
      reportRecords.push(
        ...page.map(mapStaffVisitToActivity),
        ...page.map(mapStaffVisitToStampActivity)
      );

      if (page.length < pageSize) {
        break;
      }

      visitReportOffset += pageSize;
    }

    // Infer missing unlocks from confirmed redemptions.
    const inferredActivity = addInferredUnlocks(reportRecords);

    // Create daily, weekly and monthly activity summaries.
    const activitySummary = {
      daily: createActivitySummary(
        inferredActivity.records,
        now,
        "daily"
      ),
      weekly: createActivitySummary(
        inferredActivity.records,
        now,
        "weekly"
      ),
      monthly: createActivitySummary(
        inferredActivity.records,
        now,
        "monthly"
      ),
    };

    // Lifetime totals.
    const [
      totalStampsAwardedFromLoyaltyActivity,
      totalQrScans,
      totalStampUses,
      totalAllowanceChanges,
      totalVisitsRecorded,
    ] = await Promise.all([
      getLifetimeCount(baseUrl, serviceKey, "stamp_awarded"),
      getLifetimeCount(baseUrl, serviceKey, "qr_scan"),
      getLifetimeStampUsage(baseUrl, serviceKey),
      getLifetimeCount(
        baseUrl,
        serviceKey,
        "stamp_allowance_set_by_owner"
      ),
      getLifetimeVisitCount(baseUrl, serviceKey),
    ]);

    // The visit RPC writes successful visits to staff_activity.
    // Count those visits as awarded stamps in addition to any
    // stamp_awarded events already stored in loyalty_activity.
    const totalStampsAwarded =
      totalStampsAwardedFromLoyaltyActivity +
      totalVisitsRecorded;

    // Match recent activity with Shopify customer details.
    const customerLookup = new Map(
      dashboardCustomers.map((customer) => [
        customer.id,
        customer,
      ])
    );

    const dashboardActivity = activity.map((item) => {
      const customer = customerLookup.get(item.customer_id);

      return {
        ...item,
        customer_name: customer?.name || "Customer",
        customer_email: customer?.email || "",
      };
    });

    return NextResponse.json({
      success: true,
      customers: dashboardCustomers,
      activity: dashboardActivity,

      totalLoyaltyMembers,
      customersNeedingMigration,
      customersWithCardMigration,

      totalStampsAwarded,
      totalStampUses,
      totalAllowanceChanges,
      totalQrScans,
      totalVisitsRecorded,

      activitySummary,
      inferredRewardUnlocks: inferredActivity.inferredCount,
    });
  } catch (error) {
    console.error("Owners dashboard API error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to load business data. Please try again.",
      },
      { status: 500 }
    );
  }
}
