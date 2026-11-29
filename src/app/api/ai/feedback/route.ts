import { NextResponse } from "next/server";
import { generateStudentFeedbackAI } from "@/lib/gemini";
import { requireAuth } from "@/lib/auth";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const auth = await requireAuth(req, ["admin", "teacher"]);
  if (auth.response) return auth.response;

  // Rate Limiting (AI Quota & DoS Defense: max 15 requests per minute per user)
  const rateLimitKey = `ai-feedback:${auth.session.id}`;
  const rateCheck = checkRateLimit(rateLimitKey, 15, 60 * 1000);
  if (!rateCheck.allowed) {
    return rateLimitResponse(
      rateCheck.retryAfterSec,
      "AI generation rate limit reached. Please wait a few moments before requesting another feedback."
    );
  }

  try {
    const body = await req.json();
    const { studentName, subject, assessment, obtainedMarks, totalMarks, examStatus } = body ?? {};

    if (typeof subject !== "string" || !subject.trim()) {
      return NextResponse.json({ error: "Subject is required." }, { status: 400 });
    }

    const total = Number(totalMarks) > 0 ? Number(totalMarks) : 100;
    const obtained = examStatus === "absent" ? 0 : Math.max(0, Number(obtainedMarks) || 0);

    const { feedback, modelUsed } = await generateStudentFeedbackAI({
      studentName: typeof studentName === "string" ? studentName.trim().slice(0, 80) : undefined,
      subject: subject.trim().slice(0, 80),
      assessment: typeof assessment === "string" ? assessment.trim().slice(0, 100) : undefined,
      obtainedMarks: obtained,
      totalMarks: total,
      examStatus: examStatus === "absent" ? "absent" : "present",
    });

    return NextResponse.json({ success: true, feedback, model: modelUsed });
  } catch (error) {
    console.error("[AI_FEEDBACK_ERROR]", error);
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Failed to generate AI feedback. Please try again.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
