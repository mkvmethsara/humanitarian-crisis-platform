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
    <main className='min-h-screen flex items-center justify-center bg-[#050b17] relative overflow-hidden font-sans'>
      <div className='pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_100%_100%_at_50%_50%,#000_60%,transparent_100%)]' aria-hidden='true'></div>
      <div className='absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-cyan-500/20 rounded-full blur-[120px] pointer-events-none' aria-hidden='true'></div>
      <section
        aria-labelledby='login-title'
        className='relative z-10 w-[360px] bg-[#0a1628]/90 border border-[#13283d] rounded-2xl backdrop-blur-xl p-6 shadow-2xl'
      >
        <p className='font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-400/80 mb-2'>
          // SECURE SYSTEM ACCESS
        </p>
        <h1 id='login-title' className='mb-3 text-3xl font-semibold text-slate-200'>
          Login
        </h1>
        <p className='mb-6 text-slate-400'>Sign in to access your coordinator dashboard.</p>

        <form onSubmit={handleSubmit} className='grid gap-4 text-left'>
          <div>
            <label htmlFor='email' className='text-sm text-slate-400'>
              Email
            </label>
            <input
              id='email'
              type='email'
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete='email'
              placeholder='you@example.com'
              className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 placeholder-slate-600 rounded-lg px-4 py-2.5 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all'
              required
            />
          </div>

          <div>
            <label htmlFor='password' className='text-sm text-slate-400'>
              Password
            </label>
            <input
              id='password'
              type='password'
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete='current-password'
              placeholder='Enter your password'
              className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 placeholder-slate-600 rounded-lg px-4 py-2.5 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all'
              required
            />
          </div>

          {errorMessage && (
            <div
              role='alert'
              className='rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300'
            >
              {errorMessage}
            </div>
          )}

          <button
            type='submit'
            disabled={isSubmitting}
            className='w-full mt-6 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono text-xs font-bold tracking-widest uppercase rounded-lg py-3 transition-colors shadow-[0_0_15px_rgba(6,182,212,0.2)] disabled:cursor-not-allowed disabled:opacity-60'
          >
            {isSubmitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className='mt-4 text-center text-sm text-slate-500'>
          <Link to='/register' className='text-cyan-400/80 hover:text-cyan-300'>
            Want to help? Register as a Volunteer
          </Link>
        </p>

        <p className='mt-6 text-center'>
          <Link to='/' className='text-slate-500 hover:text-cyan-400'>
            Return to crisis reporting
          </Link>
        </p>
      </section>
    </main>
  );
}
