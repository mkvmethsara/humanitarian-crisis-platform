import axios from 'axios';

const axiosClient = axios.create({
  baseURL: 'http://localhost:5129/api',
});

axiosClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('jwt');

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

axiosClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const publicRoutes = ['/', '/login', '/register'];
      const hasActiveToken = Boolean(localStorage.getItem('jwt'));
      if (hasActiveToken && !publicRoutes.includes(window.location.pathname)) {
        localStorage.removeItem('jwt');
        window.location.assign('/login');
      }
    }

    return Promise.reject(error);
  },
);

export default axiosClient;
