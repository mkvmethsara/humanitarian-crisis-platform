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
    <main className='min-h-screen w-full grid grid-cols-1 md:grid-cols-12 bg-slate-900 font-sans text-slate-100'>
      {/* Left Brand Panel (60%) */}
      <aside className='relative md:col-span-7 flex flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 p-10 lg:p-16 border-b md:border-b-0 md:border-r border-slate-800/80'>
        <div className='relative z-10'>
          <div className='flex items-center gap-2.5 text-lg font-bold tracking-tight text-white'>
            <div className='flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600/20 border border-teal-500/30 text-teal-400'>
              <svg className='h-5 w-5' fill='none' stroke='currentColor' viewBox='0 0 24 24' aria-hidden='true'>
                <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='2.2' d='M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z' />
              </svg>
            </div>
            Human Aid
          </div>

          <div className='mt-10 md:mt-16 max-w-md'>
            <h2 className='text-2xl sm:text-3xl font-bold tracking-tight text-white'>
              Coordinated crisis response.
            </h2>
            <p className='mt-3 text-sm leading-relaxed text-slate-400'>
              Connect citizens, field volunteers, shelter managers, and coordinators in real time.
            </p>
            <Link
              to='/'
              className='mt-6 inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900/70 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-teal-500/50 hover:text-white'
            >
              <span aria-hidden='true'>←</span> Back to Crisis Reporting
            </Link>
          </div>
        </div>

        {/* Subtle geometric arcs */}
        <svg
          aria-hidden='true'
          className='pointer-events-none absolute -bottom-32 -left-32 h-[420px] w-[420px] text-teal-500/15'
          viewBox='0 0 200 200'
          fill='none'
        >
          <circle cx='100' cy='100' r='90' stroke='currentColor' strokeWidth='1.5' />
          <circle cx='120' cy='120' r='70' stroke='currentColor' strokeWidth='1.5' />
        </svg>
      </aside>

      {/* Right Form Panel (40%) */}
      <section aria-labelledby='login-title' className='md:col-span-5 flex flex-col justify-center p-10 lg:p-16'>
        <div className='mx-auto w-full max-w-sm'>
          <h1 id='login-title' className='text-2xl font-bold tracking-tight text-white'>
            Welcome back
          </h1>
          <p className='mt-1.5 text-sm text-slate-400'>
            Sign in to your Human Aid account.
          </p>

          <form onSubmit={handleSubmit} className='mt-7 space-y-4'>
            <div>
              <label htmlFor='email' className='block text-xs font-semibold text-slate-300 mb-1.5'>
                Email address
              </label>
              <div className='relative'>
                <svg
                  className='pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500'
                  fill='none'
                  stroke='currentColor'
                  viewBox='0 0 24 24'
                  aria-hidden='true'
                >
                  <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='2' d='M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z' />
                </svg>
                <input
                  id='email'
                  type='email'
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete='email'
                  placeholder='you@example.com'
                  className='w-full rounded-xl border border-slate-700/80 bg-slate-950/60 pl-10 pr-4 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20'
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor='password' className='block text-xs font-semibold text-slate-300 mb-1.5'>
                Password
              </label>
              <div className='relative'>
                <svg
                  className='pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500'
                  fill='none'
                  stroke='currentColor'
                  viewBox='0 0 24 24'
                  aria-hidden='true'
                >
                  <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='2' d='M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z' />
                </svg>
                <input
                  id='password'
                  type='password'
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete='current-password'
                  placeholder='Enter your password'
                  className='w-full rounded-xl border border-slate-700/80 bg-slate-950/60 pl-10 pr-4 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20'
                  required
                />
              </div>
            </div>

            {errorMessage && (
              <div
                role='alert'
                className='rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-300'
              >
                {errorMessage}
              </div>
            )}

            <button
              type='submit'
              disabled={isSubmitting}
              className='mt-2 w-full rounded-xl bg-teal-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40 disabled:cursor-not-allowed disabled:opacity-60'
            >
              {isSubmitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <p className='mt-6 text-center text-sm text-slate-400'>
            Don&apos;t have an account?{' '}
            <Link to='/register' className='font-semibold text-teal-400 transition hover:text-teal-300'>
              Create one
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}