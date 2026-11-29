import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { hashPassword, requireAuth, verifyPassword } from "@/lib/auth";
import {
  checkRateLimit,
  rateLimitResponse,
  resetRateLimit,
} from "@/lib/rate-limit";

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  // Rate Limiting (Defense against credential guessing/stuffing on active sessions)
  const rateLimitKey = `pwd-change:${auth.session.id}`;
  const rateCheck = checkRateLimit(rateLimitKey, 5, 10 * 60 * 1000);
  if (!rateCheck.allowed) {
    return rateLimitResponse(
      rateCheck.retryAfterSec,
      `Too many password change attempts. Please wait ${Math.ceil(
        rateCheck.retryAfterSec / 60
      )} minutes before trying again.`
    );
  }

  try {
    await connectDB();
    const body = await req.json();
    const { currentPassword, newPassword, confirmNewPassword } = body ?? {};

    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string" ||
      typeof confirmNewPassword !== "string" ||
      !currentPassword.trim() ||
      !newPassword.trim() ||
      !confirmNewPassword.trim()
    ) {
      return NextResponse.json(
        { error: "Current password, new password, and confirmation are required." },
        { status: 400 }
      );
    }

    if (newPassword.length < 6 || newPassword.length > 128) {
      return NextResponse.json(
        { error: "New password must be between 6 and 128 characters long." },
        { status: 400 }
      );
    }

    if (newPassword !== confirmNewPassword) {
      return NextResponse.json(
        { error: "New password and confirmation do not match." },
        { status: 400 }
      );
    }

    if (currentPassword === newPassword) {
      return NextResponse.json(
        { error: "New password must be different from your current password." },
        { status: 400 }
      );
    }

    const user = await User.findById(auth.session.id);
    if (!user) {
      return NextResponse.json(
        { error: "Account not found." },
        { status: 404 }
      );
    }

    const { valid } = verifyPassword(currentPassword, user.password || "");
    if (!valid) {
      return NextResponse.json(
        { error: "Current password is incorrect." },
        { status: 401 }
      );
    }

    user.password = hashPassword(newPassword);
    await user.save();
    resetRateLimit(rateLimitKey);

    return NextResponse.json({
      success: true,
      message: "Password updated successfully.",
    });
  } catch (error) {
    console.error("[CHANGE_PASSWORD_ERROR]", error);
    return NextResponse.json(
      { error: "Unable to update password. Please try again." },
      { status: 500 }
    );
  }
}
