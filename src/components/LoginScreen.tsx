import { useState } from 'react';
import { Lock, MapPin, ShieldCheck } from 'lucide-react';

interface LoginScreenProps {
  onLogin: (email: string, password: string) => Promise<void>;
  loading: boolean;
  error: string | null;
}

const EVAL_ACCOUNTS = [
  { label: 'Administrator', email: 'admin@ita-asia.co.id', password: 'ita-workspace-admin' },
  { label: 'Researcher', email: 'researcher@ita-asia.co.id', password: 'ita-research-2026' },
  { label: 'Reviewer', email: 'reviewer@ita-asia.co.id', password: 'ita-review-2026' },
];

export function LoginScreen({ onLogin, loading, error }: LoginScreenProps) {
  const [email, setEmail] = useState('admin@ita-asia.co.id');
  const [password, setPassword] = useState('ita-workspace-admin');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onLogin(email.trim(), password);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-6xl items-center px-6 py-12">
        <div className="grid w-full overflow-hidden rounded-lg border border-slate-200 bg-white lg:grid-cols-12">
          {/* Left corporate context column */}
          <div className="flex flex-col justify-between bg-slate-900 p-8 text-white lg:col-span-6 lg:p-12">
            <div>
              <img
                src="/assets/aistudio/PhotoRoom-20261104_150244_c3b34f32.png"
                alt="PT. Inovasi Teknik Asia logo"
                className="h-14 w-14 object-contain brightness-0 invert"
              />
              <h1 className="mt-5 text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
                Indonesia Market Intelligence
              </h1>
              <p className="mt-1.5 text-sm font-semibold tracking-wide text-slate-300">
                PT. Inovasi Teknik Asia
              </p>
              <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300">
                Internal SaaS workspace combining CRM relationship management, verified Indonesian industrial market intelligence, and 2D geospatial asset mapping.
              </p>
            </div>

            <div className="mt-10 space-y-5 border-t border-slate-700/80 pt-8">
              <div className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
                <div>
                  <p className="text-sm font-semibold text-white">2D Indonesia Industrial Map</p>
                  <p className="mt-0.5 text-xs text-slate-300">
                    Connect facilities, companies, provinces, and active project opportunities across six core sectors.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
                <div>
                  <p className="text-sm font-semibold text-white">Verified Data Governance</p>
                  <p className="mt-0.5 text-xs text-slate-300">
                    Clear separation between verified public-source market records and tenant-private CRM accounts.
                  </p>
                </div>
              </div>
            </div>

            <p className="mt-10 text-xs text-slate-400">
              Engineer. Innovate. Empower. · Authorized internal access only
            </p>
          </div>

          {/* Right internal sign-in form */}
          <div className="flex flex-col justify-center p-8 lg:col-span-6 lg:p-12">
            <div className="mx-auto w-full max-w-sm">
              <div className="flex items-center gap-2 text-slate-500">
                <Lock className="h-4 w-4" />
                <span className="text-xs font-semibold">Internal Workspace Sign In</span>
              </div>
              <h2 className="mt-3 text-xl font-bold tracking-tight text-slate-900">
                Sign in to your account
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Use your PT. Inovasi Teknik Asia workspace credentials to access the platform.
              </p>

              {error && (
                <div
                  role="alert"
                  className="mt-5 rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
                    Work email
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@ita-asia.co.id"
                    className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  />
                </div>
                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:opacity-50"
                >
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>
              </form>

              <div className="mt-8 border-t border-slate-200 pt-5">
                <p className="text-xs font-medium text-slate-500">
                  Local evaluation accounts
                </p>
                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  {EVAL_ACCOUNTS.map((acct) => {
                    const selected = email === acct.email;
                    return (
                      <button
                        key={acct.email}
                        type="button"
                        onClick={() => {
                          setEmail(acct.email);
                          setPassword(acct.password);
                        }}
                        className={`rounded-md border px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          selected
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {acct.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
