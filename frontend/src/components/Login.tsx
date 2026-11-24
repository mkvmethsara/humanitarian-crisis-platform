import { useState, type FormEvent } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { getRoleFromToken, useAuth } from '../context/AuthContext';
import axiosClient from '../api/axiosClient';

export default function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Please enter your email and password.');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await axiosClient.post<{ token: string }>('/auth/login', {
        email: email.trim(),
        password,
      });

      if (!response.data.token) {
        throw new Error('The login response did not include a JWT.');
      }

      login(response.data.token);

      switch (getRoleFromToken(response.data.token)) {
        case 'Citizen':
          navigate('/citizen/profile');
          break;
        case 'Coordinator':
          navigate('/overview');
          break;
        case 'FieldVolunteer':
          navigate('/requests');
          break;
        case 'ShelterManager':
          navigate('/shelters');
          break;
        case 'Donor':
          navigate('/donor');
          break;
        default:
          navigate('/unauthorized');
          break;
      }
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data;
        const responseMessage =
          typeof responseData === 'string'
            ? responseData
            : responseData && typeof responseData === 'object' && 'message' in responseData
              ? String(responseData.message)
              : null;
        setErrorMessage(responseMessage || 'Unable to sign in. Please check your credentials and try again.');
      } else {
        setErrorMessage('Unable to sign in right now. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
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

      <div className='relative z-10 w-full max-w-6xl min-h-screen md:min-h-[680px] grid grid-cols-1 md:grid-cols-12 md:rounded-3xl overflow-hidden md:border md:border-slate-700/60 bg-slate-900/60 backdrop-blur-2xl shadow-2xl shadow-black/60'>
        {/* Left Brand Panel */}
        <aside className='relative md:col-span-7 flex flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-900/90 via-teal-950/85 to-slate-950/90 px-8 py-10 sm:px-12 lg:px-16 lg:py-14'>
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

          {/* Luminous geometric arcs */}
          <svg
            aria-hidden='true'
            className='pointer-events-none absolute -bottom-32 -left-28 h-[420px] w-[420px] text-teal-400/20'
            viewBox='0 0 200 200'
            fill='none'
          >
            <circle cx='100' cy='100' r='90' stroke='currentColor' strokeWidth='0.9' />
            <circle cx='122' cy='118' r='72' stroke='currentColor' strokeWidth='0.9' />
          </svg>
        </aside>

        {/* Right Form Panel */}
        <section aria-labelledby='login-title' className='md:col-span-5 flex flex-col justify-center bg-slate-900/60 px-8 py-12 sm:px-12 lg:px-14'>
          <div className='mx-auto w-full max-w-xs'>
            <h1 id='login-title' className='text-2xl font-semibold tracking-tight text-slate-100'>
              Welcome back
            </h1>
            <p className='mt-1.5 text-sm font-normal text-slate-400'>
              Sign in to your Human Aid account.
            </p>

            <form onSubmit={handleSubmit} className='mt-8 space-y-4'>
              <div>
                <label htmlFor='email' className='block text-xs font-normal text-slate-400 mb-1.5 ml-3'>
                  Email address
                </label>
                <div className='group relative'>
                  <svg
                    className='pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 transition-colors group-focus-within:text-teal-400'
                    fill='none'
                    stroke='currentColor'
                    viewBox='0 0 24 24'
                    aria-hidden='true'
                  >
                    <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='1.8' d='M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z' />
                  </svg>
                  <input
                    id='email'
                    type='email'
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete='email'
                    placeholder='you@example.com'
                    className='w-full rounded-full border border-slate-700/70 bg-slate-950/55 pl-11 pr-4 py-3 text-sm font-normal text-slate-100 placeholder-slate-500 transition-all duration-200 focus:border-teal-400/80 focus:bg-slate-950/80 focus:outline-none focus:ring-4 focus:ring-teal-500/15'
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor='password' className='block text-xs font-normal text-slate-400 mb-1.5 ml-3'>
                  Password
                </label>
                <div className='group relative'>
                  <svg
                    className='pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 transition-colors group-focus-within:text-teal-400'
                    fill='none'
                    stroke='currentColor'
                    viewBox='0 0 24 24'
                    aria-hidden='true'
                  >
                    <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='1.8' d='M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z' />
                  </svg>
                  <input
                    id='password'
                    type='password'
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete='current-password'
                    placeholder='Enter your password'
                    className='w-full rounded-full border border-slate-700/70 bg-slate-950/55 pl-11 pr-4 py-3 text-sm font-normal text-slate-100 placeholder-slate-500 transition-all duration-200 focus:border-teal-400/80 focus:bg-slate-950/80 focus:outline-none focus:ring-4 focus:ring-teal-500/15'
                    required
                  />
                </div>
              </div>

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
                {isSubmitting ? 'Signing in...' : 'Sign in'}
              </button>
            </form>

            <p className='mt-6 text-center text-xs text-slate-400'>
              Don&apos;t have an account?{' '}
              <Link to='/register' className='font-medium text-teal-400 transition-colors hover:text-teal-300'>
                Create one
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}