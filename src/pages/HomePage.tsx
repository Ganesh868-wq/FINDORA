import type React from 'react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Compass,
  Lock,
  PlusCircle,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { ItemReport } from '@/types/report';
import { useServices } from '@/contexts/ServicesContext';
import { useReducedMotionPref } from '@/hooks/useReducedMotionPref';
import { Button } from '@/components/ui/Button';
import { Badge, Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/FormControls';
import { ReportCard } from '@/components/reports/ReportCard';

export default function HomePage(): React.ReactElement {
  const { reports } = useServices();
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotionPref();

  const [nlQuery, setNlQuery] = useState('');
  const [recentReports, setRecentReports] = useState<ItemReport[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void reports
      .listReports({ page: 1, pageSize: 4 })
      .then((res) => {
        if (active) setRecentReports(res.items);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reports]);

  const handleQuickSearch = (e: React.SyntheticEvent): void => {
    e.preventDefault();
    const q = nlQuery.trim();
    void navigate(q ? `/browse?q=${encodeURIComponent(q)}` : '/browse');
  };

  return (
    <div className="space-y-12">
      <motion.section
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        aria-labelledby="hero-heading"
        className="relative overflow-hidden rounded-3xl border border-indigo-200 bg-gradient-to-br from-indigo-950 via-indigo-900 to-slate-900 px-6 py-12 text-white shadow-xl sm:px-10 sm:py-16"
      >
        <div className="relative z-10 max-w-3xl space-y-6">
          <Badge tone="indigo" className="border-indigo-400/40 bg-indigo-800/70 text-indigo-100">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Report → Analyze → Match → Verify → Connect → Recover
          </Badge>

          <h1 id="hero-heading" className="text-3xl font-extrabold tracking-tight sm:text-5xl">
            Lost Something? Let AI Bring It Back.
          </h1>

          <p className="max-w-2xl text-base text-indigo-100 sm:text-lg">
            FINDORA connects lost and found reports using explainable AI visual &amp; semantic
            matching, approximate privacy-preserving maps, and private ownership verification before
            any handover occurs.
          </p>

          <form onSubmit={handleQuickSearch} className="flex flex-col gap-3 sm:flex-row">
            <label htmlFor="home-nl-search" className="sr-only">
              Search lost or found items in natural language
            </label>
            <Input
              id="home-nl-search"
              value={nlQuery}
              onChange={(e) => setNlQuery(e.target.value)}
              placeholder='Try: "black Sony headphones near campus library"'
              className="min-h-12 flex-1 border-white/20 bg-white text-slate-950"
            />
            <Button type="submit" size="lg" variant="secondary">
              <Search className="h-4 w-4" aria-hidden="true" />
              Search Matches
            </Button>
          </form>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link to="/report/lost">
              <Button size="lg" className="bg-white text-indigo-950 hover:bg-indigo-50">
                <Compass className="h-4 w-4" aria-hidden="true" />
                Report Lost Item
              </Button>
            </Link>
            <Link to="/report/found">
              <Button
                size="lg"
                variant="outline"
                className="border-indigo-300 bg-indigo-900/40 text-white hover:bg-indigo-800"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                Report Found Item
              </Button>
            </Link>
          </div>
        </div>
      </motion.section>

      <section aria-labelledby="pillars-heading" className="grid gap-5 md:grid-cols-3">
        <h2 id="pillars-heading" className="sr-only">
          How FINDORA protects privacy and improves recovery
        </h2>

        <Card className="space-y-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-800">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="text-base font-bold text-slate-900">5-Stage Explainable AI Pipeline</h3>
          <p className="text-sm text-slate-700">
            Filters by category, date, and radius first, then scores semantic &amp; visual clues with
            clear supporting evidence and contradictions.
          </p>
        </Card>

        <Card className="space-y-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="text-base font-bold text-slate-900">Private Ownership Verification</h3>
          <p className="text-sm text-slate-700">
            Hidden item details remain locked in a private vault. AI similarity never grants ownership
            automatically.
          </p>
        </Card>

        <Card className="space-y-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="text-base font-bold text-slate-900">Safe Public Handover</h3>
          <p className="text-sm text-slate-700">
            Phone numbers, emails, and exact addresses are redacted. Coordinate pickups at staffed
            campus or venue desks.
          </p>
        </Card>
      </section>

      <section aria-labelledby="recent-reports-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 id="recent-reports-heading" className="text-xl font-bold text-slate-900">
              Recent Public Reports (Approximate Zones)
            </h2>
            <p className="text-sm text-slate-600">
              Browse active lost and found reports across campuses, transit hubs, and venues.
            </p>
          </div>
          <Link
            to="/browse"
            className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-700 hover:underline"
          >
            View all reports
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {loading ? (
          <p role="status" className="text-sm text-slate-600">
            Loading recent reports...
          </p>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {recentReports.map((report) => (
              <ReportCard key={report.id} report={report} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
