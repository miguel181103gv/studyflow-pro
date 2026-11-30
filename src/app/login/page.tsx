'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'password' | 'otp'>('password');

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const errParam = params.get('error');
      if (errParam) {
        if (/invalid login credentials/i.test(errParam)) {
          setError(
            'E-mail ou senha incorretos. Se você sempre entrou pelo Google, acesse primeiro no PC em Configurações → Senha de Acesso para definir sua senha.'
          );
        } else if (errParam === 'missing_credentials') {
          setError('Preencha e-mail e senha.');
        } else if (errParam === 'auth_failed') {
          setError('Não foi possível autenticar. Tente novamente.');
        } else {
          setError(errParam);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  async function handleGoogleLogin() {
    try {
      setLoading(true);
      setError(null);
      setInfoMsg(null);
      const supabase = createClient();
      const { error: authError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (authError) throw authError;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao conectar com o Google.');
      setLoading(false);
    }
  }

  async function handleOtpLogin(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Digite seu e-mail.');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setInfoMsg(null);
      const supabase = createClient();
      const { error: otpErr } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (otpErr) throw otpErr;
      setInfoMsg(
        'Enviamos um link de acesso para o seu e-mail! Abra o link no navegador do dispositivo para entrar na mesma conta.'
      );
      setLoading(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar o link.');
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-page)] text-[var(--text-main)]">
      <div className="w-full max-w-sm card-surface rounded-3xl p-7 sm:p-9 text-center space-y-6 animate-pop-in">
        <div className="space-y-3">
          <img
            src="/logo-studyflow.png"
            alt="StudyFlow"
            className="h-12 sm:h-14 mx-auto object-contain dark:hidden"
          />
          <img
            src="/logo-studyflow-dark.png"
            alt="StudyFlow"
            className="h-12 sm:h-14 mx-auto object-contain hidden dark:block"
          />
          <p className="text-sm text-muted-theme leading-relaxed">
            Organize seus estudos em um só lugar, sincronizado no PC, iPad e celular.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-xs text-left leading-relaxed">
            {error}
          </div>
        )}

        {infoMsg && (
          <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs text-left leading-relaxed">
            {infoMsg}
          </div>
        )}

        {mode === 'password' ? (
          <form
            action="/api/auth/login"
            method="POST"
            onSubmit={() => setLoading(true)}
            className="space-y-3 text-left"
          >
            <div>
              <label className="block text-[11px] font-bold text-muted-theme mb-1">
                E-mail da conta
              </label>
              <input
                type="email"
                name="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                className="w-full rounded-xl subtle-surface border border-theme px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-muted-theme mb-1">
                Senha
              </label>
              <input
                type="password"
                name="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Sua senha definida em Configurações"
                className="w-full rounded-xl subtle-surface border border-theme px-3.5 py-2.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-sm transition disabled:opacity-60 shadow-sm"
            >
              {loading ? 'Entrando...' : 'Entrar com E-mail e Senha'}
            </button>

            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  setMode('otp');
                  setError(null);
                  setInfoMsg(null);
                }}
                className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
              >
                Prefiro receber um link de acesso por e-mail
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleOtpLogin} className="space-y-3 text-left">
            <div>
              <label className="block text-[11px] font-bold text-muted-theme mb-1">
                E-mail da conta
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                className="w-full rounded-xl subtle-surface border border-theme px-3.5 py-2.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-sm transition disabled:opacity-60 shadow-sm"
            >
              {loading ? 'Enviando...' : 'Enviar link de acesso no E-mail'}
            </button>

            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  setMode('password');
                  setError(null);
                  setInfoMsg(null);
                }}
                className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
              >
                Voltar para login com senha
              </button>
            </div>
          </form>
        )}

        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-[var(--border-main)]" />
          <span className="text-[11px] font-semibold text-muted-theme uppercase">ou</span>
          <div className="h-px flex-1 bg-[var(--border-main)]" />
        </div>

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="w-full flex items-center justify-center gap-3 py-3 px-5 rounded-2xl subtle-surface border border-theme hover:border-teal-500/50 font-semibold text-sm transition disabled:opacity-60"
        >
          <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
          </span>
          Continuar com Google
        </button>

        <p className="text-[11px] text-muted-theme">
          Concursos · Faculdade · Escola · Certificações · Estudo livre
        </p>
      </div>
    </div>
  );
}
