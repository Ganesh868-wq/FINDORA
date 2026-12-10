import type React from 'react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Sparkles } from 'lucide-react';
import { ITEM_CATEGORIES, MAX_REPORTS_PER_PAGE, type ItemCategory } from '@/config/constants';
import type { ItemReport, ReportKind, ReportStatus } from '@/types/report';
import type { NaturalLanguageQueryParsed } from '@/types/match';
import { useServices } from '@/contexts/ServicesContext';
import { useDebounce } from '@/hooks/useDebounce';
import { Button } from '@/components/ui/Button';
import { Badge, Card } from '@/components/ui/Card';
import { Input, Select } from '@/components/ui/FormControls';
import { ReportCard } from '@/components/reports/ReportCard';
import { ApproximateLocationMap } from '@/components/maps/ApproximateLocationMap';
import { SEED_REPORTS } from '@/services/demo/seedData';

export default function BrowseReportsPage(): React.ReactElement {
  const { reports, ai } = useServices();
  const [searchParams] = useSearchParams();

  const [searchInput, setSearchInput] = useState(searchParams.get('q') ?? '');
  const debouncedQuery = useDebounce(searchInput, 250);
  const [kind, setKind] = useState<ReportKind | 'all'>('all');
  const [category, setCategory] = useState<ItemCategory | 'all'>('all');
  const [status, setStatus] = useState<ReportStatus | 'all'>('all');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<ItemReport[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [parsedNL, setParsedNL] = useState<NaturalLanguageQueryParsed | null>(null);
  const [backendUnavailable, setBackendUnavailable] = useState(false);

  useEffect(() => {
    setPage(1);
  }, [debouncedQuery, kind, category, status]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setBackendUnavailable(false);
    void reports
      .listReports({
        kind,
        category,
        status,
        searchQuery: debouncedQuery,
        page,
        pageSize: MAX_REPORTS_PER_PAGE,
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotal(res.total);
        setHasMore(res.hasMore);
      })
      .catch(() => {
        if (!active) return;
        setBackendUnavailable(true);
        setItems(SEED_REPORTS);
        setTotal(SEED_REPORTS.length);
        setHasMore(false);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reports, kind, category, status, debouncedQuery, page]);

  const handleNaturalLanguageParse = async (): Promise<void> => {
    if (!searchInput.trim()) return;
    const parsed = await ai.parseNaturalLanguageSearch(searchInput);
    setParsedNL(parsed);
    if (parsed.inferredKind) setKind(parsed.inferredKind);
    if (parsed.inferredCategory) setCategory(parsed.inferredCategory);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-extrabold text-slate-900">Browse Lost &amp; Found Reports</h1>
        <p className="text-sm text-slate-600">
          Search by keywords or natural language. Public locations are generalized to protect
          privacy.
        </p>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-col gap-3 md:flex-row">
          <div className="relative flex-1">
            <label htmlFor="browse-search" className="sr-only">
              Search reports
            </label>
            <Input
              id="browse-search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder='Search e.g. "black Sony headphones" or "navy backpack"'
            />
          </div>
          <Button type="button" variant="outline" onClick={() => void handleNaturalLanguageParse()}>
            <Sparkles className="h-4 w-4 text-indigo-700" aria-hidden="true" />
            Smart Filter Query
          </Button>
        </div>

        {parsedNL ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-950">
            <span className="font-semibold">AI Query Clues:</span>
            {parsedNL.inferredKind ? (
              <Badge tone="indigo">type: {parsedNL.inferredKind}</Badge>
            ) : null}
            {parsedNL.inferredCategory ? (
              <Badge tone="indigo">category: {parsedNL.inferredCategory}</Badge>
            ) : null}
            {parsedNL.colors.map((c) => (
              <Badge key={c} tone="neutral">
                color: {c}
              </Badge>
            ))}
            {parsedNL.brands.map((b) => (
              <Badge key={b} tone="neutral">
                brand: {b}
              </Badge>
            ))}
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="filter-kind"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Report Type
            </label>
            <Select
              id="filter-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as ReportKind | 'all')}
            >
              <option value="all">All (Lost &amp; Found)</option>
              <option value="lost">Lost Items</option>
              <option value="found">Found Items</option>
            </Select>
          </div>

          <div>
            <label
              htmlFor="filter-category"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Category
            </label>
            <Select
              id="filter-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ItemCategory | 'all')}
            >
              <option value="all">All Categories</option>
              {ITEM_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor="filter-status"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Status
            </label>
            <Select
              id="filter-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ReportStatus | 'all')}
            >
              <option value="all">All Active &amp; Matched</option>
              <option value="active">Active Search</option>
              <option value="matched">Potential Match</option>
              <option value="verification_pending">Verification Pending</option>
              <option value="recovered">Recovered</option>
            </Select>
          </div>
        </div>
      </Card>

      <ApproximateLocationMap
        reports={items}
        isSampleFallback={backendUnavailable}
        {...(selectedId ? { selectedReportId: selectedId } : {})}
        onSelectReport={(r) => setSelectedId(r.id)}
      />

      <div className="flex items-center justify-between text-sm text-slate-600">
        <p aria-live="polite">
          Showing <strong>{items.length}</strong> of <strong>{total}</strong> matching report(s)
        </p>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <span className="text-xs font-semibold">Page {page}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={!hasMore}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>

      {loading ? (
        <p role="status" className="py-8 text-center text-sm text-slate-600">
          Loading reports...
        </p>
      ) : items.length === 0 ? (
        <Card className="py-12 text-center">
          <Search className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-slate-900">No reports match your filters</h2>
          <p className="mt-1 text-sm text-slate-600">
            Try clearing one of the filters or switching to all categories.
          </p>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {items.map((report) => (
            <ReportCard key={report.id} report={report} />
          ))}
        </div>
      )}
    </div>
  );
}
