
import { NextRequest, NextResponse } from "next/server";
import {
  createStaffToken,
  getStaffId,
  STAFF_SESSION_DURATION,
} from "../../../lib/staff-auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const staffId = getStaffId(request);

    // An expired or invalid session cannot be refreshed.
    if (staffId === null) {
      return NextResponse.json(
        {
          success: false,
          message: "Staff session expired. Please log in again.",
        },
        { status: 401 }
      );
    }

    const secret = process.env.STAFF_SESSION_SECRET;

    if (!secret) {
      console.error("Staff session secret is missing");

      return NextResponse.json(
        {
          success: false,
          message: "Unable to refresh staff session",
        },
        { status: 500 }
      );
    }

    // Renew the session from this moment.
    const token = createStaffToken(
      secret,
      staffId,
      Date.now()
    );

    const response = NextResponse.json({
      success: true,
      staffId,
    });

    response.cookies.set("staff_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: STAFF_SESSION_DURATION / 1000,
    });

    return response;
  } catch (error) {
    console.error("Staff session refresh error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to refresh staff session",
      },
      { status: 500 }
    );
  }
}
