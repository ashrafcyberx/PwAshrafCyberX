import { NextRequest, NextResponse } from 'next/server';
import { lxAllBatches, lxSearchBatches, LxBatchSummary } from '@/lib/lx-api';
import { NS_BATCH_CATALOG_URL } from '@/lib/ns-api';

export const dynamic = 'force-dynamic';

// ---------------------------------------------------------------------------
// GET /api/batches?q=&page=&limit=
//
// REAL batch catalog relayed from the LearnxPW upstream (the same source
// that powers learnxpw.site/study/batches) — 13k+ live PW batches with real
// names, prices, images and validity windows. Falls back to the static PW
// batch catalog mirror if LearnxPW is temporarily unreachable or empty.
// ---------------------------------------------------------------------------

let fallbackCatalogCache: { at: number; batches: LxBatchSummary[] } | null = null;
const FALLBACK_TTL_MS = 15 * 60_000;

async function getFallbackCatalog(): Promise<LxBatchSummary[]> {
  if (fallbackCatalogCache && Date.now() - fallbackCatalogCache.at < FALLBACK_TTL_MS) {
    return fallbackCatalogCache.batches;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(NS_BATCH_CATALOG_URL, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { batches?: LxBatchSummary[] };
    const batches = Array.isArray(json?.batches) ? json.batches : [];
    if (batches.length > 0) {
      fallbackCatalogCache = { at: Date.now(), batches };
    }
    return batches;
  } catch {
    return fallbackCatalogCache?.batches || [];
  } finally {
    clearTimeout(timer);
  }
}

function toCatalogItem(b: LxBatchSummary) {
  return {
    _id: b._id || '',
    id: b.slug || b._id || '',
    name: b.name || 'Untitled batch',
    byName: b.byName || '',
    imageUrl: b.previewImage || '',
    exams: [] as string[],
    language: b.language || '',
    className: '',
    amount: typeof b.feeTotal === 'number' ? b.feeTotal : null,
    startDate: b.startDate || '',
    endDate: b.endDate || '',
  };
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const q = (sp.get('q') || '').trim();
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(sp.get('limit') || '20', 10) || 20));

    let batches: LxBatchSummary[] = [];
    let total = 0;
    let totalPages = 0;

    try {
      const result = q ? await lxSearchBatches(q, page) : await lxAllBatches(page);
      batches = Array.isArray(result.batches) ? result.batches : [];
      total = Number.isFinite(result.total) ? Number(result.total) : batches.length;
      totalPages = Number.isFinite(result.totalPages) ? Number(result.totalPages) : 0;
    } catch {
      batches = [];
    }

    // Fallback to static catalog mirror if upstream failed or returned empty on default listing
    if (batches.length === 0) {
      const all = await getFallbackCatalog();
      if (all.length > 0) {
        const needle = q.toLowerCase();
        const filtered = needle
          ? all.filter(
              (b) =>
                (b.name || '').toLowerCase().includes(needle) ||
                (b.byName || '').toLowerCase().includes(needle),
            )
          : all;
        total = filtered.length;
        totalPages = Math.ceil(total / limit);
        const start = (page - 1) * limit;
        batches = filtered.slice(start, start + limit);
      }
    }

    return NextResponse.json({
      success: true,
      total,
      page,
      limit: batches.length || limit,
      hasMore: totalPages > 0 ? page < totalPages : batches.length > 0,
      data: batches.map(toCatalogItem),
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : String(error) },
      { status: 502 },
    );
  }
}
