
"use client";

import { useCallback, useEffect, useState } from "react";
import BirthdayCard from "./birthday-card";
import GameChallenge from "./game-challenge";
import SpinWheel from "./spin-wheel";

type VisitReward = {
  id: string;
  cycleId: string;
  cycleNumber: number;
  visitId: string;
  milestone: number;
  name: string;
  description: string;
  status: string;
  unlockedAt: string;
  redeemedAt: string | null;
  redeemedByStaffId: number | null;
  redeemedAtLocation: string | null;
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
  };
  visitRewards?: {
    activeCycle: {
      id: string | null;
      cycleNumber: number;
      visitsCount: number;
      visitsRemaining: number;
      startedAt: string | null;
    };
    rewards: VisitReward[];
    availableRewards: VisitReward[];
    redeemedRewards: VisitReward[];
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

const MILESTONES = [3, 6, 9];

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

  const formatDate = (value: string | null) => {
    if (!value) return "";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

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

  const visitData = data.visitRewards;

  const activeCycle = visitData?.activeCycle || {
    id: null,
    cycleNumber: 0,
    visitsCount: 0,
    visitsRemaining: 9,
    startedAt: null,
  };

  const visits = Math.min(
    9,
    Math.max(0, Number(activeCycle.visitsCount) || 0)
  );

  const allRewards = visitData?.rewards || [];

  const availableRewards = allRewards.filter(
    (reward) => reward.status === "available"
  );

  const redeemedRewards = allRewards.filter(
    (reward) => reward.status === "redeemed"
  );

  const cycleRewards = allRewards.filter(
    (reward) => reward.cycleId === activeCycle.id
  );

  const nextMilestone =
    MILESTONES.find((milestone) => visits < milestone) || null;

  const visitsUntilNextReward = nextMilestone
    ? nextMilestone - visits
    : 0;

  const progressPercentage = (visits / 9) * 100;

  // Available rewards appear first. Redeemed rewards remain in history.
  const orderedRewards = [
    ...availableRewards,
    ...redeemedRewards,
  ];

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

        {loyalty.needsMigration ? (
          <div style={styles.migrationNotice}>
            <strong>Your loyalty balance is being updated.</strong>

            <p>
              Your stamp allowance will appear here once your
              membership records have been updated. Your Visit
              Rewards progress is separate.
            </p>
          </div>
        ) : (
          <>
            <div style={styles.allowanceGrid}>
              <div style={styles.allowanceTile}>
                <strong>{loyalty.allowance}</strong>
                <span>ALLOWANCE</span>
              </div>

              <div style={styles.allowanceTile}>
                <strong>{loyalty.used}</strong>
                <span>USED</span>
              </div>

              <div style={styles.allowanceTile}>
                <strong>{loyalty.available}</strong>
                <span>AVAILABLE</span>
              </div>
            </div>

            <p style={styles.allowanceNote}>
              {loyalty.available === 0
                ? "You've used your full stamp allowance."
                : `${loyalty.available} ${
                    loyalty.available === 1 ? "stamp is" : "stamps are"
                  } available in your allowance.`}
            </p>
          </>
        )}
      </section>

      {/* VISIT REWARDS */}

      <section style={styles.visitCard}>
        <div style={styles.visitHeader}>
          <div>
            <p style={styles.eyebrow}>YOUR LOYALTY REWARDS</p>

            <h2 style={styles.visitTitle}>
              Every visit counts.
            </h2>
          </div>

          <div style={styles.cycleBadge}>
            CYCLE {activeCycle.cycleNumber || 1}
          </div>
        </div>

        <p style={styles.visitIntro}>
          Visit Planet Health and unlock rewards along the way.
          Reach 3, 6 and 9 visits to earn something special.
        </p>

        <div style={styles.visitProgressHeading}>
          <strong>{visits} of 9 visits</strong>

          <span>
            {visits === 9
              ? "Cycle complete!"
              : `${9 - visits} to go`}
          </span>
        </div>

        <div style={styles.visitProgressTrack}>
          <div
            style={{
              ...styles.visitProgressFill,
              width: `${progressPercentage}%`,
            }}
          />
        </div>

        <div style={styles.milestoneList}>
          {MILESTONES.map((milestone) => {
            const unlockedReward = cycleRewards.find(
              (reward) => reward.milestone === milestone
            );

            const unlocked = Boolean(unlockedReward);
            const reached = visits >= milestone;

            const visitsToMilestone = Math.max(
              0,
              milestone - visits
            );

            return (
              <div
                key={milestone}
                style={{
                  ...styles.milestone,
                  ...(reached ? styles.milestoneReached : {}),
                }}
              >
                <div style={styles.milestoneNumber}>
                  {reached ? "✓" : milestone}
                </div>

                <div style={styles.milestoneText}>
                  <strong>{milestone} visits</strong>

                  <span>
                    {unlocked
                      ? "Reward unlocked"
                      : reached
                      ? "Milestone reached"
                      : `${visitsToMilestone} ${
                          visitsToMilestone === 1 ? "visit" : "visits"
                        } to go`}
                  </span>
                </div>

                <div
                  style={{
                    ...styles.milestoneStatus,
                    ...(reached ? styles.milestoneStatusReached : {}),
                  }}
                >
                  {unlocked
                    ? "UNLOCKED"
                    : reached
                    ? "REACHED"
                    : "LOCKED"}
                </div>
              </div>
            );
          })}
        </div>

        <div style={styles.visitFooter}>
          {visits === 9 ? (
            <>
              <strong>You've completed this cycle!</strong>
              <p>
                Your next visit will begin your next reward cycle.
                Any unredeemed rewards stay yours.
              </p>
            </>
          ) : nextMilestone ? (
            <>
              <strong>
                {visitsUntilNextReward} more{" "}
                {visitsUntilNextReward === 1 ? "visit" : "visits"} to
                your next reward.
              </strong>
              <p>
                Keep visiting. Your progress builds with every
                recorded visit.
              </p>
            </>
          ) : null}
        </div>
      </section>

      {/* EARNED REWARDS */}

      <section style={styles.rewardsSection}>
        <div style={styles.rewardsHeading}>
          <div>
            <p style={styles.eyebrow}>
              A LITTLE SOMETHING FOR YOU
            </p>

            <h2>Your rewards.</h2>
          </div>

          <span style={styles.rewardTotal}>
            {availableRewards.length} TO ENJOY
          </span>
        </div>

        {allRewards.length === 0 ? (
          <div style={styles.noRewards}>
            <h3>Your rewards journey starts here.</h3>

            <p style={styles.muted}>
              Your first reward unlocks after 3 visits. Keep coming
              back and we'll show your rewards here.
            </p>
          </div>
        ) : (
          <div style={styles.rewardList}>
            {orderedRewards.map((reward, index) => {
              const redeemed = reward.status === "redeemed";

              return (
                <div key={reward.id}>
                  {index === availableRewards.length &&
                    redeemedRewards.length > 0 && (
                      <h3 style={styles.rewardHistoryHeading}>
                        Reward history
                      </h3>
                    )}

                  <div
                    style={{
                      ...styles.rewardCard,
                      ...(redeemed ? styles.rewardCardRedeemed : {}),
                    }}
                  >
                    <div style={styles.rewardTop}>
                      <span style={styles.rewardStamp}>
                        {reward.milestone} VISIT REWARD
                      </span>

                      <span
                        style={{
                          ...styles.rewardStatus,
                          ...(redeemed
                            ? styles.rewardRedeemed
                            : styles.rewardAvailable),
                        }}
                      >
                        {redeemed ? "REDEEMED" : "READY TO ENJOY"}
                      </span>
                    </div>

                    <h3 style={styles.rewardName}>
                      {reward.name || "Your Planet Health reward"}
                    </h3>

                    {reward.description && (
                      <p style={styles.rewardDescription}>
                        {reward.description}
                      </p>
                    )}

                    <div style={styles.rewardDetails}>
                      <span>
                        Cycle {reward.cycleNumber}
                      </span>

                      <span>
                        Unlocked {formatDate(reward.unlockedAt)}
                      </span>
                    </div>

                    {redeemed && reward.redeemedAt && (
                      <p style={styles.redeemedNote}>
                        Redeemed on {formatDate(reward.redeemedAt)}
                      </p>
                    )}

                    {redeemed && reward.redeemedAtLocation && (
                      <p style={styles.redeemedNote}>
                        {reward.redeemedAtLocation}
                      </p>
                    )}

                    {!redeemed && (
                      <p style={styles.availableNote}>
                        Show this reward to a member of the Planet
                        Health team when you're ready to redeem it.
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {redeemedRewards.length > 0 && (
          <p style={styles.rewardHistoryNote}>
            Your reward history includes {redeemedRewards.length}{" "}
            redeemed{" "}
            {redeemedRewards.length === 1 ? "reward" : "rewards"}.
            Unredeemed rewards remain available across cycles.
          </p>
        )}
      </section>

      {/* PLANET WALLET — UNCHANGED */}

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

      {/* RECENT ACTIVITY — UNCHANGED */}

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

      {/* BIRTHDAY REWARDS — UNCHANGED */}

      <BirthdayCard
        dateOfBirth={customer.dateOfBirth || null}
      />

      {/* THE 10 SECOND CHALLENGE — UNCHANGED */}

      <GameChallenge />

      {/* SPIN THE WHEEL — UNCHANGED */}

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
  visitCard: {
    background: "#FFFFFF",
    borderRadius: "20px",
    padding: "24px",
    marginBottom: "25px",
  },
  visitHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
  },
  visitTitle: {
    fontSize: "26px",
    fontWeight: 900,
    letterSpacing: "-1px",
    margin: "8px 0",
  },
  cycleBadge: {
    background: "#111111",
    color: "#FFFFFF",
    borderRadius: "30px",
    padding: "9px 12px",
    fontSize: "10px",
    fontWeight: 900,
    whiteSpace: "nowrap",
  },
  visitIntro: {
    color: "#77716B",
    fontSize: "13px",
    lineHeight: 1.6,
    margin: "10px 0 24px",
  },
  visitProgressHeading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    fontSize: "13px",
    marginBottom: "10px",
  },
  visitProgressTrack: {
    height: "10px",
    background: "#E9E3DC",
    borderRadius: "20px",
    overflow: "hidden",
  },
  visitProgressFill: {
    height: "100%",
    background: "#45E017",
    borderRadius: "20px",
    transition: "width 0.3s ease",
  },
  milestoneList: {
    display: "grid",
    gap: "10px",
    marginTop: "24px",
  },
  milestone: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "13px",
    background: "#F5F2EF",
    borderRadius: "13px",
  },
  milestoneReached: {
    background: "#EFF9E9",
  },
  milestoneNumber: {
    width: "38px",
    height: "38px",
    borderRadius: "50%",
    background: "#FFFFFF",
    border: "2px solid #D8D0C8",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 900,
    flexShrink: 0,
  },
  milestoneText: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    flex: 1,
    fontSize: "13px",
  },
  milestoneStatus: {
    fontSize: "9px",
    fontWeight: 900,
    letterSpacing: "0.5px",
    color: "#77716B",
    whiteSpace: "nowrap",
  },
  milestoneStatusReached: {
    color: "#246B0B",
  },
  visitFooter: {
    background: "#111111",
    color: "#FFFFFF",
    borderRadius: "13px",
    padding: "16px",
    marginTop: "20px",
    fontSize: "13px",
    lineHeight: 1.6,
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
  rewardHistoryHeading: {
    fontSize: "14px",
    fontWeight: 900,
    textTransform: "uppercase",
    letterSpacing: "1px",
    color: "#77716B",
    margin: "18px 0 0",
  },
  rewardCard: {
    background: "#FFFFFF",
    borderRadius: "16px",
    padding: "20px",
    border: "1px solid #E3DDD6",
  },
  rewardCardRedeemed: {
    background: "#F8F6F3",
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
    letterSpacing: "0.5px",
    padding: "6px 9px",
    borderRadius: "20px",
    whiteSpace: "nowrap",
  },
  rewardAvailable: {
    background: "#E5F8D8",
    color: "#246B0B",
  },
  rewardRedeemed: {
    background: "#E9E3DC",
    color: "#625B54",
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
    margin: "0 0 14px",
  },
  rewardDetails: {
    display: "flex",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: "8px",
    fontSize: "10px",
    color: "#77716B",
    borderTop: "1px solid #E9E3DC",
    paddingTop: "12px",
  },
  availableNote: {
    fontSize: "11px",
    color: "#246B0B",
    lineHeight: 1.5,
    margin: "13px 0 0",
  },
  redeemedNote: {
    fontSize: "11px",
    color: "#77716B",
    margin: "10px 0 0",
  },
  rewardHistoryNote: {
    fontSize: "11px",
    color: "#77716B",
    lineHeight: 1.5,
    marginTop: "14px",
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
