const API_BASE = process.env.API_BASE_URL || "http://localhost:5000";

/** Base URL handed to client components (enquiries, applications, track). */
export const CMS_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  process.env.API_BASE_URL ||
  "https://sanfreight-admin.leadvio.in";

export interface Article {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  body?: string;
  thumbnail: string | null;
  category: string | null;
  author: string;
  meta_title?: string | null;
  meta_description?: string | null;
  og_image?: string | null;
  image_alt?: string | null;
  scheduled_at?: string | null;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Job {
  id: string;
  title: string;
  slug: string;
  department: string | null;
  location: string | null;
  type: "full-time" | "part-time" | "contract";
  description: string | null;
  requirements: string | null;
  thumbnail?: string | null;
  meta_title?: string | null;
  meta_description?: string | null;
  og_image?: string | null;
  image_alt?: string | null;
  scheduled_at?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

async function apiGet<T>(path: string, tags: string[]): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      next: { revalidate: 10, tags },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getArticles(): Promise<Article[]> {
  return (await apiGet<Article[]>("/api/articles", ["cms-articles"])) ?? [];
}

export async function getArticleBySlug(slug: string): Promise<Article | null> {
  return apiGet<Article>(`/api/articles/${encodeURIComponent(slug)}`, ["cms-articles", `cms-article-${slug}`]);
}

export async function getJobs(): Promise<Job[]> {
  return (await apiGet<Job[]>("/api/jobs", ["cms-jobs"])) ?? [];
}

export async function getJobBySlug(slug: string): Promise<Job | null> {
  return apiGet<Job>(`/api/jobs/${encodeURIComponent(slug)}`, ["cms-jobs", `cms-job-${slug}`]);
}
