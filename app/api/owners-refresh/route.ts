
import { NextRequest, NextResponse } from "next/server";
import {
  createOwnerToken,
  verifyOwnerSession,
  OWNER_SESSION_DURATION,
} from "../../../lib/owners-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    // Only an owner with a valid, unexpired session can refresh it.
    if (!verifyOwnerSession(request)) {
      return NextResponse.json(
        { error: "Unauthorised" },
        { status: 401 }
      );
    }

    const sessionSecret = process.env.STAFF_SESSION_SECRET;

    if (!sessionSecret) {
      return NextResponse.json(
        { error: "Server configuration error" },
        { status: 500 }
      );
    }

    // Extend the session from the time of genuine user activity.
    const token = createOwnerToken(sessionSecret, Date.now());

    const response = NextResponse.json({ success: true });

    response.cookies.set("owners_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: OWNER_SESSION_DURATION / 1000,
    });

    return response;
  } catch (error) {
    console.error("Owners session refresh error:", error);

    return NextResponse.json(
      { error: "Unable to refresh session" },
      { status: 500 }
    );
  }
}
