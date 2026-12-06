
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

type Props = {
  customers: Customer[];
  onUpdated: (customerId: string, stamps: number) => void;
};

export default function CustomerStampManagement({
  customers,
  onUpdated,
}: Props) {
  const [search, setSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [adjustment, setAdjustment] = useState<Adjustment>("add");
  const [amount, setAmount] = useState("1");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const selectedCustomer = customers.find(
    (customer) => customer.id === selectedCustomerId
  );

  const filteredCustomers = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return [];

    return customers
      .filter((customer) => {
        return (
          customer.name.toLowerCase().includes(query) ||
          customer.email.toLowerCase().includes(query)
        );
      })
      .slice(0, 8);
  }, [customers, search]);

  const stampAmount = Number(amount);

  const validAmount =
    Number.isInteger(stampAmount) &&
    stampAmount >= 1 &&
    stampAmount <= 6;

  const resultingBalance =
    selectedCustomer && validAmount
      ? adjustment === "add"
        ? selectedCustomer.stamps + stampAmount
        : selectedCustomer.stamps - stampAmount
      : null;

  const balanceIsValid =
    resultingBalance !== null &&
    resultingBalance >= 0 &&
    resultingBalance <= 6;

  function clearFeedback() {
    setMessage("");
    setError("");
  }

  function selectCustomer(customer: Customer) {
    setSelectedCustomerId(customer.id);
    setSearch(customer.name);
    clearFeedback();
    setAdjustment("add");
    setAmount("1");
    setReason("");
  }

  function clearSelection() {
    setSelectedCustomerId("");
    setSearch("");
    clearFeedback();
    setAdjustment("add");
    setAmount("1");
    setReason("");
  }

  async function submitAdjustment() {
    if (!selectedCustomer) {
      setError("Please select a customer first.");
      return;
    }

    if (!validAmount) {
      setError("Please enter a valid number of stamps.");
      return;
    }

    if (!balanceIsValid) {
      setError(
        adjustment === "add"
          ? "The customer's balance cannot exceed six stamps."
          : "The customer's balance cannot go below zero."
      );
      return;
    }

    const actionLabel =
      adjustment === "add" ? "ADD" : "DEDUCT";

    const confirmed = window.confirm(
      `${actionLabel} ${stampAmount} stamp${stampAmount === 1 ? "" : "s"} ${
        adjustment === "add" ? "to" : "from"
      } ${selectedCustomer.name}?\n\nCurrent balance: ${
        selectedCustomer.stamps
      } / 6\nNew balance: ${resultingBalance} / 6`
    );

    if (!confirmed) return;

    setLoading(true);
    clearFeedback();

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

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to update customer stamps."
        );
      }

      const newBalance = Number(result.stamps);

      if (
        !Number.isInteger(newBalance) ||
        newBalance < 0 ||
        newBalance > 6
      ) {
        throw new Error(
          "The server returned an invalid stamp balance."
        );
      }

      onUpdated(selectedCustomer.id, newBalance);

      setMessage(
        result.message || "Customer stamps updated successfully."
      );

      setError("");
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

  return (
    <section style={styles.section}>
      <div style={styles.header}>
        <div>
          <p style={styles.eyebrow}>
            CUSTOMER ACCOUNT CONTROL
          </p>

          <h2 style={styles.title}>
            MANAGE CUSTOMER STAMPS.
          </h2>

          <p style={styles.description}>
            Manually add or deduct loyalty stamps from a
            customer's account. Shopify remains the source
            of truth for every balance.
          </p>
        </div>

        <div style={styles.headerBadge}>
          6 STAMPS = REWARD
        </div>
      </div>

      <div style={styles.panel}>
        <label
          style={styles.label}
          htmlFor="stamp-customer-search"
        >
          FIND CUSTOMER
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
          placeholder="Search by customer name or email..."
          autoComplete="off"
          style={styles.searchInput}
        />

        {search.trim() !== "" && !selectedCustomer && (
          <div style={styles.results}>
            {filteredCustomers.length > 0 ? (
              filteredCustomers.map((customer) => (
                <button
                  key={customer.id}
                  type="button"
                  style={styles.resultButton}
                  onClick={() => selectCustomer(customer)}
                >
                  <span>
                    <strong style={styles.resultName}>
                      {customer.name}
                    </strong>

                    <span style={styles.resultEmail}>
                      {customer.email || "No email available"}
                    </span>
                  </span>

                  <span style={styles.resultStamps}>
                    {customer.stamps} / 6
                  </span>
                </button>
              ))
            ) : (
              <div style={styles.noResults}>
                No matching loyalty customers found.
              </div>
            )}
          </div>
        )}

        {selectedCustomer && (
          <div style={styles.customerCard}>
            <div style={styles.customerTop}>
              <div>
                <p style={styles.customerEyebrow}>
                  SELECTED CUSTOMER
                </p>

                <h3 style={styles.customerName}>
                  {selectedCustomer.name}
                </h3>

                <p style={styles.customerEmail}>
                  {selectedCustomer.email || "No email available"}
                </p>
              </div>

              <button
                type="button"
                onClick={clearSelection}
                style={styles.changeButton}
              >
                CHANGE
              </button>
            </div>

            <div style={styles.balanceArea}>
              <div>
                <span style={styles.balanceLabel}>
                  CURRENT STAMP BALANCE
                </span>

                <div style={styles.balance}>
                  {selectedCustomer.stamps}
                  <span style={styles.balanceTarget}> / 6</span>
                </div>
              </div>

              <div style={styles.stampCircles}>
                {Array.from({ length: 6 }).map((_, index) => (
                  <span
                    key={index}
                    style={{
                      ...styles.stampCircle,
                      ...(index < selectedCustomer.stamps
                        ? styles.stampFilled
                        : {}),
                    }}
                  >
                    {index < selectedCustomer.stamps ? "✓" : ""}
                  </span>
                ))}
              </div>
            </div>

            {selectedCustomer.stamps >= 6 && (
              <div style={styles.unlocked}>
                REWARD CURRENTLY UNLOCKED
              </div>
            )}

            <div style={styles.divider} />

            <p style={styles.label}>
              CHOOSE ADJUSTMENT
            </p>

            <div style={styles.adjustmentButtons}>
              <button
                type="button"
                onClick={() => {
                  setAdjustment("add");
                  clearFeedback();
                }}
                style={{
                  ...styles.adjustmentButton,
                  ...(adjustment === "add"
                    ? styles.addActive
                    : {}),
                }}
              >
                + ADD STAMPS
              </button>

              <button
                type="button"
                onClick={() => {
                  setAdjustment("deduct");
                  clearFeedback();
                }}
                style={{
                  ...styles.adjustmentButton,
                  ...(adjustment === "deduct"
                    ? styles.deductActive
                    : {}),
                }}
              >
                − DEDUCT STAMPS
              </button>
            </div>

            <div style={styles.formGrid}>
              <div>
                <label
                  style={styles.label}
                  htmlFor="stamp-adjustment-amount"
                >
                  NUMBER OF STAMPS
                </label>

                <select
                  id="stamp-adjustment-amount"
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    clearFeedback();
                  }}
                  style={styles.select}
                >
                  {[1, 2, 3, 4, 5, 6].map((number) => (
                    <option key={number} value={number}>
                      {number} {number === 1 ? "stamp" : "stamps"}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  style={styles.label}
                  htmlFor="stamp-adjustment-reason"
                >
                  REASON (OPTIONAL)
                </label>

                <input
                  id="stamp-adjustment-reason"
                  type="text"
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value);
                    clearFeedback();
                  }}
                  maxLength={500}
                  placeholder="e.g. Customer service adjustment"
                  style={styles.reasonInput}
                />
              </div>
            </div>

            {!message && validAmount && (
              <>
                <div style={styles.preview}>
                  <span>NEW BALANCE</span>

                  <strong
                    style={{
                      color: balanceIsValid
                        ? "#45e017"
                        : "#c62828",
                    }}
                  >
                    {resultingBalance} / 6
                  </strong>
                </div>

                {!balanceIsValid && (
                  <p style={styles.validation}>
                    {adjustment === "add"
                      ? "This would exceed the six-stamp limit."
                      : "This would take the customer below zero stamps."}
                  </p>
                )}
              </>
            )}

            {error && (
              <div style={styles.error}>
                {error}
              </div>
            )}

            {message && (
              <div style={styles.success}>
                {message}

                <div style={styles.auditNote}>
                  New balance: {selectedCustomer.stamps} / 6
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={submitAdjustment}
              disabled={
                loading ||
                !validAmount ||
                !balanceIsValid
              }
              style={{
                ...styles.submitButton,
                opacity:
                  loading || !validAmount || !balanceIsValid
                    ? 0.5
                    : 1,
                cursor:
                  loading || !validAmount || !balanceIsValid
                    ? "not-allowed"
                    : "pointer",
              }}
            >
              {loading
                ? "UPDATING CUSTOMER ACCOUNT..."
                : adjustment === "add"
                  ? "CONFIRM & ADD STAMPS"
                  : "CONFIRM & DEDUCT STAMPS"}
            </button>

            <p style={styles.note}>
              Changes are applied directly to the customer's
              Shopify loyalty balance. A record is also
              attempted in the loyalty activity history.
            </p>
          </div>
        )}

        {!selectedCustomer && !search.trim() && (
          <p style={styles.helper}>
            Start typing a customer's name or email address
            to find their loyalty account.
          </p>
        )}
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
  label: {
    display: "block",
    color: "#555",
    fontSize: "9px",
    fontWeight: 950,
    letterSpacing: "1px",
    marginBottom: "9px",
  },
  searchInput: {
    width: "100%",
    boxSizing: "border-box",
    padding: "15px",
    border: "1px solid #ccc",
    borderRadius: "7px",
    fontSize: "14px",
    outlineColor: "#45e017",
  },
  results: {
    marginTop: "8px",
    border: "1px solid #ddd",
    borderRadius: "7px",
    overflow: "hidden",
  },
  resultButton: {
    width: "100%",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    padding: "13px",
    border: 0,
    borderBottom: "1px solid #eee",
    background: "#fff",
    cursor: "pointer",
    textAlign: "left",
  },
  resultName: {
    display: "block",
    fontSize: "12px",
    color: "#111",
  },
  resultEmail: {
    display: "block",
    fontSize: "10px",
    color: "#888",
    marginTop: "4px",
  },
  resultStamps: {
    flexShrink: 0,
    background: "#f0f0eb",
    borderRadius: "5px",
    padding: "7px 9px",
    fontSize: "11px",
    fontWeight: 900,
  },
  noResults: {
    padding: "15px",
    color: "#777",
    fontSize: "12px",
  },
  helper: {
    color: "#888",
    fontSize: "12px",
    lineHeight: 1.6,
    margin: "15px 0 0",
  },
  customerCard: {
    marginTop: "20px",
    padding: "20px",
    borderRadius: "9px",
    background: "#f6f6f2",
    border: "1px solid #ddd",
  },
  customerTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "12px",
  },
  customerEyebrow: {
    fontSize: "9px",
    color: "#777",
    fontWeight: 950,
    letterSpacing: "1px",
    margin: "0 0 7px",
  },
  customerName: {
    fontSize: "19px",
    fontWeight: 950,
    margin: 0,
  },
  customerEmail: {
    color: "#777",
    fontSize: "11px",
    margin: "5px 0 0",
  },
  changeButton: {
    background: "#fff",
    border: "1px solid #111",
    borderRadius: "5px",
    padding: "8px 11px",
    fontSize: "9px",
    fontWeight: 950,
    cursor: "pointer",
  },
  balanceArea: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "15px",
    marginTop: "22px",
  },
  balanceLabel: {
    display: "block",
    fontSize: "9px",
    fontWeight: 950,
    color: "#777",
    letterSpacing: "1px",
  },
  balance: {
    fontSize: "38px",
    fontWeight: 950,
    marginTop: "5px",
  },
  balanceTarget: {
    color: "#999",
    fontSize: "20px",
  },
  stampCircles: {
    display: "flex",
    gap: "7px",
    flexWrap: "wrap",
  },
  stampCircle: {
    width: "27px",
    height: "27px",
    borderRadius: "50%",
    border: "2px solid #aaa",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    fontSize: "12px",
    fontWeight: 950,
    color: "#111",
  },
  stampFilled: {
    background: "#B4FF00",
    borderColor: "#111",
  },
  unlocked: {
    display: "inline-block",
    background: "#B4FF00",
    color: "#111",
    padding: "8px 11px",
    borderRadius: "5px",
    fontSize: "9px",
    fontWeight: 950,
    marginTop: "12px",
  },
  divider: {
    height: "1px",
    background: "#ddd",
    margin: "22px 0",
  },
  adjustmentButtons: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
    gap: "9px",
    marginBottom: "20px",
  },
  adjustmentButton: {
    padding: "13px",
    borderRadius: "6px",
    border: "1px solid #111",
    background: "#fff",
    color: "#111",
    fontSize: "10px",
    fontWeight: 950,
    cursor: "pointer",
  },
  addActive: {
    background: "#B4FF00",
    borderWidth: "2px",
  },
  deductActive: {
    background: "#111",
    color: "#B4FF00",
    borderWidth: "2px",
  },
  formGrid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
    gap: "15px",
  },
  select: {
    width: "100%",
    boxSizing: "border-box",
    padding: "13px 42px 13px 13px",
    backgroundColor: "#fff",
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23111' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
    backgroundRepeat: "no-repeat",
    backgroundPosition: "right 14px center",
    backgroundSize: "14px",
    appearance: "none",
    border: "1px solid #ccc",
    borderRadius: "6px",
    fontSize: "13px",
    cursor: "pointer",
  },
  reasonInput: {
    width: "100%",
    boxSizing: "border-box",
    padding: "13px",
    background: "#fff",
    border: "1px solid #ccc",
    borderRadius: "6px",
    fontSize: "12px",
  },
  preview: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    background: "#111",
    color: "#fff",
    padding: "15px",
    borderRadius: "7px",
    marginTop: "18px",
    fontSize: "10px",
    fontWeight: 950,
    letterSpacing: "1px",
  },
  validation: {
    color: "#b00020",
    fontSize: "11px",
    fontWeight: 800,
    margin: "10px 0 0",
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
    padding: "12px",
    fontSize: "12px",
    fontWeight: 800,
    marginTop: "15px",
  },
  auditNote: {
    fontSize: "10px",
    marginTop: "5px",
    fontWeight: 600,
  },
  submitButton: {
    width: "100%",
    marginTop: "18px",
    padding: "16px",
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
