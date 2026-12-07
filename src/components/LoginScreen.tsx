import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';

export type AuthMode = 'env' | 'claimed' | 'setup';

interface LoginScreenProps {
  mode: AuthMode;
  serverError: string | null;
  onAuthenticated: (token: string, nextMode: 'env' | 'claimed') => void;
  onRetryStatus: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  mode,
  serverError,
  onAuthenticated,
  onRetryStatus,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetup = mode === 'setup';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!password.trim()) {
      setError('Enter a password to continue.');
      return;
    }

    if (isSetup) {
      if (password.trim().length < 6) {
        setError('Choose a password with at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = isSetup ? '/api/auth/setup' : '/api/auth/login';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });

      const contentType = response.headers.get('content-type') ?? '';
      const data = contentType.includes('application/json')
        ? ((await response.json()) as {
            token?: string;
            mode?: 'env' | 'claimed';
            error?: string;
          })
        : null;

      if (!response.ok || !data?.token) {
        setError(data?.error ?? 'Authentication failed. Check your password and try again.');
        setSubmitting(false);
        return;
      }

      setPassword('');
      setConfirmPassword('');
      onAuthenticated(data.token, data.mode ?? (isSetup ? 'claimed' : 'env'));
    } catch {
      setError('Unable to reach the authentication server. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top hairline brand bar */}
      <header className="h-14 px-5 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
        <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
          RingCut 2D
        </span>
        <span className="text-xs text-slate-500 whitespace-nowrap">
          White M/C · CB · 3D Gold Render
        </span>
      </header>

      {/* Main centered workspace access frame */}
      <main className="flex-1 flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-md p-7 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center justify-center w-10 h-10 rounded-md bg-slate-100 border border-slate-200 text-slate-800">
              {isSetup ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              {isSetup ? 'Set Workspace Password' : 'Enter Workspace Password'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {isSetup
                ? 'No APP_PASSWORD environment variable is set yet. Create a temporary workspace password for this session, or configure APP_PASSWORD in your environment settings.'
                : 'Enter the application password to unlock CNC machine controls, cut diagrams, and 3D gold rendering.'}
            </p>
          </div>

          {serverError ? (
            <div className="space-y-4">
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{serverError}</span>
              </div>
              <button
                type="button"
                onClick={onRetryStatus}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1"
              >
                Retry Connection
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="workspace-password"
                  className="block text-xs font-semibold text-slate-800"
                >
                  {isSetup ? 'New Password' : 'Password'}
                </label>
                <div className="relative">
                  <input
                    id="workspace-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isSetup ? 'new-password' : 'current-password'}
                    autoFocus
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={isSetup ? 'Minimum 6 characters' : 'Enter password'}
                    disabled={submitting}
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {isSetup && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="workspace-password-confirm"
                    className="block text-xs font-semibold text-slate-800"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="workspace-password-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Re-enter password"
                    disabled={submitting}
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-100"
                  />
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1"
              >
                {submitting
                  ? isSetup
                    ? 'Saving Password...'
                    : 'Verifying...'
                  : isSetup
                    ? 'Set Password & Unlock'
                    : 'Unlock Workspace'}
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-slate-200 text-xs text-slate-500 leading-relaxed">
            {isSetup ? (
              <span>
                For permanent access across restarts, define{' '}
                <code className="font-mono text-slate-700">APP_PASSWORD</code> in your
                environment variables.
              </span>
            ) : (
              <span>
                Password is verified on the server via the{' '}
                <code className="font-mono text-slate-700">APP_PASSWORD</code>{' '}
                environment variable.
              </span>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
