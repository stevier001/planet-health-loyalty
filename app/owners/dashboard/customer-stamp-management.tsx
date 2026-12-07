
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

type Adjustment = "add" | "deduct";
type Target = "individual" | "bulk";

type Props = {
  customers: Customer[];
  onUpdated: (customerId: string, stamps: number) => void;
};

type ResultSummary = {
  succeeded: number;
  failed: number;
  total: number;
};

export default function CustomerStampManagement({
  customers,
  onUpdated,
}: Props) {
  const [target, setTarget] = useState<Target>("individual");
  const [adjustment, setAdjustment] = useState<Adjustment>("add");
  const [amount, setAmount] = useState("3");
  const [search, setSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [summary, setSummary] = useState<ResultSummary | null>(null);

  const loyaltyMembers = useMemo(
    () => customers.filter((customer) => customer.loyaltyMember),
    [customers]
  );

  const matchingCustomers = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return loyaltyMembers;

    return loyaltyMembers.filter((customer) =>
      customer.name.toLowerCase().includes(query) ||
      customer.email.toLowerCase().includes(query) ||
      customer.id.toLowerCase().includes(query)
    );
  }, [loyaltyMembers, search]);

  const selectedCustomer = loyaltyMembers.find(
    (customer) => customer.id === selectedCustomerId
  );

  const stampAmount = Number(amount);
  const validAmount = [3, 6].includes(stampAmount);
  const isBulk = target === "bulk";

  function clearFeedback() {
    setError("");
    setMessage("");
    setWarning("");
    setSummary(null);
  }

  async function readResponse(response: Response) {
    const result = await response.json().catch(() => null);

    if (!result || typeof result !== "object") {
      throw new Error("The server returned an invalid response.");
    }

    return result;
  }

  async function applyAdjustment() {
    clearFeedback();

    if (!validAmount) {
      setError("Please choose either 3 or 6 stamps.");
      return;
    }

    if (!reason.trim()) {
      setError("Please enter a reason for this adjustment.");
      return;
    }

    if (reason.trim().length > 500) {
      setError("The reason must be 500 characters or fewer.");
      return;
    }

    if (isBulk && loyaltyMembers.length === 0) {
      setError("There are no registered loyalty members to update.");
      return;
    }

    if (!isBulk && !selectedCustomer) {
      setError("Please search for and select a loyalty member.");
      return;
    }

    if (isBulk) {
      const action = adjustment === "add" ? "bulk_add" : "bulk_deduct";

      const confirmed = window.confirm(
        `BULK STAMP ADJUSTMENT\n\n` +
        `Action: ${adjustment.toUpperCase()}\n` +
        `Amount: ${stampAmount} stamps per customer\n` +
        `Customers: ${loyaltyMembers.length}\n` +
        `Reason: ${reason.trim()}\n\n` +
        (
          adjustment === "add"
            ? "This will add stamps to each member's existing balance."
            : "Customers without enough stamps will fail individually. Their balances will not go below zero."
        ) +
        "\n\nAre you sure you want to continue?"
      );

      if (!confirmed) return;

      await submitBulkAdjustment(action);
      return;
    }

    const currentStamps = selectedCustomer!.stamps;

    if (adjustment === "deduct" && currentStamps < stampAmount) {
      setError(
        `This customer currently has ${currentStamps} stamps. They cannot have ${stampAmount} deducted.`
      );
      return;
    }

    const newBalance =
      adjustment === "add"
        ? currentStamps + stampAmount
        : currentStamps - stampAmount;

    const confirmed = window.confirm(
      `INDIVIDUAL STAMP ADJUSTMENT\n\n` +
      `Customer: ${selectedCustomer!.name}\n` +
      `Current balance: ${currentStamps}\n` +
      `Action: ${adjustment.toUpperCase()} ${stampAmount} stamps\n` +
      `New balance: ${newBalance}\n` +
      `Reason: ${reason.trim()}\n\n` +
      `Confirm this adjustment?`
    );

    if (!confirmed) return;

    await submitIndividualAdjustment();
  }

  async function submitIndividualAdjustment() {
    if (!selectedCustomer) return;

    setLoading(true);

    try {
      const response = await fetch("/api/owners-loyalty", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customerId: selectedCustomer.id,
          adjustment,
          amount: stampAmount,
          reason: reason.trim(),
        }),
        cache: "no-store",
      });

      const result = await readResponse(response);

      if (!response.ok || result.success !== true) {
        throw new Error(
          result.message || "Unable to update this customer's stamps."
        );
      }

      const newBalance = Number(result.stamps);

      if (!Number.isSafeInteger(newBalance) || newBalance < 0) {
        throw new Error("The server returned an invalid stamp balance.");
      }

      onUpdated(selectedCustomer.id, newBalance);

      setMessage(
        `${selectedCustomer.name}'s stamp balance has been updated successfully.`
      );

      setSummary({
        succeeded: 1,
        failed: 0,
        total: 1,
      });

      if (result.auditLogged === false) {
        setWarning(
          "The stamp balance was updated, but the activity history entry could not be saved. Please check the Supabase loyalty_activity table."
        );
      }

      setReason("");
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

  async function submitBulkAdjustment(
    action: "bulk_add" | "bulk_deduct"
  ) {
    setLoading(true);

    try {
      const response = await fetch("/api/owners-loyalty", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action,
          customerIds: loyaltyMembers.map((customer) => customer.id),
          amount: stampAmount,
          reason: reason.trim(),
        }),
        cache: "no-store",
      });

      const result = await readResponse(response);

      if (Array.isArray(result.results)) {
        for (const item of result.results) {
          const customerId = item.customerId;
          const newBalance = Number(item.stamps);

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
          result.message || "Unable to complete the bulk adjustment."
        );
      }

      const succeeded = Number(result.succeeded) || 0;
      const failed = Number(result.failed) || 0;
      const total = Number(result.totalCustomers) || loyaltyMembers.length;

      setSummary({ succeeded, failed, total });

      setMessage(
        result.message || "Bulk stamp adjustment completed."
      );

      const auditFailures = Array.isArray(result.results)
        ? result.results.filter(
            (item: { success?: boolean; auditLogged?: boolean }) =>
              item.success === true && item.auditLogged === false
          ).length
        : 0;

      if (auditFailures > 0) {
        setWarning(
          `${auditFailures} successful balance updates could not be recorded in the activity history. Please check Supabase before considering the audit complete.`
        );
      }

      if (failed > 0) {
        setError(
          `${failed} customers could not be updated. Successful changes have been refreshed. Do not repeat the bulk action without checking the results first.`
        );
      }

      if (failed === 0 && auditFailures === 0) {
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
          <p style={styles.eyebrow}>CUSTOMER ACCOUNT CONTROL</p>
          <h2 style={styles.title}>STAMP MANAGEMENT.</h2>
          <p style={styles.description}>
            Add or deduct loyalty stamps from an individual customer
            or make an adjustment across all registered loyalty members.
          </p>
        </div>

        <div style={styles.headerBadge}>STAMP CONTROL</div>
      </div>

      <div style={styles.panel}>
        <div style={styles.fieldGroup}>
          <label style={styles.label} htmlFor="stamp-target">
            WHO DO YOU WANT TO UPDATE?
          </label>

          <select
            id="stamp-target"
            value={target}
            onChange={(event) => {
              setTarget(event.target.value as Target);
              setSearch("");
              setSelectedCustomerId("");
              clearFeedback();
            }}
            style={styles.select}
            disabled={loading}
          >
            <option value="individual">Individual customer</option>
            <option value="bulk">All loyalty members</option>
          </select>
        </div>

        {!isBulk && (
          <div style={styles.fieldGroup}>
            <label style={styles.label} htmlFor="stamp-customer-search">
              SEARCH FOR CUSTOMER
            </label>

            <input
              id="stamp-customer-search"
              type="text"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setSelectedCustomerId("");
                clearFeedback();
              }}
              placeholder="Search by customer name, email or ID"
              style={styles.input}
              disabled={loading}
            />

            {search.trim() !== "" && (
              <div style={styles.searchResults}>
                {matchingCustomers.length === 0 ? (
                  <p style={styles.noResults}>
                    No matching loyalty members found.
                  </p>
                ) : (
                  matchingCustomers.slice(0, 8).map((customer) => (
                    <button
                      key={customer.id}
                      type="button"
                      onClick={() => {
                        setSelectedCustomerId(customer.id);
                        setSearch(`${customer.name} — ${customer.email}`);
                        clearFeedback();
                      }}
                      style={styles.searchResult}
                      disabled={loading}
                    >
                      <span style={styles.resultName}>{customer.name}</span>
                      <span style={styles.resultEmail}>{customer.email}</span>
                      <span style={styles.resultBalance}>
                        {customer.stamps} stamps
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}

            {selectedCustomer && (
              <div style={styles.selectedCustomer}>
                <div>
                  <strong>{selectedCustomer.name}</strong>
                  <span>{selectedCustomer.email}</span>
                </div>

                <div style={styles.currentBalance}>
                  <strong>{selectedCustomer.stamps}</strong>
                  <span>CURRENT STAMPS</span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedCustomerId("");
                    setSearch("");
                    clearFeedback();
                  }}
                  style={styles.changeButton}
                  disabled={loading}
                >
                  CHANGE
                </button>
              </div>
            )}
          </div>
        )}

        {isBulk && (
          <div style={styles.memberSummary}>
            <div>
              <span style={styles.summaryLabel}>
                REGISTERED LOYALTY MEMBERS
              </span>
              <strong style={styles.memberNumber}>
                {loyaltyMembers.length.toLocaleString("en-GB")}
              </strong>
            </div>

            <p style={styles.summaryDescription}>
              Every registered loyalty member will be included.
              Customers without enough stamps for a deduction will fail individually.
            </p>
          </div>
        )}

        <div style={styles.divider} />

        <div style={styles.formGrid}>
          <div style={styles.fieldGroup}>
            <label style={styles.label} htmlFor="stamp-adjustment">
              ADJUSTMENT
            </label>

            <select
              id="stamp-adjustment"
              value={adjustment}
              onChange={(event) => {
                setAdjustment(event.target.value as Adjustment);
                clearFeedback();
              }}
              style={styles.select}
              disabled={loading}
            >
              <option value="add">Add stamps</option>
              <option value="deduct">Deduct stamps</option>
            </select>
          </div>

          <div style={styles.fieldGroup}>
            <label style={styles.label} htmlFor="stamp-amount">
              NUMBER OF STAMPS
            </label>

            <select
              id="stamp-amount"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                clearFeedback();
              }}
              style={styles.select}
              disabled={loading}
            >
              <option value="3">3 stamps</option>
              <option value="6">6 stamps</option>
            </select>
          </div>
        </div>

        <div style={styles.fieldGroup}>
          <label style={styles.label} htmlFor="stamp-reason">
            REASON FOR ADJUSTMENT
          </label>

          <input
            id="stamp-reason"
            type="text"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setError("");
              setWarning("");
            }}
            maxLength={500}
            placeholder="e.g. Customer service gesture"
            style={styles.input}
            disabled={loading}
          />

          <p style={styles.fieldNote}>
            Required. This reason will be recorded in the loyalty activity history.
          </p>
        </div>

        <div style={styles.preview}>
          <div>
            <span style={styles.previewLabel}>ADJUSTMENT PREVIEW</span>

            <strong
              style={{
                ...styles.previewTitle,
                color: adjustment === "add" ? "#B4FF00" : "#ff8585",
              }}
            >
              {adjustment === "add" ? "+" : "−"}
              {validAmount ? stampAmount : "—"} STAMPS
            </strong>

            <span style={styles.previewSmall}>
              {isBulk ? "PER LOYALTY MEMBER" : "FOR ONE CUSTOMER"}
            </span>
          </div>

          <div style={styles.previewRight}>
            <strong>
              {isBulk
                ? loyaltyMembers.length.toLocaleString("en-GB")
                : selectedCustomer
                  ? "1"
                  : "—"}
            </strong>
            <span>{isBulk ? "MEMBERS" : "CUSTOMER"}</span>
          </div>
        </div>

        <div style={styles.info}>
          <strong>Important:</strong>{" "}
          This changes the customer's current stamp balance only.
          It does not reset redeemed rewards, change redemption history,
          or alter reward definitions.
          {adjustment === "add" && (
            <> Added stamps are placed on top of the existing balance.</>
          )}
          {adjustment === "deduct" && (
            <> A deduction cannot take a customer's balance below zero.</>
          )}
        </div>

        {error && <div style={styles.error}>{error}</div>}
        {warning && <div style={styles.warning}>{warning}</div>}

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
          onClick={applyAdjustment}
          disabled={
            loading ||
            !validAmount ||
            !reason.trim() ||
            reason.trim().length > 500 ||
            (isBulk ? loyaltyMembers.length === 0 : !selectedCustomer)
          }
          style={{
            ...styles.submitButton,
            background: adjustment === "add" ? "#B4FF00" : "#111",
            color: adjustment === "add" ? "#111" : "#fff",
            opacity:
              loading ||
              !validAmount ||
              !reason.trim() ||
              reason.trim().length > 500 ||
              (isBulk ? loyaltyMembers.length === 0 : !selectedCustomer)
                ? 0.5
                : 1,
            cursor:
              loading ||
              !validAmount ||
              !reason.trim() ||
              reason.trim().length > 500 ||
              (isBulk ? loyaltyMembers.length === 0 : !selectedCustomer)
                ? "not-allowed"
                : "pointer",
          }}
        >
          {loading
            ? "UPDATING STAMPS..."
            : `${adjustment === "add" ? "ADD" : "DEDUCT"} ${validAmount ? stampAmount : ""} STAMPS ${
                isBulk ? "FOR ALL LOYALTY MEMBERS" : "FOR CUSTOMER"
              }`}
        </button>

        <p style={styles.note}>
          Every successful adjustment updates the Shopify loyalty stamp
          balance and attempts to create an entry in the loyalty activity history.
        </p>
      </div>
    </section>
  );
}

const styles: Record<string, CSSProperties> = {
  section: {
    marginTop: "30px",
    marginBottom: "30px",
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
  fieldGroup: {
    position: "relative",
    marginBottom: "18px",
    minWidth: 0,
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
  select: {
    width: "100%",
    boxSizing: "border-box",
    padding: "14px",
    border: "1px solid #ccc",
    borderRadius: "6px",
    fontSize: "13px",
    outlineColor: "#45e017",
    background: "#fff",
  },
  searchResults: {
    position: "absolute",
    top: "100%",
    left: 0,
    right: 0,
    zIndex: 10,
    background: "#fff",
    border: "1px solid #ccc",
    borderRadius: "6px",
    boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
    maxHeight: "280px",
    overflowY: "auto",
  },
  searchResult: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: "4px",
    padding: "12px",
    border: "none",
    borderBottom: "1px solid #eee",
    background: "#fff",
    textAlign: "left",
    cursor: "pointer",
  },
  resultName: {
    fontSize: "12px",
    fontWeight: 900,
    color: "#111",
  },
  resultEmail: {
    fontSize: "10px",
    color: "#777",
  },
  resultBalance: {
    fontSize: "10px",
    fontWeight: 800,
    color: "#52613c",
  },
  noResults: {
    padding: "12px",
    margin: 0,
    color: "#777",
    fontSize: "11px",
  },
  selectedCustomer: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "12px",
    padding: "14px",
    marginTop: "12px",
    background: "#f3f8e9",
    border: "1px solid #d6e8b8",
    borderRadius: "6px",
  },
  currentBalance: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "3px",
  },
  changeButton: {
    border: "1px solid #aaa",
    borderRadius: "4px",
    padding: "8px 10px",
    background: "#fff",
    fontSize: "9px",
    fontWeight: 900,
    cursor: "pointer",
  },
  memberSummary: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "15px",
    background: "#f5f5f5",
    border: "1px solid #ddd",
    borderRadius: "7px",
    padding: "17px",
  },
  summaryLabel: {
    display: "block",
    color: "#777",
    fontSize: "9px",
    fontWeight: 950,
    letterSpacing: "1px",
    marginBottom: "5px",
  },
  memberNumber: {
    display: "block",
    fontSize: "27px",
    fontWeight: 950,
    color: "#111",
  },
  summaryDescription: {
    maxWidth: "340px",
    color: "#777",
    fontSize: "11px",
    lineHeight: 1.6,
    margin: 0,
  },
  divider: {
    height: "1px",
    background: "#ddd",
    margin: "22px 0",
  },
  formGrid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
    gap: "16px",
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
    marginTop: "8px",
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
    display: "block",
    fontSize: "23px",
    fontWeight: 950,
  },
  previewSmall: {
    display: "block",
    color: "#aaa",
    fontSize: "9px",
    fontWeight: 800,
    letterSpacing: "1px",
    marginTop: "4px",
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
    lineHeight: 1.5,
    marginTop: "15px",
  },
  warning: {
    background: "#fff8e5",
    color: "#805600",
    border: "1px solid #ead28a",
    borderRadius: "6px",
    padding: "12px",
    fontSize: "12px",
    lineHeight: 1.5,
    marginTop: "15px",
  },
  success: {
    background: "#effbdd",
    color: "#286000",
    border: "1px solid #b4df86",
    borderRadius: "6px",
    padding: "14px",
    fontSize: "12px",
    lineHeight: 1.5,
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
