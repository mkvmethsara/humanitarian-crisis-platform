import { useState, type FormEvent } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

const inputClasses =
  'w-full rounded-xl border border-slate-700/80 bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20';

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
    <main className='min-h-screen flex items-center justify-center bg-slate-950 p-4 sm:p-6 font-sans text-slate-100'>
      <div className='w-full max-w-5xl overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl grid grid-cols-1 lg:grid-cols-12'>
        {/* Left Brand Panel */}
        <aside className='relative lg:col-span-4 flex flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 p-8 sm:p-10 border-b lg:border-b-0 lg:border-r border-slate-800/80'>
          <div className='relative z-10'>
            <div className='flex items-center gap-2.5 text-lg font-bold tracking-tight text-white'>
              <div className='flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600/20 border border-teal-500/30 text-teal-400'>
                <svg className='h-5 w-5' fill='none' stroke='currentColor' viewBox='0 0 24 24' aria-hidden='true'>
                  <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='2.2' d='M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z' />
                </svg>
              </div>
              Human Aid
            </div>

            <div className='mt-8 lg:mt-14'>
              <h2 className='text-2xl sm:text-3xl font-bold tracking-tight text-white'>
                Join the response network.
              </h2>
              <p className='mt-3 text-sm leading-relaxed text-slate-400'>
                Create an account to report crises, volunteer in the field, manage shelters, or support relief efforts.
              </p>
              <Link
                to='/'
                className='mt-6 inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900/70 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-teal-500/50 hover:text-white'
              >
                <span aria-hidden='true'>←</span> Back to Crisis Reporting
              </Link>
            </div>
          </div>

          <svg
            aria-hidden='true'
            className='pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 text-teal-500/15'
            viewBox='0 0 200 200'
            fill='none'
          >
            <circle cx='100' cy='100' r='90' stroke='currentColor' strokeWidth='1.5' />
            <circle cx='120' cy='120' r='70' stroke='currentColor' strokeWidth='1.5' />
          </svg>
        </aside>

        {/* Right Form Panel */}
        <section aria-labelledby='register-title' className='lg:col-span-8 p-8 sm:p-10'>
          <div className='mx-auto w-full max-w-xl'>
            <h1 id='register-title' className='text-2xl font-bold tracking-tight text-white'>
              Create an account
            </h1>
            <p className='mt-1.5 text-sm text-slate-400'>
              Select your role and enter your details to get started.
            </p>

            <form onSubmit={handleSubmit} className='mt-6 space-y-4'>
              <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
                <div>
                  <label htmlFor='register-full-name' className='block text-xs font-semibold text-slate-300 mb-1.5'>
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
                  <label htmlFor='register-contact-number' className='block text-xs font-semibold text-slate-300 mb-1.5'>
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
                  <label htmlFor='register-email' className='block text-xs font-semibold text-slate-300 mb-1.5'>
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
                  <label htmlFor='register-password' className='block text-xs font-semibold text-slate-300 mb-1.5'>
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
                <label htmlFor='register-role' className='block text-xs font-semibold text-slate-300 mb-1.5'>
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
                <div className='space-y-4 rounded-2xl border border-slate-800 bg-slate-950/40 p-4'>
                  <p className='text-xs font-semibold uppercase tracking-wider text-teal-400'>
                    Field Volunteer Details
                  </p>

                  <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
                    <div>
                      <label htmlFor='register-skills' className='block text-xs font-semibold text-slate-300 mb-1.5'>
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
                      <label htmlFor='register-certifications' className='block text-xs font-semibold text-slate-300 mb-1.5'>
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
                      <label htmlFor='register-latitude' className='block text-xs font-semibold text-slate-300 mb-1.5'>
                        Base Latitude <span className='font-normal text-slate-500'>(opt.)</span>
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
                      <label htmlFor='register-longitude' className='block text-xs font-semibold text-slate-300 mb-1.5'>
                        Base Longitude <span className='font-normal text-slate-500'>(opt.)</span>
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
                      <label htmlFor='register-shift' className='block text-xs font-semibold text-slate-300 mb-1.5'>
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
                {isSubmitting ? 'Creating account...' : 'Create account'}
              </button>
            </form>

            <p className='mt-6 text-center text-sm text-slate-400'>
              Already have an account?{' '}
              <Link to='/login' className='font-semibold text-teal-400 transition hover:text-teal-300'>
                Sign in
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}