
"use client";

import { useMemo, useState } from "react";
import type { CSSProperties } from "react";

type Customer = {
  id: string;
  name: string;
  email: string;
  stamps?: number;
  allowance?: number | null;
  used?: number | null;
  available?: number | null;
  needsMigration?: boolean;
  legacyStamps?: number | null;
  cardStamps?: number | null;
  cardStampsNeedsMigration?: boolean;
  loyaltyMember: boolean;
  dateOfBirth: string | null;
};

type Props = {
  customers: Customer[];
  onUpdated: (
    customerId: string,
    available: number,
    allowance?: number,
    used?: number
  ) => void;
  onCardStampsUpdated?: (customerId: string, cardStamps: number) => void;
};

type Action = "card_add" | "card_deduct";

const REWARD_CARD_TARGET = 6;
const MAX_ADJUSTMENT = 1000;

export default function CustomerStampManagement({
  customers,
  onCardStampsUpdated,
}: Props) {
  const [search, setSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [action, setAction] = useState<Action>("card_add");
  const [amount, setAmount] = useState("1");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  // Keep the displayed balance current after a successful adjustment,
  // even before the parent dashboard finishes refreshing.
  const [updatedBalances, setUpdatedBalances] = useState<
    Record<string, number>
  >({});

  const loyaltyMembers = useMemo(
    () => customers.filter((customer) => customer.loyaltyMember),
    [customers]
  );

  const matchingCustomers = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return [];

    return loyaltyMembers.filter(
      (customer) =>
        customer.name.toLowerCase().includes(query) ||
        customer.email.toLowerCase().includes(query) ||
        customer.id.toLowerCase().includes(query)
    );
  }, [loyaltyMembers, search]);

  const selectedCustomer = loyaltyMembers.find(
    (customer) => customer.id === selectedCustomerId
  );

  const selectedBalance =
    selectedCustomer == null
      ? null
      : updatedBalances[selectedCustomer.id] ??
        selectedCustomer.cardStamps ??
        null;

  const needsMigration =
    Boolean(selectedCustomer) &&
    (selectedCustomer?.cardStampsNeedsMigration === true ||
      selectedCustomer?.cardStamps == null);

  const adjustmentAmount = Number(amount);

  const validAmount =
    Number.isSafeInteger(adjustmentAmount) &&
    adjustmentAmount >= 1 &&
    adjustmentAmount <= MAX_ADJUSTMENT;

  const isDeduction = action === "card_deduct";

  const newBalance =
    selectedBalance == null || !validAmount
      ? null
      : selectedBalance +
        (isDeduction ? -adjustmentAmount : adjustmentAmount);

  const wouldGoNegative = newBalance != null && newBalance < 0;

  function clearFeedback() {
    setMessage("");
    setError("");
    setWarning("");
  }

  async function readResponse(response: Response): Promise<any> {
    const result = await response.json().catch(() => null);

    if (!result || typeof result !== "object") {
      throw new Error("The server returned an invalid response.");
    }

    return result;
  }

  async function applyAdjustment() {
    clearFeedback();

    if (!selectedCustomer) {
      setError("Please search for and select a loyalty customer.");
      return;
    }

    if (needsMigration || selectedBalance == null) {
      setError(
        "This customer's reward-card balance needs reconciliation. No changes have been made."
      );
      return;
    }

    if (!validAmount) {
      setError(
        `Please enter a whole number between 1 and ${MAX_ADJUSTMENT}.`
      );
      return;
    }

    if (isDeduction && adjustmentAmount > selectedBalance) {
      setError(
        `You cannot deduct ${adjustmentAmount} stamps. This customer only has ${selectedBalance} reward-card stamps.`
      );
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

    const resultingBalance = isDeduction
      ? selectedBalance - adjustmentAmount
      : selectedBalance + adjustmentAmount;

    const actionDescription = isDeduction ? "DEDUCT" : "ADD";

    const confirmed = window.confirm(
      `REWARD-CARD STAMP ADJUSTMENT\n\n` +
        `Customer: ${selectedCustomer.name}\n` +
        `Action: ${actionDescription} ${adjustmentAmount} stamp(s)\n` +
        `Current reward-card balance: ${selectedBalance}\n` +
        `New reward-card balance: ${resultingBalance}\n` +
        `Reward threshold: ${REWARD_CARD_TARGET} stamps\n` +
        `Reason: ${reason.trim()}\n\n` +
        `This changes reward-card stamps only. It will not change the customer's allowance, stamps used, available allowance or wallet.\n\n` +
        `Confirm this adjustment?`
    );

    if (!confirmed) return;

    setLoading(true);

    try {
      const response = await fetch("/api/owners-loyalty", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customerId: selectedCustomer.id,
          action,
          amount: adjustmentAmount,
          reason: reason.trim(),
        }),
        cache: "no-store",
      });

      const result = await readResponse(response);

      if (!response.ok || result.success !== true) {
        throw new Error(
          result.message || "Unable to update this customer's reward card."
        );
      }

      const returnedBalance = Number(result.cardStamps);

      if (
        !Number.isSafeInteger(returnedBalance) ||
        returnedBalance < 0
      ) {
        throw new Error(
          "The server reported an update but returned an invalid reward-card balance. Refresh the dashboard before making another adjustment."
        );
      }

      // Update this component immediately.
      setUpdatedBalances((current) => ({
        ...current,
        [selectedCustomer.id]: returnedBalance,
      }));

      // Notify the parent dashboard so its customer overview and totals
      // can refresh without changing allowance or used-stamp values.
      onCardStampsUpdated?.(selectedCustomer.id, returnedBalance);

      setMessage(
        `${selectedCustomer.name}'s reward-card balance has been updated successfully.`
      );

      if (result.auditLogged === false) {
        setWarning(
          "The reward-card balance was updated, but the activity history entry could not be saved. Please check Supabase."
        );
      }

      setReason("");
      setAmount("1");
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
          <h2 style={styles.title}>REWARD CARD STAMPS.</h2>
          <p style={styles.description}>
            Add or deduct reward-card stamps for an individual customer.
            These adjustments are separate from stamp allowance and stamps
            already used.
          </p>
        </div>

        <div style={styles.headerBadge}>REWARD CARD CONTROL</div>
      </div>

      <div style={styles.panel}>
        <div style={styles.fieldGroup}>
          <label style={styles.label} htmlFor="reward-customer-search">
            SEARCH FOR CUSTOMER
          </label>

          <input
            id="reward-customer-search"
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

          {search.trim() !== "" && !selectedCustomer && (
            <div style={styles.searchResults}>
              {matchingCustomers.length === 0 ? (
                <p style={styles.noResults}>
                  No matching loyalty members found.
                </p>
              ) : (
                matchingCustomers.slice(0, 8).map((customer) => {
                  const balance =
                    updatedBalances[customer.id] ??
                    customer.cardStamps ??
                    null;

                  const migrationRequired =
                    customer.cardStampsNeedsMigration === true ||
                    customer.cardStamps == null;

                  return (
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
                      <span style={styles.resultName}>
                        {customer.name}
                      </span>

                      <span style={styles.resultEmail}>
                        {customer.email}
                      </span>

                      <span style={styles.resultBalance}>
                        {migrationRequired
                          ? "REQUIRES RECONCILIATION"
                          : `${balance} reward-card stamps`}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {selectedCustomer && (
          <div style={styles.selectedCustomer}>
            <div style={styles.selectedTop}>
              <div style={styles.selectedIdentity}>
                <strong>{selectedCustomer.name}</strong>
                <span>{selectedCustomer.email}</span>
                <small>CUSTOMER ID: {selectedCustomer.id}</small>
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
                CHANGE CUSTOMER
              </button>
            </div>

            {needsMigration || selectedBalance == null ? (
              <div style={styles.migrationNotice}>
                <strong>REQUIRES RECONCILIATION</strong>
                <span>
                  This customer's reward-card stamp balance is not verified.
                  No adjustment can be made until the balance has been
                  reconciled.
                </span>
              </div>
            ) : (
              <>
                <div style={styles.balanceCard}>
                  <span style={styles.balanceLabel}>
                    CURRENT REWARD-CARD BALANCE
                  </span>

                  <strong style={styles.balanceNumber}>
                    {selectedBalance}
                  </strong>

                  <span style={styles.balanceSubtext}>
                    REWARD UNLOCKS EVERY {REWARD_CARD_TARGET} STAMPS
                  </span>

                  <div style={styles.progressTrack}>
                    <div
                      style={{
                        ...styles.progressFill,
                        width: `${
                          (selectedBalance % REWARD_CARD_TARGET) === 0 &&
                          selectedBalance > 0
                            ? 100
                            : ((selectedBalance % REWARD_CARD_TARGET) /
                                REWARD_CARD_TARGET) *
                              100
                        }%`,
                      }}
                    />
                  </div>

                  <span style={styles.progressText}>
                    {selectedBalance >= REWARD_CARD_TARGET
                      ? `${Math.floor(
                          selectedBalance / REWARD_CARD_TARGET
                        )} reward threshold(s) reached`
                      : `${
                          REWARD_CARD_TARGET -
                          (selectedBalance % REWARD_CARD_TARGET)
                        } stamp(s) until next reward`}
                  </span>
                </div>

                <div style={styles.separationNotice}>
                  <strong>IMPORTANT — SEPARATE BALANCES</strong>
                  <p>
                    This adjustment changes the reward-card stamp balance
                    only. It does not change the customer's stamp allowance,
                    stamps already used, available allowance, or wallet.
                  </p>
                </div>
              </>
            )}
          </div>
        )}

        <div style={styles.divider} />

        <div style={styles.fieldGroup}>
          <label style={styles.label}>ADJUSTMENT TYPE</label>

          <div style={styles.actionGrid}>
            <button
              type="button"
              onClick={() => {
                setAction("card_add");
                clearFeedback();
              }}
              disabled={loading}
              style={{
                ...styles.actionButton,
                ...(action === "card_add"
                  ? styles.addActionSelected
                  : {}),
              }}
            >
              <strong>+ ADD STAMPS</strong>
              <span>Increase reward-card balance</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAction("card_deduct");
                clearFeedback();
              }}
              disabled={loading}
              style={{
                ...styles.actionButton,
                ...(action === "card_deduct"
                  ? styles.deductActionSelected
                  : {}),
              }}
            >
              <strong>− DEDUCT STAMPS</strong>
              <span>Decrease reward-card balance</span>
            </button>
          </div>
        </div>

        <div style={styles.fieldGroup}>
          <label style={styles.label} htmlFor="reward-stamp-amount">
            NUMBER OF STAMPS
          </label>

          <input
            id="reward-stamp-amount"
            type="number"
            min="1"
            max={MAX_ADJUSTMENT}
            step="1"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              clearFeedback();
            }}
            style={styles.input}
            disabled={loading}
          />

          <p style={styles.fieldNote}>
            Enter a whole number between 1 and {MAX_ADJUSTMENT}.
          </p>
        </div>

        <div style={styles.fieldGroup}>
          <label style={styles.label} htmlFor="reward-stamp-reason">
            REASON FOR ADJUSTMENT
          </label>

          <input
            id="reward-stamp-reason"
            type="text"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setError("");
              setWarning("");
            }}
            maxLength={500}
            placeholder="e.g. Customer service adjustment"
            style={styles.input}
            disabled={loading}
          />

          <p style={styles.fieldNote}>
            Required. This reason is sent with the adjustment for the
            loyalty activity history.
          </p>
        </div>

        <div style={styles.preview}>
          <div>
            <span style={styles.previewLabel}>NEW REWARD-CARD BALANCE</span>

            <strong style={styles.previewTitle}>
              {newBalance == null || !validAmount || wouldGoNegative
                ? "—"
                : `${newBalance} STAMPS`}
            </strong>

            <span style={styles.previewSmall}>
              {isDeduction ? "STAMP DEDUCTION" : "STAMP ADDITION"}
            </span>
          </div>

          <div style={styles.previewRight}>
            <strong>
              {selectedBalance == null ? "—" : selectedBalance}
            </strong>
            <span>CURRENT BALANCE</span>
          </div>
        </div>

        {wouldGoNegative && (
          <div style={styles.error}>
            This deduction would make the reward-card balance negative.
            Reduce the deduction amount.
          </div>
        )}

        {error && <div style={styles.error}>{error}</div>}
        {warning && <div style={styles.warning}>{warning}</div>}

        {message && (
          <div style={styles.success}>
            <strong>{message}</strong>
            <p>
              The reward-card balance has been updated. Allowance and used
              stamps have not been changed.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={applyAdjustment}
          disabled={
            loading ||
            !selectedCustomer ||
            needsMigration ||
            selectedBalance == null ||
            !validAmount ||
            !reason.trim() ||
            reason.trim().length > 500 ||
            wouldGoNegative
          }
          style={{
            ...styles.submitButton,
            opacity:
              loading ||
              !selectedCustomer ||
              needsMigration ||
              selectedBalance == null ||
              !validAmount ||
              !reason.trim() ||
              wouldGoNegative
                ? 0.5
                : 1,
            cursor:
              loading ||
              !selectedCustomer ||
              needsMigration ||
              selectedBalance == null ||
              !validAmount ||
              !reason.trim() ||
              wouldGoNegative
                ? "not-allowed"
                : "pointer",
          }}
        >
          {loading
            ? "UPDATING REWARD CARD..."
            : `${isDeduction ? "DEDUCT" : "ADD"} ${
                validAmount ? adjustmentAmount : ""
              } STAMP(S)`}
        </button>

        <p style={styles.note}>
          Only the reward-card stamp balance is changed. The six-stamp
          reward threshold remains fixed. Every adjustment is sent to the
          owners loyalty API with its reason.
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
    flexDirection: "column",
    gap: "14px",
    padding: "14px",
    marginTop: "12px",
    background: "#f3f8e9",
    border: "1px solid #d6e8b8",
    borderRadius: "6px",
  },
  selectedTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "12px",
    flexWrap: "wrap",
  },
  selectedIdentity: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    fontSize: "12px",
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
  balanceCard: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "7px",
    padding: "20px",
    background: "#111",
    color: "#fff",
    borderRadius: "7px",
  },
  balanceLabel: {
    color: "#aaa",
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "1px",
  },
  balanceNumber: {
    color: "#B4FF00",
    fontSize: "48px",
    lineHeight: 1.1,
    fontWeight: 950,
  },
  balanceSubtext: {
    color: "#ccc",
    fontSize: "9px",
    fontWeight: 800,
    letterSpacing: "1px",
  },
  progressTrack: {
    width: "100%",
    height: "8px",
    background: "#444",
    borderRadius: "20px",
    overflow: "hidden",
    marginTop: "8px",
  },
  progressFill: {
    height: "100%",
    background: "#B4FF00",
    borderRadius: "20px",
    transition: "width 0.2s ease",
  },
  progressText: {
    color: "#ccc",
    fontSize: "10px",
  },
  separationNotice: {
    padding: "12px",
    background: "#fff",
    border: "1px solid #d6e8b8",
    borderRadius: "5px",
    color: "#52613c",
    fontSize: "10px",
    lineHeight: 1.6,
  },
  migrationNotice: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "12px",
    color: "#805600",
    background: "#fff8e5",
    border: "1px solid #ead28a",
    borderRadius: "5px",
    fontSize: "11px",
    lineHeight: 1.5,
  },
  divider: {
    height: "1px",
    background: "#ddd",
    margin: "22px 0",
  },
  actionGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: "10px",
  },
  actionButton: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "16px",
    border: "2px solid #ddd",
    borderRadius: "7px",
    background: "#fff",
    color: "#111",
    textAlign: "left",
    cursor: "pointer",
    fontSize: "11px",
  },
  addActionSelected: {
    border: "2px solid #111",
    background: "#effbdd",
  },
  deductActionSelected: {
    border: "2px solid #111",
    background: "#fff0f0",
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
    color: "#B4FF00",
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
  submitButton: {
    width: "100%",
    marginTop: "18px",
    padding: "17px",
    border: "2px solid #111",
    borderRadius: "7px",
    background: "#B4FF00",
    color: "#111",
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
