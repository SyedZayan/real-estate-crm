'use client';
import EmailCode from '@/components/team/EmailCode';
import { apiRequest, ApiClientError, workspace } from '@/lib/api/client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { crmService } from '@/lib/crm-service';
import { registrationDefaults } from '@/lib/registration-link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { BrandLogo } from '@/components/layout/BrandLogo';
import {
  Lock,
  Mail,
  ArrowRight,
  KeyRound,
  TrendingUp,
  Layers,
  Building,
  UserPlus,
  Eye,
  EyeOff,
  User,
  Phone,
} from 'lucide-react';
import { toast } from 'sonner';

type AuthMode = 'signin' | 'signup';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>('signin');

  // Sign In fields
  const [signInEmail, setSignInEmail] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [showSignInPassword, setShowSignInPassword] = useState(false);

  // Sign Up fields
  const [signUpFullName, setSignUpFullName] = useState('');
  const [signUpEmail, setSignUpEmail] = useState('');
  const [signUpPhone, setSignUpPhone] = useState('');
  const [signUpPassword, setSignUpPassword] = useState('');
  const [signUpConfirmPassword, setSignUpConfirmPassword] = useState('');
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);

  const [delivery, setDelivery] = useState<{ local: boolean; email: string }>();
  const [mfa, setMfa] = useState(''),
    [reset, setReset] = useState(
      () =>
        typeof window !== 'undefined' && new URLSearchParams(location.search).get('setup') === '1',
    );
  const [notice, setNotice] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(location.search).has('registered')
      ? 'Your request is with your director. Sign in once they approve it.'
      : '',
  );
  const [issue, setIssue] = useState('');
  const office = workspace();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // If already logged in, redirect to dashboard
    if (crmService.isAuthenticated()) {
      router.replace('/');
    } else if (new URLSearchParams(window.location.search).get('mode') === 'signup') {
      const defaults = registrationDefaults(window.location.hash);
      queueMicrotask(() => {
        setMode('signup');
        if (defaults) {
          setSignUpFullName(defaults.name);
          setSignUpEmail(defaults.email);
          window.history.replaceState(
            window.history.state,
            '',
            window.location.pathname + window.location.search,
          );
        }
      });
    }
  }, [router]);

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssue('');
    setNotice('');
    if (!signInEmail.trim()) {
      toast.error('Please enter your email address');
      return;
    }
    if (!signInPassword) {
      toast.error('Please enter your password');
      return;
    }
    setLoading(true);
    try {
      const user = await crmService.loginWithCredentials(
        signInEmail.trim(),
        signInPassword,
        mfa ? String(new FormData(e.currentTarget as HTMLFormElement).get('factor')) : undefined,
      );
      try {
        localStorage.setItem('nest-last-office', office);
      } catch {}
      toast.success(`Welcome back, ${user.full_name}!`);
      router.push(
        new URLSearchParams(location.search).has('welcome') && user.role === 'admin'
          ? '/company'
          : '/',
      );
    } catch (err: unknown) {
      if (err instanceof ApiClientError && err.code?.startsWith('MFA_')) {
        setMfa(err.code);
        if (!mfa) return;
      }
      const message = err instanceof Error ? err.message : 'Invalid credentials';
      setIssue(message);
    } finally {
      setLoading(false);
    }
  };

  async function sendCode(address: string, purpose: 'reset' | 'staff') {
    const email = address.trim();
    const response = await apiRequest<{ local: boolean }>('/auth/code', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ email, purpose }),
    });
    setDelivery({ email, local: response.local });
  }

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssue('');
    setNotice('');

    if (!signUpFullName.trim()) {
      toast.error('Please enter your full name');
      return;
    }
    if (!signUpEmail.trim()) {
      toast.error('Please enter your work email');
      return;
    }
    if (!signUpPassword || signUpPassword.length < 8) {
      toast.error('Password must be at least 8 characters long');
      return;
    }
    if (signUpPassword !== signUpConfirmPassword) {
      toast.error('Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      if (!delivery) return await sendCode(signUpEmail, 'staff');
      await crmService.signUpWithCredentials({
        code: String(new FormData(e.currentTarget as HTMLFormElement).get('verification')),
        fullName: signUpFullName.trim(),
        email: signUpEmail.trim(),
        password: signUpPassword,
        phone: signUpPhone.trim() || undefined,
      });

      setMode('signin');
      setSignInEmail(signUpEmail.trim());
      setSignInPassword('');
      setSignUpPassword('');
      setSignUpConfirmPassword('');
      setDelivery(undefined);
      setNotice('Your request is with your director. Sign in once they approve it.');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Registration failed';
      setIssue(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-background">
      {/* Left side: Executive Brand Showcase */}
      <div className="relative lg:w-1/2 flex flex-col justify-between p-5 lg:p-14 bg-[#091a2b] text-[#f1f3f4] overflow-hidden">
        {/* Subtle Ambient background tints */}
        <div className="absolute top-0 right-0 -mr-20 -mt-20 w-96 h-96 bg-[#005163]/25 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -ml-20 -mb-20 w-80 h-80 bg-[#3b4876]/20 rounded-full blur-3xl pointer-events-none" />

        {/* Top bar with brand */}
        <div className="relative z-10 flex items-center justify-between">
          <BrandLogo size={40} tagline="Your deals, perfectly organized." lightText={true} />
          <ThemeToggle />
        </div>

        {/* Middle marketing & features hero */}
        <div className="relative z-10 hidden lg:block max-w-lg space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#172a3d] border border-[#1f3549] text-xs font-semibold text-[#f1f3f4]">
            <Building className="h-3.5 w-3.5 text-[#005163]" /> Professional Real Estate Workspace
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-[#f1f3f4] leading-[1.15]">
            Close more. Manage less.
          </h1>

          <p className="text-sm sm:text-base text-[#a8aeaf] leading-relaxed font-normal">
            A reliable partner for real estate sales teams, ensuring more closed deals, streamlined
            pipelines, and zero missed follow-ups.
          </p>

          {/* Value cards */}
          <div className="grid grid-cols-2 gap-3 pt-2">
            <div className="p-3.5 rounded-2xl bg-[#172a3d]/70 border border-[#1f3549] space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#f1f3f4]">
                <Layers className="h-4 w-4 text-[#005163]" /> Multi-Tower Inventory
              </div>
              <p className="text-[11px] text-[#a8aeaf] leading-snug">
                Organized floor plans, unit status, and pricing at a glance.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#172a3d]/70 border border-[#1f3549] space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#f1f3f4]">
                <TrendingUp className="h-4 w-4 text-emerald-400" /> 7-Stage Pipeline
              </div>
              <p className="text-[11px] text-[#a8aeaf] leading-snug">
                Clear stages from initial contact to successful booking.
              </p>
            </div>
          </div>
        </div>

        {/* Bottom footer credit */}
        <div className="relative z-10 hidden lg:flex items-center justify-between text-xs text-[#a8aeaf] border-t border-[#1f3549] pt-4">
          <span>Enterprise Real Estate Suite</span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Secure Workspace
          </span>
        </div>
      </div>

      {/* Right side: Modern Sign-In / Sign-Up Card */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-10 lg:p-14 bg-muted/20">
        <div className="w-full max-w-md space-y-6">
          {/* Header & Mode Switcher Tabs */}
          <div className="space-y-4">
            <div className="text-left space-y-1.5">
              <h2 className="text-2xl font-bold tracking-tight text-foreground">
                {delivery
                  ? 'Check your email'
                  : reset
                    ? 'Set your password'
                    : mode === 'signin'
                      ? 'Sign in to NestCRM'
                      : 'Join your team'}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {delivery
                  ? 'Enter the verification code below.'
                  : reset
                    ? 'Start with the email your company uses for this office.'
                    : mode === 'signin'
                      ? 'Use your work email and password.'
                      : 'Your director will review your request before you can sign in.'}
              </p>
            </div>

            <details className="group rounded-xl border bg-card text-sm">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-3">
                <span className="break-all font-medium">
                  {office === 'main'
                    ? 'Default office'
                    : office === '_invalid'
                      ? 'Check your company link'
                      : 'Signing in to ' + office}
                </span>
                <span className="text-xs font-semibold text-primary">Change office</span>
              </summary>
              <form
                className="space-y-3 border-t p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const address = String(new FormData(e.currentTarget).get('office')).trim();
                  let code = address.toLowerCase();
                  try {
                    const link = new URL(address);
                    code =
                      link.origin === location.origin && link.pathname === '/login' && !link.hash
                        ? (link.searchParams.get('w') ?? 'main')
                        : '';
                  } catch {}
                  if (!/^[a-z][a-z0-9-]{2,31}$/.test(code)) {
                    setIssue(
                      'Enter your office code or paste the sign-in link from your director.',
                    );
                    return;
                  }
                  location.assign('/login?w=' + code + (mode === 'signup' ? '&mode=signup' : ''));
                }}
              >
                <label htmlFor="workspace" className="block text-xs">
                  Paste the team sign-in link or enter your office code.
                </label>
                <Input
                  required
                  name="office"
                  id="workspace"
                  placeholder="Company link or code"
                  autoComplete="off"
                />
                <div className="flex items-center justify-between">
                  <a href="/login?w=main" className="text-xs font-medium text-primary">
                    Use default office
                  </a>
                  <Button type="submit" size="sm">
                    Switch office
                  </Button>
                </div>
              </form>
            </details>
            {notice && (
              <p role="status" className="rounded-xl bg-primary/10 p-3 text-sm">
                {notice}
              </p>
            )}
            {issue && (
              <p role="alert" className="text-sm text-destructive">
                {issue}
              </p>
            )}
          </div>
          {/* ===================== SIGN IN VIEW ===================== */}
          {mode === 'signin' ? (
            <div className="space-y-6">
              {/* Form */}
              {reset ? (
                <form
                  className="space-y-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setLoading(true);
                    const data = new FormData(e.currentTarget);
                    try {
                      setIssue('');
                      if (!delivery) return await sendCode(signInEmail, 'reset');
                      await apiRequest('/auth/reset', {
                        method: 'POST',
                        auth: false,
                        body: JSON.stringify({
                          email: signInEmail,
                          password: data.get('newPassword'),
                          code: data.get('verification'),
                        }),
                      });
                      setDelivery(undefined);
                      setReset(false);
                      setSignInPassword('');
                      setIssue('');
                      setNotice('Password saved. Sign in with your new password.');
                    } catch (err) {
                      setIssue(err instanceof Error ? err.message : 'Try again.');
                    } finally {
                      setLoading(false);
                    }
                  }}
                >
                  {!delivery ? (
                    <>
                      <Input
                        required
                        type="email"
                        autoComplete="email"
                        aria-label="Work email"
                        placeholder="Work email"
                        value={signInEmail}
                        onChange={(e) => {
                          setMfa('');
                          setSignInEmail(e.target.value);
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <EmailCode
                        {...delivery}
                        edit={() => {
                          setIssue('');
                          setDelivery(undefined);
                        }}
                      />
                      <Label htmlFor="newPassword">New password</Label>
                      <Input
                        required
                        id="newPassword"
                        name="newPassword"
                        type="password"
                        autoComplete="new-password"
                        minLength={14}
                        maxLength={128}
                        placeholder="New password · 14 characters minimum"
                      />
                    </>
                  )}
                  <Button disabled={loading} type="submit">
                    {loading ? 'Please wait…' : delivery ? 'Save password' : 'Send code'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setReset(false);
                      setIssue('');
                      setDelivery(undefined);
                    }}
                  >
                    Cancel
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleSignInSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="signin-email" className="text-xs font-medium text-foreground">
                      Work Email Address
                    </Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signin-email"
                        type="email"
                        value={signInEmail}
                        autoComplete="username"
                        onChange={(e) => {
                          setMfa('');
                          setSignInEmail(e.target.value);
                        }}
                        placeholder="e.g. sarah@nestcrm.com"
                        className="pl-9 h-10 text-sm bg-card rounded-xl border-border"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label
                        htmlFor="signin-password"
                        className="text-xs font-medium text-foreground"
                      >
                        Password
                      </Label>
                      <button
                        type="button"
                        className="text-xs font-medium text-primary"
                        onClick={() => {
                          setMfa('');
                          setIssue('');
                          setReset(true);
                        }}
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signin-password"
                        type={showSignInPassword ? 'text' : 'password'}
                        value={signInPassword}
                        autoComplete="current-password"
                        onChange={(e) => {
                          setMfa('');
                          setSignInPassword(e.target.value);
                        }}
                        placeholder="Enter your account password"
                        className="pl-9 pr-10 h-10 text-sm bg-card rounded-xl border-border"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignInPassword(!showSignInPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition"
                        aria-label="Show or hide password"
                      >
                        {showSignInPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  {mfa && (
                    <label className="block space-y-2 rounded-xl border bg-card p-3 text-sm">
                      <span>
                        {mfa === 'MFA_EMAIL'
                          ? 'Enter the 8-digit code sent to ' + signInEmail
                          : 'Open your authenticator app and enter your current code, or use a recovery code.'}
                      </span>
                      <Input
                        name="factor"
                        required
                        autoComplete="one-time-code"
                        placeholder={
                          mfa === 'MFA_EMAIL'
                            ? '8-digit code from email'
                            : 'Authenticator or recovery code'
                        }
                        autoFocus
                      />
                    </label>
                  )}

                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-xl text-sm font-semibold shadow-md shadow-primary/20 gap-2 cursor-pointer bg-primary text-primary-foreground hover:bg-primary/90"
                  >
                    <KeyRound className="h-4 w-4" />
                    {loading ? 'Signing in…' : mfa ? 'Verify and sign in' : 'Sign in'}
                    <ArrowRight className="h-4 w-4 ml-auto" />
                  </Button>
                </form>
              )}
            </div>
          ) : (
            /* ===================== SIGN UP VIEW ===================== */
            <form onSubmit={handleSignUpSubmit} className="space-y-4">
              {!delivery ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="signup-name" className="text-xs font-medium text-foreground">
                      Full Name
                    </Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-name"
                        autoComplete="name"
                        minLength={2}
                        maxLength={100}
                        type="text"
                        value={signUpFullName}
                        onChange={(e) => setSignUpFullName(e.target.value)}
                        placeholder="e.g. Alex Morgan"
                        className="pl-9 h-10 text-sm bg-card rounded-xl border-border"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="signup-email" className="text-xs font-medium text-foreground">
                      Work Email Address
                    </Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-email"
                        autoComplete="email"
                        type="email"
                        value={signUpEmail}
                        onChange={(e) => setSignUpEmail(e.target.value)}
                        placeholder="alex@company.com"
                        className="pl-9 h-10 text-sm bg-card rounded-xl border-border"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="signup-phone" className="text-xs font-medium text-foreground">
                      Phone / Mobile (Optional)
                    </Label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-phone"
                        type="tel"
                        value={signUpPhone}
                        onChange={(e) => setSignUpPhone(e.target.value)}
                        autoComplete="tel"
                        maxLength={30}
                        placeholder="Your phone number"
                        className="pl-9 h-10 text-sm bg-card rounded-xl border-border"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label
                      htmlFor="signup-password"
                      className="text-xs font-medium text-foreground"
                    >
                      Password (min 6 characters)
                    </Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-password"
                        type={showSignUpPassword ? 'text' : 'password'}
                        value={signUpPassword}
                        onChange={(e) => setSignUpPassword(e.target.value)}
                        minLength={8}
                        maxLength={128}
                        autoComplete="new-password"
                        placeholder="At least 8 characters"
                        className="pl-9 pr-10 h-10 text-sm bg-card rounded-xl border-border"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignUpPassword(!showSignUpPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition"
                        aria-label="Show or hide password"
                      >
                        {showSignUpPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label
                      htmlFor="signup-confirm-password"
                      className="text-xs font-medium text-foreground"
                    >
                      Confirm Password
                    </Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-confirm-password"
                        autoComplete="new-password"
                        type={showSignUpPassword ? 'text' : 'password'}
                        value={signUpConfirmPassword}
                        onChange={(e) => setSignUpConfirmPassword(e.target.value)}
                        placeholder="Confirm your password"
                        className="pl-9 h-10 text-sm bg-card rounded-xl border-border"
                        required
                      />
                    </div>
                  </div>
                </>
              ) : (
                <EmailCode
                  {...delivery}
                  edit={() => {
                    setDelivery(undefined);
                    setIssue('');
                  }}
                />
              )}

              <Button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl text-sm font-semibold shadow-md shadow-primary/20 gap-2 cursor-pointer bg-primary text-primary-foreground hover:bg-primary/90 mt-2"
              >
                <UserPlus className="h-4 w-4" />
                {loading ? 'Please wait…' : delivery ? 'Verify and request access' : 'Send code'}
                <ArrowRight className="h-4 w-4 ml-auto" />
              </Button>
            </form>
          )}

          {!reset && (
            <div className="space-y-3 border-t pt-5 text-sm text-muted-foreground">
              <p>
                {mode === 'signin' ? 'Joining an existing team? ' : 'Already have an account? '}
                <button
                  className="font-semibold text-primary"
                  type="button"
                  onClick={() => {
                    setDelivery(undefined);
                    setMode(mode === 'signin' ? 'signup' : 'signin');
                    setIssue('');
                    setNotice('');
                    setMfa('');
                  }}
                >
                  {mode === 'signin' ? 'Request access' : 'Sign in'}
                </button>
              </p>
              <p>
                Setting up a business?{' '}
                <a className="font-semibold text-primary" href="/register">
                  Register a company
                </a>
              </p>
              <a className="inline-block text-xs font-medium text-primary" href="/portal">
                Customer portal →
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
