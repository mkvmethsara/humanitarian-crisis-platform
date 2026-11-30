import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import axios from 'axios';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

type PadlockState = 'locked' | 'verifying' | 'success' | 'error';

const labelClasses = 'block text-xs font-normal text-slate-400 mb-1.5 ml-3';
const inputClasses =
  'w-full rounded-full border border-slate-700/70 bg-slate-950/55 px-4 py-3 text-sm font-normal text-slate-100 placeholder-slate-500 transition-all duration-200 focus:border-teal-400/80 focus:bg-slate-950/80 focus:outline-none focus:ring-4 focus:ring-teal-500/15';
const wrongCodeMessage = 'This OTP is wrong. Please check the code and try again.';
const expiredCodeMessage = 'This OTP has expired. Please click Resend Code to get a new one.';

function getEmailFromState(state: unknown): string {
  if (state && typeof state === 'object' && 'email' in state && typeof state.email === 'string') {
    return state.email;
  }
  return '';
}

function maskEmail(email: string): string {
  const separator = email.lastIndexOf('@');
  if (separator <= 0) return email;
  const localPart = email.slice(0, separator);
  const maskedLocalPart =
    localPart.length === 1
      ? '*'
      : localPart.length === 2
        ? `${localPart[0]}*`
        : `${localPart[0]}${'*'.repeat(localPart.length - 2)}${localPart.at(-1)}`;
  return `${maskedLocalPart}${email.slice(separator)}`;
}

function PasswordVisibilityIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg className='h-4 w-4' viewBox='0 0 24 24' fill='none' stroke='currentColor' aria-hidden='true'>
      <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='1.8' d='M2.25 12s3.75-7 9.75-7 9.75 7 9.75 7-3.75 7-9.75 7-9.75-7-9.75-7z' />
      <circle cx='12' cy='12' r='3' strokeWidth='1.8' />
    </svg>
  ) : (
    <svg className='h-4 w-4' viewBox='0 0 24 24' fill='none' stroke='currentColor' aria-hidden='true'>
      <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='1.8' d='M3 3l18 18M10.58 10.58A2 2 0 0012 14a2 2 0 001.42-.58M9.88 4.24A10.8 10.8 0 0112 4c5.5 0 9 7 9 7a15.1 15.1 0 01-2.08 3.14M6.61 6.61C4.5 8.18 3 11 3 11s3.5 7 9 7c1.06 0 2.04-.26 2.94-.68' />
    </svg>
  );
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback;
  const responseData = error.response?.data;
  const responseMessage =
    typeof responseData === 'string'
      ? responseData
      : responseData && typeof responseData === 'object' && 'message' in responseData
        ? String(responseData.message)
        : null;
  return responseMessage || fallback;
}

export default function ForgotPassword() {
  const location = useLocation();
  const navigate = useNavigate();
  const emailFromLogin = getEmailFromState(location.state);
  const searchParams = new URLSearchParams(location.search);
  const inviteEmail = searchParams.get('email')?.trim() ?? '';
  const isInvitationSetup = searchParams.get('setup') === '1' && Boolean(inviteEmail);
  const inviteExpiry = Number(searchParams.get('expires'));
  const inviteCountdown = isInvitationSetup &&
    Number.isFinite(inviteExpiry)
    ? Math.max(0, Math.ceil(inviteExpiry - Date.now() / 1000))
    : 0;
  const initialEmail = inviteEmail || emailFromLogin;
  const [step, setStep] = useState<1 | 2 | 3>(isInvitationSetup ? 2 : 1);
  const [email, setEmail] = useState(initialEmail);
  const [maskedEmail, setMaskedEmail] = useState(initialEmail ? maskEmail(initialEmail) : '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verificationCode, setVerificationCode] = useState<string[]>(Array(6).fill(''));
  const [padlockState, setPadlockState] = useState<PadlockState>('locked');
  const [resendCountdown, setResendCountdown] = useState(inviteCountdown);
  const [isUsingExistingCode, setIsUsingExistingCode] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const verificationInputs = useRef<Array<HTMLInputElement | null>>([]);
  const verificationInFlight = useRef(false);
  const resendCountdownRef = useRef(inviteCountdown);

  const passwordRules = [
    { label: 'A minimum of 8 characters', met: password.length >= 8 && password.length <= 128 },
    { label: 'Lower and uppercase letters', met: /[a-z]/.test(password) && /[A-Z]/.test(password) },
    { label: 'At least 1 number', met: /[0-9]/.test(password) },
    { label: 'At least 1 symbol', met: /[^A-Za-z0-9]/.test(password) },
  ];
  const metPasswordRules = passwordRules.filter((rule) => rule.met).length;
  const passwordStrength =
    password.length < 8 || metPasswordRules <= 2
      ? 'Weak'
      : metPasswordRules === 3
        ? 'Medium'
        : 'Very Strong';
  const passwordStrengthLabelClasses =
    passwordStrength === 'Weak'
      ? 'text-red-400'
      : passwordStrength === 'Medium'
        ? 'text-amber-400'
        : 'text-emerald-400';
  const passwordStrengthInputClasses =
    password.length === 0
      ? ''
      : passwordStrength === 'Weak'
        ? '!border-red-500 !ring-2 !ring-red-500/25 focus:!border-red-500 focus:!ring-2 focus:!ring-red-500/25'
        : passwordStrength === 'Medium'
          ? '!border-amber-400 !ring-2 !ring-amber-400/25 focus:!border-amber-400 focus:!ring-2 focus:!ring-amber-400/25'
          : '!border-emerald-400 !ring-2 !ring-emerald-400/25 focus:!border-emerald-400 focus:!ring-2 focus:!ring-emerald-400/25';
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  useEffect(() => {
    if (step === 1 || resendCountdown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCountdown((seconds) => {
        const nextSeconds = seconds - 1;
        resendCountdownRef.current = nextSeconds;
        return nextSeconds;
      });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [step, resendCountdown]);

  useEffect(() => {
    if (step !== 2 || isUsingExistingCode || resendCountdown > 0 || padlockState === 'success') return;
    setPadlockState('error');
    setErrorMessage(expiredCodeMessage);
  }, [step, isUsingExistingCode, resendCountdown, padlockState]);

  useEffect(() => {
    if (step !== 2 || padlockState !== 'success') return;
    const timer = window.setTimeout(() => setStep(3), 800);
    return () => window.clearTimeout(timer);
  }, [step, padlockState]);

  useEffect(() => {
    if (
      step !== 2 ||
      !verificationCode.every(Boolean) ||
      padlockState !== 'locked' ||
      verificationInFlight.current
    ) {
      return;
    }

    if (!isUsingExistingCode && resendCountdown <= 0) {
      setPadlockState('error');
      setErrorMessage(expiredCodeMessage);
      return;
    }

    verificationInFlight.current = true;
    setPadlockState('verifying');
    setErrorMessage(null);
    void axiosClient
      .post('/Auth/verify-reset-code', { email: email.trim(), code: verificationCode.join('') })
      .then(() => setPadlockState('success'))
      .catch(() => {
        setPadlockState('error');
        setErrorMessage(resendCountdownRef.current <= 0 ? expiredCodeMessage : wrongCodeMessage);
      })
      .finally(() => {
        verificationInFlight.current = false;
      });
  }, [step, verificationCode, padlockState, resendCountdown, email, isUsingExistingCode]);

  const handleRequestCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);
    setIsUsingExistingCode(false);

    try {
      const response = await axiosClient.post<{ maskedEmail: string }>('/Auth/forgot-password', {
        email: email.trim(),
      });
      setMaskedEmail(response.data.maskedEmail);
      resendCountdownRef.current = 120;
      setResendCountdown(120);
      setVerificationCode(Array(6).fill(''));
      setPadlockState('locked');
      setStep(2);
    } catch (error: unknown) {
      setErrorMessage(getErrorMessage(error, 'Unable to send a reset code right now. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUseExistingCode = () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('Please enter your email address.');
      return;
    }

    setErrorMessage(null);
    setMaskedEmail(maskEmail(trimmedEmail));
    setVerificationCode(Array(6).fill(''));
    setPadlockState('locked');
    setIsUsingExistingCode(true);
    setStep(2);
    window.requestAnimationFrame(() => verificationInputs.current[0]?.focus());
  };

  const handleResendCode = async () => {
    setErrorMessage(null);
    setVerificationCode(Array(6).fill(''));
    setPadlockState('locked');
    verificationInFlight.current = false;
    setIsResending(true);

    try {
      const response = await axiosClient.post<{ maskedEmail: string }>('/Auth/forgot-password', {
        email: email.trim(),
      });
      setMaskedEmail(response.data.maskedEmail);
      setIsUsingExistingCode(false);
      resendCountdownRef.current = 120;
      setResendCountdown(120);
      setPadlockState('locked');
      window.requestAnimationFrame(() => verificationInputs.current[0]?.focus());
    } catch (error: unknown) {
      setErrorMessage(getErrorMessage(error, 'Unable to resend the code. Please try again.'));
    } finally {
      setIsResending(false);
    }
  };

  const handleResetPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!isUsingExistingCode && resendCountdownRef.current <= 0) {
      setStep(2);
      setPadlockState('error');
      setErrorMessage(expiredCodeMessage);
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match');
      return;
    }
    if (passwordRules.some((rule) => !rule.met)) {
      setErrorMessage('Your password must meet all 4 password requirements.');
      return;
    }

    setIsSubmitting(true);
    try {
      await axiosClient.post('/Auth/reset-password', {
        email: email.trim(),
        code: verificationCode.join(''),
        newPassword: password,
      });
      navigate('/login', { replace: true, state: { passwordResetSuccess: true } });
    } catch (error: unknown) {
      const message = getErrorMessage(error, 'Unable to reset your password. Please try again.');
      if (message.toLowerCase().includes('reset code')) {
        setStep(2);
        setPadlockState('error');
      }
      setErrorMessage(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateVerificationCode = (index: number, value: string) => {
    const digits = value.replace(/\D/g, '');
    if (value && !digits) return;

    if (padlockState === 'error') {
      setPadlockState('locked');
      setErrorMessage(null);
    }

    if (digits.length > 1) {
      const code = digits.slice(0, 6);
      setVerificationCode(Array.from({ length: 6 }, (_, digitIndex) => code[digitIndex] ?? ''));
      verificationInputs.current[Math.min(code.length, 5)]?.focus();
      return;
    }

    const nextCode = [...verificationCode];
    nextCode[index] = digits.slice(-1);
    setVerificationCode(nextCode);
    if (digits && index < 5) verificationInputs.current[index + 1]?.focus();
  };

  const handleVerificationKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && !verificationCode[index] && index > 0) {
      event.preventDefault();
      verificationInputs.current[index - 1]?.focus();
      updateVerificationCode(index - 1, '');
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      verificationInputs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < 5) {
      event.preventDefault();
      verificationInputs.current[index + 1]?.focus();
    }
  };

  const handleVerificationPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const digits = event.clipboardData.getData('text').replace(/\D/g, '');
    if (!digits) return;
    event.preventDefault();
    if (padlockState === 'error') {
      setPadlockState('locked');
      setErrorMessage(null);
    }
    const code = digits.slice(0, 6);
    setVerificationCode(Array.from({ length: 6 }, (_, index) => code[index] ?? ''));
    verificationInputs.current[Math.min(code.length, 5)]?.focus();
  };

  return (
    <>
      <style>{`
        @keyframes otp-scale-in {
          0% { transform: scale(0.82); }
          65% { transform: scale(1.06); }
          100% { transform: scale(1); }
        }
        @keyframes otp-verifying-pulse {
          0%, 100% { border-color: rgba(20, 184, 166, 0.55); box-shadow: 0 0 0 rgba(20, 184, 166, 0); }
          50% { border-color: #14b8a6; box-shadow: 0 0 10px rgba(20, 184, 166, 0.35); }
        }
        @keyframes otp-success-wave {
          0%, 100% { border-color: rgba(16, 185, 129, 0.55); box-shadow: 0 0 0 rgba(16, 185, 129, 0); }
          50% { border-color: #10b981; box-shadow: 0 0 12px rgba(16, 185, 129, 0.7); }
        }
        @keyframes otp-error-glow {
          0%, 100% { border-color: #ef4444; box-shadow: 0 0 5px rgba(239, 68, 68, 0.25); }
          50% { box-shadow: 0 0 13px rgba(239, 68, 68, 0.55); }
        }
        @keyframes padlock-pulse {
          0%, 100% { opacity: 0.25; transform: scale(0.92); transform-origin: 24px 31px; }
          50% { opacity: 0.85; transform: scale(1.06); transform-origin: 24px 31px; }
        }
        @keyframes padlock-shackle-open {
          0% { transform: translate(0, 0) rotate(0deg); }
          55% { transform: translate(3px, -5px) rotate(22deg); }
          75% { transform: translate(2px, -4px) rotate(16deg); }
          100% { transform: translate(2px, -4px) rotate(18deg); }
        }
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-4px); }
          40% { transform: translateX(4px); }
          60% { transform: translateX(-3px); }
          80% { transform: translateX(3px); }
        }
        @keyframes checkmark-in {
          0% { opacity: 0; transform: scale(0.7); transform-origin: 24px 31px; }
          100% { opacity: 1; transform: scale(1); transform-origin: 24px 31px; }
        }
        .otp-digit-filled { border-color: #14b8a6 !important; animation: otp-scale-in 180ms ease-out; }
        .otp-digit-verifying { animation: otp-verifying-pulse 1s ease-in-out infinite; }
        .otp-digit-success { animation: otp-success-wave 650ms ease-in-out infinite; }
        .otp-digit-error { border-color: #ef4444 !important; animation: otp-error-glow 1.2s ease-in-out infinite; }
        .padlock-pulse-ring { animation: padlock-pulse 1.1s ease-in-out infinite; transform-origin: 24px 31px; }
        .padlock-shackle-open { animation: padlock-shackle-open 520ms cubic-bezier(.34,1.56,.64,1) both; }
        .padlock-success-body { filter: drop-shadow(0 0 7px rgba(16, 185, 129, 0.78)); }
        .padlock-checkmark { animation: checkmark-in 280ms 220ms ease-out both; }
        .padlock-error { animation: shake 420ms ease-in-out; }
        .padlock-error-glow { filter: drop-shadow(0 0 5px rgba(239, 68, 68, 0.9)); }
        .padlock-error-body { filter: drop-shadow(0 0 8px rgba(239, 68, 68, 0.85)); }
      `}</style>
      <main className='relative min-h-screen w-full flex items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-slate-950 p-0 md:p-6 lg:p-10 font-sans text-slate-100 antialiased selection:bg-teal-500/30 selection:text-teal-200'>
        <div aria-hidden='true' className='pointer-events-none fixed inset-0 overflow-hidden'>
          <div className='absolute -top-20 left-[6%] h-[440px] w-[440px] rounded-full bg-teal-500/30 blur-[110px]' />
          <div className='absolute top-[18%] right-[8%] h-[380px] w-[380px] rounded-full bg-cyan-500/15 blur-[110px]' />
          <div className='absolute -bottom-24 right-[10%] h-[480px] w-[480px] rounded-full bg-teal-400/25 blur-[120px]' />
        </div>

        <div className='relative z-10 w-full max-w-6xl min-h-screen md:min-h-[680px] grid grid-cols-1 md:grid-cols-12 md:rounded-3xl overflow-hidden md:border md:border-slate-700/60 bg-slate-900/60 backdrop-blur-2xl shadow-2xl shadow-black/60'>
          <aside className='relative md:col-span-7 flex flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-900/90 via-teal-950/85 to-slate-950/90 px-8 py-10 sm:px-12 lg:px-16 lg:py-14'>
            <div className='pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-teal-500/20 blur-3xl' />
            <div className='pointer-events-none absolute -bottom-24 right-0 h-72 w-72 rounded-full bg-teal-400/15 blur-3xl' />
            <div className='relative z-10 flex items-center gap-2.5 text-base font-medium tracking-tight text-white/95'>
              <div className='flex h-9 w-9 items-center justify-center rounded-full bg-teal-500/15 border border-teal-400/25 text-teal-300 shadow-sm shadow-teal-500/10'>
                <svg className='h-4 w-4' fill='none' stroke='currentColor' viewBox='0 0 24 24' aria-hidden='true'>
                  <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='2' d='M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z' />
                </svg>
              </div>
              <span>Human Aid</span>
            </div>
            <div className='relative z-10 my-12 md:my-auto max-w-md'>
              <h2 className='text-3xl sm:text-4xl font-semibold tracking-tight text-white leading-snug'>
                Coordinated crisis response.
              </h2>
              <p className='mt-3 text-sm leading-relaxed text-slate-300/80 font-normal'>
                Connect citizens, field volunteers, shelter managers, and coordinators in real time.
              </p>
              <Link
                to='/'
                className='mt-7 inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-500/15 px-5 py-2 text-xs font-medium text-teal-100 backdrop-blur-sm transition-all duration-200 hover:border-teal-400/50 hover:bg-teal-500/25 hover:text-white'
              >
                <span aria-hidden='true'>←</span> Back to Crisis Reporting
              </Link>
            </div>
            <div className='relative z-10 hidden md:block h-4' />
            <svg aria-hidden='true' className='pointer-events-none absolute -bottom-32 -left-28 h-[420px] w-[420px] text-teal-400/20' viewBox='0 0 200 200' fill='none'>
              <circle cx='100' cy='100' r='90' stroke='currentColor' strokeWidth='0.9' />
              <circle cx='122' cy='118' r='72' stroke='currentColor' strokeWidth='0.9' />
            </svg>
          </aside>

          <section aria-labelledby='forgot-password-title' className='md:col-span-5 flex flex-col justify-center bg-slate-900/60 px-8 py-12 sm:px-12 lg:px-14'>
            <div className='mx-auto w-full max-w-xs'>
              {step === 2 && (
                <div className='mb-4 flex justify-center' aria-live='polite'>
                  <svg
                    className={`h-14 w-14 overflow-visible ${padlockState === 'verifying' ? 'padlock-verifying' : padlockState === 'success' ? 'padlock-success' : padlockState === 'error' ? 'padlock-error' : ''}`}
                    viewBox='0 0 48 48'
                    fill='none'
                    role='img'
                    aria-label={`Reset code padlock ${padlockState}`}
                  >
                    <defs>
                      <linearGradient id='reset-lock-metal' x1='8' y1='8' x2='40' y2='42' gradientUnits='userSpaceOnUse'>
                        <stop stopColor='#475569' />
                        <stop offset='0.48' stopColor='#1e293b' />
                        <stop offset='1' stopColor='#070b12' />
                      </linearGradient>
                    </defs>
                    {padlockState === 'verifying' && <circle cx='24' cy='31' r='19' stroke='#14b8a6' strokeWidth='1.5' className='padlock-pulse-ring' />}
                    {padlockState === 'error' && <circle cx='24' cy='31' r='20' stroke='#ef4444' strokeWidth='1' opacity='0.35' className='padlock-error-glow' />}
                    <path
                      className={`padlock-shackle origin-[24px_21px] ${padlockState === 'success' ? 'padlock-shackle-open' : ''}`}
                      d='M16 21v-6a8 8 0 0 1 16 0v6'
                      stroke={padlockState === 'error' ? '#ef4444' : padlockState === 'success' ? '#10b981' : '#94a3b8'}
                      strokeWidth='4'
                      strokeLinecap='round'
                    />
                    <rect
                      x='10'
                      y='20'
                      width='28'
                      height='23'
                      rx='6'
                      fill={padlockState === 'success' ? '#064e3b' : padlockState === 'error' ? '#450a0a' : 'url(#reset-lock-metal)'}
                      stroke={padlockState === 'error' ? '#ef4444' : padlockState === 'success' ? '#10b981' : padlockState === 'verifying' ? '#14b8a6' : '#475569'}
                      strokeWidth='2'
                      className={padlockState === 'success' ? 'padlock-success-body' : padlockState === 'error' ? 'padlock-error-body' : ''}
                    />
                    {padlockState === 'success' ? (
                      <path d='m19 31 3.5 3.5L29 27' stroke='#a7f3d0' strokeWidth='2.8' strokeLinecap='round' strokeLinejoin='round' className='padlock-checkmark' />
                    ) : (
                      <>
                        <circle cx='24' cy='29' r='3' fill='none' stroke={padlockState === 'error' ? '#ef4444' : '#14b8a6'} strokeWidth='2' />
                        <path d='M24 32v5' stroke={padlockState === 'error' ? '#ef4444' : '#14b8a6'} strokeWidth='2' strokeLinecap='round' />
                      </>
                    )}
                  </svg>
                </div>
              )}

              <h1 id='forgot-password-title' className='text-2xl font-semibold tracking-tight text-slate-100'>
                {step === 1 ? 'Forgot your password?' : step === 2 ? 'Enter your reset password code' : 'Set new password'}
              </h1>
              <p className='mt-1.5 text-sm font-normal text-slate-400'>
                {step === 1
                  ? "Enter your registered email address and we'll send you a 6-digit reset code."
                  : step === 2
                    ? `Enter the 6-digit code sent to ${maskedEmail}.`
                    : 'Choose a strong new password for your Human Aid account.'}
              </p>

              {step === 1 && emailFromLogin && (
                <div className='mt-4 inline-flex rounded-full border border-teal-400/20 bg-teal-500/10 px-3 py-1 text-xs text-teal-200'>
                  Email hint: {maskEmail(emailFromLogin)}
                </div>
              )}

              {step === 1 ? (
                <form onSubmit={handleRequestCode} className='mt-7 space-y-4'>
                  <div>
                    <label htmlFor='forgot-email' className={labelClasses}>Enter your email</label>
                    <input
                      id='forgot-email'
                      type='email'
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete='email'
                      placeholder='you@example.com'
                      className={inputClasses}
                      required
                    />
                  </div>
                  {errorMessage && (
                    <div role='alert' className='rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs font-normal text-red-300'>
                      {errorMessage}
                    </div>
                  )}
                  <button
                    type='submit'
                    disabled={isSubmitting}
                    className='w-full rounded-full bg-gradient-to-r from-teal-600 to-teal-500 py-3 text-sm font-medium text-white shadow-lg shadow-teal-500/25 transition-all duration-200 hover:from-teal-500 hover:to-teal-400 disabled:cursor-not-allowed disabled:opacity-60'
                  >
                    {isSubmitting ? 'Sending code...' : 'Reset password'}
                  </button>
                  <button
                    type='button'
                    onClick={handleUseExistingCode}
                    className='w-full rounded-full border border-teal-700/30 bg-teal-50/90 py-2.5 text-sm font-medium text-teal-800 transition-colors hover:bg-teal-100 focus:outline-none focus:ring-4 focus:ring-teal-500/20 dark:border-teal-400/25 dark:bg-teal-400/10 dark:text-teal-200 dark:hover:bg-teal-400/15'
                  >
                    I already have a 6-digit code
                  </button>
                  <Link to='/login' className='block text-center text-xs font-medium text-teal-400 transition-colors hover:text-teal-300'>
                    Back to Sign in
                  </Link>
                </form>
              ) : step === 2 ? (
                <form onSubmit={(event) => event.preventDefault()} className='mt-7 space-y-5'>
                  <div className='flex justify-center gap-2 sm:gap-2.5' aria-label='6-digit reset code'>
                    {verificationCode.map((digit, index) => (
                      <input
                        key={index}
                        ref={(element) => { verificationInputs.current[index] = element; }}
                        type='text'
                        inputMode='numeric'
                        autoComplete={index === 0 ? 'one-time-code' : 'off'}
                        pattern='[0-9]*'
                        maxLength={6}
                        value={digit}
                        aria-label={`Reset code digit ${index + 1}`}
                        onChange={(event) => updateVerificationCode(index, event.target.value)}
                        onKeyDown={(event) => handleVerificationKeyDown(index, event)}
                        onPaste={handleVerificationPaste}
                        className={`h-12 w-[40px] rounded-xl border bg-slate-950/70 text-center text-lg font-semibold text-white transition-all duration-200 placeholder:text-slate-600 focus:outline-none focus:ring-4 sm:w-12 ${
                          padlockState === 'error'
                            ? 'otp-digit-error'
                            : padlockState === 'success'
                              ? 'otp-digit-success'
                              : padlockState === 'verifying'
                                ? 'otp-digit-verifying'
                                : digit
                                  ? 'otp-digit-filled border-teal-400 focus:border-teal-400 focus:ring-teal-500/20'
                                  : 'border-slate-700 focus:border-teal-400 focus:ring-teal-500/15'
                        }`}
                      />
                    ))}
                  </div>
                  <div className='text-center text-xs text-slate-400' aria-live='polite'>
                    {isUsingExistingCode ? (
                      'Enter the 6-digit code you already received.'
                    ) : resendCountdown > 0 ? (
                      <>Code expires in <span className='font-semibold text-teal-300'>{Math.floor(resendCountdown / 60)}:{String(resendCountdown % 60).padStart(2, '0')}</span></>
                    ) : (
                      <span className='text-red-300'>Code expired</span>
                    )}
                  </div>
                  {errorMessage && (
                    <div role='alert' className='rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs font-normal text-red-300'>
                      {errorMessage}
                    </div>
                  )}
                  <button
                    type='button'
                    onClick={() => void handleResendCode()}
                    disabled={isResending || resendCountdown > 0}
                    className='w-full rounded-full border border-slate-600 py-3 text-sm font-medium text-slate-200 transition-colors hover:border-teal-400/60 hover:text-teal-200 disabled:cursor-not-allowed disabled:opacity-50'
                  >
                    {isResending ? 'Sending...' : resendCountdown > 0 ? `Resend Code in ${resendCountdown}s` : 'Resend Code'}
                  </button>
                  <Link to='/login' className='block text-center text-xs font-medium text-teal-400 transition-colors hover:text-teal-300'>
                    Back to Sign in
                  </Link>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} className='mt-7 space-y-4'>
                  <div>
                    <label htmlFor='new-password' className={labelClasses}>New Password</label>
                    <div className='relative'>
                      <input
                        id='new-password'
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        autoComplete='new-password'
                        maxLength={128}
                        className={`${inputClasses} pr-12 ${passwordStrengthInputClasses}`}
                        required
                      />
                      <button
                        type='button'
                        onClick={() => setShowPassword((visible) => !visible)}
                        aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                        aria-pressed={showPassword}
                        className='absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 transition-colors hover:text-teal-300'
                      >
                        <PasswordVisibilityIcon visible={showPassword} />
                      </button>
                    </div>
                  </div>
                  <div className='rounded-2xl border border-slate-800 bg-[#0b1120]/80 p-4'>
                    {password.length > 0 && (
                      <div className='mb-3 flex items-center justify-between text-xs'>
                        <span className='font-medium text-slate-300'>Password strength</span>
                        <span className={`font-semibold ${passwordStrengthLabelClasses}`}>{passwordStrength}</span>
                      </div>
                    )}
                    <ul className='flex flex-col space-y-2.5'>
                      {passwordRules.map((rule) => (
                        <li
                          key={rule.label}
                          className={`flex items-center gap-2.5 text-xs transition-colors ${
                            rule.met ? 'text-emerald-300' : 'text-slate-500'
                          }`}
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold transition-all ${
                              rule.met
                                ? 'bg-emerald-500 text-slate-950 shadow-[0_0_8px_rgba(16,185,129,0.35)]'
                                : 'border border-slate-600 bg-slate-900/40 text-transparent'
                            }`}
                            aria-hidden='true'
                          >
                            ✓
                          </span>
                          <span>{rule.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <label htmlFor='confirm-password' className={labelClasses}>Confirm Password</label>
                    <div className='relative'>
                      <input
                        id='confirm-password'
                        type={showConfirmPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        autoComplete='new-password'
                        maxLength={128}
                        className={`${inputClasses} pr-12`}
                        required
                      />
                      <button
                        type='button'
                        onClick={() => setShowConfirmPassword((visible) => !visible)}
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        aria-pressed={showConfirmPassword}
                        className='absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 transition-colors hover:text-teal-300'
                      >
                        <PasswordVisibilityIcon visible={showConfirmPassword} />
                      </button>
                    </div>
                    {passwordsMismatch && (
                      <p role='alert' className='mt-2 ml-3 text-xs text-red-300'>Passwords do not match</p>
                    )}
                  </div>
                  {errorMessage && (
                    <div role='alert' className='rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs font-normal text-red-300'>
                      {errorMessage}
                    </div>
                  )}
                  <button
                    type='submit'
                    disabled={isSubmitting}
                    className='w-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-500 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/25 transition-all duration-200 hover:from-emerald-500 hover:to-emerald-400 disabled:cursor-not-allowed disabled:opacity-60'
                  >
                    {isSubmitting ? 'Saving password...' : 'Set new password'}
                  </button>
                </form>
              )}
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
