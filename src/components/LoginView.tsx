import React, { useState } from 'react';
import { ShieldCheck, WifiOff, RefreshCw, MapPin, ArrowRight } from 'lucide-react';
import { useFieldCollect } from '../context/FieldCollectContext';
import { PWAInstallButton } from './PWAInstallButton';

export const LoginView: React.FC = () => {
  const { signInWithGoogle, authError } = useFieldCollect();
  const [signingIn, setSigningIn] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid grid-cols-1 lg:grid-cols-12">
      {/* Left Documentary Editorial Visual Panel */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between overflow-hidden bg-slate-900">
        <img
          src="/src/assets/images/login_field_survey_hero_1795407928453.jpg"
          alt="NGO field enumerator collecting household survey responses on a tablet in a rural community"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/30" />

        <div className="relative z-10 p-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="FieldCollect" className="h-9 w-9 rounded-lg" />
            <span className="font-display text-xl font-bold tracking-tight text-white">
              FieldCollect
            </span>
          </div>
          <span className="text-xs font-medium text-slate-200">
            Offline-First Household Survey Platform
          </span>
        </div>

        <div className="relative z-10 p-10 max-w-2xl">
          <p className="text-sm font-medium text-teal-300">
            Humanitarian &amp; Research Field Operations
          </p>
          <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-white leading-tight">
            Collect verified household data anywhere — even with zero signal.
          </h1>
          <p className="mt-4 text-base text-slate-200 leading-relaxed">
            Built for NGOs and applied research teams working in low-connectivity communities.
            Every interview is validated locally, encrypted with Web Crypto AES-256-GCM in
            IndexedDB, and synchronized safely without duplicates or silent overwrites.
          </p>

          <div className="mt-8 pt-6 border-t border-white/15 grid grid-cols-2 gap-6 text-sm text-slate-200">
            <div>
              <div className="font-semibold text-white">AES-256-GCM Local Vault</div>
              <p className="mt-1 text-xs text-slate-300">
                Non-extractable PBKDF2 keys kept in volatile memory — never written beside ciphertext.
              </p>
            </div>
            <div>
              <div className="font-semibold text-white">Conflict-Safe Replication</div>
              <p className="mt-1 text-xs text-slate-300">
                UUID idempotency keys, optimistic concurrency checks, and immutable submission logs.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In & Capabilities Panel */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between bg-white px-6 py-8 sm:px-12 lg:px-14">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 lg:hidden">
            <img src="/icon.svg" alt="FieldCollect" className="h-8 w-8 rounded-lg" />
            <span className="font-display text-lg font-bold text-slate-900">FieldCollect</span>
          </div>
          <div className="ml-auto">
            <PWAInstallButton />
          </div>
        </div>

        <div className="my-auto py-10 max-w-md w-full mx-auto">
          <p className="text-xs font-semibold text-teal-700">
            Role-Based Field Operations Portal
          </p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900">
            Sign in to FieldCollect
          </h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Authenticate with your institutional Google account to access Admin, Enumerator, or
            Researcher workspaces backed by Cloud SQL.
          </p>

          {authError && (
            <div className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {authError}
            </div>
          )}

          <div className="mt-7">
            <button
              type="button"
              onClick={handleLogin}
              disabled={signingIn}
              className="w-full flex items-center justify-center gap-3 rounded-lg bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <span>{signingIn ? 'Authenticating...' : 'Continue with Google Sign-In'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-10 pt-8 border-t border-slate-200 space-y-5">
            <h3 className="text-xs font-semibold text-slate-500">
              Four Integrated Platform Modules
            </h3>

            <div className="space-y-4 text-sm">
              <div className="flex items-start gap-3">
                <ShieldCheck className="h-4 w-4 text-teal-700 mt-0.5 shrink-0" />
                <div>
                  <div className="font-semibold text-slate-900">01. Dynamic Form Builder &amp; Validation</div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    12 question types, drag-and-drop sections, conditional branching, and schema versioning.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <WifiOff className="h-4 w-4 text-teal-700 mt-0.5 shrink-0" />
                <div>
                  <div className="font-semibold text-slate-900">02. Encrypted Offline Capture (PWA)</div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    IndexedDB persistence, Web Crypto AES-256-GCM encryption, GPS, photos, and auto-drafts.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <RefreshCw className="h-4 w-4 text-teal-700 mt-0.5 shrink-0" />
                <div>
                  <div className="font-semibold text-slate-900">03. Conflict-Safe Sync &amp; Replication</div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Idempotency keys, version drift detection, retry queues, and manual conflict resolution.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <MapPin className="h-4 w-4 text-teal-700 mt-0.5 shrink-0" />
                <div>
                  <div className="font-semibold text-slate-900">04. Quality Monitoring, Maps &amp; Exports</div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Automated quality flags, Leaflet/OpenStreetMap household pins, and CSV/Excel/PDF exports.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="text-xs text-slate-500 flex items-center justify-between pt-6 border-t border-slate-100">
          <span>FieldCollect Platform</span>
          <span>Admin · Enumerator · Researcher RBAC</span>
        </div>
      </div>
    </div>
  );
};
