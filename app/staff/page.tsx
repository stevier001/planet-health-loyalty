
"use client";

import { useEffect, useRef, useState } from "react";

type Customer = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  stamps: number;
  allowance: number | null;
  used: number | null;
  available: number | null;
  cardStamps: number;
  needsMigration: boolean;
};

type WalletTransaction = {
  id: string;
  transaction_type: "credit" | "debit";
  amount_pence: number;
  balance_after_pence: number;
  description: string | null;
  reference: string | null;
  created_at: string;
};

type WalletMode = "credit" | "debit";

type VisitCycle = {
  id: string | null;
  cycleNumber: number;
  visitsCount: number;
  visitsRemaining: number;
  startedAt: string | null;
};

type VisitReward = {
  id: string;
  cycleId: string;
  cycleNumber: number | null;
  milestone: number;
  name: string;
  description: string | null;
  status: "available" | "redeemed";
  unlockedAt: string;
  redeemedAt: string | null;
  redeemedByStaffId: number | null;
  redeemedAtLocation: string | null;
};

export default function StaffPage() {
  const [staffId, setStaffId] = useState("");
  const [pin, setPin] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selected, setSelected] = useState<Customer | null>(null);

  const [searchLoading, setSearchLoading] = useState(false);
  const [stampLoading, setStampLoading] = useState(false);
  const [visitLoading, setVisitLoading] = useState(false);
  const [visitRewardsLoading, setVisitRewardsLoading] = useState(false);
  const [visitRewardsError, setVisitRewardsError] = useState("");
  const [activeVisitCycle, setActiveVisitCycle] = useState<VisitCycle | null>(null);
  const [visitRewards, setVisitRewards] = useState<VisitReward[]>([]);
  const [redeemingVisitRewardId, setRedeemingVisitRewardId] = useState<string | null>(null);
  const [useStampLoading, setUseStampLoading] = useState(false);
  const [redeemLoading, setRedeemLoading] = useState(false);
  const [message, setMessage] = useState("");

  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState("");

  // Wallet state
  const [balancePence, setBalancePence] = useState<number | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState("");
  const [walletMessage, setWalletMessage] = useState("");
  const [walletMode, setWalletMode] = useState<WalletMode | null>(null);
  const [walletAmount, setWalletAmount] = useState("");
  const [walletDescription, setWalletDescription] = useState("");
  const [walletTransactionLoading, setWalletTransactionLoading] =
    useState(false);

  const scannerRef = useRef<HTMLDivElement | null>(null);
  const walletRequestNumber = useRef(0);
  const pendingWalletRequest = useRef<string | null>(null);
  const logoutHandlerRef = useRef<() => Promise<void>>(async () => {});

  function formatMoney(pence: number) {
    return (pence / 100).toLocaleString("en-GB", {
      style: "currency",
      currency: "GBP",
    });
  }

  // Check staff login session
  useEffect(() => {
    async function checkSession() {
      try {
        const response = await fetch("/api/staff-session", {
          cache: "no-store",
        });
        setAuthenticated(response.ok);
      } catch {
        setAuthenticated(false);
      } finally {
        setChecking(false);
      }
    }

    checkSession();
  }, []);

  // Load the selected customer's wallet
  async function loadWallet(customerId: string) {
    const requestNumber = ++walletRequestNumber.current;

    setWalletLoading(true);
    setWalletError("");
    setWalletMessage("");
    setBalancePence(null);
    setTransactions([]);

    try {
      const response = await fetch(
        `/api/wallet/balance?customerId=${encodeURIComponent(customerId)}`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (requestNumber !== walletRequestNumber.current) return;

      if (response.status === 401) {
        setWalletError(
          "Wallet access was denied. Your staff login is still active. Please try refreshing the wallet."
        );
        return;
      }

      if (!response.ok || !data.success) {
        setWalletError(data.message || "Unable to load wallet.");
        return;
      }

      setBalancePence(data.balancePence ?? 0);
      setTransactions(data.transactions || []);
    } catch {
      if (requestNumber !== walletRequestNumber.current) return;
      setWalletError("Unable to load wallet. Please try again.");
    } finally {
      if (requestNumber === walletRequestNumber.current) {
        setWalletLoading(false);
      }
    }
  }

  // Load the separate visit-rewards progress and reward history.
  async function loadVisitRewards(customerId: string) {
    setVisitRewardsLoading(true);
    setVisitRewardsError("");

    try {
      const response = await fetch(
        `/api/loyalty/visit/status?customerId=${encodeURIComponent(customerId)}`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (response.status === 401) {
        setAuthenticated(false);
        setVisitRewardsError("Your staff session has expired. Please log in again.");
        return;
      }

      if (!response.ok || !data.success) {
        setVisitRewardsError(data.message || "Unable to load visit rewards.");
        setActiveVisitCycle(null);
        setVisitRewards([]);
        return;
      }

      setActiveVisitCycle(data.activeCycle);
      setVisitRewards(data.rewards || []);
    } catch {
      setVisitRewardsError("Unable to load visit rewards. Please try again.");
    } finally {
      setVisitRewardsLoading(false);
    }
  }

  // Individual staff login
  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoginLoading(true);
    setError("");

    try {
      const response = await fetch("/api/staff-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ staffId, pin }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        setError(data.message || "Incorrect staff ID or PIN.");
        return;
      }

      setAuthenticated(true);
      setStaffId("");
      setPin("");
    } catch {
      setError("Connection error. Please try again.");
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleLogout() {
    setScannerOpen(false);

    try {
      await fetch("/api/staff-logout", { method: "POST" });
    } finally {
      setAuthenticated(false);
      setSelected(null);
      setCustomers([]);
      setSearch("");
      setMessage("");
      setBalancePence(null);
      setTransactions([]);
      setWalletMode(null);
      pendingWalletRequest.current = null;
    }
  }

  // Keep the staff session alive only while someone is actively using the portal.
  // Background polling and automatic requests do not count as activity.
  logoutHandlerRef.current = handleLogout;

  useEffect(() => {
    if (!authenticated) return;

    const INACTIVITY_LIMIT = 60 * 60 * 1000;
    const REFRESH_INTERVAL = 5 * 60 * 1000;

    let lastActivity = Date.now();
    let lastRefresh = Date.now();
    let refreshing = false;
    let expired = false;

    async function expireSession() {
      if (expired) return;
      expired = true;
      await logoutHandlerRef.current();
      setError(
        "Your staff session has expired due to inactivity. Please log in again."
      );
    }

    async function refreshSession() {
      if (refreshing || expired) return;

      refreshing = true;
      lastRefresh = Date.now();

      try {
        const response = await fetch("/api/staff-refresh", {
          method: "POST",
          cache: "no-store",
        });

        if (response.status === 401) {
          await expireSession();
        }
      } catch (refreshError) {
        console.error("Unable to refresh staff session:", refreshError);
      } finally {
        refreshing = false;
      }
    }

    function registerActivity() {
      if (expired) return;

      const now = Date.now();
      lastActivity = now;

      if (now - lastRefresh >= REFRESH_INTERVAL) {
        void refreshSession();
      }
    }

    const activityEvents = [
      "pointerdown",
      "keydown",
      "touchstart",
      "scroll",
      "click",
    ] as const;

    activityEvents.forEach((eventName) => {
      document.addEventListener(eventName, registerActivity, {
        passive: true,
      });
    });

    const inactivityCheck = window.setInterval(() => {
      if (Date.now() - lastActivity >= INACTIVITY_LIMIT) {
        void expireSession();
      }
    }, 1000);

    return () => {
      activityEvents.forEach((eventName) => {
        document.removeEventListener(eventName, registerActivity);
      });
      window.clearInterval(inactivityCheck);
    };
  }, [authenticated]);

  // Shared customer search for manual searches and QR scans
  async function searchCustomerTerm(term: string, isQrScan = false) {
    if (term.trim().length < 2) {
      setError("Please enter at least 2 characters.");
      return;
    }

    setSearchLoading(true);
    setError("");
    setMessage("");
    setSelected(null);
    setCustomers([]);
    setSearch(term);

    try {
      const response = await fetch(
        `/api/customer-search?q=${encodeURIComponent(term.trim())}`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (response.status === 401) {
        setAuthenticated(false);
        setError("Your staff session has expired. Please log in again.");
        return;
      }

      if (!response.ok || !data.success) {
        setError(data.message || "Customer search failed.");
        return;
      }

      setCustomers(data.customers || []);

      if (!data.customers?.length) {
        setMessage("No customers found. Try another search.");
      } else if (isQrScan && /^\d+$/.test(term.trim())) {
        try {
          const scanResponse = await fetch("/api/qr-scan", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              customer_id: data.customers[0].id,
            }),
          });

          if (!scanResponse.ok) {
            console.error("QR scan could not be recorded.");
          }
        } catch (scanError) {
          console.error("QR scan could not be recorded:", scanError);
        }
      }
    } catch {
      setError("Unable to search customers. Please try again.");
    } finally {
      setSearchLoading(false);
    }
  }

  async function searchCustomers(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await searchCustomerTerm(search);
  }

  // Select customer and load their wallet
  async function selectCustomer(customer: Customer) {
    setSelected(customer);
    setError("");
    setMessage("");
    setWalletMode(null);
    setWalletAmount("");
    setWalletDescription("");
    await Promise.all([
      loadWallet(customer.id),
      loadVisitRewards(customer.id),
    ]);
  }

  // Add progress to the separate six-stamp reward card.
  async function addStamp() {
    if (!selected || stampLoading) return;

    setStampLoading(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/stamp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: selected.id }),
      });

      const data = await response.json();

      if (response.status === 401) {
        setAuthenticated(false);
        setError("Your staff session has expired. Please log in again.");
        return;
      }

      if (!response.ok || !data.success) {
        setError(data.message || "Unable to add stamp.");
        return;
      }

      const updatedCustomer = {
        ...selected,
        cardStamps: data.cardStamps ?? selected.cardStamps + 1,
      };

      setSelected(updatedCustomer);

      setCustomers((current) =>
        current.map((customer) =>
          customer.id === updatedCustomer.id
            ? updatedCustomer
            : customer
        )
      );

      setMessage(data.message || "Stamp successfully added.");
    } catch {
      setError("Unable to save stamp. Please try again.");
    } finally {
      setStampLoading(false);
    }
  }

  // Record a visit in the separate visit-rewards programme.
  // Keep the request ID in sessionStorage so a retry after a page refresh
  // cannot accidentally count the same visit twice.
  async function recordVisit() {
    if (!selected || visitLoading) return;

    setVisitLoading(true);
    setError("");
    setMessage("");

    const customerId = selected.id;
    const requestStorageKey = `planet-health-visit-request:${customerId}`;

    try {
      let requestId = sessionStorage.getItem(requestStorageKey);

      if (!requestId) {
        requestId = crypto.randomUUID();
        sessionStorage.setItem(requestStorageKey, requestId);
      }

      const response = await fetch("/api/loyalty/visit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId,
          requestId,
        }),
      });

      const data = await response.json();

      if (response.status === 401) {
        setAuthenticated(false);
        setError("Your staff session has expired. Please log in again.");
        return;
      }

      if (!response.ok || !data.success) {
        setError(data.message || "Unable to record customer visit.");
        return;
      }

      // Only clear the ID after the server confirms the visit was recorded.
      sessionStorage.removeItem(requestStorageKey);

      const visitMessage = data.rewardUnlocked
        ? `Reward unlocked! Visit ${data.visitNumber} of 9 in cycle ${data.cycleNumber}.`
        : `Visit ${data.visitNumber} of 9 recorded in cycle ${data.cycleNumber}.`;

      setMessage(
        data.duplicate
          ? "This visit was already recorded successfully."
          : visitMessage
      );

      await loadVisitRewards(customerId);
    } catch {
      // Keep the same request ID so the staff member can safely retry.
      setError("Unable to record visit. Please try again.");
    } finally {
      setVisitLoading(false);
    }
  }

  // Redeem one earned visit reward without changing visit progress.
  async function redeemVisitReward(reward: VisitReward) {
    if (!selected || redeemingVisitRewardId) return;

    const confirmed = window.confirm(
      `Redeem "${reward.name}" for this customer? This will mark the reward as redeemed but will not remove any visits.`
    );

    if (!confirmed) return;

    setRedeemingVisitRewardId(reward.id);
    setVisitRewardsError("");
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/loyalty/visit/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rewardInstanceId: reward.id }),
      });

      const data = await response.json();

      if (response.status === 401) {
        setAuthenticated(false);
        setError("Your staff session has expired. Please log in again.");
        return;
      }

      if (!response.ok || !data.success) {
        setVisitRewardsError(data.message || "Unable to redeem visit reward.");
        // Refresh in case another staff member redeemed it at the same time.
        await loadVisitRewards(selected.id);
        return;
      }

      setMessage(data.message || "Visit reward successfully redeemed.");
      await loadVisitRewards(selected.id);
    } catch {
      setVisitRewardsError("Unable to redeem visit reward. Please try again.");
    } finally {
      setRedeemingVisitRewardId(null);
    }
  }

  // Use one stamp from the customer's allowance.
  async function useStamp() {
    if (
      !selected ||
      useStampLoading ||
      selected.needsMigration ||
      selected.available === null ||
      selected.available < 1
    ) return;

    const confirmed = window.confirm(
      "Use 1 stamp from this customer's available allowance?"
    );

    if (!confirmed) return;

    setUseStampLoading(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/use-stamp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: selected.id }),
      });

      const data = await response.json();

      if (response.status === 401) {
        setAuthenticated(false);
        setError("Your staff session has expired. Please log in again.");
        return;
      }

      if (!response.ok || !data.success) {
        setError(data.message || "Unable to use stamp.");
        return;
      }

      const updatedCustomer = {
        ...selected,
        allowance: data.allowance ?? selected.allowance,
        used: data.used ?? selected.used,
        available: data.available ?? selected.available,
        stamps: data.available ?? selected.available ?? selected.stamps,
      };

      setSelected(updatedCustomer);
      setCustomers((current) =>
        current.map((customer) =>
          customer.id === updatedCustomer.id ? updatedCustomer : customer
        )
      );

      setMessage(data.message || "One stamp successfully used.");
    } catch {
      setError("Unable to use stamp. Please try again.");
    } finally {
      setUseStampLoading(false);
    }
  }

  // Redeem six stamps from the separate reward card.
  async function redeemReward() {
    if (!selected || redeemLoading || selected.cardStamps < 6) return;

    const confirmed = window.confirm(
      "Redeem this reward? Six reward-card stamps will be used. The customer's stamp allowance will not change."
    );

    if (!confirmed) return;

    setRedeemLoading(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/redeem-reward", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: selected.id }),
      });

      const data = await response.json();

      if (response.status === 401) {
        setAuthenticated(false);
        setError("Your staff session has expired. Please log in again.");
        return;
      }

      if (!response.ok || !data.success) {
        setError(data.message || "Unable to redeem reward.");
        return;
      }

      const updatedCustomer = {
        ...selected,
        cardStamps: data.cardStamps ?? Math.max(0, selected.cardStamps - 6),
      };

      setSelected(updatedCustomer);

      setCustomers((current) =>
        current.map((customer) =>
          customer.id === updatedCustomer.id
            ? updatedCustomer
            : customer
        )
      );

      setMessage(data.message || "Reward successfully redeemed.");
    } catch {
      setError("Unable to redeem reward. Please try again.");
    } finally {
      setRedeemLoading(false);
    }
  }

  // Process a wallet top-up or spend
  async function processWalletTransaction(
    e: React.FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (!selected || walletTransactionLoading || !walletMode) return;

    const amount = Number(walletAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      setWalletError("Please enter a valid amount.");
      return;
    }

    const amountPence = Math.round(amount * 100);

    if (amountPence <= 0) {
      setWalletError("Please enter a valid amount.");
      return;
    }

    if (
      walletMode === "debit" &&
      balancePence !== null &&
      amountPence > balancePence
    ) {
      setWalletError("This customer does not have enough wallet balance.");
      return;
    }

    setWalletTransactionLoading(true);
    setWalletError("");
    setWalletMessage("");

    const requestId = `${selected.id}-${Date.now()}`;
    pendingWalletRequest.current = requestId;

    try {
      const response = await fetch("/api/wallet/transaction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: selected.id,
          type: walletMode,
          amount: amountPence,
          description: walletDescription.trim() || undefined,
          requestId,
        }),
      });

      const data = await response.json();

      if (response.status === 401) {
        setAuthenticated(false);
        setWalletError("Your staff session has expired. Please log in again.");
        return;
      }

      if (!response.ok || !data.success) {
        setWalletError(data.message || "Unable to process wallet transaction.");
        return;
      }

      setWalletMessage(data.message || "Wallet transaction completed.");
      setWalletAmount("");
      setWalletDescription("");
      setWalletMode(null);

      await loadWallet(selected.id);
    } catch {
      setWalletError("Unable to process wallet transaction. Please try again.");
    } finally {
      setWalletTransactionLoading(false);
      pendingWalletRequest.current = null;
    }
  }

  // QR scanner
  useEffect(() => {
    if (!scannerOpen || !authenticated) return;

    let scanner: any = null;
    let cancelled = false;
    let startPromise: Promise<void> | null = null;
    let scanHandled = false;

    async function startScanner() {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");

        if (cancelled || !scannerRef.current) return;

        scanner = new Html5Qrcode("staff-qr-reader");

        startPromise = scanner.start(
          { facingMode: "environment" },
          {
            fps: 10,
            qrbox: { width: 250, height: 250 },
          },
          async (decodedText: string) => {
            if (cancelled || scanHandled) return;
            scanHandled = true;

            try {
              if (scanner?.isScanning) {
                await scanner.stop();
              }
            } catch (stopError) {
              console.error("QR scanner stop error:", stopError);
            }

            if (cancelled) return;

            setScannerOpen(false);
            await searchCustomerTerm(decodedText, true);
          },
          () => {}
        );

        await startPromise;

        if (cancelled && scanner?.isScanning) {
          await scanner.stop();
        }
      } catch (scannerError) {
        console.error("QR scanner start error:", scannerError);

        if (!cancelled) {
          setScannerError(
            "Unable to start camera. Please check camera permissions or use manual search."
          );
        }
      }
    }

    void startScanner();

    return () => {
      cancelled = true;

      void (async () => {
        if (startPromise) {
          try {
            await startPromise;
          } catch {
            // The camera may fail to start or may already have stopped.
          }
        }

        if (!scanner) return;

        try {
          if (scanner.isScanning) {
            await scanner.stop();
          }
        } catch (stopError) {
          console.error("QR scanner cleanup error:", stopError);
        }

        try {
          scanner.clear();
        } catch (clearError) {
          console.error("QR scanner clear error:", clearError);
        }
      })();
    };
  }, [scannerOpen, authenticated]);

  if (checking) {
    return (
      <main style={styles.page}>
        <div style={styles.loginCard}>
          <p style={styles.smallText}>Checking staff access...</p>
        </div>
      </main>
    );
  }

  if (!authenticated) {
    return (
      <main style={styles.page}>
        <div style={styles.loginCard}>
          <div style={styles.logo}>
            PLANET HEALTH<span style={styles.green}>.</span>
          </div>

          <div style={styles.eyebrow}>LOYALTY REWARDS</div>

          <h1 style={styles.heading}>
            STAFF
            <br />
            <span style={styles.green}>ACCESS.</span>
          </h1>

          <p style={styles.description}>
            Enter your personal staff ID and PIN to access the loyalty control
            panel.
          </p>

          <form onSubmit={handleLogin}>
            <label style={styles.label}>STAFF ID</label>
            <input
              style={styles.input}
              type="text"
              inputMode="numeric"
              autoComplete="username"
              placeholder="Enter your staff ID"
              value={staffId}
              onChange={(e) => setStaffId(e.target.value)}
              required
            />

            <label style={styles.label}>PERSONAL PIN</label>
            <input
              style={styles.input}
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              placeholder="Enter your PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              required
            />

            {error && <p style={styles.error}>{error}</p>}

            <button
              style={styles.button}
              type="submit"
              disabled={loginLoading}
            >
              {loginLoading ? "CHECKING ACCESS..." : "ACCESS STAFF PORTAL →"}
            </button>
          </form>

          <footer style={styles.footer}>PLANET HEALTH · STAFF ONLY</footer>
        </div>
      </main>
    );
  }

  return (
    <main style={styles.page}>
      <div style={styles.dashboard}>
        <header style={styles.header}>
          <div>
            <div style={styles.logo}>
              PLANET HEALTH<span style={styles.green}>.</span>
            </div>
            <div style={styles.eyebrow}>STAFF CONTROL PANEL</div>
          </div>

          <button
            type="button"
            style={styles.logout}
            onClick={handleLogout}
          >
            LOG OUT
          </button>
        </header>

        {/* CUSTOMER SEARCH */}
        <section style={styles.section}>
          <div style={styles.eyebrow}>CUSTOMER LOOKUP</div>
          <h2 style={styles.sectionTitle}>Find a customer</h2>
          <p style={styles.smallText}>
            Search using a customer's name, email address or customer ID.
          </p>

          <form onSubmit={searchCustomers}>
            <input
              style={styles.input}
              type="text"
              placeholder="Search customers..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            <button
              type="submit"
              style={styles.button}
              disabled={searchLoading}
            >
              {searchLoading ? "SEARCHING..." : "SEARCH CUSTOMERS →"}
            </button>
          </form>

          <button
            type="button"
            style={styles.secondaryButton}
            onClick={() => {
              setScannerError("");
              setScannerOpen((current) => !current);
            }}
          >
            {scannerOpen ? "CLOSE QR SCANNER" : "SCAN CUSTOMER QR CODE"}
          </button>

          {scannerOpen && (
            <div style={styles.scannerBox}>
              <div id="staff-qr-reader" ref={scannerRef} />
              {scannerError && (
                <p style={styles.error}>{scannerError}</p>
              )}
            </div>
          )}

          {error && <p style={styles.error}>{error}</p>}
          {message && <p style={styles.message}>{message}</p>}

          {customers.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3 style={styles.transactionTitle}>SEARCH RESULTS</h3>

              {customers.map((customer) => (
                <button
                  key={customer.id}
                  type="button"
                  onClick={() => selectCustomer(customer)}
                  style={{
                    ...styles.customerButton,
                    ...(selected?.id === customer.id
                      ? styles.customerButtonSelected
                      : {}),
                  }}
                >
                  <span>
                    <strong>
                      {customer.firstName} {customer.lastName}
                    </strong>
                    <br />
                    <small>{customer.email}</small>
                  </span>

                  <span style={styles.customerStamps}>
                    {customer.needsMigration
                      ? "MIGRATION REQUIRED"
                      : `${customer.available} AVAILABLE`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* SELECTED CUSTOMER */}
        {selected && (
          <section style={styles.section}>
            <div style={styles.eyebrow}>CUSTOMER LOYALTY</div>
            <h2 style={styles.sectionTitle}>
              {selected.firstName} {selected.lastName}
            </h2>
            <p style={styles.smallText}>{selected.email}</p>

            <div style={styles.stampCard}>
              <div style={styles.eyebrow}>STAMP ALLOWANCE</div>

              {selected.needsMigration ? (
                <div style={styles.migrationNotice}>
                  <strong>LOYALTY SETUP REQUIRED</strong>
                  <p style={styles.smallText}>
                    This customer's allowance has not been migrated yet.
                    Do not use or adjust their allowance until an owner has
                    completed the migration.
                  </p>
                </div>
              ) : (
                <>
                  <div style={styles.balanceGrid}>
                    <div style={styles.balanceTile}>
                      <small style={{ color: "#777777", fontSize: 9, fontWeight: 800 }}>ALLOWANCE</small>
                      <strong style={{ fontSize: 25 }}>{selected.allowance}</strong>
                    </div>
                    <div style={styles.balanceTile}>
                      <small style={{ color: "#777777", fontSize: 9, fontWeight: 800 }}>USED</small>
                      <strong style={{ fontSize: 25 }}>{selected.used}</strong>
                    </div>
                    <div style={styles.balanceTile}>
                      <small style={{ color: "#777777", fontSize: 9, fontWeight: 800 }}>AVAILABLE</small>
                      <strong style={{ fontSize: 25 }}>{selected.available}</strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    style={styles.useStampButton}
                    onClick={useStamp}
                    disabled={
                      useStampLoading ||
                      selected.available === null ||
                      selected.available < 1
                    }
                  >
                    {useStampLoading ? "PROCESSING..." : "USE 1 STAMP"}
                  </button>

                  {selected.available === 0 && (
                    <p style={styles.smallText}>
                      No stamps are currently available in this allowance.
                    </p>
                  )}
                </>
              )}

              <div style={styles.rewardDivider} />

              <div style={styles.eyebrow}>SIX-STAMP REWARD CARD</div>
              <div style={styles.stampCount}>
                {selected.cardStamps} / 6
              </div>

              <p style={styles.smallText}>
                {selected.cardStamps >= 6
                  ? `${Math.floor(selected.cardStamps / 6)} reward${Math.floor(selected.cardStamps / 6) === 1 ? "" : "s"} available to redeem.`
                  : `${6 - selected.cardStamps} more reward-card stamps until a reward.`}
              </p>

              <div style={styles.stampGrid}>
                {Array.from({ length: 6 }).map((_, index) => (
                  <div
                    key={index}
                    style={{
                      ...styles.stampCircle,
                      ...(index < Math.min(selected.cardStamps, 6)
                        ? styles.stampCircleActive
                        : {}),
                    }}
                  >
                    {index < Math.min(selected.cardStamps, 6) ? "✓" : index + 1}
                  </div>
                ))}
              </div>

              <div style={styles.actionGrid}>
                <button
                  type="button"
                  style={styles.actionButton}
                  onClick={addStamp}
                  disabled={stampLoading}
                >
                  {stampLoading ? "ADDING..." : "ADD STAMP +"}
                </button>

                <button
                  type="button"
                  style={styles.actionButton}
                  onClick={redeemReward}
                  disabled={redeemLoading || selected.cardStamps < 6}
                >
                  {redeemLoading ? "REDEEMING..." : "REDEEM REWARD"}
                </button>
              </div>
            </div>

            <div style={styles.rewardDivider} />

            <div style={styles.eyebrow}>VISIT REWARDS</div>
            <h3 style={{ fontSize: 20, fontWeight: 900, margin: "8px 0" }}>
              Customer visit programme
            </h3>
            <p style={styles.smallText}>
              Record a genuine customer visit. Rewards unlock at visits 3, 6
              and 9. Redeeming rewards does not remove visits or reset progress.
            </p>

            <div
              style={{
                background: "#FFFFFF",
                border: "1px solid #E0DAD3",
                borderRadius: 12,
                padding: 16,
                margin: "16px 0",
              }}
            >
              <div style={styles.eyebrow}>CURRENT VISIT CYCLE</div>
              {visitRewardsLoading ? (
                <p style={styles.smallText}>Loading visit progress...</p>
              ) : (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
                    <strong style={{ fontSize: 16 }}>
                      Cycle {activeVisitCycle?.cycleNumber || 0}
                    </strong>
                    <strong style={{ fontSize: 22 }}>
                      {activeVisitCycle?.visitsCount ?? 0} / 9
                    </strong>
                  </div>
                  <div
                    style={{
                      height: 10,
                      background: "#EAE5DF",
                      borderRadius: 20,
                      overflow: "hidden",
                      margin: "12px 0",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${Math.min(100, ((activeVisitCycle?.visitsCount ?? 0) / 9) * 100)}%`,
                        background: "#45e017",
                        borderRadius: 20,
                        transition: "width 0.2s ease",
                      }}
                    />
                  </div>
                  <p style={styles.smallText}>
                    {activeVisitCycle?.visitsRemaining ?? 9} more visit
                    {(activeVisitCycle?.visitsRemaining ?? 9) === 1 ? "" : "s"} until the next cycle.
                  </p>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                    {[3, 6, 9].map((milestone) => (
                      <div
                        key={milestone}
                        style={{
                          padding: "10px 6px",
                          textAlign: "center",
                          borderRadius: 9,
                          border: "1px solid #E0DAD3",
                          background: (activeVisitCycle?.visitsCount ?? 0) >= milestone ? "#F1FFE9" : "#F8F6F3",
                        }}
                      >
                        <strong style={{ display: "block", fontSize: 17 }}>
                          {(activeVisitCycle?.visitsCount ?? 0) >= milestone ? "✓" : milestone}
                        </strong>
                        <small style={{ fontSize: 9, fontWeight: 800 }}>
                          {milestone} VISITS
                        </small>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              style={{
                ...styles.actionButton,
                width: "100%",
                padding: "16px",
                fontSize: 12,
              }}
              onClick={recordVisit}
              disabled={visitLoading || visitRewardsLoading}
            >
              {visitLoading ? "RECORDING VISIT..." : "RECORD VISIT +"}
            </button>

            {visitRewardsError && (
              <p style={styles.error}>{visitRewardsError}</p>
            )}

            <div style={{ marginTop: 22 }}>
              <div style={styles.eyebrow}>EARNED VISIT REWARDS</div>
              {visitRewardsLoading ? (
                <p style={styles.smallText}>Loading rewards...</p>
              ) : visitRewards.length === 0 ? (
                <p style={styles.smallText}>
                  No visit rewards earned yet. Rewards will appear here at visits 3, 6 and 9.
                </p>
              ) : (
                <div style={{ display: "grid", gap: 10 }}>
                  {visitRewards.map((reward) => (
                    <div
                      key={reward.id}
                      style={{
                        padding: 14,
                        background: "#FFFFFF",
                        border: "1px solid #E0DAD3",
                        borderRadius: 10,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                        <div>
                          <strong style={{ display: "block", fontSize: 13 }}>
                            {reward.name}
                          </strong>
                          <small style={{ color: "#777777", display: "block", marginTop: 5 }}>
                            Cycle {reward.cycleNumber ?? "—"} · Visit {reward.milestone}
                          </small>
                        </div>
                        <span
                          style={{
                            flexShrink: 0,
                            fontSize: 9,
                            fontWeight: 900,
                            letterSpacing: 0.6,
                            color: reward.status === "available" ? "#176B00" : "#666666",
                            background: reward.status === "available" ? "#E8F9E0" : "#EEEEEE",
                            borderRadius: 20,
                            padding: "6px 8px",
                          }}
                        >
                          {reward.status === "available" ? "AVAILABLE" : "REDEEMED"}
                        </span>
                      </div>

                      {reward.description && (
                        <p style={{ ...styles.smallText, marginTop: 9, marginBottom: 8 }}>
                          {reward.description}
                        </p>
                      )}

                      {reward.status === "available" ? (
                        <button
                          type="button"
                          style={{ ...styles.actionButton, width: "100%", marginTop: 8 }}
                          onClick={() => redeemVisitReward(reward)}
                          disabled={redeemingVisitRewardId !== null}
                        >
                          {redeemingVisitRewardId === reward.id ? "REDEEMING..." : "REDEEM THIS REWARD"}
                        </button>
                      ) : (
                        <small style={{ color: "#777777", display: "block", marginTop: 8, lineHeight: 1.5 }}>
                          Redeemed {reward.redeemedAt ? new Date(reward.redeemedAt).toLocaleString("en-GB") : ""}
                          {reward.redeemedByStaffId ? ` · Staff ${reward.redeemedByStaffId}` : ""}
                          {reward.redeemedAtLocation ? ` · ${reward.redeemedAtLocation}` : ""}
                        </small>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* CUSTOMER WALLET */}
        {selected && (
          <section style={styles.walletCard}>
            <div style={styles.walletHeader}>
              <div>
                <div style={styles.eyebrow}>CUSTOMER WALLET</div>
                <h2 style={styles.walletTitle}>Planet Health Wallet</h2>
              </div>
              <div style={styles.walletIcon}>£</div>
            </div>

            {walletLoading ? (
              <p style={styles.smallText}>Loading wallet...</p>
            ) : balancePence !== null ? (
              <div style={styles.walletBalance}>
                {formatMoney(balancePence)}
              </div>
            ) : (
              <p style={styles.smallText}>Wallet balance unavailable.</p>
            )}

            {walletError && <p style={styles.error}>{walletError}</p>}
            {walletMessage && <p style={styles.message}>{walletMessage}</p>}

            <div style={styles.walletActions}>
              <button
                type="button"
                style={styles.walletActionButton}
                onClick={() => {
                  setWalletMode("credit");
                  setWalletAmount("");
                  setWalletDescription("");
                  setWalletError("");
                  setWalletMessage("");
                }}
              >
                <span style={styles.walletActionIcon}>+</span>
                <strong>ADD MONEY</strong>
                <small style={styles.walletHint}>Top up customer wallet</small>
              </button>

              <button
                type="button"
                style={styles.walletActionButton}
                onClick={() => {
                  setWalletMode("debit");
                  setWalletAmount("");
                  setWalletDescription("");
                  setWalletError("");
                  setWalletMessage("");
                }}
              >
                <span style={styles.walletActionIcon}>−</span>
                <strong>SPEND MONEY</strong>
                <small style={styles.walletHint}>Deduct from wallet</small>
              </button>
            </div>

            {walletMode && (
              <form
                style={styles.walletForm}
                onSubmit={processWalletTransaction}
              >
                <h3 style={styles.walletFormTitle}>
                  {walletMode === "credit" ? "ADD MONEY" : "SPEND MONEY"}
                </h3>

                <label style={styles.label}>AMOUNT (£)</label>
                <input
                  style={styles.input}
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="0.00"
                  value={walletAmount}
                  onChange={(e) => setWalletAmount(e.target.value)}
                  required
                />

                <label style={styles.label}>DESCRIPTION (OPTIONAL)</label>
                <input
                  style={styles.input}
                  type="text"
                  placeholder="Add a note..."
                  value={walletDescription}
                  onChange={(e) => setWalletDescription(e.target.value)}
                />

                {walletError && <p style={styles.error}>{walletError}</p>}

                <button
                  type="submit"
                  style={styles.button}
                  disabled={walletTransactionLoading}
                >
                  {walletTransactionLoading
                    ? "PROCESSING..."
                    : walletMode === "credit"
                      ? "CONFIRM TOP-UP →"
                      : "CONFIRM SPEND →"}
                </button>

                <button
                  type="button"
                  onClick={() => setWalletMode(null)}
                  style={styles.secondaryButton}
                >
                  CANCEL
                </button>
              </form>
            )}

            {/* TRANSACTION HISTORY */}
            <div style={styles.transactionSection}>
              <h3 style={styles.transactionTitle}>RECENT TRANSACTIONS</h3>

              {transactions.length === 0 ? (
                <p style={styles.smallText}>
                  No wallet transactions yet.
                </p>
              ) : (
                transactions.map((transaction) => (
                  <div
                    key={transaction.id}
                    style={styles.transactionRow}
                  >
                    <div>
                      <strong>
                        {transaction.description ||
                          (transaction.transaction_type === "credit"
                            ? "Wallet top-up"
                            : "Wallet spend")}
                      </strong>
                      <small>
                        {new Date(transaction.created_at).toLocaleString(
                          "en-GB"
                        )}
                      </small>
                    </div>

                    <div style={styles.transactionAmount}>
                      <strong
                        style={{
                          color:
                            transaction.transaction_type === "credit"
                              ? "#269900"
                              : "#111111",
                        }}
                      >
                        {transaction.transaction_type === "credit" ? "+" : "-"}
                        {formatMoney(transaction.amount_pence)}
                      </strong>
                      <small>
                        Balance:{" "}
                        {formatMoney(transaction.balance_after_pence)}
                      </small>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        <footer style={styles.footer}>
          PLANET HEALTH · STAFF ONLY
        </footer>
      </div>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: "#F0EBE6",
    color: "#111111",
    padding: "24px 16px",
    fontFamily: "Arial, Helvetica, sans-serif",
  },
  loginCard: {
    width: "100%",
    maxWidth: 420,
    margin: "60px auto",
    padding: 32,
    background: "#FFFFFF",
    border: "1px solid #E0DAD3",
    borderRadius: 18,
    boxSizing: "border-box",
    boxShadow: "0 12px 35px rgba(0,0,0,0.05)",
  },
  dashboard: {
    width: "100%",
    maxWidth: 760,
    margin: "0 auto",
  },
  logo: {
    fontSize: 22,
    fontWeight: 900,
    letterSpacing: "-1px",
    marginBottom: 12,
    color: "#111111",
  },
  green: {
    color: "#45e017",
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: 800,
    letterSpacing: 2,
    color: "#269900",
    marginBottom: 10,
  },
  heading: {
    fontSize: "clamp(38px, 8vw, 64px)",
    fontWeight: 900,
    lineHeight: 0.95,
    letterSpacing: "-3px",
    margin: "18px 0",
    color: "#111111",
  },
  description: {
    color: "#666666",
    fontSize: 14,
    lineHeight: 1.6,
    marginBottom: 28,
  },
  label: {
    display: "block",
    fontSize: 10,
    fontWeight: 800,
    letterSpacing: 1.5,
    color: "#555555",
    margin: "18px 0 8px",
  },
  input: {
    display: "block",
    width: "100%",
    boxSizing: "border-box",
    background: "#FFFFFF",
    border: "1px solid #D8D2CB",
    borderRadius: 9,
    color: "#111111",
    padding: "15px 14px",
    fontSize: 16,
    outline: "none",
    marginBottom: 14,
  },
  button: {
    display: "block",
    width: "100%",
    background: "#45e017",
    color: "#111111",
    border: "none",
    borderRadius: 9,
    padding: "16px",
    fontSize: 12,
    fontWeight: 900,
    letterSpacing: 1,
    cursor: "pointer",
    marginTop: 16,
  },
  secondaryButton: {
    display: "block",
    width: "100%",
    background: "#FFFFFF",
    color: "#111111",
    border: "1px solid #D8D2CB",
    borderRadius: 9,
    padding: "13px",
    fontSize: 11,
    fontWeight: 900,
    letterSpacing: 1,
    cursor: "pointer",
    marginTop: 10,
  },
  logout: {
    background: "#FFFFFF",
    border: "1px solid #D8D2CB",
    borderRadius: 8,
    padding: "10px 14px",
    fontSize: 10,
    fontWeight: 900,
    letterSpacing: 1,
    cursor: "pointer",
    color: "#111111",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 16,
    marginBottom: 24,
  },
  section: {
    background: "#FFFFFF",
    border: "1px solid #E0DAD3",
    borderRadius: 16,
    padding: 22,
    marginBottom: 18,
    boxShadow: "0 8px 25px rgba(0,0,0,0.03)",
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: 900,
    letterSpacing: "-0.8px",
    margin: "0 0 8px",
    color: "#111111",
  },
  smallText: {
    color: "#777777",
    fontSize: 12,
    lineHeight: 1.5,
    margin: "0 0 14px",
  },
  error: {
    color: "#B42318",
    fontSize: 12,
    lineHeight: 1.5,
    marginTop: 12,
  },
  message: {
    color: "#269900",
    fontSize: 12,
    lineHeight: 1.5,
    marginTop: 12,
  },
  scannerBox: {
    background: "#F8F6F3",
    border: "1px solid #E0DAD3",
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
    overflow: "hidden",
  },
  customerButton: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    width: "100%",
    padding: 14,
    marginTop: 8,
    background: "#FFFFFF",
    border: "1px solid #E0DAD3",
    borderRadius: 10,
    color: "#111111",
    textAlign: "left",
    cursor: "pointer",
  },
  customerButtonSelected: {
    border: "2px solid #45e017",
    background: "#F7FFF3",
  },
  customerStamps: {
    fontSize: 13,
    fontWeight: 900,
    color: "#269900",
    whiteSpace: "nowrap",
  },
  stampCard: {
    background: "#F8F6F3",
    border: "1px solid #EAE5DF",
    borderRadius: 14,
    padding: 18,
    marginTop: 18,
  },
  balanceGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    gap: 8,
    margin: "16px 0",
  },
  balanceTile: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    padding: "13px 10px",
    background: "#FFFFFF",
    border: "1px solid #E0DAD3",
    borderRadius: 10,
  },
  migrationNotice: {
    padding: 14,
    background: "#FFF7E6",
    border: "1px solid #F2D49A",
    borderRadius: 10,
    color: "#805500",
    fontSize: 12,
    lineHeight: 1.5,
  },
  useStampButton: {
    display: "block",
    width: "100%",
    background: "#111111",
    color: "#FFFFFF",
    border: "none",
    borderRadius: 9,
    padding: "15px",
    fontSize: 11,
    fontWeight: 900,
    letterSpacing: 1,
    cursor: "pointer",
    marginTop: 8,
  },
  rewardDivider: {
    height: 1,
    background: "#E0DAD3",
    margin: "22px 0",
  },
  stampCount: {
    fontSize: 42,
    fontWeight: 900,
    letterSpacing: "-2px",
    margin: "8px 0",
    color: "#111111",
  },
  stampGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
    gap: 8,
    margin: "20px 0",
  },
  stampCircle: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    aspectRatio: "1",
    border: "2px solid #D8D2CB",
    borderRadius: "50%",
    color: "#777777",
    fontSize: 13,
    fontWeight: 900,
  },
  stampCircleActive: {
    background: "#45e017",
    borderColor: "#45e017",
    color: "#111111",
  },
  actionGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: 10,
  },
  actionButton: {
    background: "#45e017",
    border: "none",
    borderRadius: 9,
    padding: "14px 10px",
    color: "#111111",
    fontSize: 10,
    fontWeight: 900,
    letterSpacing: 0.5,
    cursor: "pointer",
  },
  walletCard: {
    background: "#FFFFFF",
    border: "1px solid #E0DAD3",
    borderRadius: 16,
    padding: 22,
    marginBottom: 18,
    boxShadow: "0 8px 25px rgba(0,0,0,0.03)",
  },
  walletHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  walletTitle: {
    fontSize: 21,
    fontWeight: 900,
    letterSpacing: "-0.7px",
    margin: "0 0 12px",
    color: "#111111",
  },
  walletIcon: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 42,
    height: 42,
    borderRadius: "50%",
    background: "#45e017",
    color: "#111111",
    fontSize: 22,
    fontWeight: 900,
  },
  walletBalance: {
    fontSize: 38,
    fontWeight: 900,
    letterSpacing: "-1.5px",
    margin: "8px 0 20px",
    color: "#111111",
  },
  walletActions: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: 10,
    marginTop: 16,
  },
  walletActionButton: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 7,
    padding: 15,
    background: "#F8F6F3",
    border: "1px solid #E0DAD3",
    borderRadius: 10,
    color: "#111111",
    textAlign: "left",
    cursor: "pointer",
  },
  walletActionIcon: {
    fontSize: 24,
    fontWeight: 900,
    color: "#269900",
  },
  walletHint: {
    color: "#777777",
    fontSize: 10,
  },
  walletForm: {
    marginTop: 20,
    padding: 16,
    background: "#F8F6F3",
    borderRadius: 12,
  },
  walletFormTitle: {
    fontSize: 13,
    fontWeight: 900,
    letterSpacing: 1,
    margin: "0 0 12px",
  },
  transactionSection: {
    marginTop: 24,
  },
  transactionTitle: {
    fontSize: 11,
    fontWeight: 900,
    letterSpacing: 1.5,
    margin: "0 0 12px",
    color: "#111111",
  },
  transactionRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    padding: "13px 0",
    borderBottom: "1px solid #EAE5DF",
    color: "#111111",
  },
  transactionAmount: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: 5,
    whiteSpace: "nowrap",
  },
  footer: {
    marginTop: 20,
    paddingTop: 4,
    fontSize: 12,
    lineHeight: 1.5,
    fontWeight: 700,
    letterSpacing: 0.5,
    color: "#555555",
  },
};
