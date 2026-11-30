import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Camera,
  CloudRain,
  Droplets,
  Layers,
  MapPin,
  ShieldCheck,
  CheckCircle2,
  Moon,
  Sun,
  Menu,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface DemoOverview {
  total_reports: number;
  open_reports: number;
  high_priority_open: number;
  resolved_reports: number;
  avg_resolution_hours: number;
}

export const LandingPage: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const [demoStats, setDemoStats] = useState<DemoOverview | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    fetch('/api/analytics/overview?mode=demo')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.overview) setDemoStats(data.overview);
      })
      .catch(() => {
        // graceful fallback
      });
  }, []);

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-slate-50 dark:bg-[#070D1A] text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract + Mobile Drawer */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-[#070D1A]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 sm:gap-8 px-4 sm:px-6 py-3 sm:py-4">
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            DrainWatch AI
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#workflow" className="hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#ai-vision" className="hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0">
              AI Vision
            </a>
            <a href="#capabilities" className="hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <Link to="/map" className="hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0">
              Live Map
            </Link>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Link
              to="/auth"
              className="inline-flex min-h-[40px] items-center rounded-lg bg-cyan-600 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 transition-colors whitespace-nowrap shrink-0"
            >
              Open Platform
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="md:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#070D1A] px-4 py-3 space-y-1">
            <a
              href="#workflow"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Workflow
            </a>
            <a
              href="#ai-vision"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              AI Vision
            </a>
            <a
              href="#capabilities"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Capabilities
            </a>
            <Link
              to="/map"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Live Map
            </Link>
            <Link
              to="/report"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-cyan-600 dark:text-cyan-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Report Drainage Issue
            </Link>
          </nav>
        )}
      </header>

      {/* Hero Section */}
      <section className="mx-auto max-w-[1440px] px-4 sm:px-6 pt-8 pb-12 sm:pt-12 sm:pb-16 lg:pt-16 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-5 sm:space-y-6">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-cyan-700 dark:text-cyan-400">
              <span>Urban Drainage Intelligence</span>
              <span aria-hidden="true">·</span>
              <span>Detect Early. Respond Faster. Build Safer Communities.</span>
            </div>

            <h1 className="font-display text-3xl sm:text-5xl lg:text-[3.4rem] font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.08] text-balance">
              Smarter Drainage Monitoring. Safer Communities.
            </h1>

            <p className="max-w-xl text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed">
              DrainWatch AI connects residents, field maintenance crews, and municipal engineers on one unified civic
              platform combining computer vision triage, spatial hotspot clustering, and rainfall-aware prioritization.
            </p>

            <div className="flex flex-wrap items-center gap-3 sm:gap-4 pt-2">
              <Link
                to="/report"
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-cyan-600 px-6 py-3 text-sm font-semibold text-white hover:bg-cyan-500 transition-colors whitespace-nowrap shrink-0"
              >
                Report an Issue
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/map"
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-6 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0"
              >
                <MapPin className="h-4 w-4 text-cyan-500" />
                Explore Live Map
              </Link>
              <PWAInstallButton />
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle theme"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[260px] sm:min-h-[320px] overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900">
              <img
                src="/src/assets/images/hero_smart_drainage_1796022887471.jpg"
                alt="Smart city stormwater drainage channel at dusk"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-transparent" />
              <div className="absolute bottom-4 left-4 right-4 sm:bottom-5 sm:left-5 sm:right-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 text-white">
                <div>
                  <p className="text-xs font-medium text-cyan-300">Civic Stormwater Telemetry &amp; Field Dispatch</p>
                  <p className="mt-1 text-sm font-semibold">
                    Preliminary surface-vision triage paired with GIS clustering and human verification.
                  </p>
                </div>
                <Link
                  to="/auth"
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-white/15 backdrop-blur-md border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  Launch Demo Sandbox
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Full-Width Impact Metrics Bar (Explicitly labeled DEMO DATA) */}
        <div className="mt-10 sm:mt-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800/80">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Platform Evaluation Snapshot · Source: Live Database Demo Sandbox
            </p>
            <span className="text-xs font-mono font-medium text-amber-600 dark:text-amber-400">
              DEMO DATA
            </span>
          </div>
          <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Sample Tracked Reports</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {demoStats ? demoStats.total_reports : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Active Open Cases</p>
              <p className="mt-1 font-mono text-2xl font-bold text-cyan-600 dark:text-cyan-400 tabular-nums">
                {demoStats ? demoStats.open_reports : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">High / Critical Triage</p>
              <p className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {demoStats ? demoStats.high_priority_open : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Verified Resolved</p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {demoStats ? demoStats.resolved_reports : '—'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 01-04 How It Works */}
      <section id="workflow" className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1324] py-12 sm:py-16">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              End-to-End Civic Drainage Response
            </h2>
            <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300">
              Every citizen report passes through verifiable triage, weather-aware scoring, and completion photo review.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                num: '01. Citizen Field Capture',
                desc: 'Upload JPEG/PNG/WebP photos with GPS or interactive map pin selection. Offline drafts queue safely in IndexedDB.',
                icon: Camera,
              },
              {
                num: '02. Preliminary Vision Triage',
                desc: 'Gemini Vision evaluates visible surface waste, pooling, or structural wear and flags unclear photos without guessing underground conditions.',
                icon: Droplets,
              },
              {
                num: '03. Priority & Hotspot Scoring',
                desc: 'Weighted algorithm combines severity, nearby duplicate clusters, unresolved delay, and Open-Meteo rainfall forecasts.',
                icon: CloudRain,
              },
              {
                num: '04. Verified Resolution',
                desc: 'Field crews receive route links and must submit post-work completion photographs before an issue can be closed.',
                icon: CheckCircle2,
              },
            ].map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.num}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070D1A] p-6"
                >
                  <Icon className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
                  <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-white">
                    {step.num}
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{step.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* AI Technology & Scientific Honesty */}
      <section id="ai-vision" className="mx-auto max-w-[1440px] px-4 sm:px-6 py-12 sm:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900">
              <img
                src="/src/assets/images/demo_waste_drain_1796022887489.jpg"
                alt="Surface drainage waste accumulation field sample"
                referrerPolicy="no-referrer"
                className="w-full aspect-[4/3] object-cover"
              />
            </div>
          </div>
          <div className="lg:col-span-7 space-y-5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              Transparent Computer Vision, Built for Engineering Rigor
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              DrainWatch AI treats computer vision as an inspection aid rather than an infallible oracle. Surface
              photographs reveal plastic accumulation, curb waterlogging, and damaged grates—never hidden underground
              pipe conditions.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Structured JSON Validation</p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Server-side schema validation extracts category, visible indicators, confidence score, and uncertainty states.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Graceful Resilience</p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  If upstream AI quota or network fails, citizen complaints are preserved cleanly with one-click retry.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Bento */}
      <section id="capabilities" className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1324] py-12 sm:py-16">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Platform Architecture Highlights
          </h2>
          <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070D1A] p-6 flex flex-col justify-between">
              <div>
                <Layers className="h-5 w-5 text-cyan-500" />
                <h3 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-white">
                  DBSCAN Hotspot Clustering &amp; Smart Duplicate Linking
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                  Instead of discarding overlapping citizen reports, DrainWatch AI computes Haversine distance and text
                  similarity to link related complaints while preserving every resident&apos;s submission and surfacing
                  chronic neighborhood drainage corridors.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap gap-4 text-xs font-mono text-slate-500 dark:text-slate-400">
                <span>DBSCAN Spatial Radius: 450m</span>
                <span>·</span>
                <span>Duplicate Threshold: 150m</span>
                <span>·</span>
                <span>Signed Expiring Media URLs</span>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070D1A] p-6">
              <ShieldCheck className="h-5 w-5 text-cyan-500" />
              <h3 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-white">
                Role-Based Security
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Public registration is locked to Citizen permissions. Private contact data and exact coordinates are
                protected from public map views, and every administrative action is audit-logged.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Community Callout & Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 py-10 sm:py-12">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div>
            <p className="font-display text-base font-bold text-slate-900 dark:text-white">DrainWatch AI</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Engineering Mini Project · Academic Year 2026–27 · Cloud-Based Drainage Monitoring &amp; Early Warning
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600 dark:text-slate-400">
            <Link to="/map" className="inline-flex min-h-[36px] items-center hover:text-cyan-500">GIS Map</Link>
            <Link to="/report" className="inline-flex min-h-[36px] items-center hover:text-cyan-500">Submit Report</Link>
            <Link to="/auth" className="inline-flex min-h-[36px] items-center hover:text-cyan-500">Demo &amp; Sign In</Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
