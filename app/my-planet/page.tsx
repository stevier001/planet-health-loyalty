
"use client";

import { useCallback, useEffect, useState } from "react";
import BirthdayCard from "./birthday-card";
import GameChallenge from "./game-challenge";
import SpinWheel from "./spin-wheel";

type LoyaltyReward = {
  stampNumber: number;
  name: string;
  description: string;
  active: boolean;
};

type Dashboard = {
  success: boolean;
  authenticated: boolean;
  customer?: {
    firstName: string;
    lastName: string;
    email: string;
    dateOfBirth: string | null;
  };
  loyalty?: {
    allowance: number | null;
    used: number | null;
    available: number | null;
    needsMigration: boolean;
    cardStamps: number;
    stamps: number;
    target: number;
    rewardUnlocked: boolean;
    legacyStamps: number | null;
    rewards?: LoyaltyReward[];
  };
  wallet?: {
    balancePence: number;
    currency: string;
    transactions: {
      id: string;
      transaction_type: string;
      amount_pence: number;
      description: string;
      created_at: string;
    }[];
  };
};

const VALID_CARD_TARGETS = [6, 9, 12];

export default function MyPlanetPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch("/api/my-planet/dashboard", {
        credentials: "same-origin",
        cache: "no-store",
      });

      const result = await response.json();

      if (response.status === 401) {
        setData({ success: false, authenticated: false });
        return;
      }

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to load your account.");
      }

      setData(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function logout() {
    try {
      setLoggingOut(true);

      const response = await fetch("/api/my-planet/logout", {
        method: "POST",
        credentials: "same-origin",
      });

      if (!response.ok) {
        throw new Error("Unable to log out. Please try again.");
      }

      setData({ success: false, authenticated: false });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Logout failed."
      );
    } finally {
      setLoggingOut(false);
    }
  }

  const money = (pence: number) =>
    new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: data?.wallet?.currency || "GBP",
    }).format(pence / 100);

  if (loading) {
    return (
      <main style={styles.page}>
        <p style={styles.muted}>Loading your Planet...</p>
      </main>
    );
  }

  if (!data?.authenticated) {
    return (
      <main style={styles.page}>
        <section style={styles.loginCard}>
          <div style={styles.logo}>
            MY PLANET<span>.</span>
          </div>
          <h1>Welcome to your Planet.</h1>
          <p style={styles.muted}>
            Your loyalty, rewards and wallet, all in one place.
          </p>
          <a
            href="https://planethealthclub.co.uk/pages/my-planet"
            style={styles.button}
          >
            Log in to My Planet
          </a>
        </section>
      </main>
    );
  }

  const customer = data.customer!;
  const loyalty = data.loyalty!;
  const wallet = data.wallet!;

  // STAMP ALLOWANCE
  // This remains separate from the reward-card progress.

  const allowance = loyalty.allowance;
  const used = loyalty.used;
  const available = loyalty.available;
  const needsMigration = loyalty.needsMigration;

  // DYNAMIC REWARD CARD
  // The owner's selected target determines how many card stamps
  // are needed to unlock each reward.
  // Existing card progress is always preserved.

  const reportedTarget = Number(loyalty.target);
  const allowanceTarget = Number(allowance);

  const target = VALID_CARD_TARGETS.includes(reportedTarget)
    ? reportedTarget
    : VALID_CARD_TARGETS.includes(allowanceTarget)
      ? allowanceTarget
      : 6;

  const stamps = Math.max(
    0,
    Math.floor(Number(loyalty.cardStamps) || 0)
  );

  const availableRewards = Math.floor(stamps / target);

  const stampsTowardNextReward = stamps % target;

  const stampsRemaining =
    target - stampsTowardNextReward;

  // Show a completed card when the customer has reached an exact
  // reward threshold. After their next stamp, the next card begins.

  const displayedStamps =
    stamps > 0 && stampsTowardNextReward === 0
      ? target
      : stampsTowardNextReward;

  const activeRewards = (loyalty.rewards || [])
    .filter(
      (reward) =>
        reward.active &&
        (reward.name.trim() !== "" ||
          reward.description.trim() !== "")
    )
    .sort((a, b) => a.stampNumber - b.stampNumber);

  return (
    <main style={styles.page}>
      <header style={styles.header}>
        <div>
          <div style={styles.logo}>
            MY PLANET<span>.</span>
          </div>
          <p style={styles.eyebrow}>
            YOUR PLANET HEALTH MEMBERSHIP
          </p>
        </div>

        <button
          style={styles.logout}
          onClick={logout}
          disabled={loggingOut}
        >
          {loggingOut ? "Signing out..." : "Sign out"}
        </button>
      </header>

      <section style={styles.welcome}>
        <p style={styles.eyebrow}>
          YOUR SPACE. YOUR REWARDS.
        </p>
        <h1>Hello, {customer.firstName || "there"}.</h1>
        <p style={styles.muted}>
          Good to have you here.
        </p>
      </section>

      {error && <p style={styles.error}>{error}</p>}

      {/* STAMP ALLOWANCE */}

      <section style={styles.allowanceCard}>
        <p style={styles.eyebrow}>YOUR STAMP ALLOWANCE</p>

        <h2 style={styles.allowanceTitle}>
          Your stamps. Your balance.
        </h2>

        {needsMigration ? (
          <div style={styles.migrationNotice}>
            <strong>Your loyalty balance is being updated.</strong>
            <p>
              Your stamp allowance will appear here once your
              membership records have been updated. Your existing
              rewards remain separate.
            </p>
          </div>
        ) : (
          <>
            <div style={styles.allowanceGrid}>
              <div style={styles.allowanceTile}>
                <strong>{allowance}</strong>
                <span>ALLOWANCE</span>
              </div>

              <div style={styles.allowanceTile}>
                <strong>{used}</strong>
                <span>USED</span>
              </div>

              <div style={styles.allowanceTile}>
                <strong>{available}</strong>
                <span>AVAILABLE</span>
              </div>
            </div>

            <p style={styles.allowanceNote}>
              {available === 0
                ? "You've used your full stamp allowance."
                : `${available} ${
                    available === 1 ? "stamp is" : "stamps are"
                  } available in your allowance.`}
            </p>
          </>
        )}
      </section>

      {/* DYNAMIC LOYALTY REWARD CARD */}

      <section style={styles.card}>
        <div style={styles.cardTop}>
          <div>
            <p style={styles.eyebrow}>YOUR LOYALTY CARD</p>
            <h2>
              Little rewards.
              <br />
              Big love.
            </h2>
          </div>

          <span style={styles.stampCount}>
            {stamps} TOTAL STAMPS
          </span>
        </div>

        <div
          style={{
            ...styles.stamps,
            gridTemplateColumns: `repeat(${target}, minmax(0, 1fr))`,
          }}
        >
          {Array.from({ length: target }).map((_, index) => (
            <div
              key={index}
              style={{
                ...styles.stamp,
                ...(index < displayedStamps
                  ? styles.stampFilled
                  : {}),
              }}
            >
              {index < displayedStamps ? "✓" : index + 1}
            </div>
          ))}
        </div>

        <p style={styles.cardNote}>
          {availableRewards > 0 ? (
            <>
              {availableRewards}{" "}
              {availableRewards === 1 ? "reward" : "rewards"}{" "}
              unlocked.
              {stampsTowardNextReward === 0
                ? " Your next reward card is ready to begin."
                : ` ${stampsRemaining} more ${
                    stampsRemaining === 1 ? "stamp" : "stamps"
                  } until your next reward.`}
            </>
          ) : (
            <>
              {stampsRemaining} more{" "}
              {stampsRemaining === 1 ? "stamp" : "stamps"}{" "}
              until your first reward.
            </>
          )}
        </p>

        <p style={styles.targetNote}>
          Your reward unlocks every {target} stamps.
        </p>
      </section>

      {/* YOUR REWARDS */}

      <section style={styles.rewardsSection}>
        <div style={styles.rewardsHeading}>
          <div>
            <p style={styles.eyebrow}>
              A LITTLE SOMETHING FOR YOU
            </p>
            <h2>Your rewards.</h2>
          </div>

          <span style={styles.rewardTotal}>
            {availableRewards} UNLOCKED
          </span>
        </div>

        {activeRewards.length === 0 ? (
          <div style={styles.noRewards}>
            <h3>Rewards are on their way.</h3>
            <p style={styles.muted}>
              Keep collecting your stamps. New rewards will appear here.
            </p>
          </div>
        ) : (
          <div style={styles.rewardList}>
            {activeRewards.map((reward) => {
              const rewardThreshold =
                reward.stampNumber * target;

              const previousThreshold =
                (reward.stampNumber - 1) * target;

              const unlocked = stamps >= rewardThreshold;

              const stampsForThisReward = Math.max(
                0,
                stamps - previousThreshold
              );

              const progress = Math.min(
                100,
                (stampsForThisReward / target) * 100
              );

              const stampsNeeded = Math.max(
                0,
                rewardThreshold - stamps
              );

              return (
                <div
                  key={reward.stampNumber}
                  style={styles.rewardCard}
                >
                  <div style={styles.rewardTop}>
                    <span style={styles.rewardStamp}>
                      STAMP {reward.stampNumber}
                    </span>

                    <span
                      style={{
                        ...styles.rewardStatus,
                        ...(unlocked
                          ? styles.rewardUnlocked
                          : styles.rewardWaiting),
                      }}
                    >
                      {unlocked ? "UNLOCKED" : "IN PROGRESS"}
                    </span>
                  </div>

                  <h3 style={styles.rewardName}>
                    {reward.name || `Reward ${reward.stampNumber}`}
                  </h3>

                  {reward.description && (
                    <p style={styles.rewardDescription}>
                      {reward.description}
                    </p>
                  )}

                  <div style={styles.rewardProgress}>
                    <div
                      style={{
                        ...styles.rewardProgressFill,
                        width: `${progress}%`,
                      }}
                    />
                  </div>

                  <p style={styles.rewardProgressText}>
                    {unlocked
                      ? "You've reached this reward. Enjoy!"
                      : `${stampsNeeded} more ${
                          stampsNeeded === 1 ? "stamp" : "stamps"
                        } to unlock`}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* PLANET WALLET */}

      <section style={styles.wallet}>
        <div>
          <p style={styles.eyebrow}>
            YOUR PLANET WALLET
          </p>
          <h2>{money(wallet.balancePence)}</h2>
          <p style={styles.muted}>
            Available balance
          </p>
        </div>

        <a
          href="https://planethealthclub.co.uk/pages/loyalty-rewards"
          style={styles.walletButton}
        >
          Top up
        </a>
      </section>

      {/* RECENT ACTIVITY */}

      <section style={styles.section}>
        <div style={styles.sectionHeading}>
          <h2>Recent activity</h2>
        </div>

        {wallet.transactions.length === 0 ? (
          <p style={styles.muted}>
            Your transactions will appear here.
          </p>
        ) : (
          wallet.transactions.slice(0, 5).map((transaction) => (
            <div
              key={transaction.id}
              style={styles.transaction}
            >
              <div>
                <strong>
                  {transaction.description ||
                    transaction.transaction_type}
                </strong>
                <p style={styles.transactionDate}>
                  {new Date(
                    transaction.created_at
                  ).toLocaleDateString("en-GB")}
                </p>
              </div>

              <strong>
                {money(transaction.amount_pence)}
              </strong>
            </div>
          ))
        )}
      </section>

      {/* BIRTHDAY REWARDS */}

      <BirthdayCard
        dateOfBirth={customer.dateOfBirth || null}
      />

      {/* THE 10 SECOND CHALLENGE */}

      <GameChallenge />

      {/* SPIN THE WHEEL */}

      <div style={{ marginTop: "24px" }}>
        <SpinWheel />
      </div>

      <footer style={styles.footer}>
        PLANET HEALTH · YOUR MEMBERSHIP, ALL IN ONE PLACE.
      </footer>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: "#F0EBE6",
    color: "#111111",
    padding: "28px 20px 50px",
    fontFamily: "Arial, sans-serif",
    maxWidth: "620px",
    margin: "0 auto",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    borderBottom: "1px solid #D8D0C8",
    paddingBottom: "20px",
  },
  logo: {
    fontSize: "23px",
    fontWeight: 900,
    letterSpacing: "-1px",
  },
  eyebrow: {
    fontSize: "10px",
    letterSpacing: "1.5px",
    fontWeight: 700,
    color: "#77716B",
  },
  welcome: {
    padding: "35px 0 25px",
  },
  loginCard: {
    marginTop: "15vh",
    background: "#FFFFFF",
    borderRadius: "20px",
    padding: "32px 24px",
  },
  allowanceCard: {
    background: "#111111",
    color: "#FFFFFF",
    borderRadius: "20px",
    padding: "24px",
    marginBottom: "16px",
  },
  allowanceTitle: {
    fontSize: "22px",
    fontWeight: 900,
    margin: "8px 0 18px",
    letterSpacing: "-0.5px",
  },
  allowanceGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    gap: "9px",
    margin: "18px 0",
  },
  allowanceTile: {
    display: "flex",
    flexDirection: "column",
    gap: "7px",
    padding: "13px 8px",
    borderRadius: "12px",
    background: "#242424",
    textAlign: "center",
  },
  allowanceNote: {
    fontSize: "12px",
    color: "#D0D0D0",
    margin: "12px 0 0",
  },
  migrationNotice: {
    background: "#292929",
    border: "1px solid #68604A",
    borderRadius: "12px",
    padding: "15px",
    fontSize: "13px",
    lineHeight: 1.6,
    color: "#F4E6C4",
  },
  card: {
    background: "#FFFFFF",
    borderRadius: "20px",
    padding: "24px",
    marginBottom: "16px",
  },
  cardTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
  },
  stampCount: {
    fontSize: "12px",
    fontWeight: 900,
    whiteSpace: "nowrap",
  },
  stamps: {
    display: "grid",
    gap: "8px",
    margin: "24px 0 15px",
  },
  stamp: {
    aspectRatio: "1",
    border: "2px dashed #CFC7BE",
    borderRadius: "50%",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    color: "#AAA198",
    fontWeight: 700,
    fontSize: "16px",
  },
  stampFilled: {
    background: "#45E017",
    border: "2px solid #45E017",
    color: "#111111",
  },
  cardNote: {
    fontSize: "13px",
    fontWeight: 600,
    lineHeight: 1.5,
  },
  targetNote: {
    fontSize: "11px",
    color: "#77716B",
    margin: "8px 0 0",
  },
  rewardsSection: {
    marginBottom: "25px",
  },
  rewardsHeading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    marginBottom: "15px",
  },
  rewardTotal: {
    fontSize: "9px",
    fontWeight: 800,
    letterSpacing: "1px",
    color: "#77716B",
    whiteSpace: "nowrap",
  },
  rewardList: {
    display: "grid",
    gap: "12px",
  },
  rewardCard: {
    background: "#FFFFFF",
    borderRadius: "16px",
    padding: "20px",
    border: "1px solid #E3DDD6",
  },
  rewardTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    marginBottom: "14px",
  },
  rewardStamp: {
    fontSize: "10px",
    fontWeight: 900,
    letterSpacing: "1px",
    color: "#77716B",
  },
  rewardStatus: {
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "0.8px",
    padding: "6px 9px",
    borderRadius: "20px",
  },
  rewardUnlocked: {
    background: "#E5F8D8",
    color: "#246B0B",
  },
  rewardWaiting: {
    background: "#F0EBE6",
    color: "#77716B",
  },
  rewardName: {
    fontSize: "19px",
    fontWeight: 900,
    margin: "0 0 7px",
  },
  rewardDescription: {
    fontSize: "13px",
    color: "#77716B",
    lineHeight: 1.6,
    margin: "0 0 16px",
  },
  rewardProgress: {
    height: "6px",
    background: "#E9E3DC",
    borderRadius: "10px",
    overflow: "hidden",
  },
  rewardProgressFill: {
    height: "100%",
    background: "#45E017",
    borderRadius: "10px",
    transition: "width 0.3s ease",
  },
  rewardProgressText: {
    fontSize: "11px",
    color: "#77716B",
    margin: "9px 0 0",
    fontWeight: 600,
  },
  noRewards: {
    background: "#FFFFFF",
    borderRadius: "16px",
    padding: "22px",
    border: "1px solid #E3DDD6",
  },
  wallet: {
    background: "#111111",
    color: "#FFFFFF",
    borderRadius: "20px",
    padding: "25px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    marginBottom: "30px",
  },
  walletButton: {
    background: "#45E017",
    color: "#111111",
    padding: "12px 18px",
    borderRadius: "30px",
    fontWeight: 800,
    textDecoration: "none",
    whiteSpace: "nowrap",
  },
  section: {
    marginBottom: "25px",
  },
  sectionHeading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "15px",
  },
  transaction: {
    display: "flex",
    justifyContent: "space-between",
    gap: "12px",
    padding: "16px 0",
    borderBottom: "1px solid #D8D0C8",
    fontSize: "13px",
  },
  transactionDate: {
    color: "#77716B",
    fontSize: "11px",
    margin: "5px 0 0",
  },
  button: {
    display: "inline-block",
    background: "#45E017",
    color: "#111111",
    padding: "15px 22px",
    borderRadius: "30px",
    fontWeight: 800,
    textDecoration: "none",
    marginTop: "15px",
  },
  logout: {
    border: "1px solid #CCC3BA",
    background: "transparent",
    borderRadius: "30px",
    padding: "10px 14px",
    fontWeight: 700,
    cursor: "pointer",
  },
  muted: {
    color: "#77716B",
    fontSize: "14px",
    lineHeight: 1.6,
  },
  error: {
    color: "#B42318",
    background: "#FEE4E2",
    padding: "12px",
    borderRadius: "10px",
    fontSize: "13px",
  },
  footer: {
    textAlign: "center",
    color: "#77716B",
    fontSize: "9px",
    letterSpacing: "1px",
    paddingTop: "35px",
  },
};
