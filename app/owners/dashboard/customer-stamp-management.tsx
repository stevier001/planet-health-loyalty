
"use client";

import { useMemo, useState } from "react";
import type { CSSProperties } from "react";

type Customer = {
  id: string;
  name: string;
  email: string;
  stamps: number;
  loyaltyMember: boolean;
  dateOfBirth: string | null;
};

type Props = {
  customers: Customer[];
  onUpdated: (customerId: string, stamps: number) => void;
};

export default function CustomerStampManagement({
  customers,
  onUpdated,
}: Props) {
  const [amount, setAmount] = useState("3");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<{
    succeeded: number;
    failed: number;
    total: number;
  } | null>(null);

  const loyaltyMembers = useMemo(
    () => customers.filter((customer) => customer.loyaltyMember),
    [customers]
  );

  const stampAmount = Number(amount);

  const validAmount = [3, 6].includes(stampAmount);

  async function applyCampaign() {
    if (loyaltyMembers.length === 0) {
      setError("There are no registered loyalty members to update.");
      return;
    }

    if (!validAmount) {
      setError("Bonus stamps must be either 3 or 6.");
      return;
    }

    const confirmed = window.confirm(
      `BULK STAMP CAMPAIGN\n\n` +
      `You are about to add ${stampAmount} bonus ` +
      `stamp${stampAmount === 1 ? "" : "s"} to EVERY registered ` +
      `Planet Health loyalty member.\n\n` +
      `Customers affected: ${loyaltyMembers.length}\n\n` +
      `This will be added to their existing stamp balances. ` +
      `Balances can exceed six stamps.\n\n` +
      `Are you sure you want to continue?`
    );

    if (!confirmed) return;

    setLoading(true);
    setError("");
    setMessage("");
    setSummary(null);

    try {
      const response = await fetch("/api/owners-loyalty", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "bulk_add",
          customerIds: loyaltyMembers.map((customer) => customer.id),
          amount: stampAmount,
          reason: reason.trim(),
        }),
        cache: "no-store",
      });

      const result = await response.json();

      // Refresh every successfully updated customer's displayed balance,
      // even when other customers in the campaign failed.
      if (Array.isArray(result.results)) {
        for (const item of result.results) {
          const customerId = item.customerId || item.customer_id;
          const newBalance = Number(item.stamps ?? item.newStamps);

          if (
            item.success === true &&
            typeof customerId === "string" &&
            Number.isSafeInteger(newBalance) &&
            newBalance >= 0
          ) {
            onUpdated(customerId, newBalance);
          }
        }
      }

      if (!response.ok) {
        throw new Error(
          result.message || "Unable to apply the bulk stamp campaign."
        );
      }

      const succeeded = Number(result.succeeded) || 0;
      const failed = Number(result.failed) || 0;
      const total = Number(result.totalCustomers) || loyaltyMembers.length;

      setSummary({
        succeeded,
        failed,
        total,
      });

      setMessage(
        result.message || "Bulk stamp campaign completed."
      );

      if (failed > 0) {
        setError(
          "Some customers were not updated. Successful updates have been refreshed. Check the failed results before attempting another campaign, to avoid giving duplicate bonus stamps."
        );
      }

      if (failed === 0) {
        setReason("");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section style={styles.section}>
      <div style={styles.header}>
        <div>
          <p style={styles.eyebrow}>
            CUSTOMER ACCOUNT CONTROL
          </p>

          <h2 style={styles.title}>
            BULK STAMP CAMPAIGNS.
          </h2>

          <p style={styles.description}>
            Give bonus loyalty stamps to every registered Planet
            Health loyalty member in one operation. Existing
            balances are preserved and bonus stamps are added on top.
          </p>
        </div>

        <div style={styles.headerBadge}>
          ALL LOYALTY MEMBERS
        </div>
      </div>

      <div style={styles.panel}>
        <div style={styles.memberCount}>
          <div>
            <span style={styles.countLabel}>
              MEMBERS INCLUDED IN THIS CAMPAIGN
            </span>

            <div style={styles.count}>
              {loyaltyMembers.length.toLocaleString("en-GB")}
            </div>
          </div>

          <div style={styles.countDescription}>
            Every registered loyalty member included in this campaign
            will receive the bonus stamps.
          </div>
        </div>

        <div style={styles.divider} />

        <div style={styles.formGrid}>
          <div>
            <label
              style={styles.label}
              htmlFor="bulk-stamp-amount"
            >
              BONUS STAMPS PER CUSTOMER
            </label>

            <select
              id="bulk-stamp-amount"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setError("");
                setMessage("");
                setSummary(null);
              }}
              style={styles.selectInput}
            >
              <option value="3">3 stamps</option>
              <option value="6">6 stamps</option>
            </select>

            <p style={styles.fieldNote}>
              Choose either 3 or 6 bonus stamps per member.
              This is added to each member's existing stamp balance.
            </p>
          </div>

          <div>
            <label
              style={styles.label}
              htmlFor="bulk-stamp-reason"
            >
              CAMPAIGN REASON (OPTIONAL)
            </label>

            <input
              id="bulk-stamp-reason"
              type="text"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError("");
              }}
              maxLength={500}
              placeholder="e.g. Cheeky bonus"
              style={styles.input}
            />

            <p style={styles.fieldNote}>
              This will be recorded in the loyalty activity history.
            </p>
          </div>
        </div>

        <div style={styles.preview}>
          <div>
            <span style={styles.previewLabel}>
              CAMPAIGN PREVIEW
            </span>

            <strong style={styles.previewTitle}>
              +{validAmount ? stampAmount : "—"} STAMPS
              <span style={styles.previewSmall}> PER MEMBER</span>
            </strong>
          </div>

          <div style={styles.previewRight}>
            <strong>
              {loyaltyMembers.length.toLocaleString("en-GB")}
            </strong>
            <span>MEMBERS</span>
          </div>
        </div>

        <div style={styles.info}>
          <strong>No six-stamp ceiling.</strong>{" "}
          Bonus stamps are added to existing balances. For example,
          a customer with 6 stamps who receives 3 bonus stamps
          will have 9 stamps.
        </div>

        {error && (
          <div style={styles.error}>
            {error}
          </div>
        )}

        {message && (
          <div style={styles.success}>
            <strong>{message}</strong>

            {summary && (
              <div style={styles.resultGrid}>
                <div>
                  <strong>{summary.succeeded}</strong>
                  <span>SUCCESSFUL</span>
                </div>

                <div>
                  <strong>{summary.failed}</strong>
                  <span>FAILED</span>
                </div>

                <div>
                  <strong>{summary.total}</strong>
                  <span>TOTAL</span>
                </div>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={applyCampaign}
          disabled={
            loading ||
            !validAmount ||
            loyaltyMembers.length === 0
          }
          style={{
            ...styles.submitButton,
            opacity:
              loading ||
              !validAmount ||
              loyaltyMembers.length === 0
                ? 0.5
                : 1,
            cursor:
              loading ||
              !validAmount ||
              loyaltyMembers.length === 0
                ? "not-allowed"
                : "pointer",
          }}
        >
          {loading
            ? "APPLYING CAMPAIGN..."
            : `CONFIRM & ADD ${validAmount ? stampAmount : ""} STAMPS TO EVERY MEMBER`}
        </button>

        <p style={styles.note}>
          This updates Shopify customer loyalty balances.
          Each successful update is also recorded in the
          loyalty activity history with the campaign reason.
        </p>
      </div>
    </section>
  );
}

const styles: Record<string, CSSProperties> = {
  section: {
    marginTop: "30px",
    marginBottom: "40px",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "18px",
    flexWrap: "wrap",
    marginBottom: "18px",
  },
  eyebrow: {
    color: "#666",
    fontSize: "9px",
    fontWeight: 950,
    letterSpacing: "2px",
    margin: "0 0 8px",
  },
  title: {
    fontSize: "clamp(22px, 4vw, 32px)",
    fontWeight: 950,
    letterSpacing: "-1px",
    margin: 0,
  },
  description: {
    color: "#777",
    fontSize: "12px",
    lineHeight: 1.6,
    maxWidth: "600px",
    margin: "9px 0 0",
  },
  headerBadge: {
    background: "#B4FF00",
    color: "#111",
    padding: "10px 13px",
    borderRadius: "6px",
    fontSize: "9px",
    fontWeight: 950,
    letterSpacing: "1px",
  },
  panel: {
    background: "#fff",
    border: "2px solid #111",
    borderRadius: "12px",
    padding: "22px",
  },
  memberCount: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "15px",
    flexWrap: "wrap",
  },
  countLabel: {
    display: "block",
    color: "#777",
    fontSize: "9px",
    fontWeight: 950,
    letterSpacing: "1px",
  },
  count: {
    fontSize: "42px",
    fontWeight: 950,
    marginTop: "5px",
    color: "#111",
  },
  countDescription: {
    color: "#777",
    fontSize: "11px",
    lineHeight: 1.6,
    maxWidth: "300px",
  },
  divider: {
    height: "1px",
    background: "#ddd",
    margin: "22px 0",
  },
  formGrid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
    gap: "16px",
  },
  label: {
    display: "block",
    color: "#555",
    fontSize: "9px",
    fontWeight: 950,
    letterSpacing: "1px",
    marginBottom: "9px",
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: "14px",
    border: "1px solid #ccc",
    borderRadius: "6px",
    fontSize: "13px",
    outlineColor: "#45e017",
  },
  selectInput: {
    width: "100%",
    boxSizing: "border-box",
    padding: "14px 48px 14px 14px",
    border: "1px solid #ccc",
    borderRadius: "6px",
    fontSize: "13px",
    outlineColor: "#45e017",
    cursor: "pointer",
    appearance: "none",
    backgroundColor: "#fff",
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23111' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
    backgroundRepeat: "no-repeat",
    backgroundPosition: "right 17px center",
  },
  fieldNote: {
    color: "#888",
    fontSize: "10px",
    lineHeight: 1.5,
    margin: "8px 0 0",
  },
  preview: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "15px",
    flexWrap: "wrap",
    background: "#111",
    color: "#fff",
    padding: "18px",
    borderRadius: "7px",
    marginTop: "22px",
  },
  previewLabel: {
    display: "block",
    color: "#aaa",
    fontSize: "9px",
    fontWeight: 950,
    letterSpacing: "1px",
    marginBottom: "7px",
  },
  previewTitle: {
    color: "#B4FF00",
    fontSize: "23px",
    fontWeight: 950,
  },
  previewSmall: {
    color: "#fff",
    fontSize: "10px",
  },
  previewRight: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: "4px",
    fontSize: "10px",
    color: "#aaa",
  },
  info: {
    background: "#f3f8e9",
    border: "1px solid #d6e8b8",
    borderRadius: "6px",
    padding: "13px",
    color: "#52613c",
    fontSize: "11px",
    lineHeight: 1.6,
    marginTop: "15px",
  },
  error: {
    background: "#fff0f0",
    color: "#b00020",
    border: "1px solid #e0aaaa",
    borderRadius: "6px",
    padding: "12px",
    fontSize: "12px",
    marginTop: "15px",
  },
  success: {
    background: "#effbdd",
    color: "#286000",
    border: "1px solid #b4df86",
    borderRadius: "6px",
    padding: "14px",
    fontSize: "12px",
    marginTop: "15px",
  },
  resultGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "10px",
    marginTop: "15px",
  },
  submitButton: {
    width: "100%",
    marginTop: "18px",
    padding: "17px",
    background: "#B4FF00",
    color: "#111",
    border: "2px solid #111",
    borderRadius: "7px",
    fontSize: "10px",
    fontWeight: 950,
    letterSpacing: "1px",
  },
  note: {
    color: "#888",
    fontSize: "10px",
    lineHeight: 1.6,
    margin: "12px 0 0",
  },
};
