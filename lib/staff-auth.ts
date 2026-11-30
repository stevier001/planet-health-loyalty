
import { NextRequest, NextResponse } from "next/server";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";

export const STAFF_SESSION_DURATION = 60 * 60 * 1000;

/**
 * New individual staff session format:
 * v2.staffId.lastActivity.nonce.signature
 *
 * The session expires after 60 minutes without activity.
 */

export function createStaffToken(
  secret: string,
  staffId: number,
  lastActivity = Date.now()
): string {
  const nonce = randomBytes(32).toString("hex");

  const payload = `staff:v2:${staffId}:${lastActivity}:${nonce}`;

  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  return `v2.${staffId}.${lastActivity}.${nonce}.${signature}`;
}

export function getStaffId(request: NextRequest): number | null {
  try {
    const session = request.cookies.get("staff_session")?.value;
    const secret = process.env.STAFF_SESSION_SECRET;

    if (!session || !secret) return null;

    const parts = session.split(".");

    if (parts.length !== 5) return null;

    const [version, staffIdString, activityString, nonce, signature] =
      parts;

    if (
      version !== "v2" ||
      !/^\d{4}$/.test(staffIdString) ||
      !/^\d+$/.test(activityString) ||
      !/^[a-f0-9]{64}$/.test(nonce) ||
      !/^[a-f0-9]{64}$/.test(signature)
    ) {
      return null;
    }

    const staffId = Number(staffIdString);
    const lastActivity = Number(activityString);
    const now = Date.now();

    if (
      staffId < 1001 ||
      staffId > 1020 ||
      !Number.isSafeInteger(lastActivity) ||
      lastActivity > now ||
      now - lastActivity >= STAFF_SESSION_DURATION
    ) {
      return null;
    }

    const payload = `staff:v2:${staffId}:${lastActivity}:${nonce}`;

    const expected = createHmac("sha256", secret)
      .update(payload)
      .digest();

    const received = Buffer.from(signature, "hex");

    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      return null;
    }

    return staffId;
  } catch {
    return null;
  }
}

/**
 * Verifies an individual staff session.
 * Legacy shared-PIN sessions are no longer accepted.
 */
export function verifyStaffSession(request: NextRequest): boolean {
  return getStaffId(request) !== null;
}

export function unauthorizedResponse() {
  return NextResponse.json(
    { success: false, message: "Staff login required" },
    { status: 401 }
  );
}
