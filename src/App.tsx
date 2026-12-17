import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { BrainCircuit, Settings } from 'lucide-react';
import { AuthProvider, useAuth } from './lib/auth';
import { WorkspaceProvider } from './lib/workspace';
import { ToastProvider } from './lib/toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { CONFIG_ERROR_MESSAGE, IS_MISCONFIGURED, IS_PREVIEW } from './lib/repo';
import LoginPage from './pages/Login';
import DashboardPage from './pages/Dashboard';

// Secondary pages are code-split so the first screen loads a much smaller bundle.
const FeedbackPage = lazy(() => import('./pages/Feedback'));
const IncidentsPage = lazy(() => import('./pages/Incidents'));
const InvestigatePage = lazy(() => import('./pages/Investigate'));
const MemoryPage = lazy(() => import('./pages/Memory'));
const PatternsPage = lazy(() => import('./pages/Patterns'));
const ResolutionsPage = lazy(() => import('./pages/Resolutions'));
const ReportsPage = lazy(() => import('./pages/Reports'));
const SettingsPage = lazy(() => import('./pages/Settings'));

function Splash({ label }: { label: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-page">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-white shadow-card">
        <BrainCircuit className="h-6 w-6" />
      </div>
      <div className="flex items-center gap-2 text-sm text-ink-secondary">
        <Spinner /> {label}
      </div>
    </div>
  );
}

/** Production builds never silently fall back to demo/preview mode. */
function ConfigurationScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-4 sm:p-8">
      <div className="w-full max-w-xl rounded-3xl border border-line bg-white p-8 shadow-pop">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-white">
            <BrainCircuit className="h-6 w-6" />
          </div>
          <div>
            <p className="text-lg font-extrabold tracking-tight text-ink">CONNECT AI</p>
            <p className="text-xs font-medium text-ink-secondary">Organizational Memory &amp; Incident Intelligence</p>
          </div>
        </div>
        <h1 className="mt-6 text-lg font-bold tracking-tight text-ink">This deployment is not configured</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{CONFIG_ERROR_MESSAGE}</p>
        <div className="mt-4 rounded-xl border border-line bg-page p-4 text-xs leading-relaxed text-ink-secondary">
          <p className="flex items-center gap-2 font-semibold text-ink"><Settings className="h-4 w-4" /> Required build variables</p>
          <ul className="mt-2 space-y-1 font-mono">
            <li>VITE_DATA_MODE=supabase</li>
            <li>VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co</li>
            <li>VITE_SUPABASE_ANON_KEY=your_public_anon_key</li>
          </ul>
          <p className="mt-2">Set them in the host&apos;s build environment and redeploy. Never put server secrets (service role key, Hindsight or Gemini keys) in <span className="font-mono">VITE_</span> variables. See DEPLOYMENT.md.</p>
        </div>
      </div>
    </div>
  );
}

function AuthenticatedApp() {
  return (
    <WorkspaceProvider>
      <Layout>
        <Suspense fallback={<div className="card p-8 text-sm text-ink-secondary">Loading page…</div>}>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/feedback" element={<FeedbackPage />} />
            <Route path="/incidents" element={<IncidentsPage />} />
            <Route path="/investigate" element={<InvestigatePage />} />
            <Route path="/memory" element={<MemoryPage />} />
            <Route path="/patterns" element={<PatternsPage />} />
            <Route path="/resolutions" element={<ResolutionsPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Layout>
    </WorkspaceProvider>
  );
}

function Gate() {
  const { profile, loading } = useAuth();
  if (loading) return <Splash label="Checking your session…" />;
  if (!profile) {
    return (
      <ToastProvider>
        <LoginPage />
      </ToastProvider>
    );
  }
  return (
    <ToastProvider>
      <AuthenticatedApp />
    </ToastProvider>
  );
}

export default function App() {
  if (IS_MISCONFIGURED) return <ConfigurationScreen />;
  if (IS_PREVIEW && import.meta.env.PROD) {
    // Only reachable when VITE_ALLOW_PREVIEW=true was set deliberately for a static demo build.
    console.warn('[connect-ai] Preview data mode is enabled in a production build (VITE_ALLOW_PREVIEW=true).');
  }
  return (
    <ErrorBoundary>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </ErrorBoundary>
  );
}
