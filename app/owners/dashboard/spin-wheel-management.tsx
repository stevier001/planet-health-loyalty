
"use client";

import { useCallback, useEffect, useState } from "react";

type SpinPrize = {
  id: string;
  slot_number: number;
  prize_name: string;
  prize_description: string | null;
  is_active: boolean;
  probability_weight: number;
  prize_stock: number | null;
  max_winners: number | null;
  prize_value: number;
};

type SpinConfig = {
  id: string;
  is_active: boolean;
  daily_free_spins: number;
  cooldown_days: number;
};

type SpinAttempt = {
  id: string;
  customer_id: string;
  customer_name?: string | null;
  customer_email?: string | null;
  spun_at: string;
  section_number: number;
  outcome_type: string;
  prize_name_snapshot: string | null;
  eligible_again_at: string | null;
};

type SpinWinner = {
  id: string;
  customer_id: string;
  customer_name?: string | null;
  customer_email?: string | null;
  spun_at?: string;
  won_at?: string;
  prize_name_snapshot?: string;
  prize_name?: string;
  prize_value_snapshot?: number;
  eligible_again_at?: string | null;
};

type SpinStats = {
  totalAttempts: number;
  totalWinners: number;
  totalNoWins: number;
};

const emptyPrizes: SpinPrize[] = Array.from(
  { length: 10 },
  (_, index) => ({
    id: "",
    slot_number: index + 1,
    prize_name: "",
    prize_description: "",
    is_active: false,
    probability_weight: 1,
    prize_stock: null,
    max_winners: null,
    prize_value: 0,
  })
);

const defaultConfig: SpinConfig = {
  id: "",
  is_active: false,
  daily_free_spins: 3,
  cooldown_days: 28,
};

export default function SpinWheelManagement() {
  const [config, setConfig] =
    useState<SpinConfig>(defaultConfig);

  const [prizes, setPrizes] =
    useState<SpinPrize[]>(emptyPrizes);

  const [stats, setStats] = useState<SpinStats>({
    totalAttempts: 0,
    totalWinners: 0,
    totalNoWins: 0,
  });

  const [recentAttempts, setRecentAttempts] =
    useState<SpinAttempt[]>([]);

  const [recentWinners, setRecentWinners] =
    useState<SpinWinner[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch("/api/owners/spin-wheel", {
        method: "GET",
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Unable to load Spin Wheel settings."
        );
      }

      setConfig({
        ...defaultConfig,
        ...data.config,
      });

      const loadedPrizes = Array.isArray(data.prizes)
        ? data.prizes
        : [];

      setPrizes(
        Array.from({ length: 10 }, (_, index) => {
          const existing = loadedPrizes.find(
            (prize: SpinPrize) =>
              prize.slot_number === index + 1
          );

          return {
            ...emptyPrizes[index],
            ...(existing || {}),
          };
        })
      );

      setStats({
        totalAttempts: Number(
          data.stats?.totalAttempts || 0
        ),
        totalWinners: Number(
          data.stats?.totalWinners || 0
        ),
        totalNoWins: Number(
          data.stats?.totalNoWins || 0
        ),
      });

      setRecentAttempts(data.recentAttempts || []);
      setRecentWinners(data.recentWinners || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load Spin Wheel settings."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  function updateConfig(
    field: keyof SpinConfig,
    value: string | number | boolean
  ) {
    setConfig((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function updatePrize(
    slotNumber: number,
    field: keyof SpinPrize,
    value: string | number | boolean | null
  ) {
    setPrizes((current) =>
      current.map((prize) =>
        prize.slot_number === slotNumber
          ? { ...prize, [field]: value }
          : prize
      )
    );
  }

  function numberOrNull(value: string): number | null {
    if (value.trim() === "") return null;

    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : null;
  }

  async function saveSettings() {
    try {
      setSaving(true);
      setError("");
      setMessage("");

      if (
        !Number.isInteger(config.daily_free_spins) ||
        config.daily_free_spins < 1
      ) {
        throw new Error(
          "Daily free spins must be at least 1."
        );
      }

      if (
        !Number.isInteger(config.cooldown_days) ||
        config.cooldown_days < 0
      ) {
        throw new Error(
          "The win cooldown must be zero or more days."
        );
      }

      for (const prize of prizes) {
        if (
          !Number.isFinite(prize.probability_weight) ||
          prize.probability_weight < 0
        ) {
          throw new Error(
            `Prize slot ${prize.slot_number} has an invalid probability weight.`
          );
        }

        if (
          prize.prize_value < 0 ||
          !Number.isFinite(prize.prize_value)
        ) {
          throw new Error(
            `Prize slot ${prize.slot_number} has an invalid value.`
          );
        }

        if (
          prize.is_active &&
          !prize.prize_name.trim()
        ) {
          throw new Error(
            `Enter a name for active prize slot ${prize.slot_number}.`
          );
        }
      }

      const payload = {
        is_active: config.is_active,
        daily_free_spins: config.daily_free_spins,
        cooldown_days: config.cooldown_days,
        prizes: prizes.map((prize) => ({
          slot_number: prize.slot_number,
          prize_name: (prize.prize_name ?? "").trim(),
          prize_description:
            (prize.prize_description ?? "").trim() || null,
          is_active: prize.is_active,
          probability_weight: prize.probability_weight,
          prize_stock: prize.prize_stock,
          max_winners: prize.max_winners,
          prize_value: prize.prize_value,
        })),
      };

      const response = await fetch("/api/owners/spin-wheel", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Unable to save Spin Wheel settings."
        );
      }

      if (data.config) {
        setConfig({
          ...defaultConfig,
          ...data.config,
        });
      }

      if (Array.isArray(data.prizes)) {
        setPrizes(
          Array.from({ length: 10 }, (_, index) => {
            const existing = data.prizes.find(
              (prize: SpinPrize) =>
                prize.slot_number === index + 1
            );

            return {
              ...emptyPrizes[index],
              ...(existing || {}),
            };
          })
        );
      }

      setMessage(
        data.message || "Spin Wheel settings saved successfully."
      );

      await loadSettings();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save Spin Wheel settings."
      );
    } finally {
      setSaving(false);
    }
  }

  function formatDate(value: string | null | undefined) {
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

  const activePrizeCount = prizes.filter(
    (prize) => prize.is_active
  ).length;

  return (
    <section style={styles.section}>
      <div style={styles.header}>
        <div>
          <p style={styles.eyebrow}>
            CUSTOMER APP GAME
          </p>

          <h2 style={styles.heading}>
            Spin the Wheel
          </h2>

          <p style={styles.description}>
            Manage prizes, winning probabilities, stock limits
            and customer spin settings.
          </p>
        </div>

        <button
          type="button"
          onClick={loadSettings}
          disabled={loading || saving}
          style={styles.refreshButton}
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      {loading ? (
        <div style={styles.notice}>
          Loading Spin Wheel settings...
        </div>
      ) : (
        <>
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

          {/* GAME STATUS */}
          <div style={styles.statusCard}>
            <div>
              <div style={styles.statusTitle}>
                CUSTOMER GAME STATUS
              </div>

              <div style={styles.statusDescription}>
                {config.is_active
                  ? "The Spin Wheel is currently active."
                  : "The Spin Wheel is currently switched off."}
              </div>
            </div>

            <label style={styles.toggleLabel}>
              <input
                type="checkbox"
                checked={config.is_active}
                onChange={(event) =>
                  updateConfig(
                    "is_active",
                    event.target.checked
                  )
                }
                style={styles.checkbox}
              />

              <span
                style={{
                  ...styles.statusBadge,
                  background: config.is_active
                    ? "#B4FF00"
                    : "#e5e5e5",
                }}
              >
                {config.is_active ? "ACTIVE" : "INACTIVE"}
              </span>
            </label>
          </div>

          {/* STATISTICS */}
          <div style={styles.statsGrid}>
            <Stat
              label="TOTAL SPINS"
              value={stats.totalAttempts}
            />

            <Stat
              label="TOTAL WINNERS"
              value={stats.totalWinners}
            />

            <Stat
              label="NO-WIN RESULTS"
              value={stats.totalNoWins}
            />

            <Stat
              label="ACTIVE PRIZES"
              value={activePrizeCount}
            />
          </div>

          {/* CUSTOMER SETTINGS */}
          <div style={styles.panel}>
            <h3 style={styles.panelTitle}>
              Customer Spin Settings
            </h3>

            <p style={styles.panelDescription}>
              These settings control how often customers can
              play and how frequently they can win.
            </p>

            <div style={styles.settingsGrid}>
              <Field label="FREE SPINS PER DAY">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={config.daily_free_spins}
                  onChange={(event) =>
                    updateConfig(
                      "daily_free_spins",
                      Number(event.target.value)
                    )
                  }
                  style={styles.input}
                />
              </Field>

              <Field label="WIN COOLDOWN (DAYS)">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={config.cooldown_days}
                  onChange={(event) =>
                    updateConfig(
                      "cooldown_days",
                      Number(event.target.value)
                    )
                  }
                  style={styles.input}
                />
              </Field>
            </div>

            <div style={styles.info}>
              Customers receive the configured free spins each
              UK calendar day. Unused spins do not roll over.
              A win triggers the configured cooldown.
            </div>
          </div>

          {/* PRIZE SETTINGS */}
          <div style={styles.panel}>
            <div style={styles.prizeHeading}>
              <div>
                <h3 style={styles.panelTitle}>
                  Prize Management
                </h3>

                <p style={styles.panelDescription}>
                  Configure all ten prize sections of the wheel.
                  Each section represents a real prize; there are no fixed losing sections.
                </p>
              </div>

              <span style={styles.slotCount}>
                10 PRIZE SLOTS
              </span>
            </div>

            {prizes.map((prize) => (
              <div
                key={prize.slot_number}
                style={styles.prizeCard}
              >
                <div style={styles.prizeCardHeader}>
                  <div style={styles.slotNumber}>
                    PRIZE {prize.slot_number}
                  </div>

                  <label style={styles.prizeToggle}>
                    <input
                      type="checkbox"
                      checked={prize.is_active}
                      onChange={(event) =>
                        updatePrize(
                          prize.slot_number,
                          "is_active",
                          event.target.checked
                        )
                      }
                      style={styles.checkbox}
                    />

                    <span>
                      {prize.is_active ? "ACTIVE" : "INACTIVE"}
                    </span>
                  </label>
                </div>

                <div style={styles.prizeFields}>
                  <Field label="PRIZE NAME">
                    <input
                      type="text"
                      maxLength={100}
                      value={prize.prize_name}
                      placeholder="e.g. Free smoothie"
                      onChange={(event) =>
                        updatePrize(
                          prize.slot_number,
                          "prize_name",
                          event.target.value
                        )
                      }
                      style={styles.input}
                    />
                  </Field>

                  <Field label="PRIZE VALUE (£)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={prize.prize_value}
                      onChange={(event) =>
                        updatePrize(
                          prize.slot_number,
                          "prize_value",
                          Number(event.target.value)
                        )
                      }
                      style={styles.input}
                    />
                  </Field>

                  <Field label="PROBABILITY WEIGHT">
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={prize.probability_weight}
                      onChange={(event) =>
                        updatePrize(
                          prize.slot_number,
                          "probability_weight",
                          Number(event.target.value)
                        )
                      }
                      style={styles.input}
                    />
                  </Field>

                  <Field label="AVAILABLE STOCK">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={prize.prize_stock ?? ""}
                      placeholder="Unlimited"
                      onChange={(event) =>
                        updatePrize(
                          prize.slot_number,
                          "prize_stock",
                          numberOrNull(event.target.value)
                        )
                      }
                      style={styles.input}
                    />
                  </Field>

                  <Field label="MAXIMUM WINNERS">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={prize.max_winners ?? ""}
                      placeholder="Unlimited"
                      onChange={(event) =>
                        updatePrize(
                          prize.slot_number,
                          "max_winners",
                          numberOrNull(event.target.value)
                        )
                      }
                      style={styles.input}
                    />
                  </Field>
                </div>

                <Field label="PRIZE DESCRIPTION">
                  <textarea
                    maxLength={1000}
                    rows={2}
                    value={prize.prize_description || ""}
                    placeholder="Describe what the customer receives..."
                    onChange={(event) =>
                      updatePrize(
                        prize.slot_number,
                        "prize_description",
                        event.target.value
                      )
                    }
                    style={styles.textarea}
                  />
                </Field>

                <p style={styles.fieldHint}>
                  Leave stock or maximum winners blank for
                  unlimited availability. Set either to zero
                  to prevent further wins.
                </p>
              </div>
            ))}
          </div>

          {/* SAVE */}
          <div style={styles.saveArea}>
            <button
              type="button"
              onClick={saveSettings}
              disabled={saving}
              style={{
                ...styles.saveButton,
                opacity: saving ? 0.6 : 1,
              }}
            >
              {saving
                ? "SAVING SETTINGS..."
                : "SAVE SPIN WHEEL SETTINGS"}
            </button>

            <p style={styles.saveHint}>
              Settings are saved securely. The game remains
              inactive until you switch it on and save.
            </p>
          </div>

          {/* RECENT WINNERS */}
          <div style={styles.panel}>
            <h3 style={styles.panelTitle}>
              Recent Winners
            </h3>

            {recentWinners.length === 0 ? (
              <p style={styles.empty}>
                No winners recorded yet.
              </p>
            ) : (
              <div style={styles.tableWrap}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>PRIZE</th>
                      <th style={styles.th}>CUSTOMER</th>
                      <th style={styles.th}>DATE WON</th>
                      <th style={styles.th}>ELIGIBLE AGAIN</th>
                    </tr>
                  </thead>

                  <tbody>
                    {recentWinners.map((winner) => (
                      <tr key={winner.id}>
                        <td style={styles.td}>
                          {winner.prize_name_snapshot ||
                            winner.prize_name ||
                            "Prize"}
                        </td>

                        <td style={styles.td}>
                          <CustomerDetails
                            name={winner.customer_name}
                            email={winner.customer_email}
                            customerId={winner.customer_id}
                          />
                        </td>

                        <td style={styles.td}>
                          {formatDate(
                            winner.won_at || winner.spun_at
                          )}
                        </td>

                        <td style={styles.td}>
                          {formatDate(winner.eligible_again_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* RECENT ATTEMPTS */}
          <div style={styles.panel}>
            <h3 style={styles.panelTitle}>
              Recent Spin Activity
            </h3>

            {recentAttempts.length === 0 ? (
              <p style={styles.empty}>
                No spins recorded yet.
              </p>
            ) : (
              <div style={styles.tableWrap}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>CUSTOMER</th>
                      <th style={styles.th}>RESULT</th>
                      <th style={styles.th}>SECTION</th>
                      <th style={styles.th}>DATE</th>
                    </tr>
                  </thead>

                  <tbody>
                    {recentAttempts.map((attempt) => (
                      <tr key={attempt.id}>
                        <td style={styles.td}>
                          <CustomerDetails
                            name={attempt.customer_name}
                            email={attempt.customer_email}
                            customerId={attempt.customer_id}
                          />
                        </td>

                        <td style={styles.td}>
                          {attempt.outcome_type === "prize"
                            ? attempt.prize_name_snapshot || "Prize won"
                            : "No prize this time"}
                        </td>

                        <td style={styles.td}>
                          {attempt.section_number}
                        </td>

                        <td style={styles.td}>
                          {formatDate(attempt.spun_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

// CUSTOMER DISPLAY
function CustomerDetails({
  name,
  email,
  customerId,
}: {
  name?: string | null;
  email?: string | null;
  customerId: string;
}) {
  const displayName = name?.trim();
  const displayEmail = email?.trim();

  if (!displayName && !displayEmail) {
    return (
      <span style={styles.customerFallback}>
        {customerId}
      </span>
    );
  }

  return (
    <div style={styles.customerDetails}>
      <strong style={styles.customerName}>
        {displayName || displayEmail}
      </strong>

      {displayName && displayEmail && (
        <span style={styles.customerEmail}>
          {displayEmail}
        </span>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div style={styles.statCard}>
      <div style={styles.statLabel}>{label}</div>
      <div style={styles.statValue}>
        {value.toLocaleString("en-GB")}
      </div>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label style={styles.field}>
      <span style={styles.fieldLabel}>{label}</span>
      {children}
    </label>
  );
}

const styles: Record<string, React.CSSProperties> = {
  section: {
    background: "#fff",
    color: "#111",
    border: "2px solid #111",
    borderRadius: 14,
    padding: 24,
    marginBottom: 40,
    fontFamily: "Arial, sans-serif",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 16,
    flexWrap: "wrap",
    marginBottom: 24,
  },
  eyebrow: {
    color: "#398900",
    fontSize: 11,
    fontWeight: 900,
    letterSpacing: 2,
    margin: "0 0 8px",
  },
  heading: {
    fontSize: 30,
    fontWeight: 950,
    letterSpacing: -1,
    margin: "0 0 8px",
  },
  description: {
    color: "#666",
    fontSize: 13,
    lineHeight: 1.6,
    margin: 0,
  },
  refreshButton: {
    border: "2px solid #111",
    background: "#fff",
    color: "#111",
    borderRadius: 7,
    padding: "11px 16px",
    fontWeight: 900,
    cursor: "pointer",
  },
  notice: {
    background: "#f5f5f5",
    padding: 20,
    borderRadius: 8,
    fontSize: 13,
  },
  error: {
    background: "#fff0f0",
    color: "#a00000",
    border: "1px solid #e3aaaa",
    padding: 13,
    borderRadius: 8,
    fontSize: 13,
    marginBottom: 16,
  },
  success: {
    background: "#efffdf",
    color: "#285900",
    border: "1px solid #b8df8c",
    padding: 13,
    borderRadius: 8,
    fontSize: 13,
    marginBottom: 16,
  },
  statusCard: {
    background: "#111",
    color: "#fff",
    padding: 20,
    borderRadius: 10,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    flexWrap: "wrap",
    marginBottom: 18,
  },
  statusTitle: {
    color: "#B4FF00",
    fontSize: 11,
    fontWeight: 950,
    letterSpacing: 1,
  },
  statusDescription: {
    fontSize: 13,
    color: "#ddd",
    marginTop: 7,
  },
  toggleLabel: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    cursor: "pointer",
  },
  checkbox: {
    width: 18,
    height: 18,
    accentColor: "#45e017",
    cursor: "pointer",
  },
  statusBadge: {
    color: "#111",
    fontSize: 10,
    fontWeight: 950,
    padding: "8px 12px",
    borderRadius: 20,
  },
  statsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
    gap: 10,
    marginBottom: 20,
  },
  statCard: {
    background: "#111",
    color: "#fff",
    padding: 17,
    borderRadius: 9,
    borderBottom: "4px solid #B4FF00",
  },
  statLabel: {
    fontSize: 9,
    fontWeight: 900,
    color: "#B4FF00",
    letterSpacing: 0.8,
  },
  statValue: {
    fontSize: 27,
    fontWeight: 950,
    marginTop: 9,
  },
  panel: {
    background: "#fafafa",
    border: "1px solid #e3e3e3",
    borderRadius: 10,
    padding: 20,
    marginBottom: 18,
  },
  panelTitle: {
    fontSize: 18,
    fontWeight: 950,
    margin: "0 0 8px",
  },
  panelDescription: {
    fontSize: 12,
    color: "#666",
    lineHeight: 1.6,
    margin: "0 0 18px",
  },
  settingsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: 14,
  },
  field: {
    display: "flex",
    flexDirection: "column",
    gap: 7,
    minWidth: 0,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: 950,
    letterSpacing: 0.6,
    color: "#444",
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: "12px",
    border: "1px solid #ccc",
    borderRadius: 6,
    background: "#fff",
    color: "#111",
    fontSize: 13,
    outlineColor: "#45e017",
  },
  textarea: {
    width: "100%",
    boxSizing: "border-box",
    padding: 12,
    border: "1px solid #ccc",
    borderRadius: 6,
    background: "#fff",
    color: "#111",
    fontSize: 13,
    resize: "vertical",
    fontFamily: "Arial, sans-serif",
  },
  info: {
    background: "#efffdf",
    color: "#315d10",
    borderRadius: 7,
    padding: 12,
    fontSize: 11,
    lineHeight: 1.6,
    marginTop: 16,
  },
  prizeHeading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  },
  slotCount: {
    background: "#B4FF00",
    color: "#111",
    padding: "8px 10px",
    borderRadius: 20,
    fontSize: 10,
    fontWeight: 950,
  },
  prizeCard: {
    background: "#fff",
    border: "1px solid #ddd",
    borderRadius: 9,
    padding: 16,
    marginTop: 14,
  },
  prizeCardHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    marginBottom: 15,
  },
  slotNumber: {
    fontSize: 12,
    fontWeight: 950,
    letterSpacing: 1,
  },
  prizeToggle: {
    display: "flex",
    alignItems: "center",
    gap: 7,
    fontSize: 10,
    fontWeight: 950,
    cursor: "pointer",
  },
  prizeFields: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
    gap: 13,
    marginBottom: 14,
  },
  fieldHint: {
    color: "#777",
    fontSize: 10,
    lineHeight: 1.5,
    margin: "10px 0 0",
  },
  saveArea: {
    margin: "22px 0 28px",
    textAlign: "center",
  },
  saveButton: {
    width: "100%",
    background: "#B4FF00",
    color: "#111",
    border: "2px solid #111",
    borderRadius: 8,
    padding: "17px 20px",
    fontSize: 12,
    fontWeight: 950,
    letterSpacing: 1,
    cursor: "pointer",
  },
  saveHint: {
    color: "#777",
    fontSize: 11,
    lineHeight: 1.5,
    marginTop: 10,
  },
  empty: {
    color: "#777",
    fontSize: 12,
    padding: "12px 0",
  },
  tableWrap: {
    overflowX: "auto",
    background: "#fff",
    border: "1px solid #ddd",
    borderRadius: 8,
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    minWidth: 580,
  },
  th: {
    background: "#111",
    color: "#B4FF00",
    textAlign: "left",
    padding: 12,
    fontSize: 9,
    letterSpacing: 0.7,
  },
  td: {
    padding: 12,
    fontSize: 11,
    borderBottom: "1px solid #eee",
    verticalAlign: "middle",
  },
  customerDetails: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    minWidth: 150,
  },
  customerName: {
    color: "#111",
    fontSize: 12,
    fontWeight: 800,
  },
  customerEmail: {
    color: "#777",
    fontSize: 10,
    overflowWrap: "anywhere",
  },
  customerFallback: {
    color: "#777",
    fontSize: 10,
    fontFamily: "monospace",
  },
};
