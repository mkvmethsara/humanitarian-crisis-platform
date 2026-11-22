import { useState, type FormEvent } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

export default function Register() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [skills, setSkills] = useState('');
  const [certifications, setCertifications] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [availableShift, setAvailableShift] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'Citizen' | 'FieldVolunteer' | 'ShelterManager' | 'Donor'>('Citizen');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
      const response = await axiosClient.post('/Auth/register', {
        fullName: fullName.trim(),
        contactNumber: contactNumber.trim(),
        skills: role === 'FieldVolunteer' ? skills.trim() : null,
        certifications: role === 'FieldVolunteer' ? certifications.trim() : null,
        latitude: role === 'FieldVolunteer' && latitude.trim() ? Number(latitude) : null,
        longitude: role === 'FieldVolunteer' && longitude.trim() ? Number(longitude) : null,
        availableShift: role === 'FieldVolunteer' ? availableShift || null : null,
        email: email.trim(),
        password,
        role,
      });

      if (response.status !== 200) {
        throw new Error('Registration did not complete successfully.');
      }

      navigate('/login');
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

  return (
    <main className='min-h-screen flex items-center justify-center bg-[#050b17] relative overflow-hidden font-sans'>
      <div className='pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_100%_100%_at_50%_50%,#000_60%,transparent_100%)]' aria-hidden='true'></div>
      <div className='absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-cyan-500/20 rounded-full blur-[120px] pointer-events-none' aria-hidden='true'></div>
      <section
        aria-labelledby='register-title'
        className='relative z-10 max-h-[90vh] w-full max-w-[420px] overflow-y-auto bg-[#0a1628]/90 border border-[#13283d] rounded-2xl backdrop-blur-xl p-6 shadow-2xl'
      >
        <p className='font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-400/80 mb-2'>
          // SYSTEM ACCESS REQUEST
        </p>
        <h1 id='register-title' className='mb-3 text-3xl font-semibold text-slate-200'>
          Register
        </h1>
        <p className='mb-6 text-slate-400'>Create an account to report crises or manage household information.</p>

        <form onSubmit={handleSubmit} className='grid gap-4 text-left'>
          <div>
            <label htmlFor='register-full-name' className='text-sm text-slate-400'>
              Full Name
            </label>
            <input
              id='register-full-name'
              type='text'
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              autoComplete='name'
              placeholder='Your full name'
              className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 placeholder-slate-600 rounded-lg px-4 py-2.5 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all'
            />
          </div>

          <div>
            <label htmlFor='register-contact-number' className='text-sm text-slate-400'>
              Contact Number
            </label>
            <input
              id='register-contact-number'
              type='tel'
              value={contactNumber}
              onChange={(event) => setContactNumber(event.target.value)}
              autoComplete='tel'
              placeholder='Your contact number'
              className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 placeholder-slate-600 rounded-lg px-4 py-2.5 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all'
            />
          </div>

          <div>
            <label htmlFor='register-email' className='text-sm text-slate-400'>
              Email
            </label>
            <input
              id='register-email'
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
            <label htmlFor='register-password' className='text-sm text-slate-400'>
              Password
            </label>
            <input
              id='register-password'
              type='password'
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete='new-password'
              placeholder='Create a password'
              className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 placeholder-slate-600 rounded-lg px-4 py-2.5 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all'
              required
            />
          </div>

          <div>
            <label htmlFor='register-role' className='text-sm text-slate-400'>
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
              className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 rounded-lg px-4 py-2.5 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all'
            >
              <option value='Citizen'>Citizen</option>
              <option value='FieldVolunteer'>FieldVolunteer</option>
              <option value='ShelterManager'>ShelterManager</option>
              <option value='Donor'>Donor</option>
            </select>
          </div>

          {role === 'FieldVolunteer' && (
            <>
              <div>
                <label htmlFor='register-skills' className='text-sm text-slate-400'>
                  Skills
                </label>
                <input
                  id='register-skills'
                  type='text'
                  value={skills}
                  onChange={(event) => setSkills(event.target.value)}
                  placeholder='First aid, logistics, rescue'
                  className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 placeholder-slate-600 rounded-lg px-4 py-2.5 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all'
                />
              </div>

              <div>
                <label htmlFor='register-certifications' className='text-sm text-slate-400'>
                  Certifications
                </label>
                <input
                  id='register-certifications'
                  type='text'
                  value={certifications}
                  onChange={(event) => setCertifications(event.target.value)}
                  placeholder='First aid, EMT, etc.'
                  className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 placeholder-slate-600 rounded-lg px-4 py-2.5 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all'
                />
              </div>

              <fieldset className='grid grid-cols-2 gap-3'>
                <legend className='col-span-2 text-sm text-slate-400'>Base location (optional)</legend>
                <div>
                  <label htmlFor='register-latitude' className='text-xs text-slate-500'>Latitude</label>
                  <input
                    id='register-latitude'
                    type='number'
                    step='any'
                    value={latitude}
                    onChange={(event) => setLatitude(event.target.value)}
                    className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 rounded-lg px-3 py-2 focus:outline-none focus:border-cyan-500/50'
                  />
                </div>
                <div>
                  <label htmlFor='register-longitude' className='text-xs text-slate-500'>Longitude</label>
                  <input
                    id='register-longitude'
                    type='number'
                    step='any'
                    value={longitude}
                    onChange={(event) => setLongitude(event.target.value)}
                    className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 rounded-lg px-3 py-2 focus:outline-none focus:border-cyan-500/50'
                  />
                </div>
              </fieldset>

              <div>
                <label htmlFor='register-shift' className='text-sm text-slate-400'>
                  Preferred availability shift
                </label>
                <select
                  id='register-shift'
                  value={availableShift}
                  onChange={(event) => setAvailableShift(event.target.value)}
                  className='mt-1 w-full bg-[#050b17] border border-[#1a3049] text-slate-100 rounded-lg px-4 py-2.5 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all'
                >
                  <option value=''>Select a shift (optional)</option>
                  <option value='Morning (06:00-14:00)'>Morning (06:00-14:00)</option>
                  <option value='Afternoon (14:00-22:00)'>Afternoon (14:00-22:00)</option>
                  <option value='Night (22:00-06:00)'>Night (22:00-06:00)</option>
                  <option value='24/7 On-Call'>24/7 On-Call</option>
                </select>
              </div>
            </>
          )}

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
            {isSubmitting ? 'Registering...' : 'Register'}
          </button>
        </form>

        <p className='mt-5 text-center text-sm text-slate-500'>
          Already have an account?{' '}
          <Link to='/login' className='text-cyan-400 hover:text-cyan-300'>
            Sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
