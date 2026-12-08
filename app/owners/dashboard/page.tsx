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
import CustomerStampManagement from "./customer-stamp-management";

type Customer = {
  id: string;
  name: string;
  email: string;
  stamps: number;
  allowance: number | null;
  used: number | null;
  available: number | null;
  cardStamps: number | null;
  cardStampTarget: number | null;
  needsMigration: boolean;
  cardStampsNeedsMigration: boolean;
  legacyStamps: number | null;
  loyaltyMember: boolean;
  dateOfBirth: string | null;
};

type EventType =
  | "qr_scan"
  | "stamp_awarded"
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
    description: "Successful customer QR scans",
  },
  {
    key: "stamp_awarded",
    label: "STAMPS AWARDED",
    description: "Loyalty stamps added to customer cards",
  },
  {
    key: "reward_unlocked",
    label: "REWARDS UNLOCKED",
    description: "Customers reaching their selected reward-card target",
  },
  {
    key: "reward_redeemed",
    label: "REWARDS REDEEMED",
    description: "Rewards confirmed as redeemed by staff",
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

      setActivitySummary({
        daily: result.activitySummary?.daily || [],
        weekly: result.activitySummary?.weekly || [],
        monthly: result.activitySummary?.monthly || [],
      });

      setTotalStampsAwarded(
        Number(result.totalStampsAwarded ?? 0)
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

  // Update allowance values without changing reward-card stamps.
  function updateCustomerStamps(
    customerId: string,
    available: number,
    allowance?: number,
    used?: number
  ) {
    setData((current) => ({
      ...current,
      customers: current.customers.map((customer) =>
        customer.id === customerId
          ? {
              ...customer,
              stamps: available,
              available,
              ...(allowance !== undefined
                ? { allowance }
                : {}),
              ...(used !== undefined ? { used } : {}),
            }
          : customer
      ),
    }));
  }

  // Update reward-card stamps without changing allowance or used stamps.
  function updateCustomerCardStamps(
    customerId: string,
    cardStamps: number
  ) {
    setData((current) => ({
      ...current,
      customers: current.customers.map((customer) =>
        customer.id === customerId
          ? {
              ...customer,
              cardStamps,
              cardStampTarget: REWARD_CARD_TARGET,
              cardStampsNeedsMigration: false,
            }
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

  const totalAllowance = loyaltyCustomers.reduce(
    (total, customer) =>
      total + (typeof customer.allowance === "number" ? customer.allowance : 0),
    0
  );

  const totalUsed = loyaltyCustomers.reduce(
    (total, customer) =>
      total + (typeof customer.used === "number" ? customer.used : 0),
    0
  );

  const totalAvailable = loyaltyCustomers.reduce(
    (total, customer) =>
      total + (typeof customer.available === "number" ? customer.available : 0),
    0
  );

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

  const customersNeedingMigration = loyaltyCustomers.filter(
    (customer) =>
      customer.needsMigration || customer.cardStampsNeedsMigration
  ).length;

  const recentStamps = data.activity.filter(
    (item) => item.event_type === "stamp_awarded"
  ).length;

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
                label="LOYALTY CUSTOMERS"
                value={totalCustomers}
              />

              <StatCard
                label="TOTAL STAMP ALLOWANCE"
                value={totalAllowance}
              />

              <StatCard
                label="ALLOWANCE STAMPS USED"
                value={totalUsed}
              />

              <StatCard
                label="ALLOWANCE STAMPS AVAILABLE"
                value={totalAvailable}
              />

              <StatCard
                label="REWARD CARD STAMPS"
                value={totalCardStamps}
              />

              <StatCard
                label="TOTAL STAMPS AWARDED"
                value={totalStampsAwarded}
              />

              <StatCard
                label="TOTAL QR SCANS"
                value={totalQrScans}
              />

              <StatCard
                label="REWARDS UNLOCKED"
                value={rewardsUnlocked}
              />

              <StatCard
                label="CUSTOMERS NEEDING MIGRATION"
                value={customersNeedingMigration}
              />

              <StatCard
                label="RECENT STAMPS"
                value={recentStamps}
              />
            </section>

            {/* CUSTOMER ENGAGEMENT REPORTING */}
            <section style={styles.reportingSection}>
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
                {periodDescription()}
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
            <WalletAnalytics customers={data.customers} />

            {/* STAFF ACTIVITY HISTORY */}
            <StaffActivityHistory customers={data.customers} />

            {/* BIRTHDAY INSIGHTS */}
            <BirthdayInsights customers={loyaltyCustomers} />

            {/* BIRTHDAY MANAGEMENT */}
            <BirthdayManagement
              customers={loyaltyCustomers}
              onUpdated={updateCustomerBirthday}
            />

            {/* CUSTOMER STAMP MANAGEMENT */}
            <CustomerStampManagement
              customers={loyaltyCustomers}
              onUpdated={updateCustomerStamps}
              onCardStampsUpdated={updateCustomerCardStamps}
            />

            {/* LOYALTY & REWARDS MANAGEMENT */}
            <div style={{ marginTop: "24px" }}>
              <LoyaltyRewardsManagement />
            </div>

            {/* STAFF MANAGEMENT */}
            <StaffManagement />

            {/* REFLEX TAP CHALLENGE */}
            <ReflexTapManagement />

            {/* SPIN THE WHEEL */}
            <SpinWheelManagement />

            {/* CUSTOMER OVERVIEW */}
            <section style={styles.section}>
              <div style={styles.sectionHeader}>
                <h2 style={styles.sectionTitle}>
                  CUSTOMER OVERVIEW
                </h2>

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
                      <th style={styles.th}>ALLOWANCE</th>
                      <th style={styles.th}>USED</th>
                      <th style={styles.th}>AVAILABLE</th>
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
                            {typeof customer.allowance === "number"
                              ? customer.allowance
                              : "—"}
                          </td>

                          <td style={styles.td}>
                            {typeof customer.used === "number"
                              ? customer.used
                              : "—"}
                          </td>

                          <td style={styles.td}>
                            {typeof customer.available === "number"
                              ? customer.available
                              : "—"}
                          </td>

                          <td style={styles.td}>
                            {typeof customer.cardStamps === "number"
                              ? `${customer.cardStamps} / ${cardTarget ?? "—"}`
                              : "—"}
                          </td>

                          <td style={styles.td}>
                            <span
                              style={
                                customer.needsMigration ||
                                customer.cardStampsNeedsMigration
                                  ? styles.scanned
                                  : rewardUnlocked
                                    ? styles.reward
                                    : styles.active
                              }
                            >
                              {customer.needsMigration ||
                              customer.cardStampsNeedsMigration
                                ? "NEEDS MIGRATION"
                                : rewardUnlocked
                                  ? "REWARD UNLOCKED"
                                  : "ACTIVE"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}

                    {loyaltyCustomers.length === 0 && (
                      <tr>
                        <td style={styles.empty} colSpan={7}>
                          No loyalty customers found yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* RECENT ACTIVITY */}
            <section style={styles.section}>
              <div style={styles.sectionHeader}>
                <h2 style={styles.sectionTitle}>
                  RECENT LOYALTY ACTIVITY
                </h2>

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
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div style={styles.statCard}>
      <div style={styles.statLabel}>{label}</div>

      <div style={styles.statValue}>
        {value.toLocaleString("en-GB")}
      </div>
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
  const chartHeight = 230;
  const left = 45;
  const right = 12;
  const top = 18;
  const bottom = 42;

  const plotWidth = chartWidth - left - right;
  const plotHeight = chartHeight - top - bottom;

  const slotWidth = data.length > 0
    ? plotWidth / data.length
    : plotWidth;

  const barWidth = Math.max(
    3,
    Math.min(24, slotWidth * 0.62)
  );

  const labelInterval =
    data.length > 20 ? 5 : data.length > 12 ? 2 : 1;

  const midValue = Math.ceil(maxValue / 2);

  return (
    <div style={styles.chartCard}>
      <div style={styles.chartHeading}>
        <div>
          <h3 style={styles.chartTitle}>{title}</h3>
          <p style={styles.chartDescription}>{description}</p>
        </div>

        <div style={styles.chartTotal}>
          {values.reduce((sum, value) => sum + value, 0)}
        </div>
      </div>
            <div style={styles.chartScroller}>
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          width="100%"
          role="img"
          aria-label={`${title} activity bar chart`}
          style={styles.chartSvg}
        >
          {[0, midValue, maxValue].map((value, index) => {
            const y = top + plotHeight -
              (value / maxValue) * plotHeight;

            return (
              <g key={index}>
                <line
                  x1={left}
                  y1={y}
                  x2={chartWidth - right}
                  y2={y}
                  stroke="#e5e5e5"
                  strokeWidth="1"
                />

                <text
                  x={left - 9}
                  y={y + 4}
                  fontSize="11"
                  textAnchor="end"
                  fill="#777"
                >
                  {value}
                </text>
              </g>
            );
          })}

          {data.map((item, index) => {
            const value = item[dataKey];

            const barHeight =
              (value / maxValue) * plotHeight;

            const x =
              left +
              index * slotWidth +
              (slotWidth - barWidth) / 2;

            const y =
              top + plotHeight - barHeight;

            const showLabel =
              index % labelInterval === 0 ||
              index === data.length - 1;

            return (
              <g key={`${item.label}-${index}`}>
                <rect
                  x={x}
                  y={value > 0 ? y : top + plotHeight - 2}
                  width={barWidth}
                  height={value > 0 ? barHeight : 2}
                  rx="2"
                  fill="#B4FF00"
                />

                {showLabel && (
                  <text
                    x={x + barWidth / 2}
                    y={chartHeight - 12}
                    fontSize="10"
                    textAnchor="middle"
                    fill="#777"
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
    gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))",
    gap: "12px",
    marginBottom: "45px",
  },
  statCard: {
    background: "#111",
    color: "#fff",
    padding: "20px",
    borderRadius: "9px",
    minHeight: "100px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
  },
  statLabel: {
    fontSize: "9px",
    color: "#aaa",
    fontWeight: 900,
    letterSpacing: "1px",
  },
  statValue: {
    fontSize: "30px",
    color: "#B4FF00",
    fontWeight: 950,
    marginTop: "15px",
  },
  reportingSection: {
    background: "#fff",
    border: "2px solid #111",
    borderRadius: "12px",
    padding: "24px",
    marginBottom: "40px",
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
    fontSize: "12px",
    margin: "8px 0 0",
    lineHeight: 1.5,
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
    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
    gap: "10px",
    marginBottom: "20px",
  },
  engagementCard: {
    background: "#f4f4f1",
    border: "1px solid #ddd",
    borderRadius: "8px",
    padding: "15px",
  },
  engagementLabel: {
    fontSize: "9px",
    color: "#666",
    fontWeight: 950,
    letterSpacing: "1px",
  },
  engagementValue: {
    fontSize: "25px",
    fontWeight: 950,
    margin: "10px 0 5px",
  },
  engagementDescription: {
    fontSize: "10px",
    color: "#888",
    lineHeight: 1.4,
  },
  charts: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 430px), 1fr))",
    gap: "15px",
  },
  chartCard: {
    border: "1px solid #ddd",
    borderRadius: "10px",
    padding: "16px",
    minWidth: 0,
    background: "#fff",
    marginTop: "24px",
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
