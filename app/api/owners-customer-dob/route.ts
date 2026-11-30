
import { NextRequest, NextResponse } from "next/server";
import { verifyOwnerSession } from "../../../lib/owners-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHOPIFY_API_VERSION = "2026-04";

function jsonResponse(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, private",
      Pragma: "no-cache",
    },
  });
}

function normalizeBirthday(value: unknown): string | null {
  if (typeof value !== "string") return null;

  const input = value.trim();
  const match = input.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (!match) return null;

  const [, year, month, day] = match;

  const date = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day))
  );

  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    return null;
  }

  const today = new Date().toISOString().slice(0, 10);

  return input <= today ? input : null;
}

export async function POST(request: NextRequest) {
  try {
    if (!verifyOwnerSession(request)) {
      return jsonResponse(
        { success: false, error: "Owner access required." },
        401
      );
    }

    const origin = request.headers.get("origin");

    if (!origin || origin !== request.nextUrl.origin) {
      return jsonResponse(
        { success: false, error: "Invalid request origin." },
        403
      );
    }

    const body = await request.json();

    const customerId =
      typeof body?.customerId === "string"
        ? body.customerId.trim()
        : "";

    const dateOfBirth = normalizeBirthday(body?.dateOfBirth);

    if (!/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId)) {
      return jsonResponse(
        { success: false, error: "Invalid customer ID." },
        400
      );
    }

    if (!dateOfBirth) {
      return jsonResponse(
        {
          success: false,
          error: "Please enter a valid date of birth. Future dates are not allowed.",
        },
        400
      );
    }

    const shop = process.env.SHOPIFY_SHOP;
    const clientId = process.env.SHOPIFY_API_KEY;
    const clientSecret = process.env.SHOPIFY_API_SECRET;

    if (!shop || !clientId || !clientSecret) {
      throw new Error("Shopify configuration is missing");
    }

    const tokenResponse = await fetch(
      `https://${shop}/admin/oauth/access_token`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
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
      console.error("Owners DOB Shopify authentication failed:", {
        status: tokenResponse.status,
        response: tokenData,
      });

      throw new Error("Shopify authentication failed");
    }

    const mutation = `
      mutation UpdateCustomerBirthday(
        $metafields: [MetafieldsSetInput!]!
      ) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            namespace
            key
            value
            updatedAt
          }
          userErrors {
            field
            message
            code
          }
        }
      }
    `;

    const shopifyResponse = await fetch(
      `https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": tokenData.access_token,
        },
        body: JSON.stringify({
          query: mutation,
          variables: {
            metafields: [
              {
                ownerId: customerId,
                namespace: "custom",
                key: "date_of_birth",
                type: "date",
                value: dateOfBirth,
              },
            ],
          },
        }),
        cache: "no-store",
      }
    );

    const responseText = await shopifyResponse.text();

    let shopifyData: any;

    try {
      shopifyData = JSON.parse(responseText);
    } catch {
      console.error("Owners DOB Shopify returned non-JSON response:", {
        status: shopifyResponse.status,
        response: responseText.slice(0, 2000),
      });

      throw new Error("Shopify returned an invalid response");
    }

    if (!shopifyResponse.ok) {
      console.error("Owners DOB Shopify HTTP error:", {
        status: shopifyResponse.status,
        response: shopifyData,
      });

      throw new Error("Shopify birthday update failed");
    }

    if (shopifyData.errors?.length) {
      console.error(
        "Owners DOB FULL Shopify GraphQL errors:",
        JSON.stringify(shopifyData.errors, null, 2)
      );

      throw new Error("Shopify birthday update failed");
    }

    const result = shopifyData.data?.metafieldsSet;

    if (!result) {
      console.error(
        "Owners DOB Shopify returned no metafieldsSet result:",
        JSON.stringify(shopifyData, null, 2)
      );

      throw new Error("Shopify returned no update result");
    }

    if (result.userErrors?.length) {
      console.error(
        "Owners DOB FULL Shopify metafield user errors:",
        JSON.stringify(result.userErrors, null, 2)
      );

      return jsonResponse(
        {
          success: false,
          error: "Shopify could not update this customer's birthday.",
        },
        422
      );
    }

    const saved = result.metafields?.[0];

    if (
      !saved ||
      saved.value !== dateOfBirth ||
      saved.namespace !== "custom" ||
      saved.key !== "date_of_birth"
    ) {
      console.error(
        "Owners DOB verification failed:",
        JSON.stringify(result, null, 2)
      );

      throw new Error("Updated birthday could not be verified");
    }

    return jsonResponse({
      success: true,
      message: "Customer birthday updated successfully.",
      customerId,
      dateOfBirth: saved.value,
      updatedAt: saved.updatedAt,
    });
  } catch (error) {
    console.error("OWNERS: Customer DOB update error", error);

    return jsonResponse(
      {
        success: false,
        error: "Unable to update this customer's birthday. Please try again.",
      },
      500
    );
  }
}
