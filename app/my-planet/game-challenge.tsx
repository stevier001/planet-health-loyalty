
"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

type GameResult = {
  success: boolean;
  exactHit?: boolean;
  prizeAwarded?: boolean;
  prizeName?: string;
  elapsedMs?: number;
  targetMs?: number;
  reason?: string;
  eligibleAgainAt?: string;
  error?: string;
};

type GamePhase =
  | "ready"
  | "starting"
  | "playing"
  | "finishing"
  | "result";

export default function GameChallenge() {
  const [phase, setPhase] = useState<GamePhase>("ready");
  const [result, setResult] = useState<GameResult | null>(null);
  const [error, setError] = useState("");
  const [elapsedMs, setElapsedMs] = useState(0);

  const [targetMs, setTargetMs] = useState(10000);
  const [prizeName, setPrizeName] = useState("Free gift");
  const [cooldownDays, setCooldownDays] = useState(28);

  const startTimeRef = useRef<number | null>(null);
  const attemptIdRef = useRef<string | null>(null);

  // LIVE STOPWATCH
  useEffect(() => {
    if (phase !== "playing") return;

    const interval = window.setInterval(() => {
      if (startTimeRef.current !== null) {
        const elapsed =
          performance.now() - startTimeRef.current;

        setElapsedMs(elapsed);
      }
    }, 16);

    return () => {
      window.clearInterval(interval);
    };
  }, [phase]);

  async function startGame() {
    try {
      setError("");
      setResult(null);
      setElapsedMs(0);

      startTimeRef.current = null;
      attemptIdRef.current = null;

      setPhase("starting");

      const response = await fetch("/api/game/start", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success || !data.attempt?.id) {
        throw new Error(
          data.error || "Unable to start the challenge."
        );
      }

      const configuredTarget = Number(
        data.challenge?.targetMs ?? data.attempt?.targetMs
      );

      if (
        !Number.isSafeInteger(configuredTarget) ||
        configuredTarget <= 0
      ) {
        throw new Error("The challenge configuration is invalid.");
      }

      setTargetMs(configuredTarget);

      if (data.challenge?.prizeName) {
        setPrizeName(data.challenge.prizeName);
      }

      if (
        Number.isSafeInteger(Number(data.challenge?.cooldownDays)) &&
        Number(data.challenge.cooldownDays) >= 0
      ) {
        setCooldownDays(Number(data.challenge.cooldownDays));
      }

      attemptIdRef.current = data.attempt.id;

      // Start the high-resolution stopwatch.
      startTimeRef.current = performance.now();

      setElapsedMs(0);
      setPhase("playing");

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to start. Please try again."
      );

      setPhase("ready");
    }
  }

  async function stopGame() {
    if (
      phase !== "playing" ||
      startTimeRef.current === null ||
      !attemptIdRef.current
    ) {
      return;
    }

    // Capture the exact stopping moment.
    const elapsed =
      performance.now() - startTimeRef.current;

    const finalElapsedMs = Math.round(elapsed);
    const attemptId = attemptIdRef.current;

    // Freeze the stopwatch immediately.
    startTimeRef.current = null;
    attemptIdRef.current = null;

    setElapsedMs(finalElapsedMs);
    setPhase("finishing");
    setError("");

    try {
      const response = await fetch("/api/game/finish", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          attemptId,
          elapsedMs: finalElapsedMs,
        }),
        cache: "no-store",
      });

      const data: GameResult = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Unable to record your result."
        );
      }

      setResult({
        ...data,
        elapsedMs: finalElapsedMs,
        targetMs: data.targetMs ?? targetMs,
      });

      setPhase("result");

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to record your result."
      );

      setPhase("ready");
    }
  }

  function playAgain() {
    setResult(null);
    setError("");
    setElapsedMs(0);

    startTimeRef.current = null;
    attemptIdRef.current = null;

    setPhase("ready");
  }

  function formatTime(milliseconds: number) {
    return (milliseconds / 1000).toFixed(3);
  }

  const actualTarget = result?.targetMs ?? targetMs;

  const difference =
    result?.elapsedMs !== undefined
      ? Math.abs(actualTarget - result.elapsedMs)
      : null;

  const targetSeconds = formatTime(targetMs);

  return (
    <section style={styles.container}>
      <div style={styles.card}>

        <p style={styles.eyebrow}>
          PLANET HEALTH EXCLUSIVE
        </p>

        <h2 style={styles.heading}>
          THE 10 SECOND TAP
          <br />
          CHALLENGE<span style={styles.fullStop}>.</span>
        </h2>

        <div style={styles.target}>

          {phase === "playing" || phase === "finishing" ? (
            <>
              <span style={styles.targetNumber}>
                {formatTime(elapsedMs)}
              </span>

              <span style={styles.targetLabel}>
                SECONDS
              </span>
            </>
          ) : phase === "result" ? (
            <>
              <span style={styles.targetNumber}>
                {formatTime(result?.elapsedMs ?? 0)}
              </span>

              <span style={styles.targetLabel}>
                YOUR TIME
              </span>
            </>
          ) : (
            <>
              <span style={styles.targetNumber}>
                {targetSeconds}
              </span>

              <span style={styles.targetLabel}>
                TARGET TIME
              </span>
            </>
          )}

        </div>

        <p style={styles.description}>
          Stop the clock at exactly {targetSeconds} seconds
          and you could win a {prizeName.toUpperCase()}.
        </p>

        <div style={styles.divider} />

        {phase === "ready" && (
          <>
            <p style={styles.instruction}>
              No countdown. No clues.
              <br />
              Start the challenge, count in your head,
              and stop when you think the time is exactly right.
            </p>

            <button
              type="button"
              style={styles.primaryButton}
              onClick={startGame}
            >
              PLAY NOW ↗
            </button>
          </>
        )}

        {phase === "starting" && (
          <div style={styles.message}>
            Getting your challenge ready...
          </div>
        )}

        {phase === "playing" && (
          <>
            <p style={styles.instruction}>
              The clock is running.
              <br />
              Trust your timing. Stop when you think
              exactly {targetSeconds} seconds have passed.
            </p>

            <div style={styles.liveIndicator}>
              <span style={styles.liveDot} />
              CHALLENGE IN PROGRESS
            </div>

            <button
              type="button"
              style={styles.stopButton}
              onClick={stopGame}
            >
              STOP THE CLOCK
            </button>
          </>
        )}

        {phase === "finishing" && (
          <div style={styles.message}>
            Recording your result...
          </div>
        )}

        {phase === "result" && result && (
          <div style={styles.result}>

            <p style={styles.resultEyebrow}>
              YOUR RESULT
            </p>

            <div style={styles.resultNumber}>
              {formatTime(result.elapsedMs ?? 0)}
              <span style={styles.resultUnit}>s</span>
            </div>

            {result.prizeAwarded ? (
              <>
                <div style={styles.winBanner}>
                  YOU DID IT!
                </div>

                <h3 style={styles.resultHeading}>
                  You've won a {result.prizeName || prizeName}!
                </h3>

                <p style={styles.resultCopy}>
                  Congratulations! Your prize has been
                  recorded against your My Planet account.
                </p>

                {result.eligibleAgainAt && (
                  <p style={styles.smallNote}>
                    Your next prize opportunity:
                    {" "}
                    {new Date(
                      result.eligibleAgainAt
                    ).toLocaleDateString("en-GB")}
                  </p>
                )}
              </>
            ) : result.exactHit ? (
              <>
                <h3 style={styles.resultHeading}>
                  PERFECT TIMING!
                </h3>

                <p style={styles.resultCopy}>
                  You hit exactly {formatTime(actualTarget)} seconds,
                  but this attempt wasn't eligible for another prize.
                </p>

                {result.reason === "cooldown" &&
                  result.eligibleAgainAt && (
                    <p style={styles.smallNote}>
                      You're eligible for another prize from:
                      {" "}
                      {new Date(
                        result.eligibleAgainAt
                      ).toLocaleDateString("en-GB")}
                    </p>
                  )}

                {result.reason === "prize_out_of_stock" && (
                  <p style={styles.smallNote}>
                    Sorry, the prize stock has run out.
                  </p>
                )}

                {result.reason === "maximum_winners_reached" && (
                  <p style={styles.smallNote}>
                    The maximum number of winners has been reached.
                  </p>
                )}
              </>
            ) : (
              <>
                <h3 style={styles.resultHeading}>
                  {difference !== null && difference <= 200
                    ? "SO CLOSE!"
                    : "NOT QUITE!"}
                </h3>

                <p style={styles.resultCopy}>
                  You were{" "}
                  <strong>
                    {(difference! / 1000).toFixed(3)} seconds
                  </strong>{" "}
                  away from the target.
                </p>

                <p style={styles.smallNote}>
                  The magic number is {targetSeconds} seconds.
                  Give it another go!
                </p>
              </>
            )}

            <button
              type="button"
              style={styles.primaryButton}
              onClick={playAgain}
            >
              PLAY AGAIN ↗
            </button>

          </div>
        )}

        {error && (
          <div style={styles.error}>
            {error}
          </div>
        )}

        <div style={styles.footerNote}>
          UNLIMITED ATTEMPTS · ONE PRIZE EVERY {cooldownDays} DAYS
        </div>

      </div>
    </section>
  );
}

const styles: Record<string, CSSProperties> = {

  container: {
    marginTop: "20px",
    marginBottom: "24px",
  },

  card: {
    background: "#FFFFFF",
    borderRadius: "20px",
    padding: "28px 24px",
    textAlign: "center",
    overflow: "hidden",
  },

  eyebrow: {
    color: "#77716B",
    fontSize: "10px",
    fontWeight: 800,
    letterSpacing: "1.8px",
    margin: "0 0 14px",
  },

  heading: {
    fontSize: "29px",
    lineHeight: 1.05,
    fontWeight: 900,
    letterSpacing: "-1.5px",
    margin: "0 0 22px",
  },

  fullStop: {
    color: "#45E017",
  },

  target: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    background: "#111111",
    color: "#FFFFFF",
    borderRadius: "16px",
    padding: "25px 15px",
    marginBottom: "20px",
    minHeight: "145px",
  },

  targetNumber: {
    fontSize: "clamp(48px, 13vw, 70px)",
    fontWeight: 900,
    lineHeight: 1,
    letterSpacing: "-3px",
    fontVariantNumeric: "tabular-nums",
  },

  targetLabel: {
    fontSize: "10px",
    fontWeight: 800,
    letterSpacing: "3px",
    marginTop: "18px",
    color: "#45E017",
  },

  description: {
    fontSize: "15px",
    lineHeight: 1.5,
    fontWeight: 700,
    maxWidth: "340px",
    margin: "0 auto 22px",
  },

  divider: {
    height: "1px",
    background: "#E8E2DC",
    margin: "20px 0",
  },

  instruction: {
    fontSize: "13px",
    lineHeight: 1.7,
    color: "#77716B",
    margin: "0 0 20px",
  },

  primaryButton: {
    width: "100%",
    border: "none",
    background: "#45E017",
    color: "#111111",
    padding: "17px 20px",
    borderRadius: "40px",
    fontSize: "13px",
    fontWeight: 900,
    letterSpacing: "1px",
    cursor: "pointer",
  },

  stopButton: {
    width: "100%",
    border: "none",
    background: "#111111",
    color: "#FFFFFF",
    padding: "19px 20px",
    borderRadius: "40px",
    fontSize: "14px",
    fontWeight: 900,
    letterSpacing: "1.5px",
    cursor: "pointer",
  },

  liveIndicator: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    gap: "9px",
    background: "#F0EBE6",
    borderRadius: "12px",
    padding: "16px",
    marginBottom: "18px",
    color: "#77716B",
    fontSize: "10px",
    fontWeight: 800,
    letterSpacing: "2px",
  },

  liveDot: {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    background: "#45E017",
    display: "inline-block",
  },

  message: {
    padding: "28px 10px",
    fontSize: "13px",
    color: "#77716B",
    fontWeight: 700,
  },

  result: {
    paddingTop: "5px",
  },

  resultEyebrow: {
    fontSize: "10px",
    fontWeight: 800,
    letterSpacing: "2px",
    color: "#77716B",
  },

  resultNumber: {
    fontSize: "58px",
    fontWeight: 900,
    letterSpacing: "-2px",
    fontVariantNumeric: "tabular-nums",
    margin: "8px 0 16px",
  },

  resultUnit: {
    fontSize: "20px",
    marginLeft: "5px",
  },

  winBanner: {
    background: "#45E017",
    borderRadius: "8px",
    padding: "12px",
    fontSize: "13px",
    fontWeight: 900,
    letterSpacing: "2px",
    marginBottom: "18px",
  },

  resultHeading: {
    fontSize: "21px",
    fontWeight: 900,
    margin: "10px 0",
  },

  resultCopy: {
    fontSize: "14px",
    lineHeight: 1.6,
    color: "#55504B",
    margin: "10px 0 18px",
  },

  smallNote: {
    fontSize: "12px",
    lineHeight: 1.6,
    color: "#77716B",
    margin: "12px 0 20px",
  },

  error: {
    background: "#FEE4E2",
    color: "#B42318",
    padding: "12px",
    borderRadius: "10px",
    fontSize: "12px",
    marginTop: "15px",
    textAlign: "left",
  },

  footerNote: {
    fontSize: "9px",
    fontWeight: 800,
    letterSpacing: "1px",
    color: "#99918A",
    marginTop: "22px",
  },
};
