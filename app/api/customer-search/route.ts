
import { NextRequest, NextResponse } from "next/server";
import { verifyStaffSession } from "../../../lib/staff-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function escapeShopifySearch(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .trim();
}

function readCount(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
}

const CUSTOMER_FIELDS = `
  id
  firstName
  lastName
  email
  allowance: metafield(namespace: "loyalty", key: "allowance") {
    value
  }
  used: metafield(namespace: "loyalty", key: "used") {
    value
  }
  stamps: metafield(namespace: "loyalty", key: "stamps") {
    value
  }
  cardStamps: metafield(namespace: "loyalty", key: "card_stamps") {
    value
  }
`;

export async function GET(request: NextRequest) {
  try {
    if (!verifyStaffSession(request)) {
      return NextResponse.json(
        { success: false, message: "Staff access required" },
        { status: 401 }
      );
    }

    const term = request.nextUrl.searchParams.get("q")?.trim();

    if (!term || term.length < 2 || term.length > 100) {
      return NextResponse.json(
        { success: false, message: "Enter at least 2 characters" },
        { status: 400 }
      );
    }

    const shop = process.env.SHOPIFY_SHOP;
    const clientId = process.env.SHOPIFY_API_KEY;
    const clientSecret = process.env.SHOPIFY_API_SECRET;

    if (!shop || !clientId || !clientSecret) {
      throw new Error("Shopify settings are missing");
    }

    const tokenResponse = await fetch(
      `https://${shop}/admin/oauth/access_token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "client_credentials",
        }),
        cache: "no-store",
      }
    );

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok || !tokenData.access_token) {
      throw new Error("Shopify authentication failed");
    }

    let graphqlQuery: string;
    let variables: Record<string, string>;

    // Preserve QR code and numeric Shopify customer ID lookup.
    if (/^\d+$/.test(term)) {
      graphqlQuery = `
        query SearchCustomerById($id: ID!) {
          node(id: $id) {
            ... on Customer {
              ${CUSTOMER_FIELDS}
            }
          }
        }
      `;

      variables = {
        id: `gid://shopify/Customer/${term}`,
      };
    } else {
      const searchTerm = escapeShopifySearch(term);
      const words = searchTerm.split(/\s+/).filter(Boolean);

      let searchQuery: string;

      if (term.includes("@")) {
        searchQuery = `email:"${searchTerm}"`;
      } else if (words.length >= 2) {
        const firstName = words[0];
        const lastName = words.slice(1).join(" ");

        searchQuery = [
          `first_name:${firstName}* AND last_name:${lastName}*`,
          `first_name:${firstName}*`,
          `last_name:${lastName}*`,
          `email:${searchTerm}`,
        ].join(" OR ");
      } else {
        searchQuery = [
          `first_name:${searchTerm}*`,
          `last_name:${searchTerm}*`,
          `email:${searchTerm}`,
        ].join(" OR ");
      }

      graphqlQuery = `
        query SearchCustomers($query: String!) {
          customers(first: 10, query: $query) {
            nodes {
              ${CUSTOMER_FIELDS}
            }
          }
        }
      `;

      variables = { query: searchQuery };
    }

    const shopifyResponse = await fetch(
      `https://${shop}/admin/api/2026-04/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": tokenData.access_token,
        },
        body: JSON.stringify({
          query: graphqlQuery,
          variables,
        }),
        cache: "no-store",
      }
    );

    const result = await shopifyResponse.json();

    if (!shopifyResponse.ok || result.errors) {
      console.error(
        "Customer search Shopify error:",
        result.errors || result
      );
      throw new Error("Customer search failed");
    }

    const foundCustomers = /^\d+$/.test(term)
      ? result.data?.node
        ? [result.data.node]
        : []
      : result.data?.customers?.nodes || [];

    // Remove duplicate customers while preserving Shopify's results.
    const uniqueCustomers = Array.from(
      new Map(
        foundCustomers.map((customer: any) => [
          customer.id,
          customer,
        ])
      ).values()
    );

    const customers = uniqueCustomers.map((customer: any) => {
      const allowance = readCount(customer.allowance?.value);
      const used = readCount(customer.used?.value);
      const legacyStamps = readCount(customer.stamps?.value);
      const cardStamps = readCount(
        customer.cardStamps?.value
      ) ?? 0;

      const balanceIsValid =
        allowance !== null &&
        used !== null &&
        [6, 9, 12].includes(allowance) &&
        used <= allowance;

      const available = balanceIsValid
        ? allowance - used
        : null;

      return {
        id: customer.id,
        firstName: customer.firstName || "",
        lastName: customer.lastName || "",
        email: customer.email || "",

        // New allowance system.
        allowance: balanceIsValid ? allowance : null,
        used: balanceIsValid ? used : null,
        available,

        // Separate six-stamp reward card.
        cardStamps,

        // Legacy compatibility field.
        // This represents the available allowance balance,
        // not reward-card progress.
        stamps: available ?? legacyStamps,
        
        needsMigration: !balanceIsValid,
      };
    });

    return NextResponse.json({
      success: true,
      customers,
    });
  } catch (error) {
    console.error("Staff customer search error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to search Shopify customers",
      },
      { status: 500 }
    );
  }
}
