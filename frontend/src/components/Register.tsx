import { useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

const inputClasses =
  'w-full rounded-full border border-slate-700/70 bg-slate-950/55 px-4 py-2.5 text-sm font-normal text-slate-100 placeholder-slate-500 transition-all duration-200 focus:border-teal-400/80 focus:bg-slate-950/80 focus:outline-none focus:ring-4 focus:ring-teal-500/15';

const labelClasses = 'block text-xs font-normal text-slate-400 mb-1.5 ml-3';
const maxProfilePhotoSize = 5 * 1024 * 1024;
const allowedProfilePhotoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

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
  const [role, setRole] = useState<'Citizen' | 'FieldVolunteer' | 'ShelterManager' | 'Donor'>('Citizen');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [requiresEmailVerification, setRequiresEmailVerification] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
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
    if (!verificationSuccess) return;

    const timer = window.setTimeout(() => navigate('/login'), 1500);
    return () => window.clearTimeout(timer);
  }, [verificationSuccess, navigate]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Please enter your email and password.');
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
      setResendCountdown(60);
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

  const handleVerifyEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setIsVerifying(true);

    try {
      await axiosClient.post('/Auth/verify-email', { email: email.trim(), code: verificationCode });
      setVerificationSuccess(true);
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data;
        const responseMessage =
          typeof responseData === 'string'
            ? responseData
            : responseData && typeof responseData === 'object' && 'message' in responseData
              ? String(responseData.message)
              : null;
        setErrorMessage(responseMessage || 'Unable to verify your email. Please check the code and try again.');
      } else {
        setErrorMessage('Unable to verify your email right now. Please try again.');
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleResendCode = async () => {
    setErrorMessage(null);
    setIsResending(true);

    try {
      await axiosClient.post('/Auth/resend-verification-code', { email: email.trim() });
      setResendCountdown(60);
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

  return (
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

              <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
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

                <div>
                  <label htmlFor='register-password' className={labelClasses}>
                    Password
                  </label>
                  <input
                    id='register-password'
                    type='password'
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete='new-password'
                    placeholder='Create a password'
                    className={inputClasses}
                    required
                  />
                </div>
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
                      <input
                        id='verification-code'
                        type='text'
                        inputMode='numeric'
                        autoComplete='one-time-code'
                        pattern='[0-9]{6}'
                        maxLength={6}
                        value={verificationCode}
                        onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                        className={inputClasses}
                        placeholder='000000'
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
                      disabled={isVerifying || verificationCode.length !== 6}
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
  );
}