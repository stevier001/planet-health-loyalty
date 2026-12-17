
"use client";

import SpinWheelManagement from "./spin-wheel-management";
import LoyaltyRewardsManagement from "./loyalty-rewards-management";
import ReflexTapManagement from "./reflex-tap-management";
import { useEffect, useRef, useState } from "react";
import BirthdayInsights from "./birthday-insights";
import BirthdayManagement from "./birthday-management";
import StaffManagement from "./staff-management";
import WalletAnalytics from "./wallet-analytics";
import StaffActivityHistory from "./staff-activity-history";

type Customer = {
  id: string;
  name: string;
  email: string;
  cardStamps: number | null;
  cardStampTarget: number | null;
  loyaltyMember: boolean;
  dateOfBirth: string | null;
};

type EventType =
  | "qr_scan"
  | "stamp_awarded"
  | "stamp_used"
  | "reward_unlocked"
  | "reward_redeemed";

type Activity = {
  customer_id: string;
  event_type: string;
  created_at: string;
  metadata?: {
    stamps?: number;
    stamps_before?: number;
    stamps_after?: number;
  };
  customer_name?: string;
  customer_email?: string;
};

type ActivityBucket = {
  label: string;
  qr_scan: number;
  stamp_awarded: number;
  stamp_used: number;
  reward_unlocked: number;
  reward_redeemed: number;
};

type ActivitySummary = {
  daily: ActivityBucket[];
  weekly: ActivityBucket[];
  monthly: ActivityBucket[];
};

type DashboardData = {
  customers: Customer[];
  activity: Activity[];
  totalLoyaltyMembers: number;
};

type Period = "daily" | "weekly" | "monthly";

const EVENT_LABELS: Record<string, string> = {
  qr_scan: "QR CODE SCANNED",
  stamp_awarded: "STAMP AWARDED",
  stamp_used: "STAMP USED",
  reward_unlocked: "REWARD UNLOCKED",
  reward_redeemed: "REWARD REDEEMED",
};

const METRICS: {
  key: EventType;
  label: string;
  description: string;
}[] = [
  {
    key: "qr_scan",
    label: "QR CODE SCANS",
    description: "Successful QR scans by customers.",
  },
  {
    key: "stamp_awarded",
    label: "STAMPS AWARDED",
    description: "Stamps added to reward cards.",
  },
  {
    key: "stamp_used",
    label: "STAMPS USED",
    description: "Stamps deducted from reward cards.",
  },
  {
    key: "reward_unlocked",
    label: "REWARD UNLOCK EVENTS",
    description: "Times customers reached the reward target.",
  },
  {
    key: "reward_redeemed",
    label: "REWARDS REDEEMED",
    description: "Rewards confirmed as claimed by staff.",
  },
];

const REWARD_CARD_TARGET = 6;

function getCustomerCardTarget(_customer: Customer): number {
  return REWARD_CARD_TARGET;
}

export default function OwnersDashboard() {
  const [data, setData] = useState<DashboardData>({
    customers: [],
    activity: [],
    totalLoyaltyMembers: 0,
  });

  const [activitySummary, setActivitySummary] =
    useState<ActivitySummary>({
      daily: [],
      weekly: [],
      monthly: [],
    });

  const [period, setPeriod] = useState<Period>("weekly");

  const [totalStampsAwarded, setTotalStampsAwarded] = useState(0);
  const [totalStampsUsed, setTotalStampsUsed] = useState(0);
  const [totalQrScans, setTotalQrScans] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // 60-minute inactivity protection.
  const INACTIVITY_LIMIT = 60 * 60 * 1000;
  const SESSION_REFRESH_INTERVAL = 5 * 60 * 1000;

  const lastActivityRef = useRef(Date.now());
  const lastRefreshRef = useRef(Date.now());
  const logoutTimerRef =
    useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshInProgressRef = useRef(false);
  const logoutStartedRef = useRef(false);

  async function loadDashboard() {
    try {
      setLoading(true);
      setError("");

      const response = await fetch("/api/owners-data", {
        cache: "no-store",
      });

      if (response.status === 401) {
        window.location.href = "/owners";
        return;
      }

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to load dashboard"
        );
      }

      const customers: Customer[] = result.customers || [];

      const registeredCustomers = customers.filter(
        (customer) => customer.loyaltyMember
      );

      setData({
        customers,
        activity: result.activity || [],
        totalLoyaltyMembers: Number(
          result.totalLoyaltyMembers ?? registeredCustomers.length
        ),
      });

      const normalizeBuckets = (buckets: any[] = []) =>
        buckets.map((bucket) => ({
          ...bucket,
          qr_scan: Number(bucket.qr_scan ?? 0),
          stamp_awarded: Number(bucket.stamp_awarded ?? 0),
          stamp_used: Number(bucket.stamp_used ?? 0),
          reward_unlocked: Number(bucket.reward_unlocked ?? 0),
          reward_redeemed: Number(bucket.reward_redeemed ?? 0),
        }));

      setActivitySummary({
        daily: normalizeBuckets(result.activitySummary?.daily),
        weekly: normalizeBuckets(result.activitySummary?.weekly),
        monthly: normalizeBuckets(result.activitySummary?.monthly),
      });

      setTotalStampsAwarded(
        Number(result.totalStampsAwarded ?? 0)
      );

      // Lifetime stamps consumed, including reward redemptions.
      setTotalStampsUsed(
        Number(result.totalStampUses ?? 0)
      );

      setTotalQrScans(
        Number(result.totalQrScans ?? 0)
      );
    } catch {
      setError(
        "Unable to load business data. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  // Update the customer DOB immediately after an owner correction.
  function updateCustomerBirthday(
    customerId: string,
    dateOfBirth: string
  ) {
    setData((current) => ({
      ...current,
      customers: current.customers.map((customer) =>
        customer.id === customerId
          ? { ...customer, dateOfBirth }
          : customer
      ),
    }));
  }

  async function logout() {
    if (logoutStartedRef.current) return;

    logoutStartedRef.current = true;

    if (logoutTimerRef.current) {
      clearTimeout(logoutTimerRef.current);
      logoutTimerRef.current = null;
    }

    try {
      await fetch("/api/owners-logout", {
        method: "POST",
        cache: "no-store",
      });
    } catch {
      // Always return to login even if the request fails.
    }

    window.location.href = "/owners";
  }

  async function refreshOwnerSession() {
    if (
      refreshInProgressRef.current ||
      logoutStartedRef.current
    ) {
      return;
    }

    refreshInProgressRef.current = true;

    try {
      const response = await fetch("/api/owners-refresh", {
        method: "POST",
        cache: "no-store",
      });

      if (response.status === 401) {
        await logout();
        return;
      }

      if (!response.ok) {
        return;
      }

      lastRefreshRef.current = Date.now();
    } catch {
      // A temporary network error can be retried after
      // the next genuine user interaction.
    } finally {
      refreshInProgressRef.current = false;
    }
  }

  useEffect(() => {
    let mounted = true;

    function scheduleInactivityLogout() {
      if (logoutTimerRef.current) {
        clearTimeout(logoutTimerRef.current);
      }

      const elapsed =
        Date.now() - lastActivityRef.current;

      const remaining = Math.max(
        0,
        INACTIVITY_LIMIT - elapsed
      );

      logoutTimerRef.current = setTimeout(() => {
        if (!mounted || logoutStartedRef.current) return;

        const idleFor =
          Date.now() - lastActivityRef.current;

        if (idleFor >= INACTIVITY_LIMIT) {
          void logout();
        } else {
          scheduleInactivityLogout();
        }
      }, remaining);
    }

    function handleGenuineActivity() {
      if (
        !mounted ||
        logoutStartedRef.current ||
        document.visibilityState !== "visible"
      ) {
        return;
      }

      const now = Date.now();

      lastActivityRef.current = now;
      scheduleInactivityLogout();

      // Only genuine user interaction refreshes the server session.
      // Background dashboard requests do not refresh it.
      if (
        now - lastRefreshRef.current >=
        SESSION_REFRESH_INTERVAL
      ) {
        void refreshOwnerSession();
      }
    }

    scheduleInactivityLogout();

    const activityEvents: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "touchstart",
      "scroll",
      "click",
    ];

    activityEvents.forEach((eventName) => {
      window.addEventListener(
        eventName,
        handleGenuineActivity,
        { passive: true }
      );
    });

    loadDashboard();

    return () => {
      mounted = false;

      if (logoutTimerRef.current) {
        clearTimeout(logoutTimerRef.current);
        logoutTimerRef.current = null;
      }

      activityEvents.forEach((eventName) => {
        window.removeEventListener(
          eventName,
          handleGenuineActivity
        );
      });
    };
    // Timer and activity listeners are installed once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loyaltyCustomers = data.customers.filter(
    (customer) => customer.loyaltyMember
  );

  const totalCustomers = data.totalLoyaltyMembers;

  const totalCardStamps = loyaltyCustomers.reduce(
    (total, customer) =>
      total + (typeof customer.cardStamps === "number" ? customer.cardStamps : 0),
    0
  );

  const rewardsUnlocked = loyaltyCustomers.filter((customer) => {
    const target = getCustomerCardTarget(customer);

    return (
      typeof customer.cardStamps === "number" &&
      target !== null &&
      customer.cardStamps >= target
    );
  }).length;

  // Recent stamps are calculated independently of the 100-event feed.
  // The daily summary contains the last 30 days.
  const recentStamps = activitySummary.daily.reduce(
    (total, bucket) => total + bucket.stamp_awarded,
    0
  );

  const selectedActivity = activitySummary[period];

  const periodTotals = METRICS.reduce(
    (totals, metric) => {
      totals[metric.key] = selectedActivity.reduce(
        (total, bucket) => total + bucket[metric.key],
        0
      );

      return totals;
    },
    {
      qr_scan: 0,
      stamp_awarded: 0,
      stamp_used: 0,
      reward_unlocked: 0,
      reward_redeemed: 0,
    } as Record<EventType, number>
  );

  function formatDate(date: string) {
    return new Date(date).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function periodDescription() {
    if (period === "daily") {
      return "Daily activity over the last 30 days";
    }

    if (period === "weekly") {
      return "Weekly activity over the last 12 weeks";
    }

    return "Monthly activity over the last 12 months";
  }

  function activityLabel(eventType: string) {
    return (
      EVENT_LABELS[eventType] ||
      eventType.replace(/_/g, " ").toUpperCase()
    );
  }

  function activityStyle(eventType: string) {
    if (eventType === "reward_unlocked") {
      return styles.reward;
    }

    if (eventType === "reward_redeemed") {
      return styles.redeemed;
    }

    if (eventType === "qr_scan") {
      return styles.scanned;
    }

    return styles.active;
  }

  function scrollToSection(
    event: React.MouseEvent<HTMLAnchorElement>,
    sectionId: string
  ) {
    event.preventDefault();
    document.getElementById(sectionId)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  return (
    <main style={styles.page}>
      <div style={styles.container}>
        <header style={styles.header}>
          <div>
            <div style={styles.logo}>
              PLANET HEALTH
              <span style={{ color: "#B4FF00" }}>.</span>
            </div>

            <div style={styles.subtitle}>
              BUSINESS OWNER DASHBOARD
            </div>
          </div>

          <button style={styles.logout} onClick={logout}>
            LOG OUT
          </button>
        </header>

        <section style={styles.intro}>
          <p style={{ ...styles.eyebrow, color: "#111111" }}>
            THE BIG PICTURE
          </p>

          <h1 style={styles.heading}>
            YOUR BUSINESS.
            <br />
            <span style={{ color: "#45e017" }}>
              YOUR LOYALTY.
            </span>
          </h1>

          <p style={styles.description}>
            Your live overview of the Planet Health loyalty programme.
          </p>
        </section>

        <nav aria-label="Owners dashboard sections" style={styles.quickNav}>
          <span style={styles.quickNavLabel}>JUMP TO</span>
          <a href="#customer-engagement" onClick={(event) => scrollToSection(event, "customer-engagement")} style={styles.quickNavLink}>CUSTOMER ENGAGEMENT</a>
          <a href="#wallet-analytics" onClick={(event) => scrollToSection(event, "wallet-analytics")} style={styles.quickNavLink}>WALLET ANALYTICS</a>
          <a href="#staff-activity-history" onClick={(event) => scrollToSection(event, "staff-activity-history")} style={styles.quickNavLink}>STAFF ACTIVITY HISTORY</a>
          <a href="#birthday-insights" onClick={(event) => scrollToSection(event, "birthday-insights")} style={styles.quickNavLink}>BIRTHDAY INSIGHTS</a>
          <a href="#birthday-management" onClick={(event) => scrollToSection(event, "birthday-management")} style={styles.quickNavLink}>BIRTHDAY MANAGEMENT</a>
          <a href="#visit-rewards-management" onClick={(event) => scrollToSection(event, "visit-rewards-management")} style={styles.quickNavLink}>VISIT REWARDS MANAGEMENT</a>
          <a href="#staff-management" onClick={(event) => scrollToSection(event, "staff-management")} style={styles.quickNavLink}>STAFF MANAGEMENT</a>
          <a href="#reflex-tap-challenge" onClick={(event) => scrollToSection(event, "reflex-tap-challenge")} style={styles.quickNavLink}>REFLEX TAP CHALLENGE</a>
          <a href="#spin-the-wheel" onClick={(event) => scrollToSection(event, "spin-the-wheel")} style={styles.quickNavLink}>SPIN THE WHEEL</a>
          <a href="#recent-loyalty-activity" onClick={(event) => scrollToSection(event, "recent-loyalty-activity")} style={styles.quickNavLink}>RECENT LOYALTY ACTIVITY</a>
        </nav>

        {loading ? (
          <div style={styles.message}>
            LOADING BUSINESS DATA...
          </div>
        ) : error ? (
          <div style={styles.error}>
            {error}

            <button style={styles.retry} onClick={loadDashboard}>
              TRY AGAIN
            </button>
          </div>
        ) : (
          <>
            {/* BUSINESS STATISTICS */}
            <section style={styles.stats}>
              <StatCard
                label="REGISTERED LOYALTY MEMBERS"
                description="Customers enrolled in the loyalty programme, including members with zero stamps."
                value={totalCustomers}
              />

              <StatCard
                label="STAMPS CURRENTLY HELD"
                description="Combined stamps currently sitting on members' reward cards. This is a current balance, not a lifetime total."
                value={totalCardStamps}
              />

              <StatCard
                label="LIFETIME STAMPS AWARDED"
                description="All stamps issued since the loyalty programme began, including successful staff-recorded visits."
                value={totalStampsAwarded}
              />

              <StatCard
                label="LIFETIME STAMPS USED"
                description="All stamps deducted from members' reward cards since the loyalty programme began, including stamps consumed when rewards are redeemed."
                value={totalStampsUsed}
              />

              <StatCard
                label="LIFETIME QR SCANS"
                description="Successful customer QR scans recorded since the programme began. A scan is not necessarily an awarded stamp."
                value={totalQrScans}
              />

              <StatCard
                label="CUSTOMERS AT REWARD TARGET"
                description="Members whose current reward-card balance has reached the six-stamp target."
                value={rewardsUnlocked}
              />

              <StatCard
                label="STAMPS AWARDED. LAST 30 DAYS"
                description="Stamps issued during the most recent 30-day reporting window, not stamps spent."
                value={recentStamps}
              />
            </section>

            {/* CUSTOMER ENGAGEMENT REPORTING */}
            <section id="customer-engagement" style={styles.reportingSection}>
              <div style={styles.reportingHeader}>
                <div>
                  <p style={styles.reportingEyebrow}>
                    UNDERSTAND YOUR CUSTOMERS
                  </p>

                  <h2 style={styles.reportingTitle}>
                    CUSTOMER ENGAGEMENT.
                  </h2>

                  <p style={styles.reportingDescription}>
                    Track how customers interact with your loyalty programme.
                    The figures below count events that happened during the selected reporting period.
                    They are activity totals, not customers' current stamp balances.
                  </p>
                </div>
              </div>

              {/* PERIOD SELECTOR */}
              <div style={styles.periodSelector}>
                <button
                  onClick={() => setPeriod("daily")}
                  style={{
                    ...styles.periodButton,
                    ...(period === "daily"
                      ? styles.periodButtonActive
                      : {}),
                  }}
                >
                  DAILY
                </button>

                <button
                  onClick={() => setPeriod("weekly")}
                  style={{
                    ...styles.periodButton,
                    ...(period === "weekly"
                      ? styles.periodButtonActive
                      : {}),
                  }}
                >
                  WEEKLY
                </button>

                <button
                  onClick={() => setPeriod("monthly")}
                  style={{
                    ...styles.periodButton,
                    ...(period === "monthly"
                      ? styles.periodButtonActive
                      : {}),
                  }}
                >
                  MONTHLY
                </button>
              </div>

              <p style={styles.periodDescription}>
                {periodDescription()}. Each figure and chart below covers this selected period only.
              </p>

              {/* PERIOD TOTALS */}
              <div style={styles.engagementStats}>
                {METRICS.map((metric) => (
                  <div
                    key={metric.key}
                    style={styles.engagementCard}
                  >
                    <div style={styles.engagementLabel}>
                      {metric.label}
                    </div>

                    <div style={styles.engagementValue}>
                      {periodTotals[metric.key].toLocaleString("en-GB")}
                    </div>

                    <div style={styles.engagementDescription}>
                      {metric.description}
                    </div>
                  </div>
                ))}
              </div>

              {/* ACTIVITY CHARTS */}
              <div style={styles.charts}>
                {METRICS.map((metric) => (
                  <ActivityChart
                    key={`${period}-${metric.key}`}
                    title={metric.label}
                    description={metric.description}
                    data={selectedActivity}
                    dataKey={metric.key}
                  />
                ))}
              </div>

              {selectedActivity.length === 0 && (
                <p style={styles.noChartData}>
                  No activity reporting data is available yet.
                </p>
              )}
            </section>

            {/* WALLET ANALYTICS */}
            <section id="wallet-analytics" style={styles.sectionIntro}>
              <h2 style={styles.sectionTitle}>WALLET ANALYTICS</h2>
              <p style={styles.sectionExplanation}>
                Shows customer wallet money: balances, money added and money spent.
                Wallet transactions are separate from loyalty stamps and reward-card activity.
              </p>
            </section>
            <WalletAnalytics customers={data.customers} />

            {/* STAFF ACTIVITY HISTORY */}
            <section id="staff-activity-history" style={styles.sectionIntro}>
              <h2 style={styles.sectionTitle}>STAFF ACTIVITY HISTORY</h2>
              <p style={styles.sectionExplanation}>
                An audit trail of actions performed by staff, including recorded customer visits.
                Use this to see what happened, when it happened and which staff account was involved.
              </p>
            </section>
            <StaffActivityHistory customers={data.customers} />

            {/* BIRTHDAY INSIGHTS */}
            <section id="birthday-insights" style={styles.sectionIntro}>
              <h2 style={styles.sectionTitle}>BIRTHDAY INSIGHTS</h2>
              <p style={styles.sectionExplanation}>
                Summarises birthday information for registered loyalty members to help you understand
                upcoming birthdays and birthday-related engagement.
              </p>
            </section>
            <BirthdayInsights customers={loyaltyCustomers} />

            {/* BIRTHDAY MANAGEMENT */}
            <section id="birthday-management" style={styles.sectionIntro}>
              <h2 style={styles.sectionTitle}>BIRTHDAY MANAGEMENT</h2>
              <p style={styles.sectionExplanation}>
                View and manage members' dates of birth. Changes made here update the customer
                information used by the loyalty programme.
              </p>
            </section>
            <BirthdayManagement
              customers={loyaltyCustomers}
              onUpdated={updateCustomerBirthday}
            />

            {/* LOYALTY & REWARDS MANAGEMENT */}
            <section id="visit-rewards-management" style={styles.sectionIntro}>
              <h2 style={styles.sectionTitle}>LOYALTY &amp; REWARDS MANAGEMENT</h2>
              <p style={styles.sectionExplanation}>
                Configure the loyalty rewards and the rules customers work towards.
                Reward unlocks and reward redemptions are different events: unlocking makes a reward
                available; redeeming means the customer has claimed it.
              </p>
            </section>
            <div style={{ marginTop: "24px" }}>
              <LoyaltyRewardsManagement />
            </div>

            {/* STAFF MANAGEMENT */}
            <section id="staff-management" style={styles.sectionIntro}>
              <h2 style={styles.sectionTitle}>STAFF MANAGEMENT</h2>
              <p style={styles.sectionExplanation}>
                Manage staff accounts and access to the Staff Portal. Staff activity history is
                displayed separately above.
              </p>
            </section>
            <StaffManagement />

            {/* REFLEX TAP CHALLENGE */}
            <section id="reflex-tap-challenge" style={styles.sectionIntro}>
              <h2 style={styles.sectionTitle}>REFLEX TAP CHALLENGE</h2>
              <p style={styles.sectionExplanation}>
                Manage the customer Reflex Tap game and its available settings.
              </p>
            </section>
            <ReflexTapManagement />

            {/* SPIN THE WHEEL */}
            <section id="spin-the-wheel" style={styles.sectionIntro}>
              <h2 style={styles.sectionTitle}>SPIN THE WHEEL</h2>
              <p style={styles.sectionExplanation}>
                Manage the Spin the Wheel customer game and the prizes made available through it.
              </p>
            </section>
            <SpinWheelManagement />

            {/* CUSTOMER OVERVIEW */}
            <section style={styles.section}>
              <div style={styles.sectionHeader}>
                <div>
                  <h2 style={styles.sectionTitle}>
                    CUSTOMER OVERVIEW
                  </h2>
                  <p style={styles.sectionExplanation}>
                    A list of enrolled loyalty members, their current reward-card stamp progress
                    and whether they have reached the six-stamp reward target.
                  </p>
                </div>

                <span style={styles.count}>
                  {totalCustomers} CUSTOMERS
                </span>
              </div>

              <div style={styles.tableWrap}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>CUSTOMER</th>
                      <th style={styles.th}>EMAIL</th>
                      <th style={styles.th}>REWARD CARD</th>
                      <th style={styles.th}>STATUS</th>
                    </tr>
                  </thead>

                  <tbody>
                    {loyaltyCustomers.map((customer) => {
                      const cardTarget = getCustomerCardTarget(customer);
                      const rewardUnlocked =
                        typeof customer.cardStamps === "number" &&
                        cardTarget !== null &&
                        customer.cardStamps >= cardTarget;

                      return (
                        <tr key={customer.id}>
                          <td style={styles.td}>
                            {customer.name}
                          </td>

                          <td style={styles.td}>
                            {customer.email || "—"}
                          </td>

                          <td style={styles.td}>
                            {typeof customer.cardStamps === "number"
                              ? `${customer.cardStamps} / ${cardTarget ?? "—"}`
                              : "—"}
                          </td>

                          <td style={styles.td}>
                            <span
                              style={
                                rewardUnlocked
                                  ? styles.reward
                                  : styles.active
                              }
                            >
                              {rewardUnlocked
                                ? "REWARD TARGET REACHED"
                                : "ACTIVE"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}

                    {loyaltyCustomers.length === 0 && (
                      <tr>
                        <td style={styles.empty} colSpan={4}>
                          No loyalty customers found yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* RECENT ACTIVITY */}
            <section id="recent-loyalty-activity" style={styles.section}>
              <div style={styles.sectionHeader}>
                <div>
                  <h2 style={styles.sectionTitle}>
                    RECENT LOYALTY ACTIVITY
                  </h2>
                  <p style={styles.sectionExplanation}>
                    The latest recorded loyalty events, such as QR scans, stamps awarded,
                    visits recorded and reward activity. This is an event history, not a balance summary.
                  </p>
                </div>

                <span style={styles.count}>
                  LATEST EVENTS
                </span>
              </div>

              <div style={styles.activityList}>
                {data.activity.map((item, index) => (
                  <div
                    key={`${item.customer_id}-${item.created_at}-${index}`}
                    style={styles.activityItem}
                  >
                    <div>
                      <strong style={styles.activityName}>
                        {item.customer_name || item.customer_id}
                      </strong>

                      <div style={styles.activityEmail}>
                        {item.customer_email || ""}
                      </div>

                      <div style={styles.activityDate}>
                        {formatDate(item.created_at)}
                      </div>
                    </div>

                    <span style={activityStyle(item.event_type)}>
                      {activityLabel(item.event_type)}
                    </span>
                  </div>
                ))}

                {data.activity.length === 0 && (
                  <div style={styles.empty}>
                    No activity recorded yet.
                  </div>
                )}
              </div>
            </section>

            <button style={styles.refresh} onClick={loadDashboard}>
              REFRESH DASHBOARD ↻
            </button>
          </>
        )}

        <footer style={styles.footer}>
          PLANET HEALTH · BUSINESS CONTROL PANEL
        </footer>
      </div>
    </main>
  );
}

// INDIVIDUAL STATISTIC CARD
function StatCard({
  label,
  description,
  value,
}: {
  label: string;
  description: string;
  value: number;
}) {
  return (
    <div style={styles.statCard}>
      <div style={styles.statLabel}>{label}</div>

      <div style={styles.statValue}>
        {value.toLocaleString("en-GB")}
      </div>

      <p style={styles.statDescription}>{description}</p>
    </div>
  );
}

// ACTIVITY BAR CHART
function ActivityChart({
  title,
  description,
  data,
  dataKey,
}: {
  title: string;
  description: string;
  data: ActivityBucket[];
  dataKey: EventType;
}) {
  const values = data.map((item) => item[dataKey]);
  const maxValue = Math.max(1, ...values);

  const chartWidth = 760;
  const chartHeight = 250;
  const left = 48;
  const right = 16;
  const top = 35;
  const bottom = 45;

  const plotWidth = chartWidth - left - right;
  const plotHeight = chartHeight - top - bottom;

  // Use evenly spaced whole-number intervals on the vertical axis.
  const tickStep = Math.max(1, Math.ceil(maxValue / 4));
  const axisMax = tickStep * 4;

  const slotWidth =
    data.length > 0 ? plotWidth / data.length : plotWidth;

  const barWidth = Math.max(
    3,
    Math.min(24, slotWidth * 0.62)
  );

  const labelInterval =
    data.length > 20 ? 5 : data.length > 12 ? 2 : 1;

  const total = values.reduce(
    (sum, value) => sum + value,
    0
  );

  return (
    <div style={styles.chartCard}>
      <div style={styles.chartHeading}>
        <div>
          <h3 style={styles.chartTitle}>{title}</h3>
          <p style={styles.chartDescription}>{description}</p>
        </div>

        <div style={styles.chartTotal}>
          {total.toLocaleString("en-GB")}
        </div>
      </div>

      <div style={styles.chartScroller}>
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          width="100%"
          role="img"
          aria-label={`${title} activity bar chart. Total: ${total}`}
          style={styles.chartSvg}
        >
          {/* VERTICAL SCALE AND GRIDLINES */}
          {[0, 1, 2, 3, 4].map((step) => {
            const value = tickStep * step;

            const y =
              top + plotHeight -
              (value / axisMax) * plotHeight;

            return (
              <g key={step}>
                <line
                  x1={left}
                  y1={y}
                  x2={chartWidth - right}
                  y2={y}
                  stroke="#E5E5E5"
                  strokeWidth="1"
                />

                <text
                  x={left - 10}
                  y={y + 4}
                  fontSize="11"
                  textAnchor="end"
                  fill="#777777"
                >
                  {value}
                </text>
              </g>
            );
          })}

          {/* GREEN ACTIVITY BARS */}
          {data.map((item, index) => {
            const value = item[dataKey];

            const barHeight =
              (value / axisMax) * plotHeight;

            const x =
              left +
              index * slotWidth +
              (slotWidth - barWidth) / 2;

            const y =
              top + plotHeight - barHeight;

            const showDate =
              index % labelInterval === 0 ||
              index === data.length - 1;

            return (
              <g key={`${item.label}-${index}`}>
                {/* BAR */}
                <rect
                  x={x}
                  y={value > 0 ? y : top + plotHeight - 2}
                  width={barWidth}
                  height={value > 0 ? barHeight : 2}
                  rx="2"
                  fill="#B4FF00"
                >
                  <title>
                    {`${title}\nDate: ${item.label}\nExact total: ${value}`}
                  </title>
                </rect>

                {/* EXACT NUMBER ABOVE EACH NON-ZERO BAR */}
                {value > 0 && (
                  <text
                    x={x + barWidth / 2}
                    y={Math.max(top - 15, y - 8)}
                    fontSize="11"
                    fontWeight="bold"
                    textAnchor="middle"
                    fill="#111111"
                  >
                    {value}
                  </text>
                )}

                {/* DATE UNDER THE BAR */}
                {showDate && (
                  <text
                    x={x + barWidth / 2}
                    y={chartHeight - 13}
                    fontSize="10"
                    textAnchor="middle"
                    fill="#777777"
                  >
                    {item.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {data.length === 0 && (
        <p style={styles.chartEmpty}>
          No data available for this period.
        </p>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: "#f4f4f1",
    color: "#111",
    padding: "30px 18px 60px",
    fontFamily: "Arial, Helvetica, sans-serif",
  },
  container: {
    maxWidth: "1200px",
    margin: "0 auto",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "15px",
    paddingBottom: "25px",
    borderBottom: "2px solid #111",
  },
  logo: {
    fontSize: "19px",
    fontWeight: 950,
    letterSpacing: "-0.5px",
  },
  subtitle: {
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "2px",
    marginTop: "5px",
    color: "#555",
  },
  logout: {
    background: "#111",
    color: "#B4FF00",
    border: 0,
    borderRadius: "6px",
    padding: "12px 18px",
    fontSize: "10px",
    fontWeight: 950,
    letterSpacing: "1px",
    cursor: "pointer",
  },
  intro: {
    padding: "45px 0 35px",
  },
  eyebrow: {
    fontSize: "10px",
    fontWeight: 950,
    letterSpacing: "2px",
    margin: "0 0 12px",
  },
  heading: {
    fontSize: "clamp(38px, 7vw, 75px)",
    lineHeight: 0.95,
    letterSpacing: "-4px",
    fontWeight: 950,
    margin: 0,
  },
  description: {
    color: "#666",
    fontSize: "14px",
    lineHeight: 1.6,
    marginTop: "18px",
  },
  stats: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
    gap: "18px",
    marginBottom: "55px",
  },
  statCard: {
    background: "#111",
    color: "#fff",
    padding: "25px",
    borderRadius: "12px",
    minHeight: "165px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
  },
  statLabel: {
    fontSize: "10px",
    color: "#aaa",
    fontWeight: 900,
    letterSpacing: "1.2px",
    lineHeight: 1.5,
  },
  statValue: {
    fontSize: "38px",
    color: "#B4FF00",
    fontWeight: 950,
    marginTop: "14px",
    lineHeight: 1,
  },
  statDescription: {
    color: "#c4c4c4",
    fontSize: "11px",
    lineHeight: 1.55,
    margin: "15px 0 0",
    maxWidth: "320px",
  },
  reportingSection: {
    scrollMarginTop: "110px",
    background: "#fff",
    border: "2px solid #111",
    borderRadius: "14px",
    padding: "32px",
    marginBottom: "50px",
  },
  reportingHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "15px",
    marginBottom: "20px",
  },
  reportingEyebrow: {
    color: "#666",
    fontSize: "9px",
    fontWeight: 950,
    letterSpacing: "2px",
    margin: "0 0 8px",
  },
  reportingTitle: {
    fontSize: "clamp(22px, 4vw, 32px)",
    fontWeight: 950,
    letterSpacing: "-1px",
    margin: 0,
  },
  reportingDescription: {
    color: "#777",
    fontSize: "13px",
    margin: "12px 0 0",
    lineHeight: 1.6,
    maxWidth: "760px",
  },
  periodSelector: {
    display: "flex",
    gap: "7px",
    flexWrap: "wrap",
    marginTop: "20px",
  },
  periodButton: {
    border: "1px solid #111",
    background: "#fff",
    color: "#111",
    borderRadius: "6px",
    padding: "10px 17px",
    fontSize: "10px",
    fontWeight: 950,
    cursor: "pointer",
  },
  periodButtonActive: {
    background: "#111",
    color: "#B4FF00",
  },
  periodDescription: {
    color: "#777",
    fontSize: "11px",
    margin: "13px 0 18px",
  },
  engagementStats: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
    gap: "14px",
    marginBottom: "28px",
  },
  engagementCard: {
    background: "#f5f5f2",
    border: "1px solid #e2e2df",
    borderRadius: "10px",
    padding: "20px",
    minHeight: "125px",
    boxSizing: "border-box",
  },
  engagementLabel: {
    fontSize: "9px",
    color: "#666",
    fontWeight: 950,
    letterSpacing: "1px",
  },
  engagementValue: {
    fontSize: "32px",
    fontWeight: 950,
    margin: "14px 0 7px",
    lineHeight: 1,
  },
  engagementDescription: {
    fontSize: "11px",
    color: "#777",
    lineHeight: 1.5,
  },
  charts: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 430px), 1fr))",
    gap: "18px",
  },
  chartCard: {
    border: "1px solid #e2e2df",
    borderRadius: "11px",
    padding: "20px",
    minWidth: 0,
    background: "#fff",
    marginTop: "5px",
    boxSizing: "border-box",
  },
  chartHeading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    marginBottom: "12px",
  },
  chartTitle: {
    fontSize: "13px",
    fontWeight: 950,
    margin: 0,
  },
  chartDescription: {
    fontSize: "11px",
    color: "#777",
    margin: "5px 0 0",
  },
  chartTotal: {
    background: "#B4FF00",
    color: "#111",
    borderRadius: "7px",
    padding: "9px 12px",
    fontSize: "16px",
    fontWeight: 950,
  },
  chartScroller: {
    width: "100%",
    overflowX: "auto",
  },
  chartSvg: {
    display: "block",
    width: "100%",
    minWidth: "300px",
    height: "auto",
  },
  chartEmpty: {
    textAlign: "center",
    color: "#888",
    fontSize: "11px",
    margin: "8px 0 0",
  },
  noChartData: {
    textAlign: "center",
    color: "#777",
    fontSize: "12px",
    padding: "20px",
  },
  section: {
    marginBottom: "40px",
  },
  sectionIntro: {
    marginTop: "34px",
    marginBottom: "12px",
    scrollMarginTop: "110px",
  },
  quickNav: {
    position: "sticky",
    top: "8px",
    zIndex: 50,
    display: "flex",
    alignItems: "center",
    gap: "8px",
    overflowX: "auto",
    whiteSpace: "nowrap",
    padding: "12px",
    margin: "0 0 28px",
    background: "#111",
    border: "2px solid #111",
    borderRadius: "10px",
    boxShadow: "0 5px 18px rgba(0,0,0,0.12)",
    WebkitOverflowScrolling: "touch",
  },
  quickNavLabel: {
    flex: "0 0 auto",
    color: "#B4FF00",
    fontSize: "9px",
    fontWeight: 950,
    letterSpacing: "1px",
    padding: "0 5px",
  },
  quickNavLink: {
    flex: "0 0 auto",
    display: "inline-block",
    color: "#fff",
    background: "#292929",
    border: "1px solid #555",
    borderRadius: "6px",
    padding: "10px 12px",
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "0.5px",
    textDecoration: "none",
  },
  sectionExplanation: {
    color: "#777",
    fontSize: "12px",
    lineHeight: 1.6,
    margin: "7px 0 0",
    maxWidth: "850px",
  },
  sectionHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    marginBottom: "15px",
    flexWrap: "wrap",
  },
  sectionTitle: {
    fontSize: "17px",
    fontWeight: 950,
  },
  count: {
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "1px",
    color: "#555",
  },
  tableWrap: {
    overflowX: "auto",
    background: "#fff",
    border: "2px solid #111",
    borderRadius: "10px",
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
  },
  th: {
    background: "#111",
    color: "#B4FF00",
    padding: "15px",
    textAlign: "left",
    fontSize: "10px",
    letterSpacing: "1px",
  },
  td: {
    padding: "15px",
    borderBottom: "1px solid #eee",
    fontSize: "13px",
  },
  active: {
    display: "inline-block",
    background: "#e8f8d8",
    color: "#286000",
    borderRadius: "20px",
    padding: "6px 9px",
    fontSize: "9px",
    fontWeight: 900,
  },
  reward: {
    display: "inline-block",
    background: "#B4FF00",
    color: "#111",
    borderRadius: "20px",
    padding: "6px 9px",
    fontSize: "9px",
    fontWeight: 900,
  },
  redeemed: {
    display: "inline-block",
    background: "#111",
    color: "#B4FF00",
    borderRadius: "20px",
    padding: "6px 9px",
    fontSize: "9px",
    fontWeight: 900,
  },
  scanned: {
    display: "inline-block",
    background: "#e5f0ff",
    color: "#174a8b",
    borderRadius: "20px",
    padding: "6px 9px",
    fontSize: "9px",
    fontWeight: 900,
  },
  empty: {
    padding: "25px",
    textAlign: "center",
    color: "#777",
    fontSize: "13px",
  },
  activityList: {
    background: "#fff",
    border: "2px solid #111",
    borderRadius: "10px",
    overflow: "hidden",
  },
  activityItem: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "15px",
    padding: "16px",
    borderBottom: "1px solid #eee",
  },
  activityName: {
    fontSize: "13px",
    fontWeight: 900,
  },
  activityEmail: {
    fontSize: "11px",
    color: "#777",
    marginTop: "4px",
  },
  activityDate: {
    fontSize: "10px",
    color: "#999",
    marginTop: "5px",
  },
  message: {
    background: "#fff",
    border: "2px solid #111",
    padding: "35px",
    textAlign: "center",
    fontWeight: 900,
    borderRadius: "10px",
  },
  error: {
    background: "#fff",
    border: "2px solid #b00020",
    color: "#b00020",
    padding: "25px",
    textAlign: "center",
    fontWeight: 900,
    borderRadius: "10px",
  },
  retry: {
    display: "block",
    margin: "15px auto 0",
    padding: "12px 18px",
    background: "#111",
    color: "#B4FF00",
    border: 0,
    borderRadius: "6px",
    cursor: "pointer",
    fontWeight: 900,
  },
  refresh: {
    width: "100%",
    padding: "18px",
    background: "#B4FF00",
    color: "#111",
    border: "2px solid #111",
    borderRadius: "9px",
    fontWeight: 950,
    cursor: "pointer",
  },
  footer: {
    textAlign: "center",
    marginTop: "55px",
    color: "#888",
    fontSize: "10px",
    letterSpacing: "2px",
  },
};
