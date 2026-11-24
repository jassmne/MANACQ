import React, { useState } from 'react';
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
  ChevronDown,
  ChevronUp,
  GraduationCap,
  BookOpen,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  CHMSU_COLLEGES_DEPARTMENTS,
  CHMSU_PROGRAMS,
  YEAR_LEVELS,
  SECTIONS,
} from '../lib/chmsuOptions';

type TabMode = 'login' | 'register' | 'reset';

export const AuthPage: React.FC = () => {
  const { loginWithToken, sessionNotice, clearSessionNotice } = useAuth();

  const [tab, setTab] = useState<TabMode>('login');
  const [verifyStep, setVerifyStep] = useState(false);
  const [resetOtpSent, setResetOtpSent] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);

  // Registration role (ONLY in Register tab — NOT in Sign In!)
  const [regRole, setRegRole] = useState<'student' | 'instructor'>('student');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // Register fields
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

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const resetMessages = () => {
    setError(null);
    setSuccess(null);
    clearSessionNotice();
  };

  const switchTab = (next: TabMode) => {
    resetMessages();
    setVerifyStep(false);
    setResetOtpSent(false);
    setTab(next);
  };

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

  const quickFillDemo = (id: string) => {
    resetMessages();
    setTab('login');
    setVerifyStep(false);
    setIdentifier(id);
    setPassword('Chmsu@2026');
    setDemoOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#f4f8ff] flex flex-col items-center justify-center px-4 py-10">
      {/* Top Centered CHMSU Brand Header (matching photo layout) */}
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
              (tab === 'login' || tab === 'reset') && !verifyStep
                ? 'bg-white text-sky-600 shadow-xs'
                : 'text-slate-500 hover:text-sky-700'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchTab('register')}
            className={`py-2.5 text-sm font-bold rounded-xl transition ${
              tab === 'register' || verifyStep
                ? 'bg-white text-sky-600 shadow-xs'
                : 'text-slate-500 hover:text-sky-700'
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

        {/* OTP VERIFICATION STEP */}
        {verifyStep ? (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Verify CHMSU Email</h2>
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
          /* SIGN IN TAB — NO SELECT ROLE (auto-detects Student or Instructor!) */
          <div>
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Student ID, Employee ID, or CHMSU Email
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. 20240321 or name@chmsu.edu.ph"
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

            {/* Collapsible Test Accounts (Quick Fill) — just like the photo */}
            <div className="mt-5 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDemoOpen((o) => !o)}
                className="w-full flex items-center justify-between text-xs font-semibold text-slate-500 hover:text-sky-600 transition"
              >
                <span>Test Accounts (Quick Fill)</span>
                {demoOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>

              {demoOpen && (
                <div className="mt-3 space-y-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => quickFillDemo('20240321')}
                    className="w-full text-left px-3 py-2 rounded-xl bg-sky-50/70 hover:bg-sky-100/80 border border-sky-100 flex items-center justify-between transition"
                  >
                    <span className="font-semibold text-slate-700">Sample Student A (Demo)</span>
                    <span className="font-mono font-bold text-sky-600">20240321</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => quickFillDemo('20230452')}
                    className="w-full text-left px-3 py-2 rounded-xl bg-sky-50/70 hover:bg-sky-100/80 border border-sky-100 flex items-center justify-between transition"
                  >
                    <span className="font-semibold text-slate-700">Sample Student C (Restricted Demo)</span>
                    <span className="font-mono font-bold text-rose-600">20230452</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => quickFillDemo('EMP-2021-014')}
                    className="w-full text-left px-3 py-2 rounded-xl bg-sky-50/70 hover:bg-sky-100/80 border border-sky-100 flex items-center justify-between transition"
                  >
                    <span className="font-semibold text-slate-700">Sample Instructor A (Demo)</span>
                    <span className="font-mono font-bold text-sky-600">EMP-2021-014</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => quickFillDemo('EMP-2022-039')}
                    className="w-full text-left px-3 py-2 rounded-xl bg-sky-50/70 hover:bg-sky-100/80 border border-sky-100 flex items-center justify-between transition"
                  >
                    <span className="font-semibold text-slate-700">Sample Instructor B (Demo)</span>
                    <span className="font-mono font-bold text-sky-600">EMP-2022-039</span>
                  </button>
                  <p className="text-[11px] text-slate-400 text-center pt-1">
                    Demo password: <code className="text-slate-600 font-semibold">Chmsu@2026</code>
                  </p>
                </div>
              )}
            </div>
          </div>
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">CHMSU Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@chmsu.edu.ph"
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
                      {CHMSU_PROGRAMS.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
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
              Enter your registered CHMSU email address to receive a 6-digit password reset OTP.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">CHMSU Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={pendingEmail}
                  onChange={(e) => setPendingEmail(e.target.value)}
                  placeholder="name@chmsu.edu.ph"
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
