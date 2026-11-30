
"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";

type Customer = {
  id: string;
  name: string;
  email: string;
};

type WalletSummary = {
  totalBalancePence: number;
  lifetimeTopUpsPence: number;
  lifetimeSpendingPence: number;
  totalTransactions: number;
  creditTransactions: number;
  debitTransactions: number;
  customersWithWallets: number;
  customersWithPositiveBalance: number;
  averageBalancePence: number;
};

type MonthlyActivity = {
  label: string;
  topUpsPence: number;
  spendingPence: number;
  transactions: number;
};

type WalletTransaction = {
  id: string | number;
  customer_id: string;
  transaction_type: string;
  amount_pence: number | string;
  balance_after_pence: number | string;
  description: string | null;
  reference: string | null;
  created_at: string;
};

type CustomerBalance = {
  customerId: string;
  balancePence: number;
};

type CustomerSpending = {
  customerId: string;
  spendingPence: number;
};

type CustomerTopUp = {
  customerId: string;
  topUpsPence: number;
};

type WalletAnalyticsData = {
  summary: WalletSummary;
  topBalances: CustomerBalance[];
  topSpenders: CustomerSpending[];
  topUpCustomers: CustomerTopUp[];
  monthlyActivity: MonthlyActivity[];
  recentTransactions: WalletTransaction[];
  updatedAt: string;
};

function money(pence: number | string) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format((Number(pence) || 0) / 100);
}

function formatDate(date: string) {
  return new Date(date).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function WalletAnalytics({
  customers,
}: {
  customers: Customer[];
}) {
  const [data, setData] =
    useState<WalletAnalyticsData | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadAnalytics() {
    try {
      setLoading(true);
      setError("");

      const response = await fetch(
        "/api/owners-wallet-analytics",
        {
          cache: "no-store",
        }
      );

      if (response.status === 401) {
        window.location.href = "/owners";
        return;
      }

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to load wallet analytics"
        );
      }

      setData(result);
    } catch (err) {
      console.error("Wallet analytics error:", err);

      setError(
        "Unable to load wallet analytics. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAnalytics();
  }, []);

  const customerLookup = new Map(
    customers.map((customer) => [
      customer.id,
      customer,
    ])
  );

  function customerName(customerId: string) {
    const customer = customerLookup.get(customerId);

    return customer?.name || "Customer";
  }

  function customerEmail(customerId: string) {
    return (
      customerLookup.get(customerId)?.email || ""
    );
  }

  const maxMonthlyValue = Math.max(
    1,
    ...(data?.monthlyActivity || []).flatMap((item) => [
      item.topUpsPence,
      item.spendingPence,
    ])
  );

  return (
    <section style={styles.section}>
      <div style={styles.header}>
        <div>
          <p style={styles.eyebrow}>
            MONEY IN. MONEY OUT.
          </p>

          <h2 style={styles.title}>
            WALLET ANALYTICS.
          </h2>

          <p style={styles.description}>
            A complete financial overview of customer wallets,
            top-ups and spending.
          </p>
        </div>

        <button
          type="button"
          style={styles.refresh}
          onClick={loadAnalytics}
          disabled={loading}
        >
          {loading ? "LOADING..." : "REFRESH ↻"}
        </button>
      </div>

      {loading && !data ? (
        <div style={styles.message}>
          LOADING WALLET ANALYTICS...
        </div>
      ) : error && !data ? (
        <div style={styles.error}>
          {error}

          <button
            type="button"
            style={styles.retry}
            onClick={loadAnalytics}
          >
            TRY AGAIN
          </button>
        </div>
      ) : data ? (
        <>
          {/* FINANCIAL SUMMARY */}
          <div style={styles.stats}>
            <WalletStat
              label="TOTAL WALLET BALANCE"
              value={money(
                data.summary.totalBalancePence
              )}
              description="Money currently held in customer wallets"
              featured
            />

            <WalletStat
              label="LIFETIME TOP-UPS"
              value={money(
                data.summary.lifetimeTopUpsPence
              )}
              description={`${data.summary.creditTransactions.toLocaleString("en-GB")} credit transactions`}
            />

            <WalletStat
              label="LIFETIME SPENDING"
              value={money(
                data.summary.lifetimeSpendingPence
              )}
              description={`${data.summary.debitTransactions.toLocaleString("en-GB")} debit transactions`}
            />

            <WalletStat
              label="TOTAL TRANSACTIONS"
              value={data.summary.totalTransactions.toLocaleString(
                "en-GB"
              )}
              description="All recorded wallet transactions"
            />

            <WalletStat
              label="ACTIVE WALLETS"
              value={data.summary.customersWithPositiveBalance.toLocaleString(
                "en-GB"
              )}
              description="Customers with a positive balance"
            />

            <WalletStat
              label="AVERAGE WALLET BALANCE"
              value={money(
                data.summary.averageBalancePence
              )}
              description="Average across recorded wallet accounts"
            />
          </div>

          {/* ADDITIONAL ACCOUNT FIGURES */}
          <div style={styles.secondaryStats}>
            <div style={styles.secondaryCard}>
              <span style={styles.secondaryLabel}>
                TOTAL WALLET ACCOUNTS
              </span>

              <strong style={styles.secondaryValue}>
                {data.summary.customersWithWallets.toLocaleString(
                  "en-GB"
                )}
              </strong>
            </div>

            <div style={styles.secondaryCard}>
              <span style={styles.secondaryLabel}>
                TOTAL CREDIT TRANSACTIONS
              </span>

              <strong style={styles.secondaryValue}>
                {data.summary.creditTransactions.toLocaleString(
                  "en-GB"
                )}
              </strong>
            </div>

            <div style={styles.secondaryCard}>
              <span style={styles.secondaryLabel}>
                TOTAL DEBIT TRANSACTIONS
              </span>

              <strong style={styles.secondaryValue}>
                {data.summary.debitTransactions.toLocaleString(
                  "en-GB"
                )}
              </strong>
            </div>
          </div>

          {/* MONTHLY ACTIVITY */}
          <div style={styles.panel}>
            <div style={styles.panelHeader}>
              <div>
                <h3 style={styles.panelTitle}>
                  MONTHLY WALLET ACTIVITY
                </h3>

                <p style={styles.panelDescription}>
                  Top-ups compared with customer spending over
                  the last 12 months.
                </p>
              </div>
            </div>

            <div style={styles.legend}>
              <span style={styles.legendItem}>
                <span
                  style={{
                    ...styles.legendDot,
                    background: "#B4FF00",
                  }}
                />
                TOP-UPS
              </span>

              <span style={styles.legendItem}>
                <span
                  style={{
                    ...styles.legendDot,
                    background: "#777",
                  }}
                />
                SPENDING
              </span>
            </div>

            <div style={styles.monthlyScroll}>
              <div style={styles.monthlyList}>
                {data.monthlyActivity.map((month) => (
                  <div
                    key={month.label}
                    style={styles.monthRow}
                  >
                    <div style={styles.monthLabel}>
                      {month.label}
                    </div>

                    <div style={styles.barGroup}>
                      <div style={styles.barTrack}>
                        <div
                          style={{
                            ...styles.bar,
                            width: `${(month.topUpsPence / maxMonthlyValue) * 100}%`,
                            background: "#B4FF00",
                          }}
                        />
                      </div>

                      <div style={styles.barTrack}>
                        <div
                          style={{
                            ...styles.bar,
                            width: `${(month.spendingPence / maxMonthlyValue) * 100}%`,
                            background: "#777",
                          }}
                        />
                      </div>
                    </div>

                    <div style={styles.monthValues}>
                      <span>
                        {money(month.topUpsPence)}
                      </span>

                      <span>
                        {money(month.spendingPence)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <p style={styles.swipeHint}>
              SWIPE LEFT OR RIGHT TO VIEW ALL FIGURES →
            </p>
          </div>

          {/* TOP CUSTOMERS */}
          <div style={styles.customerGrid}>
            <CustomerRanking
              title="HIGHEST WALLET BALANCES"
              description="Customers with the most money currently held."
              rows={data.topBalances.map((item) => ({
                customerId: item.customerId,
                amount: item.balancePence,
              }))}
              formatAmount={money}
              getName={customerName}
              getEmail={customerEmail}
            />

            <CustomerRanking
              title="TOP SPENDERS"
              description="Customers ranked by lifetime wallet spending."
              rows={data.topSpenders.map((item) => ({
                customerId: item.customerId,
                amount: item.spendingPence,
              }))}
              formatAmount={money}
              getName={customerName}
              getEmail={customerEmail}
            />

            <CustomerRanking
              title="TOP WALLET TOP-UPS"
              description="Customers ranked by lifetime wallet top-ups."
              rows={data.topUpCustomers.map((item) => ({
                customerId: item.customerId,
                amount: item.topUpsPence,
              }))}
              formatAmount={money}
              getName={customerName}
              getEmail={customerEmail}
            />
          </div>

          {/* RECENT TRANSACTIONS */}
          <div style={styles.panel}>
            <div style={styles.panelHeader}>
              <div>
                <h3 style={styles.panelTitle}>
                  RECENT WALLET TRANSACTIONS
                </h3>

                <p style={styles.panelDescription}>
                  Latest 100 recorded wallet transactions.
                </p>
              </div>

              <span style={styles.transactionCount}>
                {data.recentTransactions.length} RECORDS
              </span>
            </div>

            <div style={styles.tableWrap}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>CUSTOMER</th>
                    <th style={styles.th}>TYPE</th>
                    <th style={styles.th}>AMOUNT</th>
                    <th style={styles.th}>BALANCE AFTER</th>
                    <th style={styles.th}>DESCRIPTION</th>
                    <th style={styles.th}>DATE</th>
                  </tr>
                </thead>

                <tbody>
                  {data.recentTransactions.map(
                    (transaction) => {
                      const isCredit =
                        transaction.transaction_type === "credit";

                      return (
                        <tr key={transaction.id}>
                          <td style={styles.td}>
                            <strong>
                              {customerName(
                                transaction.customer_id
                              )}
                            </strong>

                            <div style={styles.email}>
                              {customerEmail(
                                transaction.customer_id
                              )}
                            </div>
                          </td>

                          <td style={styles.td}>
                            <span
                              style={
                                isCredit
                                  ? styles.credit
                                  : styles.debit
                              }
                            >
                              {isCredit ? "TOP-UP" : "SPENDING"}
                            </span>
                          </td>

                          <td
                            style={{
                              ...styles.td,
                              fontWeight: 900,
                              color: isCredit
                                ? "#277600"
                                : "#a12b2b",
                            }}
                          >
                            {isCredit ? "+" : "−"}
                            {money(transaction.amount_pence)}
                          </td>

                          <td style={styles.td}>
                            {money(
                              transaction.balance_after_pence
                            )}
                          </td>

                          <td style={styles.td}>
                            {transaction.description || "—"}
                          </td>

                          <td style={styles.td}>
                            {formatDate(transaction.created_at)}
                          </td>
                        </tr>
                      );
                    }
                  )}

                  {data.recentTransactions.length === 0 && (
                    <tr>
                      <td style={styles.empty} colSpan={6}>
                        No wallet transactions recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <p style={styles.updated}>
            LAST UPDATED: {formatDate(data.updatedAt)}
          </p>
        </>
      ) : null}
    </section>
  );
}

function WalletStat({
  label,
  value,
  description,
  featured = false,
}: {
  label: string;
  value: string;
  description: string;
  featured?: boolean;
}) {
  return (
    <div
      style={{
        ...styles.statCard,
        ...(featured ? styles.featuredCard : {}),
      }}
    >
      <div style={styles.statLabel}>{label}</div>

      <div style={styles.statValue}>{value}</div>

      <div style={styles.statDescription}>
        {description}
      </div>
    </div>
  );
}

function CustomerRanking({
  title,
  description,
  rows,
  formatAmount,
  getName,
  getEmail,
}: {
  title: string;
  description: string;
  rows: Array<{
    customerId: string;
    amount: number;
  }>;
  formatAmount: (amount: number) => string;
  getName: (customerId: string) => string;
  getEmail: (customerId: string) => string;
}) {
  return (
    <div style={styles.rankingCard}>
      <h3 style={styles.panelTitle}>{title}</h3>

      <p style={styles.panelDescription}>
        {description}
      </p>

      <div style={styles.rankingList}>
        {rows.map((row, index) => (
          <div
            key={row.customerId}
            style={styles.rankingRow}
          >
            <div style={styles.rankNumber}>
              {index + 1}
            </div>

            <div style={styles.rankCustomer}>
              <strong>{getName(row.customerId)}</strong>

              <span>{getEmail(row.customerId)}</span>
            </div>

            <strong style={styles.rankAmount}>
              {formatAmount(row.amount)}
            </strong>
          </div>
        ))}

        {rows.length === 0 && (
          <p style={styles.emptyRanking}>
            No customer data available yet.
          </p>
        )}
      </div>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  section: {
    margin: "55px 0",
    padding: "35px",
    background: "#fff",
    borderRadius: "16px",
    border: "1px solid #dedbd6",
    color: "#111",
    minWidth: 0,
    maxWidth: "100%",
    boxSizing: "border-box",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "20px",
    flexWrap: "wrap",
    marginBottom: "30px",
  },
  eyebrow: {
    fontSize: "11px",
    fontWeight: 900,
    letterSpacing: "3px",
    color: "#438c00",
    margin: "0 0 10px",
  },
  title: {
    fontSize: "clamp(26px, 4vw, 42px)",
    letterSpacing: "-1.5px",
    fontWeight: 950,
    margin: "0 0 10px",
  },
  description: {
    fontSize: "14px",
    color: "#666",
    lineHeight: 1.6,
    margin: 0,
  },
  refresh: {
    background: "#111",
    color: "#B4FF00",
    border: "0",
    borderRadius: "7px",
    padding: "13px 18px",
    fontSize: "11px",
    fontWeight: 900,
    cursor: "pointer",
  },
  message: {
    padding: "35px",
    textAlign: "center",
    fontWeight: 900,
    letterSpacing: "1px",
    background: "#f4f4f0",
    borderRadius: "10px",
  },
  error: {
    padding: "25px",
    background: "#fff0f0",
    color: "#a12b2b",
    borderRadius: "10px",
    fontWeight: 800,
  },
  retry: {
    display: "block",
    marginTop: "15px",
    padding: "10px 15px",
    border: "0",
    background: "#111",
    color: "#B4FF00",
    borderRadius: "6px",
    fontWeight: 900,
    cursor: "pointer",
  },
  stats: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
    gap: "12px",
    marginBottom: "15px",
  },
  statCard: {
    background: "#171717",
    color: "#fff",
    padding: "22px 18px",
    borderRadius: "10px",
    borderBottom: "4px solid #B4FF00",
    minWidth: 0,
  },
  featuredCard: {
    background: "#B4FF00",
    color: "#111",
    borderBottom: "4px solid #111",
  },
  statLabel: {
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "1px",
    lineHeight: 1.5,
    color: "#B4FF00",
  },
  statValue: {
    fontSize: "clamp(23px, 3vw, 32px)",
    fontWeight: 950,
    letterSpacing: "-1px",
    margin: "12px 0 8px",
    overflowWrap: "anywhere",
  },
  statDescription: {
    color: "#ccc",
    fontSize: "11px",
    lineHeight: 1.5,
  },
  secondaryStats: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
    gap: "12px",
    marginBottom: "35px",
  },
  secondaryCard: {
    background: "#f2f1ed",
    borderRadius: "9px",
    padding: "17px",
  },
  secondaryLabel: {
    display: "block",
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "1px",
    color: "#666",
    lineHeight: 1.5,
  },
  secondaryValue: {
    display: "block",
    fontSize: "24px",
    fontWeight: 950,
    marginTop: "8px",
  },
  panel: {
    background: "#fafaf8",
    border: "1px solid #e5e3de",
    borderRadius: "12px",
    padding: "24px",
    marginTop: "25px",
    minWidth: 0,
    maxWidth: "100%",
    boxSizing: "border-box",
  },
  panelHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "15px",
    flexWrap: "wrap",
    marginBottom: "20px",
  },
  panelTitle: {
    fontSize: "13px",
    fontWeight: 950,
    letterSpacing: "1px",
    margin: "0 0 8px",
  },
  panelDescription: {
    fontSize: "12px",
    color: "#777",
    lineHeight: 1.5,
    margin: 0,
  },
  legend: {
    display: "flex",
    gap: "20px",
    flexWrap: "wrap",
    marginBottom: "22px",
  },
  legendItem: {
    display: "flex",
    alignItems: "center",
    gap: "7px",
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "1px",
  },
  legendDot: {
    width: "9px",
    height: "9px",
    borderRadius: "50%",
  },

  // MOBILE-FRIENDLY MONTHLY CHART
  monthlyScroll: {
    width: "100%",
    maxWidth: "100%",
    overflowX: "auto",
    overflowY: "hidden",
    WebkitOverflowScrolling: "touch",
    overscrollBehaviorX: "contain",
    paddingBottom: "10px",
    scrollbarWidth: "thin",
    scrollbarColor: "#aaa #e8e8e4",
  },
  monthlyList: {
    display: "flex",
    flexDirection: "column",
    gap: "13px",
    width: "100%",
    minWidth: "500px",
  },
  monthRow: {
    display: "grid",
    gridTemplateColumns: "65px minmax(200px, 1fr) 145px",
    alignItems: "center",
    gap: "12px",
    minWidth: "500px",
  },
  monthLabel: {
    position: "sticky",
    left: 0,
    zIndex: 2,
    background: "#fafaf8",
    fontSize: "11px",
    fontWeight: 900,
    color: "#555",
    padding: "5px 0",
  },
  barGroup: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    minWidth: 0,
  },
  barTrack: {
    height: "8px",
    background: "#e8e8e4",
    borderRadius: "5px",
    overflow: "hidden",
  },
  bar: {
    height: "100%",
    borderRadius: "5px",
    minWidth: "0",
  },
  monthValues: {
    display: "flex",
    justifyContent: "space-between",
    gap: "7px",
    fontSize: "10px",
    fontWeight: 800,
    color: "#555",
    whiteSpace: "nowrap",
  },
  swipeHint: {
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "1px",
    color: "#888",
    margin: "12px 0 0",
    textAlign: "right",
  },
  customerGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
    gap: "14px",
    marginTop: "25px",
  },
  rankingCard: {
    background: "#fafaf8",
    border: "1px solid #e5e3de",
    borderRadius: "12px",
    padding: "20px",
    minWidth: 0,
  },
  rankingList: {
    marginTop: "17px",
  },
  rankingRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "12px 0",
    borderTop: "1px solid #e8e6e1",
  },
  rankNumber: {
    width: "25px",
    height: "25px",
    borderRadius: "50%",
    background: "#B4FF00",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    fontSize: "11px",
    fontWeight: 950,
  },
  rankCustomer: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    minWidth: 0,
    flex: 1,
    fontSize: "11px",
  },
  rankAmount: {
    fontSize: "12px",
    whiteSpace: "nowrap",
  },
  emptyRanking: {
    fontSize: "12px",
    color: "#777",
    padding: "12px 0",
  },
  transactionCount: {
    background: "#e9f8d4",
    color: "#315c00",
    borderRadius: "5px",
    padding: "7px 10px",
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "1px",
  },
  tableWrap: {
    width: "100%",
    overflowX: "auto",
  },
  table: {
    width: "100%",
    minWidth: "850px",
    borderCollapse: "collapse",
    textAlign: "left",
  },
  th: {
    padding: "13px 10px",
    fontSize: "9px",
    letterSpacing: "1px",
    color: "#777",
    borderBottom: "2px solid #ddd",
    whiteSpace: "nowrap",
  },
  td: {
    padding: "13px 10px",
    fontSize: "11px",
    borderBottom: "1px solid #e9e7e2",
    verticalAlign: "top",
  },
  email: {
    fontSize: "10px",
    color: "#888",
    marginTop: "4px",
  },
  credit: {
    display: "inline-block",
    background: "#e7f8d6",
    color: "#277600",
    borderRadius: "4px",
    padding: "5px 7px",
    fontSize: "9px",
    fontWeight: 900,
  },
  debit: {
    display: "inline-block",
    background: "#fce9e9",
    color: "#a12b2b",
    borderRadius: "4px",
    padding: "5px 7px",
    fontSize: "9px",
    fontWeight: 900,
  },
  empty: {
    padding: "30px",
    textAlign: "center",
    color: "#777",
    fontSize: "12px",
  },
  updated: {
    textAlign: "right",
    color: "#888",
    fontSize: "9px",
    fontWeight: 800,
    letterSpacing: "1px",
    marginTop: "20px",
  },
};
