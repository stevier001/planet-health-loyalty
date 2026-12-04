
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type WheelSection = {
  id?: string;
  sectionNumber: number;
  type: "prize" | "no_win";
  prizeName: string;
  description?: string | null;
  probabilityWeight: number;
};

type WheelData = {
  success: boolean;
  game: {
    isActive: boolean;
    dailyLimit: number;
    cooldownDays: number;
    ukDate: string;
  };
  customer: {
    spinsUsed: number;
    spinsRemaining: number;
    canSpin: boolean;
    canWin: boolean;
    eligibleAgainAt: string | null;
  };
  sections: WheelSection[];
};

type SpinResult = {
  success: boolean;
  error?: string;
  reason?: string;
  sectionNumber?: number;
  outcomeType?: "prize" | "no_win";
  prizeName?: string;
  prizeAwarded?: boolean;
  spinsUsed?: number;
  spinsRemaining?: number;
  eligibleAgainAt?: string | null;
};

const COLOURS = [
  "#45E017",
  "#111111",
  "#F4C542",
  "#E7E1D9",
  "#75B9A8",
  "#D9A0A0",
  "#A8D8F0",
  "#F0A44B",
  "#9D8BD8",
  "#C5E1A5",
];

const MIN_SPIN_DURATION = 4200;
const MAX_SPIN_DURATION = 7000;
const MIN_FLICK_DISTANCE = 12;

type PointerGesture = {
  id: number;
  lastAngle: number;
  lastTime: number;
  velocity: number;
  totalMovement: number;
};

export default function SpinWheel() {
  const [data, setData] = useState<WheelData | null>(null);
  const [loading, setLoading] = useState(true);
  const [spinning, setSpinning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [result, setResult] = useState<SpinResult | null>(null);
  const [error, setError] = useState("");
  const [soundEnabled, setSoundEnabled] = useState(true);

  const rotationRef = useRef(0);
  const pointerRef = useRef<PointerGesture | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundEnabledRef = useRef(true);
  const spinningRef = useRef(false);

  const loadWheel = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch("/api/spin-wheel", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      const json = await response.json();

      if (!response.ok || !json.success) {
        throw new Error(json.error || "Unable to load the wheel.");
      }

      setData(json);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load the wheel."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWheel();
  }, [loadWheel]);

  const sections = useMemo(() => {
    return (data?.sections || [])
      .filter(
        (section) =>
          Number.isInteger(section.sectionNumber) &&
          section.sectionNumber >= 1 &&
          section.sectionNumber <= 10 &&
          Number.isFinite(section.probabilityWeight) &&
          section.probabilityWeight > 0
      )
      .sort((a, b) => a.sectionNumber - b.sectionNumber);
  }, [data]);

  const totalWeight = useMemo(
    () =>
      sections.reduce(
        (total, section) => total + section.probabilityWeight,
        0
      ),
    [sections]
  );

  const segments = useMemo(() => {
    let currentAngle = 0;

    return sections.map((section) => {
      const angle =
        totalWeight > 0
          ? (section.probabilityWeight / totalWeight) * 360
          : 0;

      const segment = {
        ...section,
        colour: COLOURS[(section.sectionNumber - 1) % COLOURS.length],
        startAngle: currentAngle,
        angle,
        midpoint: currentAngle + angle / 2,
      };

      currentAngle += angle;

      return segment;
    });
  }, [sections, totalWeight]);

  const wheelBackground = useMemo(() => {
    if (!segments.length) return "#E7E1D9";

    const gradient = segments.map((segment) => {
      const start = segment.startAngle;
      const end = start + segment.angle;

      return `${segment.colour} ${start}deg ${end}deg`;
    });

    return `conic-gradient(from 0deg, ${gradient.join(", ")})`;
  }, [segments]);

  // Keep the rotation ref synchronised with the displayed wheel.
  const updateRotation = useCallback((value: number) => {
    rotationRef.current = value;
    setRotation(value);
  }, []);

  // Browser audio is started only after customer interaction.
  const getAudioContext = useCallback(() => {
    if (typeof window === "undefined") return null;

    const AudioContextClass =
      window.AudioContext ||
      (
        window as typeof window & {
          webkitAudioContext?: typeof AudioContext;
        }
      ).webkitAudioContext;

    if (!AudioContextClass) return null;

    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContextClass();
    }

    if (audioContextRef.current.state === "suspended") {
      void audioContextRef.current.resume();
    }

    return audioContextRef.current;
  }, []);

  const playTick = useCallback(() => {
    if (!soundEnabledRef.current) return;

    const context = getAudioContext();
    if (!context) return;

    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = "square";
    oscillator.frequency.setValueAtTime(
      950,
      context.currentTime
    );

    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      0.045,
      context.currentTime + 0.003
    );
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      context.currentTime + 0.035
    );

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.start();
    oscillator.stop(context.currentTime + 0.04);
  }, [getAudioContext]);

  const stopTicking = useCallback(() => {
    if (tickTimerRef.current) {
      clearTimeout(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  }, []);

  const startTicking = useCallback(
    (duration: number) => {
      stopTicking();

      const startedAt = Date.now();

      const tick = () => {
        if (!soundEnabledRef.current) return;

        const elapsed = Date.now() - startedAt;
        const progress = Math.min(elapsed / duration, 1);

        if (progress >= 1) {
          stopTicking();
          return;
        }

        playTick();

        // Ticks become progressively slower as the wheel slows.
        const interval =
          45 + Math.pow(progress, 2.2) * 330;

        tickTimerRef.current = setTimeout(tick, interval);
      };

      tick();
    },
    [playTick, stopTicking]
  );

  const toggleSound = useCallback(() => {
    const next = !soundEnabled;

    setSoundEnabled(next);
    soundEnabledRef.current = next;

    if (!next) {
      stopTicking();
    } else {
      getAudioContext();
      playTick();
    }
  }, [soundEnabled, stopTicking, getAudioContext, playTick]);

  function getPointerAngle(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();

    const centreX = rect.left + rect.width / 2;
    const centreY = rect.top + rect.height / 2;

    return (
      Math.atan2(
        event.clientY - centreY,
        event.clientX - centreX
      ) *
      (180 / Math.PI)
    );
  }

  function handlePointerDown(
    event: React.PointerEvent<HTMLDivElement>
  ) {
    if (
      spinningRef.current ||
      loading ||
      !data?.customer.canSpin ||
      !data.game.isActive
    ) {
      return;
    }

    event.preventDefault();
    getAudioContext();

    const angle = getPointerAngle(event);

    pointerRef.current = {
      id: event.pointerId,
      lastAngle: angle,
      lastTime: performance.now(),
      velocity: 0,
      totalMovement: 0,
    };

    event.currentTarget.setPointerCapture(event.pointerId);

    setDragging(true);
    setResult(null);
    setError("");
  }

  function handlePointerMove(
    event: React.PointerEvent<HTMLDivElement>
  ) {
    const pointer = pointerRef.current;

    if (!pointer || pointer.id !== event.pointerId) return;

    event.preventDefault();

    const angle = getPointerAngle(event);

    let difference = angle - pointer.lastAngle;

    if (difference > 180) difference -= 360;
    if (difference < -180) difference += 360;

    const now = performance.now();
    const elapsed = Math.max(now - pointer.lastTime, 1);

    pointer.velocity = difference / elapsed;
    pointer.totalMovement += Math.abs(difference);
    pointer.lastAngle = angle;
    pointer.lastTime = now;

    updateRotation(rotationRef.current + difference);
  }

  function handlePointerUp(
    event: React.PointerEvent<HTMLDivElement>
  ) {
    const pointer = pointerRef.current;

    if (!pointer || pointer.id !== event.pointerId) return;

    pointerRef.current = null;
    setDragging(false);

    // A tap produces a gentle spin. A faster flick creates more momentum.
    const flickSpeed = Math.min(
      Math.abs(pointer.velocity),
      1.5
    );

    const gestureStrength =
      pointer.totalMovement < MIN_FLICK_DISTANCE
        ? 0.35
        : Math.max(0.35, flickSpeed);

    void spin(gestureStrength);
  }

  async function spin(gestureStrength = 0.7) {
    if (
      spinningRef.current ||
      loading ||
      !data?.customer.canSpin ||
      !data.game.isActive ||
      segments.length === 0
    ) {
      return;
    }

    spinningRef.current = true;
    setSpinning(true);
    setError("");
    setResult(null);

    try {
      // The server decides the result before the animation begins.
      const response = await fetch("/api/spin-wheel", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
      });

      const json: SpinResult = await response.json();

      if (!response.ok || !json.success) {
        throw new Error(json.error || "Unable to spin the wheel.");
      }

      const winningSegment = segments.find(
        (segment) =>
          segment.sectionNumber === json.sectionNumber
      );

      if (!winningSegment) {
        throw new Error(
          "The wheel result could not be matched to a section. Please refresh."
        );
      }

      // Aim the server-selected segment beneath the pointer.
      const targetAngle = 360 - winningSegment.midpoint;

      const currentAngle =
        ((rotationRef.current % 360) + 360) % 360;

      const adjustment =
        ((targetAngle - currentAngle) % 360 + 360) % 360;

      const strength = Math.min(
        Math.max(gestureStrength, 0.35),
        1.5
      );

      const duration =
        MAX_SPIN_DURATION -
        (strength / 1.5) *
          (MAX_SPIN_DURATION - MIN_SPIN_DURATION);

      const extraRotations =
        5 + Math.round((strength / 1.5) * 4);

      const nextRotation =
        rotationRef.current +
        360 * extraRotations +
        adjustment;

      updateRotation(nextRotation);
      startTicking(duration);

      if (animationTimerRef.current) {
        clearTimeout(animationTimerRef.current);
      }

      animationTimerRef.current = setTimeout(async () => {
        stopTicking();

        setResult(json);
        setSpinning(false);
        spinningRef.current = false;

        animationTimerRef.current = null;

        await loadWheel();
      }, duration);
    } catch (err) {
      stopTicking();

      if (animationTimerRef.current) {
        clearTimeout(animationTimerRef.current);
        animationTimerRef.current = null;
      }

      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );

      setSpinning(false);
      spinningRef.current = false;

      await loadWheel();
    }
  }

  useEffect(() => {
    return () => {
      stopTicking();

      if (animationTimerRef.current) {
        clearTimeout(animationTimerRef.current);
      }

      if (audioContextRef.current) {
        void audioContextRef.current.close();
        audioContextRef.current = null;
      }
    };
  }, [stopTicking]);

  const eligibleDate = data?.customer.eligibleAgainAt
    ? new Date(data.customer.eligibleAgainAt).toLocaleDateString(
        "en-GB",
        {
          day: "numeric",
          month: "long",
          year: "numeric",
        }
      )
    : null;

  if (loading) {
    return (
      <section style={styles.card}>
        <p style={styles.muted}>
          Loading your Spin the Wheel game...
        </p>
      </section>
    );
  }

  if (error && !data) {
    return (
      <section style={styles.card}>
        <h2 style={styles.heading}>Spin the Wheel</h2>
        <p style={styles.error}>{error}</p>
        <button style={styles.button} onClick={loadWheel}>
          Try again
        </button>
      </section>
    );
  }

  if (!data) return null;

  const hasPrizes = segments.length > 0;

  const resultIsPrize =
    result?.outcomeType === "prize" ||
    (result?.outcomeType === undefined &&
      result?.prizeAwarded === true);

  const resultIsNoWin =
    result?.outcomeType === "no_win" ||
    (result?.outcomeType === undefined &&
      result?.prizeAwarded === false);

  const canInteract =
    data.customer.canSpin &&
    data.game.isActive &&
    hasPrizes &&
    !spinning &&
    !loading;

  return (
    <section style={styles.card}>
      <div style={styles.top}>
        <div>
          <p style={styles.eyebrow}>YOUR PLANET REWARDS</p>
          <h2 style={styles.heading}>Spin the Wheel.</h2>
          <p style={styles.muted}>
            Give it a flick. You never know what might land!
          </p>
        </div>

        <div style={styles.spinCounter}>
          <strong>{data.customer.spinsRemaining}</strong>
          <span>SPINS LEFT</span>
        </div>
      </div>

      {!data.game.isActive ? (
        <div style={styles.notice}>
          The Spin the Wheel game isn't available just yet.
          Check back soon!
        </div>
      ) : !hasPrizes ? (
        <div style={styles.notice}>
          The Spin the Wheel game is getting ready.
          Please check back soon!
        </div>
      ) : (
        <>
          <div style={styles.wheelArea}>
            <div style={styles.pointer} />

            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{
                ...styles.wheel,
                background: wheelBackground,
                transform: `rotate(${rotation}deg)`,
                transition: dragging
                  ? "none"
                  : spinning
                    ? `transform ${MAX_SPIN_DURATION}ms cubic-bezier(0.12, 0.75, 0.12, 1)`
                    : "none",
                cursor: canInteract
                  ? dragging
                    ? "grabbing"
                    : "grab"
                  : "default",
                touchAction: "none",
                userSelect: "none",
              }}
            >
              {segments.map((segment) => (
                <div
                  key={segment.sectionNumber}
                  style={{
                    ...styles.segmentLabel,
                    transform: `translate(-50%, -50%) rotate(${segment.midpoint}deg) translateY(-91px) rotate(${-segment.midpoint}deg)`,
                    color:
                      segment.colour === "#111111"
                        ? "#FFFFFF"
                        : "#111111",
                  }}
                >
                  {segment.prizeName}
                </div>
              ))}

              <div style={styles.wheelCentre}>
                <span>PLANET</span>
                <strong>SPIN</strong>
              </div>
            </div>
          </div>

          <div style={styles.interactionControls}>
            <span style={styles.interactionHint}>
              {spinning
                ? "Good luck! Your wheel is spinning..."
                : !data.customer.canSpin
                  ? "You've used all your spins for today"
                  : "👆 Touch the wheel and flick to spin"}
            </span>

            <button
              type="button"
              onClick={toggleSound}
              style={styles.soundButton}
              aria-label={
                soundEnabled ? "Turn sound off" : "Turn sound on"
              }
            >
              {soundEnabled ? "🔊 SOUND ON" : "🔇 SOUND OFF"}
            </button>
          </div>

          <div style={styles.spinInfo}>
            <strong>
              {data.customer.spinsRemaining} of{" "}
              {data.game.dailyLimit} free spins remaining today
            </strong>
            <span>
              Your spins reset every day at midnight UK time.
            </span>
          </div>

          {!data.customer.canWin && eligibleDate && (
            <div style={styles.notice}>
              You've already won a prize recently. You can still
              spin, but you won't be eligible to win another prize
              until <strong>{eligibleDate}</strong>.
            </div>
          )}

          {result && (
            <div
              style={
                resultIsPrize
                  ? styles.winResult
                  : styles.loseResult
              }
            >
              <p style={styles.resultEyebrow}>
                {resultIsPrize
                  ? "YOU'VE WON!"
                  : "THE RESULT IS IN"}
              </p>

              <h3>
                {resultIsNoWin
                  ? "No prize this time"
                  : result.prizeName || "Congratulations!"}
              </h3>

              {resultIsPrize && (
                <p>
                  Congratulations! Enjoy your Planet Health reward.
                </p>
              )}

              {resultIsNoWin && (
                <p>
                  There's always another chance. Keep enjoying
                  your free spins!
                </p>
              )}
            </div>
          )}

          {error && <p style={styles.error}>{error}</p>}

          <p style={styles.footerNote}>
            Three free spins every day. No rollover. Good luck!
          </p>
        </>
      )}
    </section>
  );
}

const styles: Record<string, React.CSSProperties> = {
  card: {
    background: "#FFFFFF",
    borderRadius: "20px",
    padding: "24px",
    marginBottom: "20px",
    overflow: "hidden",
  },
  top: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "12px",
  },
  eyebrow: {
    fontSize: "10px",
    letterSpacing: "1.5px",
    fontWeight: 800,
    color: "#77716B",
    margin: "0 0 8px",
  },
  heading: {
    fontSize: "25px",
    fontWeight: 900,
    margin: "0 0 8px",
    letterSpacing: "-1px",
  },
  muted: {
    color: "#77716B",
    fontSize: "13px",
    lineHeight: 1.6,
    margin: 0,
  },
  spinCounter: {
    minWidth: "72px",
    background: "#F0EBE6",
    borderRadius: "13px",
    padding: "10px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "3px",
  },
  wheelArea: {
    width: "300px",
    height: "315px",
    maxWidth: "100%",
    margin: "25px auto 15px",
    position: "relative",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    paddingTop: "15px",
  },
  wheel: {
    width: "280px",
    height: "280px",
    maxWidth: "100%",
    borderRadius: "50%",
    border: "7px solid #111111",
    position: "relative",
    boxShadow: "0 8px 20px rgba(0,0,0,0.16)",
    flexShrink: 0,
  },
  pointer: {
    position: "absolute",
    top: "5px",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 5,
    width: 0,
    height: 0,
    borderLeft: "13px solid transparent",
    borderRight: "13px solid transparent",
    borderTop: "25px solid #111111",
    pointerEvents: "none",
  },
  segmentLabel: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: "75px",
    textAlign: "center",
    fontSize: "9px",
    lineHeight: 1.15,
    fontWeight: 900,
    textTransform: "uppercase",
    overflowWrap: "anywhere",
    pointerEvents: "none",
  },
  wheelCentre: {
    position: "absolute",
    left: "50%",
    top: "50%",
    transform: "translate(-50%, -50%)",
    width: "66px",
    height: "66px",
    borderRadius: "50%",
    background: "#FFFFFF",
    border: "5px solid #111111",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 2,
    fontSize: "9px",
    letterSpacing: "1px",
    pointerEvents: "none",
  },
  interactionControls: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "10px",
    margin: "12px 0 18px",
  },
  interactionHint: {
    fontSize: "13px",
    fontWeight: 800,
    color: "#111111",
    textAlign: "center",
  },
  soundButton: {
    border: "1px solid #E5E0DA",
    background: "#F0EBE6",
    color: "#333333",
    borderRadius: "20px",
    padding: "8px 14px",
    fontSize: "10px",
    fontWeight: 800,
    letterSpacing: "0.8px",
    cursor: "pointer",
  },
  spinInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "5px",
    textAlign: "center",
    fontSize: "12px",
    color: "#77716B",
    margin: "12px 0 20px",
  },
  notice: {
    background: "#F0EBE6",
    borderRadius: "12px",
    padding: "14px",
    margin: "15px 0",
    fontSize: "12px",
    lineHeight: 1.6,
    color: "#333333",
  },
  winResult: {
    background: "#E9FBDD",
    border: "1px solid #45E017",
    borderRadius: "14px",
    padding: "18px",
    textAlign: "center",
    margin: "18px 0",
  },
  loseResult: {
    background: "#F0EBE6",
    borderRadius: "14px",
    padding: "18px",
    textAlign: "center",
    margin: "18px 0",
  },
  resultEyebrow: {
    fontSize: "10px",
    letterSpacing: "1.5px",
    fontWeight: 900,
  },
  button: {
    display: "block",
    width: "100%",
    border: "none",
    borderRadius: "30px",
    background: "#45E017",
    color: "#111111",
    padding: "16px 20px",
    fontSize: "13px",
    fontWeight: 900,
    letterSpacing: "1px",
    cursor: "pointer",
  },
  footerNote: {
    textAlign: "center",
    color: "#77716B",
    fontSize: "10px",
    margin: "14px 0 0",
  },
  error: {
    color: "#B42318",
    background: "#FEE4E2",
    padding: "12px",
    borderRadius: "10px",
    fontSize: "12px",
  },
};
