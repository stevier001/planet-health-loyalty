
"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";

type Reward = {
  id: string;
  milestone: number;
  reward_name: string;
  reward_description: string;
  is_active: boolean;
};

const MILESTONES = [3, 6, 9];

const LIME = "#B4FF00";

const inputStyle: CSSProperties = {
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

const buttonStyle: CSSProperties = {
  border: "none",
  borderRadius: "7px",
  padding: "12px 17px",
  fontWeight: 900,
  cursor: "pointer",
  fontSize: "12px",
};

export default function LoyaltyRewardsManagement() {
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [loadingRewards, setLoadingRewards] = useState(true);
  const [savingReward, setSavingReward] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    void loadRewards();
  }, []);

  async function loadRewards() {
    try {
      setLoadingRewards(true);
      setError("");
      setMessage("");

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
    milestone: number,
    field: "reward_name" | "reward_description" | "is_active",
    value: string | boolean
  ) {
    setRewards((current) =>
      current.map((reward) =>
        reward.milestone === milestone
          ? { ...reward, [field]: value }
          : reward
      )
    );
  }

  async function saveReward(reward: Reward) {
    try {
      setSavingReward(reward.milestone);
      setError("");
      setMessage("");

      const response = await fetch("/api/owners-loyalty", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          milestone: reward.milestone,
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
          item.milestone === reward.milestone
            ? result.reward
            : item
        )
      );

      setMessage(`VISIT ${reward.milestone} REWARD SAVED.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save reward."
      );
    } finally {
      setSavingReward(null);
    }
  }

  return (
    <section style={styles.section}>
      <div style={styles.header}>
        <div>
          <div style={styles.eyebrow}>
            CUSTOMER LOYALTY CONTROL
          </div>

          <h2 style={styles.heading}>
            VISIT REWARDS MANAGEMENT.
          </h2>

          <p style={styles.description}>
            Control the three rewards customers can unlock through the
            Planet Health Visit Rewards programme. Configure the offers
            for visits 3, 6 and 9, and choose whether each reward is active.
            Every new cycle follows the same milestones.
          </p>
        </div>

        <div style={styles.headerBadge}>
          OWNER ACCESS
        </div>
      </div>

      {error && (
        <div style={styles.error}>
          {error}
        </div>
      )}

      {message && (
        <div style={styles.success}>
          {message}
        </div>
      )}

      <div style={styles.subHeader}>
        <h3 style={styles.subHeading}>
          YOUR THREE VISIT REWARDS
        </h3>

        <span style={styles.smallText}>
          EDIT YOUR OFFERS
        </span>
      </div>

      {loadingRewards ? (
        <div style={styles.loading}>
          LOADING REWARDS...
        </div>
      ) : (
        <div style={styles.rewardGrid}>
          {MILESTONES.map((milestone) => {
            const reward = rewards.find(
              (item) => item.milestone === milestone
            );

            if (!reward) {
              return (
                <div key={milestone} style={styles.rewardCard}>
                  <strong style={styles.stampNumber}>
                    VISIT {milestone}
                  </strong>

                  <p style={styles.smallText}>
                    Reward definition missing. Check the Supabase table.
                  </p>
                </div>
              );
            }

            return (
              <div key={milestone} style={styles.rewardCard}>
                <div style={styles.rewardTop}>
                  <span style={styles.stampNumber}>
                    VISIT {milestone}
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

                <label
                  style={styles.label}
                  htmlFor={`reward-name-${milestone}`}
                >
                  REWARD NAME
                </label>

                <input
                  id={`reward-name-${milestone}`}
                  style={inputStyle}
                  value={reward.reward_name}
                  maxLength={120}
                  placeholder="e.g. Free coffee"
                  onChange={(event) =>
                    updateReward(
                      milestone,
                      "reward_name",
                      event.target.value
                    )
                  }
                />

                <label
                  style={styles.label}
                  htmlFor={`reward-description-${milestone}`}
                >
                  DESCRIPTION
                </label>

                <textarea
                  id={`reward-description-${milestone}`}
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
                      milestone,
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
                        milestone,
                        "is_active",
                        event.target.checked
                      )
                    }
                  />
                  Reward active
                </label>

                <button
                  type="button"
                  style={{
                    ...buttonStyle,
                    width: "100%",
                    background: LIME,
                    color: "#111",
                    opacity:
                      savingReward === milestone ? 0.6 : 1,
                  }}
                  disabled={savingReward !== null}
                  onClick={() => void saveReward(reward)}
                >
                  {savingReward === milestone
                    ? "SAVING..."
                    : "SAVE REWARD"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <button
        type="button"
        style={{
          ...buttonStyle,
          background: "#333",
          color: "#fff",
          marginTop: "15px",
        }}
        onClick={() => void loadRewards()}
        disabled={loadingRewards || savingReward !== null}
      >
        REFRESH REWARDS ↻
      </button>
    </section>
  );
}

const styles: Record<string, CSSProperties> = {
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
    maxWidth: "650px",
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
};
