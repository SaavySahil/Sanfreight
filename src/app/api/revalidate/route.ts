import { timingSafeEqual } from "crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function secretOk(given: string | null): boolean {
  const expected = process.env.REVALIDATE_SECRET || "";
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!secretOk(req.headers.get("x-revalidate-secret"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let tags: string[] = [];
  try {
    const body = await req.json();
    if (Array.isArray(body?.tags)) {
      tags = body.tags.filter((t: unknown) => typeof t === "string").slice(0, 20);
    }
  } catch {
    tags = [];
  }
  if (tags.length === 0) tags = ["cms-articles", "cms-jobs"];
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  revalidatePath("/news");
  revalidatePath("/news/[slug]", "page");
  revalidatePath("/career");
  revalidatePath("/career/[slug]", "page");
  revalidatePath("/en/news");
  revalidatePath("/en/news/[slug]", "page");
  revalidatePath("/en/career");
  revalidatePath("/en/job-offers/[slug]", "page");
  return NextResponse.json({ ok: true, tags, at: Date.now() });
}
