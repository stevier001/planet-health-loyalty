
import { NextRequest } from "next/server";
import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "crypto";

export const OWNER_SESSION_DURATION = 60 * 60 * 1000;

/**
 * Creates a secure Owners session.
 * Session expires after 60 minutes without activity.
 *
 * Token format:
 * v2.lastActivity.nonce.signature
 */
export function createOwnerToken(
  secret: string,
  lastActivity = Date.now()
): string {
  const nonce = randomBytes(32).toString("hex");

  const payload = `owners:v2:${lastActivity}:${nonce}`;

  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  return `v2.${lastActivity}.${nonce}.${signature}`;
}

/**
 * Validates an Owners session token.
 */
export function verifyOwnerToken(
  token: string,
  secret: string
): boolean {
  try {
    const parts = token.split(".");

    if (parts.length !== 4) return false;

    const [
      version,
      activityString,
      nonce,
      signature,
    ] = parts;

    if (
      version !== "v2" ||
      !/^\d+$/.test(activityString) ||
      !/^[a-f0-9]{64}$/.test(nonce) ||
      !/^[a-f0-9]{64}$/.test(signature)
    ) {
      return false;
    }

    const lastActivity = Number(activityString);
    const now = Date.now();

    if (
      !Number.isSafeInteger(lastActivity) ||
      lastActivity > now ||
      now - lastActivity >= OWNER_SESSION_DURATION
    ) {
      return false;
    }

    const payload = `owners:v2:${lastActivity}:${nonce}`;

    const expected = createHmac("sha256", secret)
      .update(payload)
      .digest();

    const received = Buffer.from(signature, "hex");

    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Checks the Owners session cookie on an API request.
 */
export function verifyOwnerSession(
  request: NextRequest
): boolean {
  try {
    const token = request.cookies.get("owners_session")?.value;
    const secret = process.env.STAFF_SESSION_SECRET;

    if (!token || !secret) return false;

    return verifyOwnerToken(token, secret);
  } catch {
    return false;
  }
}
