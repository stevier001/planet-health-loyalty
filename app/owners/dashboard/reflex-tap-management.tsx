
"use client";

import { useCallback, useEffect, useState } from "react";

type Challenge = {
  id: string;
  game_name: string;
  is_active: boolean;
  target_ms: number;
  prize_name: string;
  prize_description: string | null;
  prize_value: number;
  prize_stock: number | null;
  max_winners: number | null;
  cooldown_days: number;
};

type Stats = {
  totalAttempts: number;
  totalWinners: number;
  claimedWinners: number;
  unclaimedWinners: number;
};

type CustomerDetails = {
  customer_name?: string;
  customer_email?: string;
};

type Winner = CustomerDetails & {
  id: string;
  attempt_id: string;
  customer_id: string;
  prize_name: string;
  won_at: string;
  eligible_again_at: string;
  prize_claimed: boolean;
  prize_claimed_at: string | null;
};

type Attempt = CustomerDetails & {
  id: string;
  customer_id: string;
  started_at: string;
  stopped_at: string | null;
  elapsed_ms: number | null;
  target_ms: number;
  is_winner: boolean;
  status: string;
};

type ApiResponse = {
  success: boolean;
  message?: string;
  challenge?: Challenge;
  stats?: Stats;
  recentWinners?: Winner[];
  recentAttempts?: Attempt[];
};

const initialStats: Stats = {
  totalAttempts: 0,
  totalWinners: 0,
  claimedWinners: 0,
  unclaimedWinners: 0,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "13px 14px",
  border: "1px solid #dedbd5",
  borderRadius: 9,
  background: "#fff",
  color: "#111",
  fontSize: 14,
  outline: "none",
  boxSizing: "border-box",
};

const labelStyle: React.CSSProperties = {
  display: "block",
  marginBottom: 7,
  fontSize: 12,
  fontWeight: 700,
  color: "#68645f",
  letterSpacing: "0.04em",
  textTransform: "uppercase",
};

const cardStyle: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #e5e1db",
  borderRadius: 14,
  padding: 20,
  minWidth: 0,
};

const buttonStyle: React.CSSProperties = {
  border: "none",
  borderRadius: 9,
  padding: "12px 20px",
  background: "#B4FF00",
  color: "#111",
  fontSize: 13,
  fontWeight: 800,
  cursor: "pointer",
};

function formatDate(value: string | null) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function CustomerDisplay({
  name,
  email,
}: {
  name?: string;
  email?: string;
}) {
  return (
    <div style={{ minWidth: 150 }}>
      <div style={{ fontWeight: 800, color: "#111" }}>
        {name || "Customer details unavailable"}
      </div>

      {email ? (
        <div
          style={{
            color: "#888",
            fontSize: 11,
            marginTop: 4,
            overflowWrap: "anywhere",
          }}
        >
          {email}
        </div>
      ) : (
        <div
          style={{
            color: "#aaa",
            fontSize: 11,
            marginTop: 4,
          }}
        >
          No email available
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  description,
}: {
  label: string;
  value: number;
  description?: string;
}) {
  return (
    <div style={cardStyle}>
      <div
        style={{
          fontSize: 11,
          fontWeight: 800,
          color: "#77716a",
          textTransform: "uppercase",
          letterSpacing: "0.06em",
        }}
      >
        {label}
      </div>

      <div
        style={{
          fontSize: 32,
          fontWeight: 900,
          color: "#111",
          marginTop: 10,
          lineHeight: 1.1,
        }}
      >
        {value.toLocaleString("en-GB")}
      </div>

      {description && (
        <div
          style={{
            fontSize: 12,
            color: "#89837b",
            marginTop: 7,
          }}
        >
          {description}
        </div>
      )}
    </div>
  );
}

function SectionHeading({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div style={{ marginBottom: 18 }}>
      <h3
        style={{
          fontSize: 17,
          fontWeight: 900,
          color: "#111",
          margin: 0,
        }}
      >
        {title}
      </h3>

      {description && (
        <p
          style={{
            color: "#77716a",
            fontSize: 13,
            lineHeight: 1.5,
            margin: "5px 0 0",
          }}
        >
          {description}
        </p>
      )}
    </div>
  );
}

export default function ReflexTapManagement() {
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [stats, setStats] = useState<Stats>(initialStats);
  const [winners, setWinners] = useState<Winner[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/owners/reflex-tap", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      const data: ApiResponse = await response.json();

      if (response.status === 401) {
        window.location.href = "/owners";
        return;
      }

      if (!response.ok || !data.success || !data.challenge) {
        throw new Error(
          data.message || "Unable to load Reflex Tap data."
        );
      }

      setChallenge(data.challenge);
      setStats(data.stats || initialStats);
      setWinners(data.recentWinners || []);
      setAttempts(data.recentAttempts || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load Reflex Tap data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function updateChallenge<K extends keyof Challenge>(
    key: K,
    value: Challenge[K]
  ) {
    setChallenge((current) =>
      current ? { ...current, [key]: value } : current
    );
  }

  async function saveSettings() {
    if (!challenge || saving) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch("/api/owners/reflex-tap", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          game_name: challenge.game_name,
          is_active: challenge.is_active,
          target_ms: Number(challenge.target_ms),
          prize_name: challenge.prize_name,
          prize_description: challenge.prize_description,
          prize_value: Number(challenge.prize_value),
          prize_stock: challenge.prize_stock,
          max_winners: challenge.max_winners,
          cooldown_days: Number(challenge.cooldown_days),
        }),
      });

      const data: ApiResponse = await response.json();

      if (response.status === 401) {
        window.location.href = "/owners";
        return;
      }

      if (!response.ok || !data.success || !data.challenge) {
        throw new Error(data.message || "Unable to save settings.");
      }

      setChallenge(data.challenge);
      setNotice("Your Reflex Tap settings have been saved.");

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save settings."
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section style={cardStyle}>
        <p style={{ color: "#77716a", fontSize: 14, margin: 0 }}>
          Loading Reflex Tap Challenge…
        </p>
      </section>
    );
  }

  if (!challenge) {
    return (
      <section style={cardStyle}>
        <SectionHeading title="Reflex Tap Challenge" />
        <p style={{ color: "#b42318", fontSize: 14 }}>
          {error || "Unable to load the game configuration."}
        </p>
        <button style={buttonStyle} onClick={loadData}>
          Try again
        </button>
      </section>
    );
  }

  const field = (
    label: string,
    value: string | number,
    onChange: (value: string) => void,
    options?: {
      type?: string;
      placeholder?: string;
      min?: number;
      max?: number;
      step?: number;
    }
  ) => (
    <label style={{ display: "block", minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      <input
        type={options?.type || "text"}
        value={value}
        placeholder={options?.placeholder}
        min={options?.min}
        max={options?.max}
        step={options?.step}
        onChange={(event) => onChange(event.target.value)}
        style={inputStyle}
      />
    </label>
  );

  return (
    <section
      style={{
        background: "#eeeae6",
        borderRadius: 18,
        padding: 22,
        marginTop: 26,
        marginBottom: 28,
        color: "#111",
        fontFamily: "inherit",
        minWidth: 0,
      }}
    >
      {/* HEADER */}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          flexWrap: "wrap",
          marginBottom: 22,
        }}
      >
        <div>
          <div
            style={{
              fontSize: 11,
              fontWeight: 900,
              letterSpacing: "0.12em",
              color: "#77716a",
              marginBottom: 7,
            }}
          >
            GAME MANAGEMENT
          </div>

          <h2
            style={{
              fontSize: 25,
              fontWeight: 950,
              letterSpacing: "-0.04em",
              margin: 0,
            }}
          >
            Reflex Tap Challenge
          </h2>

          <p
            style={{
              fontSize: 13,
              color: "#77716a",
              margin: "6px 0 0",
            }}
          >
            Manage your game, prizes and winners.
          </p>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 9,
            background: challenge.is_active ? "#e6f5c9" : "#e7e3df",
            padding: "9px 13px",
            borderRadius: 30,
            fontSize: 12,
            fontWeight: 900,
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "50%",
              background: challenge.is_active ? "#4a9d00" : "#89837b",
            }}
          />
          {challenge.is_active ? "GAME LIVE" : "GAME PAUSED"}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            padding: 13,
            background: "#fff0ed",
            border: "1px solid #efc1b9",
            color: "#a3291b",
            borderRadius: 9,
            fontSize: 13,
            marginBottom: 16,
          }}
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          style={{
            padding: 13,
            background: "#e9f6d3",
            color: "#315d00",
            borderRadius: 9,
            fontSize: 13,
            marginBottom: 16,
          }}
        >
          {notice}
        </div>
      )}

      {/* PERFORMANCE */}

      <div style={{ marginBottom: 24 }}>
        <SectionHeading
          title="Game performance"
          description="Lifetime activity for this challenge."
        />

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
            gap: 12,
          }}
        >
          <StatCard
            label="Total attempts"
            value={stats.totalAttempts}
          />
          <StatCard
            label="Total winners"
            value={stats.totalWinners}
          />
          <StatCard
            label="Prizes claimed"
            value={stats.claimedWinners}
          />
          <StatCard
            label="Awaiting claim"
            value={stats.unclaimedWinners}
          />
        </div>
      </div>

      {/* GAME SETTINGS */}

      <div style={cardStyle}>
        <SectionHeading
          title="Game settings"
          description="Control how the Reflex Tap Challenge works for customers."
        />

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 15,
            flexWrap: "wrap",
            padding: 15,
            borderRadius: 10,
            background: "#f5f3ef",
            marginBottom: 20,
          }}
        >
          <div>
            <div style={{ fontWeight: 850, fontSize: 14 }}>
              Game availability
            </div>
            <div
              style={{
                fontSize: 12,
                color: "#77716a",
                marginTop: 4,
              }}
            >
              Turn the challenge on or off for customers.
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              updateChallenge("is_active", !challenge.is_active)
            }
            aria-pressed={challenge.is_active}
            style={{
              border: "none",
              borderRadius: 30,
              padding: "10px 18px",
              background: challenge.is_active ? "#B4FF00" : "#ddd8d1",
              color: "#111",
              fontWeight: 900,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {challenge.is_active ? "ACTIVE · ON" : "INACTIVE · OFF"}
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 16,
          }}
        >
          {field(
            "Game name",
            challenge.game_name,
            (value) => updateChallenge("game_name", value)
          )}

          {field(
            "Target time (milliseconds)",
            challenge.target_ms,
            (value) =>
              updateChallenge(
                "target_ms",
                value === "" ? 0 : Number(value)
              ),
            { type: "number", min: 1, max: 60000, step: 1 }
          )}

          {field(
            "Cooldown (days)",
            challenge.cooldown_days,
            (value) =>
              updateChallenge(
                "cooldown_days",
                value === "" ? 0 : Number(value)
              ),
            { type: "number", min: 0, max: 3650 }
          )}
        </div>

        <div
          style={{
            marginTop: 12,
            padding: 12,
            background: "#f5f3ef",
            borderRadius: 9,
            fontSize: 12,
            color: "#77716a",
            lineHeight: 1.5,
          }}
        >
          The target is an exact-match challenge. For example, a target
          of 10,000 ms means the customer's recorded result must be
          exactly 10,000 ms to qualify.
        </div>

        {/* PRIZE SETTINGS */}

        <div
          style={{
            borderTop: "1px solid #e9e5df",
            marginTop: 24,
            paddingTop: 22,
          }}
        >
          <SectionHeading
            title="Prize settings"
            description="Set the reward customers can win."
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 16,
            }}
          >
            {field(
              "Prize name",
              challenge.prize_name,
              (value) => updateChallenge("prize_name", value)
            )}

            {field(
              "Prize value (£)",
              challenge.prize_value,
              (value) =>
                updateChallenge(
                  "prize_value",
                  value === "" ? 0 : Number(value)
                ),
              { type: "number", min: 0, step: 0.01 }
            )}
          </div>

          <label
            style={{
              display: "block",
              marginTop: 16,
            }}
          >
            <span style={labelStyle}>Prize description</span>
            <textarea
              value={challenge.prize_description || ""}
              onChange={(event) =>
                updateChallenge(
                  "prize_description",
                  event.target.value
                )
              }
              rows={3}
              maxLength={1000}
              placeholder="Describe what the customer receives..."
              style={{
                ...inputStyle,
                resize: "vertical",
                lineHeight: 1.5,
              }}
            />
          </label>
        </div>

        {/* LIMITS */}

        <div
          style={{
            borderTop: "1px solid #e9e5df",
            marginTop: 24,
            paddingTop: 22,
          }}
        >
          <SectionHeading
            title="Prize limits"
            description="Leave a field empty for unlimited availability."
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 16,
            }}
          >
            {field(
              "Available prize stock",
              challenge.prize_stock ?? "",
              (value) =>
                updateChallenge(
                  "prize_stock",
                  value.trim() === "" ? null : Number(value)
                ),
              {
                type: "number",
                min: 0,
                step: 1,
                placeholder: "Unlimited",
              }
            )}

            {field(
              "Maximum winners",
              challenge.max_winners ?? "",
              (value) =>
                updateChallenge(
                  "max_winners",
                  value.trim() === "" ? null : Number(value)
                ),
              {
                type: "number",
                min: 0,
                step: 1,
                placeholder: "Unlimited",
              }
            )}
          </div>

          <div
            style={{
              marginTop: 12,
              padding: 12,
              background: "#f5f3ef",
              borderRadius: 9,
              fontSize: 12,
              color: "#77716a",
              lineHeight: 1.5,
            }}
          >
            <strong>Important:</strong> A value of 0 means no prizes or
            winners are allowed. Leave the field empty to make it
            unlimited.
          </div>
        </div>

        {/* SAVE */}

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            marginTop: 24,
            paddingTop: 18,
            borderTop: "1px solid #e9e5df",
          }}
        >
          <button
            type="button"
            onClick={saveSettings}
            disabled={saving}
            style={{
              ...buttonStyle,
              opacity: saving ? 0.6 : 1,
              cursor: saving ? "wait" : "pointer",
              minWidth: 155,
            }}
          >
            {saving ? "SAVING..." : "SAVE SETTINGS ↗"}
          </button>
        </div>
      </div>

      {/* WINNER RECORDS */}

      <div style={{ ...cardStyle, marginTop: 18 }}>
        <SectionHeading
          title="Winner records"
          description="The latest 100 prize winners, including claim status and next eligibility."
        />

        {winners.length === 0 ? (
          <p style={{ color: "#77716a", fontSize: 13 }}>
            No winners recorded yet.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 12,
                minWidth: 650,
                textAlign: "left",
              }}
            >
              <thead>
                <tr style={{ background: "#f5f3ef" }}>
                  {[
                    "Customer",
                    "Prize",
                    "Date won",
                    "Claim status",
                    "Claim date",
                    "Eligible again",
                  ].map((heading) => (
                    <th
                      key={heading}
                      style={{
                        padding: 12,
                        color: "#77716a",
                        fontWeight: 800,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {winners.map((winner) => (
                  <tr
                    key={winner.id}
                    style={{
                      borderBottom: "1px solid #eeeae6",
                    }}
                  >
                    <td style={{ padding: 12 }}>
                      <CustomerDisplay
                        name={winner.customer_name}
                        email={winner.customer_email}
                      />
                    </td>

                    <td style={{ padding: 12 }}>
                      {winner.prize_name}
                    </td>

                    <td style={{ padding: 12, whiteSpace: "nowrap" }}>
                      {formatDate(winner.won_at)}
                    </td>

                    <td style={{ padding: 12 }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "5px 9px",
                          borderRadius: 20,
                          fontWeight: 800,
                          background: winner.prize_claimed
                            ? "#e6f5c9"
                            : "#fff0d5",
                          color: winner.prize_claimed
                            ? "#315d00"
                            : "#875600",
                        }}
                      >
                        {winner.prize_claimed ? "CLAIMED" : "UNCLAIMED"}
                      </span>
                    </td>

                    <td style={{ padding: 12, whiteSpace: "nowrap" }}>
                      {formatDate(winner.prize_claimed_at)}
                    </td>

                    <td style={{ padding: 12, whiteSpace: "nowrap" }}>
                      {formatDate(winner.eligible_again_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ATTEMPT HISTORY */}

      <div style={{ ...cardStyle, marginTop: 18 }}>
        <SectionHeading
          title="Recent attempts"
          description="The latest 50 attempts, including successful and unsuccessful results."
        />

        {attempts.length === 0 ? (
          <p style={{ color: "#77716a", fontSize: 13 }}>
            No attempts recorded yet.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 12,
                minWidth: 570,
                textAlign: "left",
              }}
            >
              <thead>
                <tr style={{ background: "#f5f3ef" }}>
                  {[
                    "Customer",
                    "Date",
                    "Result",
                    "Target",
                    "Outcome",
                    "Status",
                  ].map((heading) => (
                    <th
                      key={heading}
                      style={{
                        padding: 12,
                        color: "#77716a",
                        fontWeight: 800,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {attempts.map((attempt) => (
                  <tr
                    key={attempt.id}
                    style={{
                      borderBottom: "1px solid #eeeae6",
                    }}
                  >
                    <td style={{ padding: 12 }}>
                      <CustomerDisplay
                        name={attempt.customer_name}
                        email={attempt.customer_email}
                      />
                    </td>

                    <td style={{ padding: 12, whiteSpace: "nowrap" }}>
                      {formatDate(attempt.started_at)}
                    </td>

                    <td style={{ padding: 12 }}>
                      {attempt.elapsed_ms === null
                        ? "—"
                        : `${Number(attempt.elapsed_ms).toLocaleString("en-GB")} ms`}
                    </td>

                    <td style={{ padding: 12 }}>
                      {attempt.target_ms.toLocaleString("en-GB")} ms
                    </td>

                    <td style={{ padding: 12 }}>
                      {attempt.is_winner ? "WINNER" : "—"}
                    </td>

                    <td style={{ padding: 12 }}>
                      {attempt.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* REFRESH */}

      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          marginTop: 15,
        }}
      >
        <button
          type="button"
          onClick={loadData}
          style={{
            border: "1px solid #d7d2cb",
            borderRadius: 9,
            padding: "10px 16px",
            background: "transparent",
            color: "#444",
            fontSize: 12,
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          ↻ REFRESH GAME DATA
        </button>
      </div>
    </section>
  );
}
