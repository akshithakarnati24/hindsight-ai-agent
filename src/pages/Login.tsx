import { useState, type FormEvent } from 'react';
import { BrainCircuit, Database, Eye, EyeOff, Lock, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, ROLE_LABELS } from '../lib/constants';
import { IS_PREVIEW, DATA_MODE } from '../lib/repo';
import { Alert, Field, Spinner } from '../components/ui';

export default function LoginPage() {
  const { signIn, error: sessionError } = useAuth();
  const [email, setEmail] = useState(IS_PREVIEW ? DEMO_ACCOUNTS[1].email : '');
  const [password, setPassword] = useState(IS_PREVIEW ? DEMO_PASSWORD : '');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-4 sm:p-8">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-line bg-white shadow-pop lg:grid-cols-[1.05fr_1fr]">
        {/* Brand panel */}
        <div className="relative hidden flex-col justify-between bg-primary p-10 text-white lg:flex">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
                <BrainCircuit className="h-6 w-6" />
              </div>
              <div>
                <p className="text-lg font-extrabold tracking-tight">CONNECT AI</p>
                <p className="text-xs font-medium text-blue-100">Organizational Memory &amp; Incident Intelligence</p>
              </div>
            </div>
            <h1 className="mt-12 text-3xl font-bold leading-tight tracking-tight">
              Every experience remembered.
              <br />
              Every connection discovered.
              <br />
              Every decision made smarter.
            </h1>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-blue-100">
              CONNECT AI keeps verified incidents and resolutions in long-term memory, recalls relevant history for new problems, and helps investigators reach evidence-backed decisions.
            </p>
            <ul className="mt-8 space-y-3.5 text-sm text-blue-50">
              <li className="flex items-start gap-3">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-blue-200" />
                Hindsight Recall finds related historical incidents for a new complaint.
              </li>
              <li className="flex items-start gap-3">
                <Database className="mt-0.5 h-4 w-4 shrink-0 text-blue-200" />
                Gemini proposes grounded hypotheses using only the retrieved evidence.
              </li>
              <li className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-200" />
                A human investigator approves, modifies or rejects every recommendation.
              </li>
            </ul>
          </div>
          <div className="rounded-2xl bg-white/10 p-4 text-xs leading-relaxed text-blue-50 ring-1 ring-white/15">
            <p className="font-semibold text-white">Verified facts and AI hypotheses stay separate.</p>
            <p className="mt-1">Verified historical evidence is labelled. AI guesses are labelled too. Nothing AI-generated is presented as a verified root cause.</p>
          </div>
        </div>

        {/* Sign in form */}
        <div className="flex flex-col justify-center p-6 sm:p-10">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-white">
              <BrainCircuit className="h-5 w-5" />
            </div>
            <div>
              <p className="text-base font-extrabold tracking-tight text-ink">CONNECT AI</p>
              <p className="text-xs text-ink-secondary">Organizational Memory &amp; Incident Intelligence</p>
            </div>
          </div>

          <h2 className="text-xl font-bold tracking-tight text-ink">Sign in</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {IS_PREVIEW ? 'Use a demo account below, or enter your preview credentials.' : 'Use your CONNECT AI account from Supabase Authentication.'}
          </p>

          <div className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${IS_PREVIEW ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
            {IS_PREVIEW ? (
              <>
                <strong>Preview data mode.</strong> Auth and data use the local preview backend (SQLite), not Supabase. Production runs on Supabase Auth + PostgreSQL + Row Level Security.
              </>
            ) : (
              <>
                <strong>Supabase mode.</strong> Signed in through Supabase Authentication. Row Level Security controls all data access.
              </>
            )}
          </div>

          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <Field label="Email address" htmlFor="login-email" required>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input pl-9"
                  placeholder="you@company.com"
                />
              </div>
            </Field>
            <Field label="Password" htmlFor="login-password" required>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input pl-9 pr-10"
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>

            {error ? (
              <Alert tone="error">{error}</Alert>
            ) : sessionError ? (
              <Alert tone="error" title="Session could not be restored">{sessionError}</Alert>
            ) : null}

            <button type="submit" className="btn-primary w-full py-2.5" disabled={submitting}>
              {submitting ? <Spinner /> : <Lock className="h-4 w-4" />}
              {submitting ? 'Signing in…' : 'Sign in to CONNECT AI'}
            </button>
          </form>

          {IS_PREVIEW && (
            <div className="mt-6">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Preview demo accounts</p>
              <div className="mt-2 space-y-1.5">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(DEMO_PASSWORD);
                      setError(null);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 py-2 text-left text-xs hover:border-primary/40 hover:bg-primary-50/50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-ink">{acc.name}</span>
                      <span className="block truncate font-mono text-[11px] text-ink-muted">{acc.email}</span>
                    </span>
                    <span className="badge shrink-0 bg-violet-bg text-violet">{ROLE_LABELS[acc.role]}</span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-ink-muted">
                Password for all preview accounts: <span className="font-mono font-semibold text-ink-secondary">{DEMO_PASSWORD}</span>
              </p>
            </div>
          )}

          <p className="mt-5 text-[11px] leading-relaxed text-ink-muted">
            Data mode: <span className="font-mono">{DATA_MODE === 'supabase' ? 'Supabase (production target)' : 'Preview SQLite (not Supabase)'}</span>. API keys are kept on the server and never sent to the browser.
          </p>
        </div>
      </div>
    </div>
  );
}
