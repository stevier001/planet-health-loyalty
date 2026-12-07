
"use client";

import { useEffect, useMemo, useState } from "react";

type Customer = {
  id: string;
  name: string;
  email: string;
  stamps: number;
  loyaltyMember: boolean;
};

type Reward = {
  id: string;
  stamp_number: number;
  reward_name: string;
  reward_description: string;
  is_active: boolean;
};

type Adjustment = "add" | "deduct";

type Props = {
  customers: Customer[];
  onStampsUpdated: (customerId: string, stamps: number) => void;
};

const LIME = "#B4FF00";

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "12px",
  border: "1px solid #444",
  borderRadius: "7px",
  background: "#202020",
  color: "#fff",
  fontSize: "14px",
  outline: "none",
};

const buttonStyle: React.CSSProperties = {
  border: "none",
  borderRadius: "7px",
  padding: "12px 17px",
  fontWeight: 900,
  cursor: "pointer",
  fontSize: "12px",
};

function toShopifyCustomerId(id: string): string | null {
  const value = String(id || "").trim();

  const numericId = value.startsWith("gid://")
    ? value.split("/").pop()
    : value;

  if (!numericId || !/^\d+$/.test(numericId)) {
    return null;
  }

  return `gid://shopify/Customer/${numericId}`;
}

export default function LoyaltyRewardsManagement({
  customers,
  onStampsUpdated,
}: Props) {
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [loadingRewards, setLoadingRewards] = useState(true);
  const [savingReward, setSavingReward] = useState<number | null>(null);

  const [search, setSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");

  const [adjustment, setAdjustment] = useState<Adjustment>("add");
  const [amount, setAmount] = useState("3");
  const [reason, setReason] = useState("");

  const [savingAdjustment, setSavingAdjustment] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    void loadRewards();
  }, []);

  async function loadRewards() {
    try {
      setLoadingRewards(true);
      setError("");

      const response = await fetch("/api/owners-loyalty", {
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Unable to load rewards.");
      }

      setRewards(result.rewards || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load rewards."
      );
    } finally {
      setLoadingRewards(false);
    }
  }

  function updateReward(
    stampNumber: number,
    field: keyof Pick<
      Reward,
      "reward_name" | "reward_description" | "is_active"
    >,
    value: string | boolean
  ) {
    setRewards((current) =>
      current.map((reward) =>
        reward.stamp_number === stampNumber
          ? { ...reward, [field]: value }
          : reward
      )
    );
  }

  async function saveReward(reward: Reward) {
    try {
      setSavingReward(reward.stamp_number);
      setError("");
      setMessage("");

      const response = await fetch("/api/owners-loyalty", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          stampNumber: reward.stamp_number,
          rewardName: reward.reward_name,
          rewardDescription: reward.reward_description,
          isActive: reward.is_active,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Unable to save reward.");
      }

      setRewards((current) =>
        current.map((item) =>
          item.stamp_number === reward.stamp_number
            ? result.reward
            : item
        )
      );

      setMessage(`STAMP ${reward.stamp_number} REWARD SAVED.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save reward."
      );
    } finally {
      setSavingReward(null);
    }
  }

  const filteredCustomers = useMemo(() => {
    const query = search.trim().toLowerCase();

    return customers
      .filter((customer) => customer.loyaltyMember)
      .filter((customer) => {
        if (!query) return true;

        return (
          customer.name.toLowerCase().includes(query) ||
          customer.email.toLowerCase().includes(query) ||
          customer.id.toLowerCase().includes(query)
        );
      })
      .slice(0, 30);
  }, [customers, search]);

  const selectedCustomer = customers.find(
    (customer) => customer.id === selectedCustomerId
  );

  function changeAdjustment(nextAdjustment: Adjustment) {
    setAdjustment(nextAdjustment);
    setAmount(nextAdjustment === "add" ? "3" : "1");
    setError("");
    setMessage("");
  }

  async function submitAdjustment() {
    if (!selectedCustomer) {
      setError("Please select a customer.");
      return;
    }

    const shopifyCustomerId = toShopifyCustomerId(
      selectedCustomer.id
    );

    if (!shopifyCustomerId) {
      setError("This customer's Shopify ID is invalid.");
      return;
    }

    const adjustmentAmount = Number(amount);

    const validAddition =
      adjustment === "add" && [3, 6].includes(adjustmentAmount);

    const validDeduction =
      adjustment === "deduct" &&
      Number.isInteger(adjustmentAmount) &&
      adjustmentAmount >= 1 &&
      adjustmentAmount <= 6;

    if (!validAddition && !validDeduction) {
      setError(
        adjustment === "add"
          ? "You can only add 3 or 6 stamps."
          : "You can deduct between 1 and 6 stamps."
      );
      return;
    }

    if (!reason.trim()) {
      setError("Please enter a reason for this adjustment.");
      return;
    }

    try {
      setSavingAdjustment(true);
      setError("");
      setMessage("");

      const response = await fetch("/api/owners-loyalty", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customerId: shopifyCustomerId,
          adjustment,
          amount: adjustmentAmount,
          reason: reason.trim(),
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to update customer stamps."
        );
      }

      onStampsUpdated(selectedCustomer.id, result.stamps);

      setMessage(
        `${selectedCustomer.name}: ${result.previousStamps} → ${result.stamps} TOTAL STAMPS. ${
          result.auditLogged
            ? "AUDIT RECORDED."
            : "WARNING: AUDIT LOGGING FAILED."
        }`
      );

      setReason("");
      setAmount(adjustment === "add" ? "3" : "1");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update customer stamps."
      );
    } finally {
      setSavingAdjustment(false);
    }
  }

  return (
    <section style={styles.section}>
      <div style={styles.header}>
        <div>
          <div style={styles.eyebrow}>CUSTOMER LOYALTY CONTROL</div>
          <h2 style={styles.heading}>LOYALTY & REWARDS.</h2>
          <p style={styles.description}>
            Control rewards and manage customer stamp balances.
          </p>
        </div>

        <div style={styles.headerBadge}>OWNER ACCESS</div>
      </div>

      {error && <div style={styles.error}>{error}</div>}
      {message && <div style={styles.success}>{message}</div>}

      <div style={styles.subHeader}>
        <h3 style={styles.subHeading}>THE SIX STAMP REWARDS</h3>
        <span style={styles.smallText}>EDIT YOUR OFFERS</span>
      </div>

      {loadingRewards ? (
        <div style={styles.loading}>LOADING REWARDS...</div>
      ) : (
        <div style={styles.rewardGrid}>
          {Array.from({ length: 6 }, (_, index) => {
            const stampNumber = index + 1;

            const reward = rewards.find(
              (item) => item.stamp_number === stampNumber
            );

            if (!reward) {
              return (
                <div key={stampNumber} style={styles.rewardCard}>
                  <strong>STAMP {stampNumber}</strong>
                  <p style={styles.smallText}>
                    Reward record missing. Check the Supabase table.
                  </p>
                </div>
              );
            }

            return (
              <div key={reward.stamp_number} style={styles.rewardCard}>
                <div style={styles.rewardTop}>
                  <span style={styles.stampNumber}>
                    STAMP {reward.stamp_number}
                  </span>

                  <span
                    style={{
                      ...styles.status,
                      color: reward.is_active ? LIME : "#999",
                    }}
                  >
                    {reward.is_active ? "ACTIVE" : "INACTIVE"}
                  </span>
                </div>

                <label style={styles.label}>REWARD NAME</label>

                <input
                  style={inputStyle}
                  value={reward.reward_name}
                  maxLength={120}
                  placeholder="e.g. Free coffee"
                  onChange={(event) =>
                    updateReward(
                      stampNumber,
                      "reward_name",
                      event.target.value
                    )
                  }
                />

                <label style={styles.label}>DESCRIPTION</label>

                <textarea
                  style={{
                    ...inputStyle,
                    minHeight: "75px",
                    resize: "vertical",
                  }}
                  value={reward.reward_description}
                  maxLength={500}
                  placeholder="Describe the reward..."
                  onChange={(event) =>
                    updateReward(
                      stampNumber,
                      "reward_description",
                      event.target.value
                    )
                  }
                />

                <label style={styles.toggle}>
                  <input
                    type="checkbox"
                    checked={reward.is_active}
                    onChange={(event) =>
                      updateReward(
                        stampNumber,
                        "is_active",
                        event.target.checked
                      )
                    }
                  />
                  Reward active
                </label>

                <button
                  style={{
                    ...buttonStyle,
                    width: "100%",
                    background: LIME,
                    color: "#111",
                    opacity:
                      savingReward === stampNumber ? 0.6 : 1,
                  }}
                  disabled={savingReward !== null}
                  onClick={() => void saveReward(reward)}
                >
                  {savingReward === stampNumber
                    ? "SAVING..."
                    : "SAVE REWARD"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <button
        style={{
          ...buttonStyle,
          background: "#333",
          color: "#fff",
          marginTop: "15px",
        }}
        onClick={() => void loadRewards()}
        disabled={loadingRewards}
      >
        REFRESH REWARDS ↻
      </button>

      <div style={styles.divider} />

      <div style={styles.subHeader}>
        <h3 style={styles.subHeading}>MANUAL STAMP ADJUSTMENTS</h3>
        <span style={styles.smallText}>ADD OR DEDUCT</span>
      </div>

      <p style={styles.description}>
        Search for an existing loyalty member and make a recorded adjustment.
      </p>

      <label style={styles.label}>SEARCH CUSTOMERS</label>

      <input
        style={inputStyle}
        value={search}
        placeholder="Search by customer name or email..."
        onChange={(event) => {
          setSearch(event.target.value);
          setSelectedCustomerId("");
        }}
      />

      {search.trim() && (
        <div style={styles.customerResults}>
          {filteredCustomers.map((customer) => (
            <button
              type="button"
              key={customer.id}
              style={{
                ...styles.customerResult,
                background:
                  selectedCustomerId === customer.id
                    ? "#303b19"
                    : "#202020",
                borderColor:
                  selectedCustomerId === customer.id
                    ? LIME
                    : "#444",
              }}
              onClick={() => setSelectedCustomerId(customer.id)}
            >
              <span>
                <strong>{customer.name || "Unnamed customer"}</strong>
                <small>{customer.email || "No email address"}</small>
              </span>

              <strong style={{ color: LIME }}>
                {customer.stamps} TOTAL
              </strong>
            </button>
          ))}

          {filteredCustomers.length === 0 && (
            <div style={styles.noResults}>
              No matching loyalty customers found.
            </div>
          )}
        </div>
      )}

      {selectedCustomer && (
        <div style={styles.adjustmentPanel}>
          <div style={styles.selectedCustomer}>
            <div>
              <div style={styles.smallText}>SELECTED CUSTOMER</div>
              <strong>{selectedCustomer.name}</strong>
              <div style={styles.customerEmail}>
                {selectedCustomer.email}
              </div>
            </div>

            <div style={styles.balance}>
              <strong>{selectedCustomer.stamps}</strong>
              <span>TOTAL STAMPS</span>
            </div>
          </div>

          <div style={styles.formGrid}>
            <div>
              <label style={styles.label}>ADJUSTMENT</label>

              <select
                style={inputStyle}
                value={adjustment}
                onChange={(event) =>
                  changeAdjustment(event.target.value as Adjustment)
                }
              >
                <option value="add">Add stamps</option>
                <option value="deduct">Deduct stamps</option>
              </select>
            </div>

            <div>
              <label style={styles.label}>NUMBER OF STAMPS</label>

              <select
                style={inputStyle}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              >
                {(adjustment === "add" ? [3, 6] : [1, 2, 3, 4, 5, 6]).map(
                  (number) => (
                    <option key={number} value={number}>
                      {number} {number === 1 ? "stamp" : "stamps"}
                    </option>
                  )
                )}
              </select>
            </div>
          </div>

          <label style={styles.label}>REASON FOR ADJUSTMENT *</label>

          <textarea
            style={{
              ...inputStyle,
              minHeight: "85px",
              resize: "vertical",
            }}
            value={reason}
            maxLength={500}
            placeholder="Explain why this customer's stamps are being changed..."
            onChange={(event) => setReason(event.target.value)}
          />

          <button
            style={{
              ...buttonStyle,
              width: "100%",
              marginTop: "15px",
              background: adjustment === "add" ? LIME : "#ff7777",
              color: "#111",
              opacity: savingAdjustment ? 0.6 : 1,
            }}
            disabled={savingAdjustment}
            onClick={() => void submitAdjustment()}
          >
            {savingAdjustment
              ? "UPDATING CUSTOMER..."
              : adjustment === "add"
                ? `ADD ${amount} STAMPS`
                : `DEDUCT ${amount} STAMPS`}
          </button>

          <p style={styles.auditNote}>
            Every adjustment requires a reason and is recorded in the
            loyalty activity history.
          </p>
        </div>
      )}
    </section>
  );
}

const styles: Record<string, React.CSSProperties> = {
  section: {
    background: "#111",
    color: "#fff",
    padding: "28px",
    borderRadius: "14px",
    marginBottom: "35px",
    border: "1px solid #292929",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "15px",
    flexWrap: "wrap",
    marginBottom: "28px",
  },
  eyebrow: {
    color: LIME,
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "2px",
    marginBottom: "10px",
  },
  heading: {
    fontSize: "clamp(25px, 4vw, 36px)",
    fontWeight: 950,
    letterSpacing: "-1.5px",
    margin: 0,
  },
  description: {
    color: "#aaa",
    fontSize: "13px",
    lineHeight: 1.6,
    margin: "9px 0 18px",
  },
  headerBadge: {
    color: LIME,
    border: `1px solid ${LIME}`,
    borderRadius: "20px",
    padding: "8px 12px",
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "1px",
  },
  subHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    flexWrap: "wrap",
    marginBottom: "17px",
  },
  subHeading: {
    fontSize: "15px",
    fontWeight: 950,
    letterSpacing: "0.5px",
    margin: 0,
  },
  smallText: {
    color: "#999",
    fontSize: "10px",
    fontWeight: 800,
    letterSpacing: "1px",
  },
  rewardGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
    gap: "13px",
  },
  rewardCard: {
    background: "#191919",
    border: "1px solid #333",
    borderRadius: "10px",
    padding: "16px",
    display: "flex",
    flexDirection: "column",
    gap: "11px",
  },
  rewardTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "3px",
  },
  stampNumber: {
    color: LIME,
    fontSize: "12px",
    fontWeight: 950,
    letterSpacing: "1px",
  },
  status: {
    fontSize: "10px",
    fontWeight: 900,
  },
  label: {
    display: "block",
    color: "#aaa",
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "1px",
    marginTop: "5px",
    marginBottom: "7px",
  },
  toggle: {
    display: "flex",
    alignItems: "center",
    gap: "9px",
    color: "#ddd",
    fontSize: "12px",
    fontWeight: 700,
    margin: "3px 0",
  },
  divider: {
    height: "1px",
    background: "#333",
    margin: "35px 0",
  },
  loading: {
    color: LIME,
    padding: "20px 0",
    fontWeight: 900,
    fontSize: "12px",
  },
  error: {
    background: "#401e1e",
    color: "#ffaaaa",
    padding: "13px",
    borderRadius: "7px",
    marginBottom: "18px",
    fontSize: "12px",
  },
  success: {
    background: "#263516",
    color: LIME,
    padding: "13px",
    borderRadius: "7px",
    marginBottom: "18px",
    fontSize: "12px",
    fontWeight: 800,
    lineHeight: 1.5,
  },
  customerResults: {
    display: "grid",
    gap: "7px",
    marginTop: "10px",
    maxHeight: "280px",
    overflowY: "auto",
  },
  customerResult: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    padding: "12px",
    border: "1px solid #444",
    borderRadius: "7px",
    color: "#fff",
    textAlign: "left",
    cursor: "pointer",
  },
  customerEmail: {
    color: "#999",
    fontSize: "11px",
    marginTop: "5px",
  },
  noResults: {
    color: "#999",
    padding: "15px",
    fontSize: "12px",
  },
  adjustmentPanel: {
    background: "#191919",
    border: "1px solid #444",
    borderRadius: "10px",
    padding: "18px",
    marginTop: "18px",
  },
  selectedCustomer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "15px",
    flexWrap: "wrap",
    marginBottom: "20px",
  },
  balance: {
    display: "flex",
    alignItems: "baseline",
    gap: "5px",
    color: LIME,
  },
  formGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
    gap: "12px",
    marginBottom: "15px",
  },
  auditNote: {
    color: "#999",
    fontSize: "11px",
    lineHeight: 1.5,
    marginBottom: 0,
  },
};
