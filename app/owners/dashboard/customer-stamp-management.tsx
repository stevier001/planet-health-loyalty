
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

type Target = "individual" | "bulk";

type Props = {
  customers: Customer[];
  onUpdated: (
    customerId: string,
    available: number,
    allowance?: number,
    used?: number
  ) => void;
};

type ResultSummary = {
  succeeded: number;
  failed: number;
  total: number;
  skipped?: number;
};

type LoyaltyValues = {
  allowance: number;
  used: number;
  available: number;
};

const ALLOWED_ALLOWANCES = [6, 9, 12];

function getLoyaltyValues(customer: Customer): LoyaltyValues | null {
  const allowance = customer.allowance;
  const used = customer.used;
  const available = customer.available;

  if (
    customer.needsMigration === true ||
    !ALLOWED_ALLOWANCES.includes(Number(allowance)) ||
    !Number.isSafeInteger(used) ||
    Number(used) < 0 ||
    Number(used) > Number(allowance) ||
    !Number.isSafeInteger(available) ||
    Number(available) !== Number(allowance) - Number(used)
  ) {
    return null;
  }

  return {
    allowance: Number(allowance),
    used: Number(used),
    available: Number(available),
  };
}

export default function CustomerStampManagement({
  customers,
  onUpdated,
}: Props) {
  const [target, setTarget] = useState<Target>("individual");
  const [amount, setAmount] = useState("6");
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

  const eligibleMembers = useMemo(
    () => loyaltyMembers.filter((customer) => getLoyaltyValues(customer)),
    [loyaltyMembers]
  );

  const migrationMembers = useMemo(
    () => loyaltyMembers.filter((customer) => !getLoyaltyValues(customer)),
    [loyaltyMembers]
  );

  const matchingCustomers = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return loyaltyMembers;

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

  const selectedValues = selectedCustomer
    ? getLoyaltyValues(selectedCustomer)
    : null;

  const selectedNeedsMigration =
    Boolean(selectedCustomer) && !selectedValues;

  const stampAmount = Number(amount);
  const validAmount = ALLOWED_ALLOWANCES.includes(stampAmount);
  const isBulk = target === "bulk";

  function clearFeedback() {
    setError("");
    setMessage("");
    setWarning("");
    setSummary(null);
  }

  async function readResponse(response: Response): Promise<any> {
    const result = await response.json().catch(() => null);

    if (!result || typeof result !== "object") {
      throw new Error("The server returned an invalid response.");
    }

    return result;
  }

  function updateCustomerFromResult(
    customerId: string,
    values: any
  ): boolean {
    const allowance = Number(values?.allowance);
    const used = Number(values?.used);
    const available = Number(values?.available);

    if (
      !ALLOWED_ALLOWANCES.includes(allowance) ||
      !Number.isSafeInteger(used) ||
      used < 0 ||
      used > allowance ||
      !Number.isSafeInteger(available) ||
      available !== allowance - used
    ) {
      return false;
    }

    onUpdated(customerId, available, allowance, used);
    return true;
  }

  async function applyAdjustment() {
    clearFeedback();

    if (!validAmount) {
      setError("Please choose a total allowance of 6, 9 or 12.");
      return;
    }

    if (!reason.trim()) {
      setError("Please enter a reason for this allowance change.");
      return;
    }

    if (reason.trim().length > 500) {
      setError("The reason must be 500 characters or fewer.");
      return;
    }

    if (isBulk) {
      if (eligibleMembers.length === 0) {
        setError(
          "There are no loyalty members with verified allowance data to update."
        );
        return;
      }

      const confirmed = window.confirm(
        `BULK ALLOWANCE UPDATE\n\n` +
          `New total allowance: ${stampAmount}\n` +
          `Eligible customers: ${eligibleMembers.length}\n` +
          `Customers requiring migration: ${migrationMembers.length}\n` +
          `Reason: ${reason.trim()}\n\n` +
          `This will set the total allowance for each eligible customer. ` +
          `Existing used stamps will be preserved. Customers whose used ` +
          `stamps exceed the new allowance will not be updated.\n\n` +
          `Customers requiring migration will be excluded.\n\n` +
          `Are you sure you want to continue?`
      );

      if (!confirmed) return;

      await submitBulkAdjustment();
      return;
    }

    if (!selectedCustomer) {
      setError("Please search for and select a loyalty member.");
      return;
    }

    const currentValues = getLoyaltyValues(selectedCustomer);

    if (!currentValues) {
      setError(
        "This customer's allowance data needs migration or reconciliation. No changes have been made."
      );
      return;
    }

    if (currentValues.used > stampAmount) {
      setError(
        `This customer has already used ${currentValues.used} stamps. Their allowance cannot be reduced to ${stampAmount}.`
      );
      return;
    }

    const newAvailable = stampAmount - currentValues.used;

    const confirmed = window.confirm(
      `INDIVIDUAL ALLOWANCE UPDATE\n\n` +
        `Customer: ${selectedCustomer.name}\n` +
        `Current allowance: ${currentValues.allowance}\n` +
        `Stamps used: ${currentValues.used}\n` +
        `New total allowance: ${stampAmount}\n` +
        `New available allowance: ${newAvailable}\n` +
        `Reason: ${reason.trim()}\n\n` +
        `The used count will be preserved. The six-stamp reward card will not be changed.\n\n` +
        `Confirm this update?`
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

          // The API treats amount as the new total allowance.
          // "add" is retained as the existing request-format value.
          adjustment: "add",
          amount: stampAmount,
          reason: reason.trim(),
        }),
        cache: "no-store",
      });

      const result = await readResponse(response);

      if (!response.ok || result.success !== true) {
        throw new Error(
          result.message || "Unable to update this customer's allowance."
        );
      }

      const updated = updateCustomerFromResult(
        selectedCustomer.id,
        result
      );

      if (!updated) {
        throw new Error(
          "The server reported a successful update but returned invalid allowance values. Refresh the dashboard before making another change."
        );
      }

      setMessage(
        `${selectedCustomer.name}'s allowance has been updated successfully.`
      );

      setSummary({
        succeeded: 1,
        failed: 0,
        total: 1,
      });

      if (result.auditLogged === false) {
        setWarning(
          "The allowance was updated, but the activity history entry could not be saved. Please check Supabase."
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

  async function submitBulkAdjustment() {
    setLoading(true);

    try {
      const response = await fetch("/api/owners-loyalty", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          // Retain the existing API action format.
          // The amount is the new total allowance, not an addition.
          action: "bulk_add",
          customerIds: eligibleMembers.map((customer) => customer.id),
          amount: stampAmount,
          reason: reason.trim(),
        }),
        cache: "no-store",
      });

      const result = await readResponse(response);

      let refreshedCount = 0;
      let invalidResultCount = 0;

      if (Array.isArray(result.results)) {
        for (const item of result.results) {
          if (
            item?.success === true &&
            typeof item.customerId === "string"
          ) {
            const updated = updateCustomerFromResult(
              item.customerId,
              item
            );

            if (updated) {
              refreshedCount += 1;
            } else {
              invalidResultCount += 1;
            }
          }
        }
      }

      if (!response.ok) {
        throw new Error(
          result.message || "Unable to complete the bulk allowance update."
        );
      }

      const succeeded = Number(result.succeeded) || 0;
      const failed = Number(result.failed) || 0;
      const total = Number(result.totalCustomers) || eligibleMembers.length;

      setSummary({
        succeeded,
        failed,
        total,
        skipped: migrationMembers.length,
      });

      setMessage(
        result.message || "Bulk allowance update completed."
      );

      const auditFailures = Array.isArray(result.results)
        ? result.results.filter(
            (item: {
              success?: boolean;
              auditLogged?: boolean;
            }) => item.success === true && item.auditLogged === false
          ).length
        : 0;

      if (auditFailures > 0) {
        setWarning(
          `${auditFailures} successful allowance updates could not be recorded in the activity history. Please check Supabase.`
        );
      }

      if (invalidResultCount > 0) {
        setWarning(
          `${invalidResultCount} successful server responses contained invalid allowance values. Refresh the dashboard to retrieve the latest customer data.`
        );
      }

      if (failed > 0) {
        setError(
          `${failed} customers could not be updated. ${refreshedCount} successful customer records have been refreshed. Check the results before repeating this operation.`
        );
      }

      if (failed === 0 && auditFailures === 0 && invalidResultCount === 0) {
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

  const cannotSubmit =
    loading ||
    !validAmount ||
    !reason.trim() ||
    reason.trim().length > 500 ||
    (isBulk
      ? eligibleMembers.length === 0
      : !selectedCustomer || !selectedValues);

  return (
    <section style={styles.section}>
      <div style={styles.header}>
        <div>
          <p style={styles.eyebrow}>CUSTOMER ACCOUNT CONTROL</p>
          <h2 style={styles.title}>STAMP MANAGEMENT.</h2>
          <p style={styles.description}>
            Set the total stamp allowance for an individual customer or
            eligible loyalty members. Used stamps are preserved.
          </p>
        </div>

        <div style={styles.headerBadge}>ALLOWANCE CONTROL</div>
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
            <option value="bulk">Eligible loyalty members</option>
          </select>
        </div>

        {!isBulk && (
          <div style={styles.fieldGroup}>
            <label
              style={styles.label}
              htmlFor="stamp-customer-search"
            >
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
                  matchingCustomers.slice(0, 8).map((customer) => {
                    const values = getLoyaltyValues(customer);

                    return (
                      <button
                        key={customer.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(customer.id);
                          setSearch(
                            `${customer.name} — ${customer.email}`
                          );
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
                          {values
                            ? `${values.available} available / ${values.allowance} allowance`
                            : "REQUIRES MIGRATION"}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {selectedCustomer && (
              <div style={styles.selectedCustomer}>
                <div style={styles.selectedIdentity}>
                  <strong>{selectedCustomer.name}</strong>
                  <span>{selectedCustomer.email}</span>
                </div>

                {selectedValues ? (
                  <div style={styles.balanceGrid}>
                    <div style={styles.balanceItem}>
                      <strong>{selectedValues.allowance}</strong>
                      <span>ALLOWANCE</span>
                    </div>

                    <div style={styles.balanceItem}>
                      <strong>{selectedValues.used}</strong>
                      <span>USED</span>
                    </div>

                    <div style={styles.balanceItem}>
                      <strong>{selectedValues.available}</strong>
                      <span>AVAILABLE</span>
                    </div>
                  </div>
                ) : (
                  <div style={styles.migrationNotice}>
                    <strong>REQUIRES MIGRATION</strong>
                    <span>
                      Allowance cannot be changed until this customer's
                      historical data has been reconciled.
                    </span>
                    {selectedCustomer.legacyStamps !== null &&
                      selectedCustomer.legacyStamps !== undefined && (
                        <span>
                          Legacy stamp value: {selectedCustomer.legacyStamps}
                        </span>
                      )}
                  </div>
                )}

                <div style={styles.cardStampInfo}>
                  <span>REWARD CARD PROGRESS</span>
                  <strong>
                    {selectedCustomer.cardStampsNeedsMigration
                      ? "Needs reconciliation"
                      : selectedCustomer.cardStamps == null
                        ? "Not available"
                        : `${selectedCustomer.cardStamps} / 6`}
                  </strong>
                  <small>
                    Separate from the allowance. This update will not change
                    reward-card progress.
                  </small>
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
            <div style={styles.memberCounts}>
              <div>
                <span style={styles.summaryLabel}>
                  REGISTERED LOYALTY MEMBERS
                </span>
                <strong style={styles.memberNumber}>
                  {loyaltyMembers.length.toLocaleString("en-GB")}
                </strong>
              </div>

              <div>
                <span style={styles.summaryLabel}>
                  ELIGIBLE TO UPDATE
                </span>
                <strong style={styles.memberNumber}>
                  {eligibleMembers.length.toLocaleString("en-GB")}
                </strong>
              </div>

              <div>
                <span style={styles.summaryLabel}>
                  REQUIRING MIGRATION
                </span>
                <strong style={styles.migrationNumber}>
                  {migrationMembers.length.toLocaleString("en-GB")}
                </strong>
              </div>
            </div>

            <p style={styles.summaryDescription}>
              Only customers with verified allowance and used values will be
              included. Customers requiring migration are excluded and will
              not be changed.
            </p>
          </div>
        )}

        <div style={styles.divider} />

        <div style={styles.fieldGroup}>
          <label style={styles.label} htmlFor="stamp-amount">
            NEW TOTAL STAMP ALLOWANCE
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
            <option value="6">6 stamps total</option>
            <option value="9">9 stamps total</option>
            <option value="12">12 stamps total</option>
          </select>
        </div>

        <div style={styles.fieldGroup}>
          <label style={styles.label} htmlFor="stamp-reason">
            REASON FOR ALLOWANCE CHANGE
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
            placeholder="Enter reason for changing the allowance"
            style={styles.input}
            disabled={loading}
          />

          <p style={styles.fieldNote}>
            Required. This reason will be recorded in the loyalty activity
            history.
          </p>
        </div>

        <div style={styles.preview}>
          <div>
            <span style={styles.previewLabel}>NEW ALLOWANCE</span>

            <strong style={styles.previewTitle}>
              {stampAmount} STAMPS
            </strong>

            <span style={styles.previewSmall}>
              TOTAL ENTITLEMENT, NOT AN ADDITION
            </span>
          </div>

          <div style={styles.previewRight}>
            <strong>
              {isBulk
                ? eligibleMembers.length.toLocaleString("en-GB")
                : selectedCustomer
                  ? "1"
                  : "—"}
            </strong>
            <span>
              {isBulk ? "ELIGIBLE CUSTOMERS" : "CUSTOMER"}
            </span>
          </div>
        </div>

        <div style={styles.info}>
          <strong>Important:</strong>{" "}
          This sets the customer's total allowance to {stampAmount}. Any
          stamps already used are preserved, and the available balance is
          recalculated. It does not change the separate six-stamp reward
          card, reward definitions, redemption history or wallet.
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
                  <span>PROCESSED</span>
                </div>
              </div>
            )}

            {summary?.skipped ? (
              <p style={styles.skippedNote}>
                {summary.skipped} customers requiring migration were excluded.
              </p>
            ) : null}
          </div>
        )}

        <button
          type="button"
          onClick={applyAdjustment}
          disabled={cannotSubmit}
          style={{
            ...styles.submitButton,
            opacity: cannotSubmit ? 0.5 : 1,
            cursor: cannotSubmit ? "not-allowed" : "pointer",
          }}
        >
          {loading
            ? "UPDATING ALLOWANCE..."
            : `SET ALLOWANCE TO ${stampAmount} ${
                isBulk ? "FOR ELIGIBLE MEMBERS" : "FOR CUSTOMER"
              }`}
        </button>

        <p style={styles.note}>
          Successful changes update the Shopify allowance metafields and
          attempt to record the action in the loyalty activity history.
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
    flexDirection: "column",
    gap: "14px",
    padding: "14px",
    marginTop: "12px",
    background: "#f3f8e9",
    border: "1px solid #d6e8b8",
    borderRadius: "6px",
  },
  selectedIdentity: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    fontSize: "12px",
  },
  balanceGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    gap: "8px",
  },
  balanceItem: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
    padding: "12px 6px",
    background: "#fff",
    border: "1px solid #d6e8b8",
    borderRadius: "5px",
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
  cardStampInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "12px",
    background: "#fff",
    border: "1px solid #ddd",
    borderRadius: "5px",
    fontSize: "10px",
  },
  changeButton: {
    alignSelf: "flex-start",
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
    flexDirection: "column",
    gap: "15px",
    background: "#f5f5f5",
    border: "1px solid #ddd",
    borderRadius: "7px",
    padding: "17px",
  },
  memberCounts: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
    gap: "15px",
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
  migrationNumber: {
    display: "block",
    fontSize: "27px",
    fontWeight: 950,
    color: "#a66a00",
  },
  summaryDescription: {
    maxWidth: "600px",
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
  skippedNote: {
    margin: "12px 0 0",
    fontSize: "11px",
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
