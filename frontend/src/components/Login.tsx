import { useContext, useState, type FormEvent } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import axiosClient from '../api/axiosClient';

export default function Login() {
  const navigate = useNavigate();
  const auth = useContext(AuthContext);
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

      auth?.login(response.data.token);
      navigate('/coordinator');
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
    <main
      style={{
        display: 'grid',
        placeItems: 'center',
        minHeight: '100vh',
        padding: '2rem',
      }}
    >
      <section
        aria-labelledby='login-title'
        style={{
          width: '100%',
          maxWidth: '420px',
          padding: '2rem',
          border: '1px solid #dfe3e8',
          borderRadius: '12px',
          background: '#fff',
          textAlign: 'center',
          boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
        }}
      >
        <h1 id='login-title' style={{ fontSize: '2rem', margin: '0 0 0.75rem' }}>
          Login
        </h1>
        <p style={{ marginBottom: '1.5rem' }}>Sign in to access your coordinator dashboard.</p>

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '1rem', textAlign: 'left' }}>
          <div>
            <label htmlFor='email'>Email</label>
            <input
              id='email'
              type='email'
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete='email'
              placeholder='you@example.com'
              style={{ width: '100%', padding: '0.75rem', marginTop: '0.35rem' }}
              required
            />
          </div>

          <div>
            <label htmlFor='password'>Password</label>
            <input
              id='password'
              type='password'
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete='current-password'
              placeholder='Enter your password'
              style={{ width: '100%', padding: '0.75rem', marginTop: '0.35rem' }}
              required
            />
          </div>

          {errorMessage && (
            <div
              role='alert'
              style={{
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                background: '#fdecea',
                color: '#b71c1c',
              }}
            >
              {errorMessage}
            </div>
          )}

          <button
            type='submit'
            disabled={isSubmitting}
            style={{ padding: '0.85rem 1rem', cursor: isSubmitting ? 'not-allowed' : 'pointer' }}
          >
            {isSubmitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p style={{ marginTop: '1.5rem' }}>
          <Link to='/'>Return to crisis reporting</Link>
        </p>
      </section>
    </main>
  );
}
