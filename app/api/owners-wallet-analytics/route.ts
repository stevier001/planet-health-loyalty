
import { NextRequest, NextResponse } from "next/server";
import { verifyOwnerSession } from "../../../lib/owners-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type WalletAccount = {
  customer_id: string;
  balance_pence: number | string;
  currency: string | null;
  created_at?: string;
  updated_at?: string;
};

type WalletTransaction = {
  id: string | number;
  customer_id: string;
  transaction_type: string;
  amount_pence: number | string;
  balance_after_pence: number | string;
  description: string | null;
  reference: string | null;
  created_at: string;
};

const PAGE_SIZE = 1000;

function getMonthlyBuckets(now: Date) {
  const buckets = [];

  for (let i = 11; i >= 0; i--) {
    const date = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth() - i,
        1
      )
    );

    buckets.push({
      key: `${date.getUTCFullYear()}-${String(
        date.getUTCMonth() + 1
      ).padStart(2, "0")}`,
      label: date.toLocaleDateString("en-GB", {
        month: "short",
        year: "2-digit",
        timeZone: "UTC",
      }),
      topUpsPence: 0,
      spendingPence: 0,
      transactions: 0,
    });
  }

  return buckets;
}

async function fetchAllRows<T>(
  url: string,
  headers: Record<string, string>
): Promise<T[]> {
  const results: T[] = [];
  let offset = 0;

  while (true) {
    const separator = url.includes("?") ? "&" : "?";

    const response = await fetch(
      `${url}${separator}limit=${PAGE_SIZE}`,
      {
        method: "GET",
        headers: {
          ...headers,
          Range: `${offset}-${offset + PAGE_SIZE - 1}`,
        },
        cache: "no-store",
      }
    );

    if (!response.ok) {
      throw new Error(
        `Unable to retrieve wallet data (${response.status})`
      );
    }

    const page: T[] = await response.json();

    results.push(...page);

    if (page.length < PAGE_SIZE) {
      break;
    }

    offset += PAGE_SIZE;
  }

  return results;
}

export async function GET(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return NextResponse.json(
        {
          success: false,
          message: "Owner access required",
        },
        { status: 401 }
      );
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      throw new Error("Supabase settings are missing");
    }

    const baseUrl = supabaseUrl.replace(/\/$/, "");

    const headers = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    };

    // Retrieve all wallet accounts.
    const accountsUrl =
      `${baseUrl}/rest/v1/wallet_accounts` +
      `?select=customer_id,balance_pence,currency,created_at,updated_at` +
      `&order=customer_id.asc`;

    const accounts = await fetchAllRows<WalletAccount>(
      accountsUrl,
      headers
    );

    // Retrieve all wallet transactions for lifetime reporting.
    const transactionsUrl =
      `${baseUrl}/rest/v1/wallet_transactions` +
      `?select=id,customer_id,transaction_type,amount_pence,balance_after_pence,description,reference,created_at` +
      `&order=created_at.asc`;

    const transactions =
      await fetchAllRows<WalletTransaction>(
        transactionsUrl,
        headers
      );

    const now = new Date();
    const monthlyActivity = getMonthlyBuckets(now);
    const monthlyLookup = new Map(
      monthlyActivity.map((bucket) => [bucket.key, bucket])
    );

    let totalBalancePence = 0;
    let customersWithWallets = 0;
    let customersWithPositiveBalance = 0;

    const customerBalances = new Map<string, number>();
    const customerTopUps = new Map<string, number>();
    const customerSpending = new Map<string, number>();

    for (const account of accounts) {
      const balance = Math.max(
        0,
        Number(account.balance_pence) || 0
      );

      totalBalancePence += balance;
      customersWithWallets++;

      if (balance > 0) {
        customersWithPositiveBalance++;
      }

      customerBalances.set(account.customer_id, balance);
    }

    let lifetimeTopUpsPence = 0;
    let lifetimeSpendingPence = 0;
    let creditTransactions = 0;
    let debitTransactions = 0;

    for (const transaction of transactions) {
      const amount = Math.abs(
        Number(transaction.amount_pence) || 0
      );

      const customerId = transaction.customer_id;

      if (transaction.transaction_type === "credit") {
        lifetimeTopUpsPence += amount;
        creditTransactions++;

        customerTopUps.set(
          customerId,
          (customerTopUps.get(customerId) || 0) + amount
        );
      } else if (
        transaction.transaction_type === "debit"
      ) {
        lifetimeSpendingPence += amount;
        debitTransactions++;

        customerSpending.set(
          customerId,
          (customerSpending.get(customerId) || 0) + amount
        );
      }

      const transactionDate = new Date(
        transaction.created_at
      );

      if (!Number.isNaN(transactionDate.getTime())) {
        const key = `${transactionDate.getUTCFullYear()}-${String(
          transactionDate.getUTCMonth() + 1
        ).padStart(2, "0")}`;

        const bucket = monthlyLookup.get(key);

        if (bucket) {
          bucket.transactions++;

          if (transaction.transaction_type === "credit") {
            bucket.topUpsPence += amount;
          } else if (
            transaction.transaction_type === "debit"
          ) {
            bucket.spendingPence += amount;
          }
        }
      }
    }

    const averageBalancePence =
      customersWithWallets > 0
        ? Math.round(
            totalBalancePence / customersWithWallets
          )
        : 0;

    const topBalances = Array.from(customerBalances.entries())
      .map(([customerId, balancePence]) => ({
        customerId,
        balancePence,
      }))
      .sort((a, b) => b.balancePence - a.balancePence)
      .slice(0, 10);

    const topSpenders = Array.from(customerSpending.entries())
      .map(([customerId, spendingPence]) => ({
        customerId,
        spendingPence,
      }))
      .sort((a, b) => b.spendingPence - a.spendingPence)
      .slice(0, 10);

    const topUpCustomers = Array.from(customerTopUps.entries())
      .map(([customerId, topUpsPence]) => ({
        customerId,
        topUpsPence,
      }))
      .sort((a, b) => b.topUpsPence - a.topUpsPence)
      .slice(0, 10);

    // Retrieve the latest 100 transactions for the dashboard.
    const recentUrl =
      `${baseUrl}/rest/v1/wallet_transactions` +
      `?select=id,customer_id,transaction_type,amount_pence,balance_after_pence,description,reference,created_at` +
      `&order=created_at.desc&limit=100`;

    const recentResponse = await fetch(recentUrl, {
      method: "GET",
      headers,
      cache: "no-store",
    });

    if (!recentResponse.ok) {
      throw new Error(
        "Unable to retrieve recent wallet transactions"
      );
    }

    const recentTransactions: WalletTransaction[] =
      await recentResponse.json();

    return NextResponse.json({
      success: true,
      summary: {
        totalBalancePence,
        lifetimeTopUpsPence,
        lifetimeSpendingPence,
        totalTransactions: transactions.length,
        creditTransactions,
        debitTransactions,
        customersWithWallets,
        customersWithPositiveBalance,
        averageBalancePence,
      },
      topBalances,
      topSpenders,
      topUpCustomers,
      monthlyActivity,
      recentTransactions,
      updatedAt: now.toISOString(),
    });
  } catch (error) {
    console.error("Owners wallet analytics API error:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          "Unable to load wallet analytics. Please try again.",
      },
      { status: 500 }
    );
  }
}
