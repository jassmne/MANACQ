import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FlaskConical,
  Mail,
  Lock,
  User as UserIcon,
  IdCard,
  Building2,
  KeyRound,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  GraduationCap,
  BookOpen,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  CHMSU_COLLEGES_DEPARTMENTS,
  CHMSU_PROGRAM_GROUPS,
  YEAR_LEVELS,
  SECTIONS,
  getCollegeForProgram,
} from '../lib/chmsuOptions';

type TabMode = 'login' | 'register' | 'reset' | 'google_complete';

interface GoogleProfileDraft {
  email: string;
  full_name: string;
  picture?: string | null;
  is_chmsu_email: boolean;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
            ux_mode?: 'popup' | 'redirect';
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              width?: number | string;
              logo_alignment?: 'left' | 'center';
              locale?: string;
            }
          ) => void;
        };
      };
    };
  }
}

const GoogleLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

export const AuthPage: React.FC = () => {
  const { loginWithToken, sessionNotice, clearSessionNotice } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState<TabMode>('login');
  const [verifyStep, setVerifyStep] = useState(false);
  const [resetOtpSent, setResetOtpSent] = useState(false);

  // Registration role (ONLY in Register & Google Complete — NOT in Sign In!)
  const [regRole, setRegRole] = useState<'student' | 'instructor'>('student');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // Register / Google Complete fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [studentId, setStudentId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [program, setProgram] = useState('');
  const [yearLevel, setYearLevel] = useState('1');
  const [section, setSection] = useState('A');
  const [department, setDepartment] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // OTP / Reset fields
  const [pendingEmail, setPendingEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Google Sign-In state
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [googleBtnReady, setGoogleBtnReady] = useState(false);
  const [googleOnboardingToken, setGoogleOnboardingToken] = useState<string | null>(null);
  const [googleProfile, setGoogleProfile] = useState<GoogleProfileDraft | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const resetMessages = useCallback(() => {
    setError(null);
    setSuccess(null);
    clearSessionNotice();
  }, [clearSessionNotice]);

  const switchTab = (next: TabMode) => {
    resetMessages();
    setVerifyStep(false);
    setResetOtpSent(false);
    setOtpCode('');
    setTab(next);
  };

  // Load Google Client ID from backend config
  useEffect(() => {
    let active = true;
    apiRequest('/api/auth/config')
      .then((cfg) => {
        if (!active) return;
        if (cfg?.google_enabled && cfg?.google_client_id) {
          setGoogleClientId(cfg.google_client_id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Handle Google Identity Services credential callback (1-click sign-in, no code needed!)
  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      resetMessages();
      setSubmitting(true);
      try {
        const data = await apiRequest('/api/auth/google', {
          method: 'POST',
          body: JSON.stringify({ credential }),
        });

        if (data.needs_profile && data.onboarding_token && data.profile) {
          setGoogleOnboardingToken(data.onboarding_token);
          setGoogleProfile(data.profile);
          setFullName(data.profile.full_name || '');
          setRegRole(data.profile.is_chmsu_email ? 'instructor' : 'student');
          setSuccess(data.message);
          setTab('google_complete');
        } else if (data.token && data.user) {
          await loginWithToken(data.token, data.user);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      } finally {
        setSubmitting(false);
      }
    },
    [loginWithToken, resetMessages]
  );

  // Render official 1-click Google Account Chooser button on Sign In tab
  useEffect(() => {
    if (!googleClientId || tab !== 'login' || verifyStep) return;

    let cancelled = false;
    let attempts = 0;

    const tryRender = () => {
      if (cancelled) return;
      const gsi = window.google?.accounts?.id;
      const container = googleBtnRef.current;
      if (gsi && container) {
        container.innerHTML = '';
        gsi.initialize({
          client_id: googleClientId,
          callback: (resp) => {
            if (resp?.credential) {
              handleGoogleCredential(resp.credential);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
          ux_mode: 'popup',
        });
        const targetWidth = Math.min(400, Math.max(260, container.offsetWidth || 380));
        gsi.renderButton(container, {
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          width: targetWidth,
          logo_alignment: 'center',
          locale: 'en',
        });
        setGoogleBtnReady(true);
        return;
      }
      if (attempts < 35) {
        attempts++;
        window.setTimeout(tryRender, 200);
      }
    };

    tryRender();
    return () => {
      cancelled = true;
    };
  }, [googleClientId, tab, verifyStep, handleGoogleCredential]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      await loginWithToken(data.token, data.user);
    } catch (err) {
      if (err instanceof ApiError && err.data?.requires_verification) {
        setPendingEmail(err.data.email);
        setVerifyStep(true);
        setSuccess(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Login failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteGoogleProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      const programSection = regRole === 'student' ? `${program} ${yearLevel}-${section}` : undefined;
      const data = await apiRequest('/api/auth/google/complete', {
        method: 'POST',
        body: JSON.stringify({
          onboarding_token: googleOnboardingToken,
          role: regRole,
          full_name: fullName,
          student_id: regRole === 'student' ? studentId : undefined,
          program_section: programSection,
          employee_id: regRole === 'instructor' ? employeeId : undefined,
          department: regRole === 'instructor' ? department : undefined,
        }),
      });
      await loginWithToken(data.token, data.user);
      if (data.user?.role === 'instructor') {
        navigate('/instructor/schedules?onboarding=1', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete your CHMSU profile.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      const programSection = regRole === 'student' ? `${program} ${yearLevel}-${section}` : undefined;
      const data = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          role: regRole,
          full_name: fullName,
          email,
          password: regPassword,
          student_id: regRole === 'student' ? studentId : undefined,
          program_section: programSection,
          employee_id: regRole === 'instructor' ? employeeId : undefined,
          department: regRole === 'instructor' ? department : undefined,
        }),
      });
      setPendingEmail(data.email);
      setSuccess(data.message);
      setVerifyStep(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      const data = await apiRequest('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email: pendingEmail, code: otpCode }),
      });
      await loginWithToken(data.token, data.user);
      if (data.user?.role === 'instructor') {
        navigate('/instructor/schedules?onboarding=1', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async (purpose: 'verify_email' | 'reset_password') => {
    resetMessages();
    try {
      const data = await apiRequest('/api/auth/resend-otp', {
        method: 'POST',
        body: JSON.stringify({ email: pendingEmail, purpose }),
      });
      setSuccess(data.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend OTP.');
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      const data = await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: pendingEmail }),
      });
      setSuccess(data.message);
      setResetOtpSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not initiate password reset.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      const data = await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email: pendingEmail, code: otpCode, new_password: newPassword }),
      });
      setSuccess(data.message);
      setOtpCode('');
      setNewPassword('');
      setResetOtpSent(false);
      setTab('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const isSignInFamily = (tab === 'login' || tab === 'reset' || tab === 'google_complete') && !verifyStep;

  return (
    <div className="min-h-screen bg-[#f4f8ff] flex flex-col items-center justify-center px-4 py-10">
      {/* Top Centered CHMSU Brand Header */}
      <div className="text-center mb-6">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-50 border border-sky-200 text-sky-500 flex items-center justify-center shadow-xs mb-3.5">
          <FlaskConical className="w-6 h-6" />
        </div>
        <div className="text-xs font-bold uppercase tracking-[0.12em] text-sky-500">
          Carlos Hilado Memorial State University
        </div>
        <h1 className="text-2xl sm:text-[26px] font-extrabold text-slate-900 tracking-tight mt-1">
          Laboratory Inventory &amp; Borrowing System
        </h1>
      </div>

      {/* Centered Segmented 2-Tab Switcher (Sign In | Register) */}
      <div className="w-full max-w-[460px] mb-4">
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-sky-100/60 border border-sky-200/70">
          <button
            type="button"
            onClick={() => switchTab('login')}
            className={`py-2.5 text-sm font-bold rounded-xl transition ${
              isSignInFamily ? 'bg-white text-sky-600 shadow-xs' : 'text-slate-500 hover:text-sky-700'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchTab('register')}
            className={`py-2.5 text-sm font-bold rounded-xl transition ${
              tab === 'register' || verifyStep ? 'bg-white text-sky-600 shadow-xs' : 'text-slate-500 hover:text-sky-700'
            }`}
          >
            Register
          </button>
        </div>
      </div>

      {/* Main White Card */}
      <div className="w-full max-w-[460px] bg-white rounded-3xl shadow-sm border border-sky-100 p-6 sm:p-7">
        {sessionNotice && (
          <div className="mb-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>{sessionNotice}</span>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="mb-4 p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs font-medium flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-sky-600" />
            <span>{success}</span>
          </div>
        )}

        {/* OTP VERIFICATION STEP (AFTER REGISTRATION) */}
        {verifyStep ? (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Verify Your Email</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter the 6-digit OTP code sent to <strong className="text-slate-700">{pendingEmail}</strong>.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">6-Digit OTP Code</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 font-mono text-lg tracking-[0.35em] focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold text-sm transition disabled:opacity-60"
            >
              {submitting ? 'Verifying...' : 'Verify Email & Sign In'}
            </button>
            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => handleResendOtp('verify_email')}
                className="font-semibold text-sky-600 hover:underline"
              >
                Resend OTP
              </button>
              <button
                type="button"
                onClick={() => switchTab('login')}
                className="text-slate-500 hover:text-slate-800"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        ) : tab === 'login' ? (
          /* SIGN IN TAB — Password + 1-Click Google Account Picker (No Code Needed!) */
          <div>
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Student ID, Employee ID, or Email
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. 20240321 or your email"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold text-sm shadow-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="text-center pt-0.5">
                <button
                  type="button"
                  onClick={() => switchTab('reset')}
                  className="text-xs font-medium text-slate-400 hover:text-sky-600 hover:underline transition"
                >
                  Forgot or reset password?
                </button>
              </div>
            </form>

            {/* 1-Click Google / Gmail Account Picker */}
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Or sign in with Gmail
              </span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <div className="flex flex-col items-center">
              <div ref={googleBtnRef} className="w-full flex justify-center min-h-[44px]" />
              {!googleBtnReady && (
                <div className="w-full py-2.5 px-4 rounded-xl border border-slate-200 bg-slate-50 text-slate-400 font-medium text-xs flex items-center justify-center gap-2 -mt-11 pointer-events-none">
                  <GoogleLogo className="w-4 h-4 opacity-70" />
                  <span>Loading Google Sign-In...</span>
                </div>
              )}
              <p className="text-[11px] text-slate-400 mt-2 text-center">
                Choose your Gmail or <span className="font-medium text-slate-500">@chmsu.edu.ph</span> Google account to sign in instantly
              </p>
            </div>
          </div>
        ) : tab === 'google_complete' && googleProfile ? (
          /* COMPLETE CHMSU PROFILE FOR FIRST-TIME GOOGLE SIGN-IN */
          <form onSubmit={handleCompleteGoogleProfile} className="space-y-3.5">
            <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-white border border-sky-200 flex items-center justify-center shrink-0">
                <GoogleLogo className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 truncate">
                  {googleProfile.full_name || 'Google Account'}
                </div>
                <div className="text-[11px] text-sky-700 truncate">{googleProfile.email} • Verified by Google</div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Account Type</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setRegRole('student')}
                  className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-left transition ${
                    regRole === 'student'
                      ? 'border-sky-400 bg-sky-50/80 text-sky-700 ring-2 ring-sky-100'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <GraduationCap className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold">Student</span>
                </button>
                <button
                  type="button"
                  disabled={!googleProfile.is_chmsu_email}
                  onClick={() => setRegRole('instructor')}
                  title={
                    googleProfile.is_chmsu_email
                      ? 'Register as Lab In-charge Instructor'
                      : 'Instructor accounts require a @chmsu.edu.ph Google account'
                  }
                  className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-left transition disabled:opacity-45 disabled:cursor-not-allowed ${
                    regRole === 'instructor'
                      ? 'border-sky-400 bg-sky-50/80 text-sky-700 ring-2 ring-sky-100'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold">Instructor</span>
                </button>
              </div>
              {!googleProfile.is_chmsu_email && (
                <p className="text-[11px] text-slate-400 mt-1">
                  Personal Gmail accounts register as Students. Instructors should sign in with their @chmsu.edu.ph Google account.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Juan Dela Cruz"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                />
              </div>
            </div>

            {regRole === 'student' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Student ID <span className="text-sky-600 font-mono">(8 digits, e.g. 20240321)</span>
                  </label>
                  <div className="relative">
                    <IdCard className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      pattern="\d{8}"
                      maxLength={8}
                      value={studentId}
                      onChange={(e) => setStudentId(e.target.value.replace(/\D/g, ''))}
                      placeholder="20240321"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Program</label>
                  <select
                    required
                    value={program}
                    onChange={(e) => setProgram(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                  >
                    <option value="">Select your CHMSU Program...</option>
                    {CHMSU_PROGRAM_GROUPS.map((group) => (
                      <optgroup key={group.college} label={group.college}>
                        {group.programs.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  {program && (
                    <div className="mt-1.5 px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-sky-800">
                      College Lab Access: <strong>{getCollegeForProgram(program)}</strong>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Year Level</label>
                    <select
                      required
                      value={yearLevel}
                      onChange={(e) => setYearLevel(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:border-sky-400 outline-none"
                    >
                      {YEAR_LEVELS.map((y) => (
                        <option key={y} value={y}>
                          Year {y}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Section</label>
                    <select
                      required
                      value={section}
                      onChange={(e) => setSection(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:border-sky-400 outline-none"
                    >
                      {SECTIONS.map((s) => (
                        <option key={s} value={s}>
                          Section {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Employee ID <span className="text-sky-600 font-mono">(e.g. EMP-2024-015)</span>
                  </label>
                  <div className="relative">
                    <IdCard className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                      placeholder="EMP-2024-015"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">College / Department</label>
                  <select
                    required
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                  >
                    <option value="">Select College / Department...</option>
                    {CHMSU_COLLEGES_DEPARTMENTS.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold text-sm shadow-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {submitting ? 'Setting Up Account...' : 'Complete Setup & Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => switchTab('login')}
                className="text-xs font-medium text-slate-400 hover:text-sky-600 hover:underline"
              >
                Cancel and return to Sign In
              </button>
            </div>
          </form>
        ) : tab === 'register' ? (
          /* REGISTER TAB — with College/Department & Program Dropdowns */
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Account Type</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setRegRole('student')}
                  className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-left transition ${
                    regRole === 'student'
                      ? 'border-sky-400 bg-sky-50/80 text-sky-700 ring-2 ring-sky-100'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <GraduationCap className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold">Student</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRegRole('instructor')}
                  className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-left transition ${
                    regRole === 'instructor'
                      ? 'border-sky-400 bg-sky-50/80 text-sky-700 ring-2 ring-sky-100'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold">Instructor</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Juan Dela Cruz"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                />
              </div>
            </div>

            {regRole === 'student' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Student ID <span className="text-sky-600 font-mono">(8 digits, e.g. 20240321)</span>
                </label>
                <div className="relative">
                  <IdCard className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    pattern="\d{8}"
                    maxLength={8}
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value.replace(/\D/g, ''))}
                    placeholder="20240321"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Employee ID <span className="text-sky-600 font-mono">(e.g. EMP-2024-015)</span>
                </label>
                <div className="relative">
                  <IdCard className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    placeholder="EMP-2024-015"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {regRole === 'instructor' ? (
                  <>
                    CHMSU Email <span className="text-sky-600 font-normal">(@chmsu.edu.ph required)</span>
                  </>
                ) : (
                  <>
                    Email Address <span className="text-slate-400 font-normal">(Any valid email for OTP)</span>
                  </>
                )}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={regRole === 'instructor' ? 'name@chmsu.edu.ph' : 'yourname@gmail.com or name@chmsu.edu.ph'}
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                />
              </div>
            </div>

            {regRole === 'student' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Program</label>
                  <div className="relative">
                    <GraduationCap className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      required
                      value={program}
                      onChange={(e) => setProgram(e.target.value)}
                      className="w-full pl-10 pr-8 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                    >
                      <option value="">Select your CHMSU Program...</option>
                      {CHMSU_PROGRAM_GROUPS.map((group) => (
                        <optgroup key={group.college} label={group.college}>
                          {group.programs.map((p) => (
                            <option key={p.code} value={p.code}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  {program && (
                    <div className="mt-1.5 px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-sky-800">
                      College Lab Access: <strong>{getCollegeForProgram(program)}</strong>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Year Level</label>
                    <select
                      required
                      value={yearLevel}
                      onChange={(e) => setYearLevel(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                    >
                      {YEAR_LEVELS.map((y) => (
                        <option key={y} value={y}>
                          Year {y}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Section</label>
                    <select
                      required
                      value={section}
                      onChange={(e) => setSection(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                    >
                      {SECTIONS.map((s) => (
                        <option key={s} value={s}>
                          Section {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">College / Department</label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    required
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full pl-10 pr-8 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                  >
                    <option value="">Select College / Department...</option>
                    {CHMSU_COLLEGES_DEPARTMENTS.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
                {department && (
                  <div className="mt-1.5 px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-sky-800">
                    Department Lab Access: You will only see and manage laboratories under <strong>{department}</strong>.
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password (min 8 characters)</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold text-sm shadow-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {submitting ? 'Creating Account...' : 'Create Account & Send OTP'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : !resetOtpSent ? (
          /* RESET PASSWORD STEP 1 */
          <form onSubmit={handleForgot} className="space-y-4">
            <p className="text-xs text-slate-500">
              Enter your registered email address to receive a 6-digit password reset OTP.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Registered Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={pendingEmail}
                  onChange={(e) => setPendingEmail(e.target.value)}
                  placeholder="your-registered-email@example.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold text-sm transition disabled:opacity-60"
            >
              {submitting ? 'Sending OTP...' : 'Send Reset OTP'}
            </button>
            <div className="text-center">
              <button
                type="button"
                onClick={() => switchTab('login')}
                className="text-xs font-medium text-slate-400 hover:text-sky-600 hover:underline"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        ) : (
          /* RESET PASSWORD STEP 2 */
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">6-Digit OTP</label>
              <input
                type="text"
                required
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 font-mono tracking-widest text-sm focus:border-sky-400 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">New Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-sky-400 outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold text-sm transition"
            >
              {submitting ? 'Updating Password...' : 'Set New Password'}
            </button>
          </form>
        )}
      </div>

      <p className="text-[11px] text-slate-400 mt-5 text-center">
        CHMSU Self-Service Portal • Students &amp; Lab In-charge Instructors
      </p>
    </div>
  );
};
