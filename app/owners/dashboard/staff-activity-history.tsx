
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Customer = {
  id: string;
  name: string;
  email: string;
};

type StaffAccount = {
  staff_id: number;
  location: string | null;
  is_active: boolean;
};

type StaffActivity = {
  id: string;
  staff_id: number;
  customer_id: string;
  action_type: string;
  amount_pence: number | null;
  balance_after_pence: number | null;
  location: string | null;
  details: {
    stamps?: number;
    event_type?: string;
    description?: string;
    transaction_type?: string;
  } | null;
  source_event_id: string | null;
  created_at: string;
};

type Props = {
  customers: Customer[];
};

const styles: Record<string, React.CSSProperties> = {
  section: {
    background: "#fff",
    border: "2px solid #111",
    borderRadius: "14px",
    padding: "25px",
    marginBottom: "45px",
    boxSizing: "border-box",
    minWidth: 0,
    width: "100%",
  },

  eyebrow: {
    color: "#398900",
    fontSize: "11px",
    fontWeight: 950,
    letterSpacing: "2px",
    margin: "0 0 9px",
  },

  heading: {
    fontSize: "clamp(23px, 4vw, 34px)",
    fontWeight: 950,
    letterSpacing: "-1px",
    margin: "0 0 9px",
  },

  description: {
    color: "#666",
    fontSize: "13px",
    lineHeight: 1.6,
    margin: "0 0 24px",
  },

  summaryGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
    gap: "10px",
    marginBottom: "22px",
    minWidth: 0,
  },

  summaryCard: {
    background: "#111",
    color: "#fff",
    borderRadius: "9px",
    padding: "17px",
    minWidth: 0,
    boxSizing: "border-box",
  },

  summaryLabel: {
    color: "#B4FF00",
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "1px",
  },

  summaryValue: {
    fontSize: "27px",
    fontWeight: 950,
    marginTop: "9px",
    overflowWrap: "anywhere",
  },

  filters: {
    display: "grid",
    gridTemplateColumns:
      "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
    gap: "12px",
    marginBottom: "18px",
    padding: "17px",
    background: "#f5f5f2",
    borderRadius: "9px",
    width: "100%",
    boxSizing: "border-box",
    minWidth: 0,
  },

  field: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    minWidth: 0,
    width: "100%",
    boxSizing: "border-box",
  },

  label: {
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "1px",
    color: "#555",
  },

  input: {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    display: "block",
    boxSizing: "border-box",
    minHeight: "42px",
    padding: "10px",
    border: "1px solid #ccc",
    borderRadius: "6px",
    background: "#fff",
    color: "#111",
    fontSize: "12px",
  },

  // MOBILE-SAFE DATE INPUTS
  dateInput: {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    display: "block",
    boxSizing: "border-box",
    minHeight: "42px",
    padding: "10px",
    border: "1px solid #ccc",
    borderRadius: "6px",
    background: "#fff",
    color: "#111",
    fontSize: "12px",
    WebkitAppearance: "none",
    appearance: "none",
    overflow: "hidden",
  },

  select: {
    width: "100%",
    maxWidth: "100%",
    minWidth: 0,
    display: "block",
    boxSizing: "border-box",
    minHeight: "42px",
    padding: "10px 38px 10px 12px",
    border: "1px solid #ccc",
    borderRadius: "6px",
    backgroundColor: "#fff",
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23111' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
    backgroundRepeat: "no-repeat",
    backgroundPosition: "right 13px center",
    backgroundSize: "14px",
    color: "#111",
    fontSize: "12px",
    appearance: "none",
    WebkitAppearance: "none",
    cursor: "pointer",
  },

  toolbar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    flexWrap: "wrap",
    marginBottom: "12px",
  },

  count: {
    fontSize: "11px",
    color: "#666",
    fontWeight: 800,
  },

  button: {
    background: "#111",
    color: "#B4FF00",
    border: 0,
    borderRadius: "6px",
    padding: "11px 15px",
    fontSize: "10px",
    fontWeight: 900,
    cursor: "pointer",
  },

  tableWrap: {
    width: "100%",
    maxWidth: "100%",
    overflowX: "auto",
    border: "1px solid #ddd",
    borderRadius: "9px",
    boxSizing: "border-box",
  },

  table: {
    width: "100%",
    minWidth: "850px",
    borderCollapse: "collapse",
  },

  th: {
    background: "#111",
    color: "#B4FF00",
    padding: "13px 12px",
    textAlign: "left",
    fontSize: "10px",
    letterSpacing: "0.7px",
    whiteSpace: "nowrap",
  },

  td: {
    padding: "13px 12px",
    borderBottom: "1px solid #eee",
    fontSize: "12px",
    verticalAlign: "top",
  },

  muted: {
    display: "block",
    color: "#888",
    fontSize: "10px",
    marginTop: "4px",
    overflowWrap: "anywhere",
  },

  status: {
    display: "inline-block",
    padding: "6px 9px",
    borderRadius: "20px",
    fontSize: "9px",
    fontWeight: 900,
    background: "#e8f8d8",
    color: "#286000",
    whiteSpace: "nowrap",
  },

  empty: {
    padding: "30px",
    textAlign: "center",
    color: "#777",
    fontSize: "13px",
  },

  message: {
    padding: "22px",
    background: "#f5f5f2",
    borderRadius: "8px",
    textAlign: "center",
    fontSize: "13px",
    color: "#555",
  },

  error: {
    padding: "18px",
    background: "#fff0f0",
    border: "1px solid #d99",
    borderRadius: "8px",
    color: "#a00",
    fontSize: "13px",
  },
};

function formatDate(value: string) {
  return new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatMoney(value: number | null) {
  if (value === null || value === undefined) return "—";

  return (value / 100).toLocaleString("en-GB", {
    style: "currency",
    currency: "GBP",
  });
}

function getActionLabel(action: string) {
  const labels: Record<string, string> = {
    wallet_top_up: "WALLET TOP-UP",
    wallet_spending: "WALLET SPENDING",
    stamp_awarded: "STAMP AWARDED",
    reward_unlocked: "REWARD UNLOCKED",
    reward_redeemed: "REWARD REDEEMED",
  };

  return labels[action] || action.replace(/_/g, " ").toUpperCase();
}

export default function StaffActivityHistory({ customers }: Props) {
  const [activity, setActivity] = useState<StaffActivity[]>([]);
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [staffFilter, setStaffFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [customerFilter, setCustomerFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const loadActivity = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch("/api/owners-staff-activity", {
        cache: "no-store",
      });

      if (response.status === 401) {
        window.location.href = "/owners";
        return;
      }

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to load staff activity"
        );
      }

      setActivity(result.activity || []);
      setStaff(result.staff || []);
    } catch (err) {
      console.error("Staff activity loading error:", err);
      setError("Unable to load staff activity. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);

  const customerMap = useMemo(() => {
    const map = new Map<string, Customer>();

    customers.forEach((customer) => {
      map.set(customer.id, customer);
    });

    return map;
  }, [customers]);

  const locations = [
    "Liverpool · Fazakerley",
    "Liverpool · Crosby",
    "Birmingham · Oldbury",
  ];

  const filteredActivity = useMemo(() => {
    const search = customerFilter.trim().toLowerCase();

    return activity.filter((item) => {
      if (
        staffFilter !== "all" &&
        String(item.staff_id) !== staffFilter
      ) {
        return false;
      }

      if (
        locationFilter !== "all" &&
        item.location !== locationFilter
      ) {
        return false;
      }

      if (
        actionFilter !== "all" &&
        item.action_type !== actionFilter
      ) {
        return false;
      }

      const customer = customerMap.get(item.customer_id);

      if (search) {
        const searchableText = [
          item.customer_id,
          customer?.name || "",
          customer?.email || "",
        ]
          .join(" ")
          .toLowerCase();

        if (!searchableText.includes(search)) return false;
      }

      const recordDate = new Date(item.created_at);

      if (dateFrom) {
        const start = new Date(`${dateFrom}T00:00:00`);
        if (recordDate < start) return false;
      }

      if (dateTo) {
        const end = new Date(`${dateTo}T23:59:59.999`);
        if (recordDate > end) return false;
      }

      return true;
    });
  }, [
    activity,
    staffFilter,
    locationFilter,
    actionFilter,
    customerFilter,
    dateFrom,
    dateTo,
    customerMap,
  ]);

  const walletTopUps = filteredActivity
    .filter((item) => item.action_type === "wallet_top_up")
    .reduce((total, item) => total + (item.amount_pence || 0), 0);

  const walletSpending = filteredActivity
    .filter((item) => item.action_type === "wallet_spending")
    .reduce((total, item) => total + (item.amount_pence || 0), 0);

  const stampsAwarded = filteredActivity.filter(
    (item) => item.action_type === "stamp_awarded"
  ).length;

  function resetFilters() {
    setStaffFilter("all");
    setLocationFilter("all");
    setCustomerFilter("");
    setActionFilter("all");
    setDateFrom("");
    setDateTo("");
  }

  return (
    <section style={styles.section}>
      <p style={styles.eyebrow}>STAFF ACCOUNTABILITY</p>

      <h2 style={styles.heading}>STAFF ACTIVITY HISTORY.</h2>

      <p style={styles.description}>
        A record of wallet transactions, loyalty stamps and rewards
        performed by your team. Every entry includes the staff member
        and their assigned location.
      </p>

      {loading ? (
        <div style={styles.message}>
          LOADING STAFF ACTIVITY...
        </div>
      ) : error ? (
        <div style={styles.error}>
          {error}
          <button
            style={{ ...styles.button, display: "block", marginTop: 12 }}
            onClick={() => void loadActivity()}
          >
            TRY AGAIN
          </button>
        </div>
      ) : (
        <>
          <div style={styles.summaryGrid}>
            <div style={styles.summaryCard}>
              <div style={styles.summaryLabel}>ACTIVITY RECORDS</div>
              <div style={styles.summaryValue}>
                {filteredActivity.length.toLocaleString("en-GB")}
              </div>
            </div>

            <div style={styles.summaryCard}>
              <div style={styles.summaryLabel}>WALLET TOP-UPS</div>
              <div style={styles.summaryValue}>
                {formatMoney(walletTopUps)}
              </div>
            </div>

            <div style={styles.summaryCard}>
              <div style={styles.summaryLabel}>WALLET SPENDING</div>
              <div style={styles.summaryValue}>
                {formatMoney(walletSpending)}
              </div>
            </div>

            <div style={styles.summaryCard}>
              <div style={styles.summaryLabel}>STAMPS AWARDED</div>
              <div style={styles.summaryValue}>
                {stampsAwarded.toLocaleString("en-GB")}
              </div>
            </div>
          </div>

          <div style={styles.filters}>
            <div style={styles.field}>
              <label style={styles.label}>STAFF MEMBER</label>
              <select
                style={styles.select}
                value={staffFilter}
                onChange={(event) => setStaffFilter(event.target.value)}
              >
                <option value="all">All staff</option>
                {staff.map((person) => (
                  <option
                    key={person.staff_id}
                    value={String(person.staff_id)}
                  >
                    Staff {person.staff_id}
                    {!person.is_active ? " (Inactive)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div style={styles.field}>
              <label style={styles.label}>LOCATION</label>
              <select
                style={styles.select}
                value={locationFilter}
                onChange={(event) => setLocationFilter(event.target.value)}
              >
                <option value="all">All locations</option>
                {locations.map((location) => (
                  <option key={location} value={location}>
                    {location}
                  </option>
                ))}
              </select>
            </div>

            <div style={styles.field}>
              <label style={styles.label}>ACTION TYPE</label>
              <select
                style={styles.select}
                value={actionFilter}
                onChange={(event) => setActionFilter(event.target.value)}
              >
                <option value="all">All actions</option>
                <option value="wallet_top_up">Wallet top-up</option>
                <option value="wallet_spending">Wallet spending</option>
                <option value="stamp_awarded">Stamp awarded</option>
                <option value="reward_unlocked">Reward unlocked</option>
                <option value="reward_redeemed">Reward redeemed</option>
              </select>
            </div>

            <div style={styles.field}>
              <label style={styles.label}>CUSTOMER SEARCH</label>
              <input
                style={styles.input}
                type="search"
                placeholder="Name, email or customer ID"
                value={customerFilter}
                onChange={(event) => setCustomerFilter(event.target.value)}
              />
            </div>

            <div style={styles.field}>
              <label style={styles.label}>FROM DATE</label>
              <input
                style={styles.dateInput}
                type="date"
                value={dateFrom}
                onChange={(event) => setDateFrom(event.target.value)}
              />
            </div>

            <div style={styles.field}>
              <label style={styles.label}>TO DATE</label>
              <input
                style={styles.dateInput}
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(event) => setDateTo(event.target.value)}
              />
            </div>
          </div>

          <div style={styles.toolbar}>
            <span style={styles.count}>
              SHOWING {filteredActivity.length} OF {activity.length} RECORDS
              {" · "}LATEST 500 AVAILABLE
            </span>

            <div style={{ display: "flex", gap: 8 }}>
              <button style={styles.button} onClick={resetFilters}>
                CLEAR FILTERS
              </button>

              <button
                style={styles.button}
                onClick={() => void loadActivity()}
              >
                REFRESH ↻
              </button>
            </div>
          </div>

          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>DATE & TIME</th>
                  <th style={styles.th}>STAFF</th>
                  <th style={styles.th}>CUSTOMER</th>
                  <th style={styles.th}>ACTION</th>
                  <th style={styles.th}>AMOUNT</th>
                  <th style={styles.th}>BALANCE AFTER</th>
                  <th style={styles.th}>LOCATION</th>
                </tr>
              </thead>

              <tbody>
                {filteredActivity.map((item) => {
                  const customer = customerMap.get(item.customer_id);

                  return (
                    <tr key={item.id}>
                      <td style={styles.td}>
                        {formatDate(item.created_at)}
                      </td>

                      <td style={styles.td}>
                        <strong>#{item.staff_id}</strong>
                      </td>

                      <td style={styles.td}>
                        <strong>
                          {customer?.name || "Customer"}
                        </strong>

                        <span style={styles.muted}>
                          {customer?.email || item.customer_id}
                        </span>
                      </td>

                      <td style={styles.td}>
                        <span style={styles.status}>
                          {getActionLabel(item.action_type)}
                        </span>

                        {item.action_type === "stamp_awarded" &&
                          item.details?.stamps !== undefined && (
                            <span style={styles.muted}>
                              Stamp total: {item.details.stamps} / 6
                            </span>
                          )}

                        {item.details?.description && (
                          <span style={styles.muted}>
                            {item.details.description}
                          </span>
                        )}
                      </td>

                      <td style={styles.td}>
                        {formatMoney(item.amount_pence)}
                      </td>

                      <td style={styles.td}>
                        {formatMoney(item.balance_after_pence)}
                      </td>

                      <td style={styles.td}>
                        {item.location || "—"}
                      </td>
                    </tr>
                  );
                })}

                {filteredActivity.length === 0 && (
                  <tr>
                    <td style={styles.empty} colSpan={7}>
                      No staff activity matches these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
