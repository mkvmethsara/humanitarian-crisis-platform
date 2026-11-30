import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ClipboardEvent } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

const inputClasses =
  'w-full rounded-full border border-slate-700/70 bg-slate-950/55 px-4 py-2.5 text-sm font-normal text-slate-100 placeholder-slate-500 transition-all duration-200 focus:border-teal-400/80 focus:bg-slate-950/80 focus:outline-none focus:ring-4 focus:ring-teal-500/15';

const labelClasses = 'block text-xs font-normal text-slate-400 mb-1.5 ml-3';
const maxProfilePhotoSize = 5 * 1024 * 1024;
const allowedProfilePhotoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
type PadlockState = 'locked' | 'verifying' | 'success' | 'error';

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

export default function Register() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [skills, setSkills] = useState('');
  const [certifications, setCertifications] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [availableShift, setAvailableShift] = useState('');
  const [profilePhotoFile, setProfilePhotoFile] = useState<File | null>(null);
  const [profilePhotoPreview, setProfilePhotoPreview] = useState<string | null>(null);
  const [profilePhotoError, setProfilePhotoError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [role, setRole] = useState<'Citizen' | 'FieldVolunteer' | 'ShelterManager' | 'Donor'>('Citizen');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [requiresEmailVerification, setRequiresEmailVerification] = useState(false);
  const [verificationCode, setVerificationCode] = useState<string[]>(Array(6).fill(''));
  const verificationInputs = useRef<Array<HTMLInputElement | null>>([]);
  const verificationInFlight = useRef(false);
  const resendCountdownRef = useRef(0);
  const [padlockState, setPadlockState] = useState<PadlockState>('locked');
  const [resendCountdown, setResendCountdown] = useState(0);
  const [verificationSuccess, setVerificationSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!profilePhotoFile) {
      setProfilePhotoPreview(null);
      return;
    }

    const previewUrl = URL.createObjectURL(profilePhotoFile);
    setProfilePhotoPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [profilePhotoFile]);

  useEffect(() => {
    if (resendCountdown <= 0) return;

    const timer = window.setTimeout(() => setResendCountdown((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCountdown]);

  useEffect(() => {
    resendCountdownRef.current = resendCountdown;
  }, [resendCountdown]);

  useEffect(() => {
    if (
      requiresEmailVerification &&
      resendCountdown === 0 &&
      verificationCode.every(Boolean) &&
      !verificationSuccess &&
      padlockState !== 'verifying'
    ) {
      setPadlockState('error');
      setErrorMessage('This OTP has expired. Please click Resend Code to get a new one.');
    }
  }, [requiresEmailVerification, resendCountdown, verificationCode, verificationSuccess, padlockState]);

  useEffect(() => {
    if (!verificationSuccess) return;

    const timer = window.setTimeout(() => navigate('/login'), 850);
    return () => window.clearTimeout(timer);
  }, [verificationSuccess, navigate]);

  const passwordRules = [
    { label: 'A minimum of 8 characters', met: password.length >= 8 && password.length <= 128 },
    { label: 'Lower and uppercase letters', met: /[a-z]/.test(password) && /[A-Z]/.test(password) },
    { label: 'At least 1 number', met: /[0-9]/.test(password) },
    { label: 'At least 1 symbol', met: /[^A-Za-z0-9]/.test(password) },
  ];
  const metPasswordRules = passwordRules.filter((rule) => rule.met).length;
  const passwordIsWeak = password.length < 8 || metPasswordRules <= 2;
  const passwordStrength = passwordIsWeak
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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Please enter your email and password.');
      return;
    }

    if (passwordRules.some((rule) => !rule.met) || password !== confirmPassword) {
      setErrorMessage(
        password !== confirmPassword
          ? 'Passwords do not match.'
          : 'Your password must meet all 4 password requirements.',
      );
      return;
    }

    if (role === 'FieldVolunteer' && (!fullName.trim() || !contactNumber.trim())) {
      setErrorMessage('Please enter your full name and contact number.');
      return;
    }

    setIsSubmitting(true);

    try {
      let profilePhotoUrl: string | null = null;
      if (role === 'FieldVolunteer' && profilePhotoFile) {
        const photoFormData = new FormData();
        photoFormData.append('file', profilePhotoFile);
        const photoResponse = await axiosClient.post<{ url: string }>('/Volunteers/photo', photoFormData);
        profilePhotoUrl = photoResponse.data.url;
      }

      const response = await axiosClient.post('/Auth/register', {
        fullName: fullName.trim(),
        contactNumber: contactNumber.trim(),
        skills: role === 'FieldVolunteer' ? skills.trim() : null,
        certifications: role === 'FieldVolunteer' ? certifications.trim() : null,
        latitude: role === 'FieldVolunteer' && latitude.trim() ? Number(latitude) : null,
        longitude: role === 'FieldVolunteer' && longitude.trim() ? Number(longitude) : null,
        availableShift: role === 'FieldVolunteer' ? availableShift || null : null,
        profilePhotoUrl,
        email: email.trim(),
        password,
        role,
      });

      if (response.status !== 200) {
        throw new Error('Registration did not complete successfully.');
      }

      setRequiresEmailVerification(true);
      resendCountdownRef.current = 120;
      setResendCountdown(120);
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data;
        const responseMessage =
          typeof responseData === 'string'
            ? responseData
            : responseData && typeof responseData === 'object' && 'message' in responseData
              ? String(responseData.message)
              : null;
        setErrorMessage(responseMessage || 'Unable to register. Please check your details and try again.');
      } else {
        setErrorMessage('Unable to register right now. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const verifyEmailCode = async (code: string) => {
    if (verificationInFlight.current || verificationCode.join('').length !== 6) return;

    if (resendCountdownRef.current <= 0) {
      setPadlockState('error');
      setVerificationSuccess(false);
      setErrorMessage('This OTP has expired. Please click Resend Code to get a new one.');
      return;
    }

    verificationInFlight.current = true;
    setPadlockState('verifying');
    setIsVerifying(true);
    setErrorMessage(null);

    try {
      await axiosClient.post('/Auth/verify-email', { email: email.trim(), code });
      setPadlockState('success');
      setVerificationSuccess(true);
    } catch (error: unknown) {
      setPadlockState('error');
      setVerificationSuccess(false);
      setErrorMessage(
        resendCountdownRef.current <= 0
          ? 'This OTP has expired. Please click Resend Code to get a new one.'
          : 'This OTP is wrong. Please check the code and try again.',
      );
    } finally {
      verificationInFlight.current = false;
      setIsVerifying(false);
    }
  };

  const handleVerifyEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await verifyEmailCode(verificationCode.join(''));
  };

  useEffect(() => {
    if (
      requiresEmailVerification &&
      verificationCode.every(Boolean) &&
      padlockState === 'locked'
    ) {
      void verifyEmailCode(verificationCode.join(''));
    }
  }, [requiresEmailVerification, verificationCode, padlockState]);

  const handleResendCode = async () => {
    setErrorMessage(null);
    setVerificationSuccess(false);
    setPadlockState('locked');
    setVerificationCode(Array(6).fill(''));
    verificationInFlight.current = false;
    setIsResending(true);

    try {
      await axiosClient.post('/Auth/resend-verification-code', { email: email.trim() });
      resendCountdownRef.current = 120;
      setResendCountdown(120);
      window.requestAnimationFrame(() => verificationInputs.current[0]?.focus());
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data;
        const responseMessage =
          typeof responseData === 'string'
            ? responseData
            : responseData && typeof responseData === 'object' && 'message' in responseData
              ? String(responseData.message)
              : null;
        setErrorMessage(responseMessage || 'Unable to resend the code. Please try again.');
      } else {
        setErrorMessage('Unable to resend the code right now. Please try again.');
      }
    } finally {
      setIsResending(false);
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
    if (padlockState === 'error' && (event.key === 'Backspace' || event.key.length === 1)) {
      setPadlockState('locked');
      setErrorMessage(null);
    }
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
        .otp-digit-success:nth-of-type(1) { animation-delay: 0ms; }
        .otp-digit-success:nth-of-type(2) { animation-delay: 55ms; }
        .otp-digit-success:nth-of-type(3) { animation-delay: 110ms; }
        .otp-digit-success:nth-of-type(4) { animation-delay: 165ms; }
        .otp-digit-success:nth-of-type(5) { animation-delay: 220ms; }
        .otp-digit-success:nth-of-type(6) { animation-delay: 275ms; }
        .padlock-pulse-ring { animation: padlock-pulse 1.1s ease-in-out infinite; transform-origin: 24px 31px; }
        .padlock-shackle-open { animation: padlock-shackle-open 520ms cubic-bezier(.34,1.56,.64,1) both; }
        .padlock-success-body { filter: drop-shadow(0 0 7px rgba(16, 185, 129, 0.78)); }
        .padlock-checkmark { animation: checkmark-in 280ms 220ms ease-out both; }
        .padlock-error { animation: shake 420ms ease-in-out; }
        .padlock-error-glow { filter: drop-shadow(0 0 5px rgba(239, 68, 68, 0.9)); }
        .padlock-error-body { filter: drop-shadow(0 0 8px rgba(239, 68, 68, 0.85)); }
      `}</style>
      <main className='relative min-h-screen w-full flex items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-slate-950 p-0 md:p-6 lg:p-10 font-sans text-slate-100 antialiased selection:bg-teal-500/30 selection:text-teal-200'>
      {/* Ambient blurred background orbs */}
      <div aria-hidden='true' className='pointer-events-none fixed inset-0 overflow-hidden'>
        <div className='absolute -top-20 left-[6%] h-[440px] w-[440px] rounded-full bg-teal-500/30 blur-[110px]' />
        <div className='absolute top-[18%] right-[8%] h-[380px] w-[380px] rounded-full bg-cyan-500/15 blur-[110px]' />
        <div className='absolute -bottom-24 right-[10%] h-[480px] w-[480px] rounded-full bg-teal-400/25 blur-[120px]' />
      </div>

      <div className='relative z-10 w-full max-w-6xl min-h-screen md:min-h-[700px] grid grid-cols-1 lg:grid-cols-12 md:rounded-3xl overflow-hidden md:border md:border-slate-700/60 bg-slate-900/60 backdrop-blur-2xl shadow-2xl shadow-black/60'>
        {/* Left Brand Panel */}
        <aside className='relative lg:col-span-5 flex flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-900/90 via-teal-950/85 to-slate-950/90 px-8 py-10 sm:px-12 lg:px-14 lg:py-14'>
          {/* Ambient luminous teal glow */}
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

          <div className='relative z-10 my-12 lg:my-auto max-w-sm'>
            <h2 className='text-3xl sm:text-4xl font-semibold tracking-tight text-white leading-snug'>
              Join the response network.
            </h2>
            <p className='mt-3 text-sm leading-relaxed text-slate-300/80 font-normal'>
              Create an account to report crises, volunteer in the field, manage shelters, or support relief efforts.
            </p>
            <Link
              to='/'
              className='mt-7 inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-500/15 px-5 py-2 text-xs font-medium text-teal-100 backdrop-blur-sm transition-all duration-200 hover:border-teal-400/50 hover:bg-teal-500/25 hover:text-white'
            >
              <span aria-hidden='true'>←</span> Back to Crisis Reporting
            </Link>
          </div>

          <div className='relative z-10 hidden lg:block h-4' />

          {/* Luminous geometric arcs */}
          <svg
            aria-hidden='true'
            className='pointer-events-none absolute -bottom-32 -left-28 h-[400px] w-[400px] text-teal-400/20'
            viewBox='0 0 200 200'
            fill='none'
          >
            <circle cx='100' cy='100' r='90' stroke='currentColor' strokeWidth='0.9' />
            <circle cx='122' cy='118' r='72' stroke='currentColor' strokeWidth='0.9' />
          </svg>
        </aside>

        {/* Right Form Panel */}
        <section aria-labelledby='register-title' className='lg:col-span-7 flex flex-col justify-center bg-slate-900/60 px-7 py-10 sm:px-12 lg:px-16 lg:py-12'>
          <div className='mx-auto w-full max-w-lg'>
            {requiresEmailVerification && (
              <div className='mb-4 flex justify-center' aria-live='polite'>
                <svg
                  className={`h-14 w-14 overflow-visible ${padlockState === 'verifying' ? 'padlock-verifying' : padlockState === 'success' ? 'padlock-success' : padlockState === 'error' ? 'padlock-error' : ''}`}
                  viewBox='0 0 48 48'
                  fill='none'
                  role='img'
                  aria-label={`Verification padlock ${padlockState}`}
                >
                  <defs>
                    <linearGradient id='verification-lock-metal' x1='8' y1='8' x2='40' y2='42' gradientUnits='userSpaceOnUse'>
                      <stop stopColor='#475569' />
                      <stop offset='0.48' stopColor='#1e293b' />
                      <stop offset='1' stopColor='#070b12' />
                    </linearGradient>
                  </defs>
                  {padlockState === 'verifying' && (
                    <circle cx='24' cy='31' r='19' stroke='#14b8a6' strokeWidth='1.5' className='padlock-pulse-ring' />
                  )}
                  {padlockState === 'error' && (
                    <circle cx='24' cy='31' r='20' stroke='#ef4444' strokeWidth='1' opacity='0.35' className='padlock-error-glow' />
                  )}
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
                    fill={padlockState === 'success' ? '#064e3b' : padlockState === 'error' ? '#450a0a' : 'url(#verification-lock-metal)'}
                    stroke={padlockState === 'error' ? '#ef4444' : padlockState === 'success' ? '#10b981' : padlockState === 'verifying' ? '#14b8a6' : '#475569'}
                    strokeWidth='2'
                    className={padlockState === 'success' ? 'padlock-success-body' : padlockState === 'error' ? 'padlock-error-body' : ''}
                  />
                  {padlockState === 'success' ? (
                    <path
                      d='m19 31 3.5 3.5L29 27'
                      stroke='#a7f3d0'
                      strokeWidth='2.8'
                      strokeLinecap='round'
                      strokeLinejoin='round'
                      className='padlock-checkmark'
                    />
                  ) : (
                    <>
                      <circle
                        cx='24'
                        cy='29'
                        r='3'
                        fill='none'
                        stroke={padlockState === 'error' ? '#ef4444' : '#14b8a6'}
                        strokeWidth='2'
                      />
                      <path
                        d='M24 32v5'
                        stroke={padlockState === 'error' ? '#ef4444' : '#14b8a6'}
                        strokeWidth='2'
                        strokeLinecap='round'
                      />
                    </>
                  )}
                </svg>
              </div>
            )}
            <h1 id='register-title' className='text-2xl font-semibold tracking-tight text-slate-100'>
              {requiresEmailVerification ? 'Verify Your Email' : 'Create an account'}
            </h1>
            <p className='mt-1.5 text-sm font-normal text-slate-400'>
              {requiresEmailVerification
                ? `Enter the 6-digit code sent to ${email.trim()}.`
                : 'Select your role and enter your details to get started.'}
            </p>

            {!requiresEmailVerification ? (
            <form onSubmit={handleSubmit} className='mt-7 space-y-4'>
              <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
                <div>
                  <label htmlFor='register-full-name' className={labelClasses}>
                    Full Name
                  </label>
                  <input
                    id='register-full-name'
                    type='text'
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    autoComplete='name'
                    placeholder='Your full name'
                    className={inputClasses}
                  />
                </div>

                <div>
                  <label htmlFor='register-contact-number' className={labelClasses}>
                    Contact Number
                  </label>
                  <input
                    id='register-contact-number'
                    type='tel'
                    value={contactNumber}
                    onChange={(event) => setContactNumber(event.target.value)}
                    autoComplete='tel'
                    placeholder='+94 77 123 4567'
                    className={inputClasses}
                  />
                </div>
              </div>

              <div>
                <div>
                  <label htmlFor='register-email' className={labelClasses}>
                    Email address
                  </label>
                  <input
                    id='register-email'
                    type='email'
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete='email'
                    placeholder='you@example.com'
                    className={inputClasses}
                    required
                  />
                </div>
              </div>

              <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
                <div>
                  <label htmlFor='register-password' className={labelClasses}>
                    Password
                  </label>
                  <div className='relative'>
                    <input
                      id='register-password'
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete='new-password'
                      placeholder='Create a password'
                      minLength={8}
                      maxLength={128}
                      className={`${inputClasses} pr-12 ${passwordStrengthInputClasses}`}
                      required
                    />
                    <button
                      type='button'
                      onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      className='absolute inset-y-0 right-3 flex items-center text-slate-400 transition-colors hover:text-teal-300 focus:outline-none'
                    >
                      <PasswordVisibilityIcon visible={showPassword} />
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor='register-confirm-password' className={labelClasses}>
                    Confirm Password
                  </label>
                  <div className='relative'>
                    <input
                      id='register-confirm-password'
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      autoComplete='new-password'
                      placeholder='Confirm your password'
                      maxLength={128}
                      className={`${inputClasses} pr-12 ${passwordsMismatch ? 'border-red-500/70 focus:border-red-400 focus:ring-red-500/15' : ''}`}
                      required
                    />
                    <button
                      type='button'
                      onClick={() => setShowConfirmPassword((visible) => !visible)}
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      aria-pressed={showConfirmPassword}
                      className='absolute inset-y-0 right-3 flex items-center text-slate-400 transition-colors hover:text-teal-300 focus:outline-none'
                    >
                      <PasswordVisibilityIcon visible={showConfirmPassword} />
                    </button>
                  </div>
                  {passwordsMismatch && (
                    <p role='alert' className='mt-1.5 ml-3 text-xs font-normal text-red-400'>
                      Passwords do not match
                    </p>
                  )}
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
                <label htmlFor='register-role' className={labelClasses}>
                  Role
                </label>
                <select
                  id='register-role'
                  value={role}
                  onChange={(event) => {
                    const selectedRole = event.target.value;
                    if (selectedRole === 'Citizen' || selectedRole === 'FieldVolunteer' || selectedRole === 'ShelterManager' || selectedRole === 'Donor') {
                      setRole(selectedRole);
                    }
                  }}
                  className={inputClasses}
                >
                  <option value='Citizen' className='bg-slate-900 text-slate-100'>Citizen</option>
                  <option value='FieldVolunteer' className='bg-slate-900 text-slate-100'>Field Volunteer</option>
                  <option value='ShelterManager' className='bg-slate-900 text-slate-100'>Shelter Manager</option>
                  <option value='Donor' className='bg-slate-900 text-slate-100'>Donor</option>
                </select>
                <p className='mt-2 px-3 text-xs leading-relaxed text-slate-400'>
                  Need Coordinator access? Ask an existing Coordinator to onboard your account from Administration.
                </p>
              </div>

              {role === 'FieldVolunteer' && (
                <div className='space-y-4 rounded-3xl border border-teal-500/20 bg-slate-950/45 p-5'>
                  <p className='ml-1 text-xs font-medium uppercase tracking-wider text-teal-400'>
                    Field Volunteer Details
                  </p>

                  <div className='flex flex-col items-center gap-4 sm:flex-row'>
                    <div className='flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-teal-400/30 bg-slate-900 text-lg font-medium text-teal-200'>
                      {profilePhotoPreview ? (
                        <img src={profilePhotoPreview} alt='Profile photo preview' className='h-full w-full object-cover' />
                      ) : (
                        fullName.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'
                      )}
                    </div>
                    <div className='w-full'>
                      <label htmlFor='register-profile-photo' className={labelClasses}>
                        Profile Photo <span className='text-slate-500'>(optional, up to 5 MB)</span>
                      </label>
                      <input
                        id='register-profile-photo'
                        type='file'
                        accept='image/jpeg,image/png,image/webp'
                        disabled={isSubmitting}
                        onChange={(event) => {
                          const selectedFile = event.currentTarget.files?.[0] ?? null;
                          if (!selectedFile) {
                            setProfilePhotoFile(null);
                            setProfilePhotoError(null);
                            return;
                          }

                          if (!allowedProfilePhotoTypes.has(selectedFile.type)) {
                            event.currentTarget.value = '';
                            setProfilePhotoFile(null);
                            setProfilePhotoError('Choose a JPG, PNG, or WEBP image.');
                            return;
                          }

                          if (selectedFile.size > maxProfilePhotoSize) {
                            event.currentTarget.value = '';
                            setProfilePhotoFile(null);
                            setProfilePhotoError('Profile photos must be 5 MB or smaller.');
                            return;
                          }

                          setProfilePhotoError(null);
                          setProfilePhotoFile(selectedFile);
                        }}
                        className='w-full text-xs text-slate-300 file:mr-3 file:rounded-full file:border-0 file:bg-teal-500/15 file:px-4 file:py-2 file:text-xs file:font-medium file:text-teal-200 hover:file:bg-teal-500/25'
                      />
                      {profilePhotoError && (
                        <p role='alert' className='mt-2 text-xs text-red-300'>{profilePhotoError}</p>
                      )}
                    </div>
                  </div>

                  <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
                    <div>
                      <label htmlFor='register-skills' className={labelClasses}>
                        Skills
                      </label>
                      <input
                        id='register-skills'
                        type='text'
                        value={skills}
                        onChange={(event) => setSkills(event.target.value)}
                        placeholder='First aid, logistics, rescue'
                        className={inputClasses}
                      />
                    </div>

                    <div>
                      <label htmlFor='register-certifications' className={labelClasses}>
                        Certifications
                      </label>
                      <input
                        id='register-certifications'
                        type='text'
                        value={certifications}
                        onChange={(event) => setCertifications(event.target.value)}
                        placeholder='First aid, EMT, etc.'
                        className={inputClasses}
                      />
                    </div>
                  </div>

                  <div className='grid grid-cols-1 sm:grid-cols-3 gap-4'>
                    <div>
                      <label htmlFor='register-latitude' className={labelClasses}>
                        Base Latitude <span className='text-slate-500'>(opt.)</span>
                      </label>
                      <input
                        id='register-latitude'
                        type='number'
                        step='any'
                        value={latitude}
                        onChange={(event) => setLatitude(event.target.value)}
                        placeholder='6.9271'
                        className={inputClasses}
                      />
                    </div>

                    <div>
                      <label htmlFor='register-longitude' className={labelClasses}>
                        Base Longitude <span className='text-slate-500'>(opt.)</span>
                      </label>
                      <input
                        id='register-longitude'
                        type='number'
                        step='any'
                        value={longitude}
                        onChange={(event) => setLongitude(event.target.value)}
                        placeholder='79.8612'
                        className={inputClasses}
                      />
                    </div>

                    <div>
                      <label htmlFor='register-shift' className={labelClasses}>
                        Preferred Shift
                      </label>
                      <select
                        id='register-shift'
                        value={availableShift}
                        onChange={(event) => setAvailableShift(event.target.value)}
                        className={inputClasses}
                      >
                        <option value='' className='bg-slate-900 text-slate-100'>Optional</option>
                        <option value='Morning (06:00-14:00)' className='bg-slate-900 text-slate-100'>Morning (06:00-14:00)</option>
                        <option value='Afternoon (14:00-22:00)' className='bg-slate-900 text-slate-100'>Afternoon (14:00-22:00)</option>
                        <option value='Night (22:00-06:00)' className='bg-slate-900 text-slate-100'>Night (22:00-06:00)</option>
                        <option value='24/7 On-Call' className='bg-slate-900 text-slate-100'>24/7 On-Call</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {errorMessage && (
                <div
                  role='alert'
                  className='rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs font-normal text-red-300'
                >
                  {errorMessage}
                </div>
              )}

              <button
                type='submit'
                disabled={isSubmitting}
                className='mt-2 w-full rounded-full bg-gradient-to-r from-teal-600 to-teal-500 py-3 text-sm font-medium text-white shadow-lg shadow-teal-500/25 transition-all duration-200 hover:from-teal-500 hover:to-teal-400 hover:shadow-teal-400/30 focus:outline-none focus:ring-2 focus:ring-teal-400/50 disabled:cursor-not-allowed disabled:opacity-60'
              >
                {isSubmitting ? 'Creating account...' : 'Create account'}
              </button>
            </form>
            ) : (
              <form onSubmit={handleVerifyEmail} className='mt-7 space-y-4'>
                {verificationSuccess ? (
                  <p role='status' className='rounded-2xl border border-teal-400/25 bg-teal-500/10 px-4 py-3 text-sm text-teal-200'>
                    Your email is verified. Redirecting you to sign in...
                  </p>
                ) : (
                  <>
                    <div>
                      <label htmlFor='verification-code' className={labelClasses}>
                        6-digit verification code
                      </label>
                      <div className='flex justify-center gap-0.5 sm:gap-3'>
                        {Array.from({ length: 6 }, (_, index) => (
                          <input
                            key={index}
                            ref={(element) => { verificationInputs.current[index] = element; }}
                            id={index === 0 ? 'verification-code' : `verification-code-${index + 1}`}
                            type='text'
                            inputMode='numeric'
                            autoComplete={index === 0 ? 'one-time-code' : 'off'}
                            pattern='[0-9]'
                            maxLength={1}
                            value={verificationCode[index] ?? ''}
                            onChange={(event) => updateVerificationCode(index, event.target.value)}
                            onKeyDown={(event) => handleVerificationKeyDown(index, event)}
                            onPaste={handleVerificationPaste}
                            className={`h-12 w-[46px] rounded-xl border bg-slate-950/70 text-center text-lg font-semibold text-white transition-all duration-200 placeholder:text-slate-600 focus:outline-none focus:ring-4 sm:w-12 ${
                              padlockState === 'error'
                                ? 'otp-digit-error'
                                : padlockState === 'success'
                                  ? 'otp-digit-success'
                                  : padlockState === 'verifying'
                                    ? 'otp-digit-verifying'
                                    : verificationCode[index]
                                      ? 'otp-digit-filled border-teal-400 focus:border-teal-400 focus:ring-teal-500/20'
                                      : 'border-slate-700/80 focus:border-teal-400 focus:ring-teal-500/20'
                            }`}
                            aria-label={`Verification code digit ${index + 1}`}
                            required
                          />
                        ))}
                      </div>
                    </div>
                    {errorMessage && (
                      <div role='alert' className='rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs font-normal text-red-300'>
                        {errorMessage}
                      </div>
                    )}
                    <button
                      type='submit'
                      disabled={isVerifying || !verificationCode.every(Boolean)}
                      className='w-full rounded-full bg-gradient-to-r from-teal-600 to-teal-500 py-3 text-sm font-medium text-white shadow-lg shadow-teal-500/25 transition-all duration-200 hover:from-teal-500 hover:to-teal-400 disabled:cursor-not-allowed disabled:opacity-60'
                    >
                      {isVerifying ? 'Verifying...' : 'Verify Email'}
                    </button>
                    <button
                      type='button'
                      onClick={() => void handleResendCode()}
                      disabled={isResending || resendCountdown > 0}
                      className='w-full rounded-full border border-slate-600 py-3 text-sm font-medium text-slate-200 transition-colors hover:border-teal-400/60 hover:text-teal-200 disabled:cursor-not-allowed disabled:opacity-50'
                    >
                      {isResending
                        ? 'Sending...'
                        : resendCountdown > 0
                          ? `Resend Code (${resendCountdown}s)`
                          : 'Resend Code'}
                    </button>
                  </>
                )}
              </form>
            )}

            {!requiresEmailVerification && <p className='mt-6 text-center text-xs text-slate-400'>
              Already have an account?{' '}
              <Link to='/login' className='font-medium text-teal-400 transition-colors hover:text-teal-300'>
                Sign in
              </Link>
            </p>}
          </div>
        </section>
      </div>
      </main>
    </>
  );
}