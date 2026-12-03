import React, { useCallback, useEffect, useRef, useState } from 'react';
import './Login.css';
import logo from './spsdlogo.png';

import { API_URL, api } from './schedule';

const Login = ({ onAuthenticated }) => {
  const [demoLoading, setDemoLoading] = useState(null);
  const [error, setError] = useState('');
  const [options, setOptions] = useState(null);

  function loadOptions(signal) {
    setError('');
    api('/auth/options', { signal }).then(setOptions).catch((err) => {
      if (err.name !== 'AbortError') setError('Sign-in options could not be loaded.');
    });
  }

  useEffect(() => {
    const controller = new AbortController();
    loadOptions(controller.signal);
    return () => controller.abort();
  }, []);

  const handleGoogleSignIn = () => {
    window.location.href = `${API_URL}/login`;
  };

  const inFlight = useRef(false);
  const attemptedLink = useRef(false);
  const handleDemoLogin = useCallback(async (role) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setDemoLoading(role);
    setError('');
    try {
      await api(options?.publicDemo ? '/auth/public-demo' : '/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      await onAuthenticated();
    } catch (err) {
      setError(err.message || 'Demo sign-in failed. Please try again.');
    } finally {
      inFlight.current = false;
      setDemoLoading(null);
    }
  }, [onAuthenticated, options]);

  useEffect(() => {
    if (!options?.publicDemo || attemptedLink.current) return;
    const url = new URL(window.location.href);
    const role = url.searchParams.get('demo');
    if (role !== 'parishioner' && role !== 'admin') return;
    attemptedLink.current = true;
    url.searchParams.delete('demo');
    window.history.replaceState(window.history.state, '', url);
    handleDemoLogin(role);
  }, [options, handleDemoLogin]);

  const showDemo = options?.publicDemo || options?.publicDemoUrl || options?.demoEnabled;
  const demos = [
    { role: 'parishioner', title: 'Parishioner', icon: '👤︎', description: 'Book appointments and manage your personal schedule.' },
    { role: 'admin', title: 'Administrator', icon: '⚙︎', description: 'Manage availability and explore appointment administration.' },
  ];

  return (
    <section className={showDemo ? "login-container login-with-demo" : "login-container"} aria-labelledby="sign-in-heading">
      <img src={logo} alt="St. Philopater and St. Demiana Church" className="logo" />
      <h1 id="sign-in-heading">Sign in</h1>
      <p className="muted">Schedule a meeting with your parish priest.</p>
      {error && <p className="error" role="alert">{error}</p>}

      {!options && !error && <p role="status">Loading sign-in options…</p>}
      {!options && error && <button className="secondary" onClick={() => loadOptions()}>Retry</button>}
      {options && !options.googleConfigured && !showDemo && <p>Sign-in is currently unavailable.</p>}
      {options?.googleConfigured && <button className="gsi-material-button" onClick={handleGoogleSignIn}>
        <div className="gsi-material-button-content-wrapper">
          <div className="gsi-material-button-icon">
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              xmlnsXlink="http://www.w3.org/1999/xlink"
              style={{ display: 'block', width: '24px', height: '24px' }}
            >
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
              <path fill="none" d="M0 0h48v48H0z"></path>
            </svg>
          </div>
          <span className="gsi-material-button-contents">Sign in with Google</span>
        </div>
      </button>}

      {showDemo && <section className="demo-section" aria-labelledby="explore-heading">
        <h2 id="explore-heading">Explore ShepherdMeet</h2>
        <p>Try ShepherdMeet without creating an account.</p>
        <div className="demo-grid" aria-busy={demoLoading !== null}>
          {demos.map(({ role, title, icon, description }) => {
            const label = `Explore as ${title}`;
            const destination = options.publicDemoUrl && new URL(options.publicDemoUrl);
            if (destination) destination.searchParams.set('demo', role);
            return <article className="demo-card" key={role}>
              <h3><span aria-hidden="true">{icon}</span> {title} Demo</h3>
              <p>{description}</p>
              {destination
                ? <a className="demo-button" href={destination.href}>{label}</a>
                : <button className="demo-button" disabled={demoLoading !== null}
                    onClick={() => handleDemoLogin(role)}>{demoLoading === role ? 'Signing in…' : label}</button>}
            </article>;
          })}
        </div>
        <p className="muted">Demo activity uses fictional data isolated from real appointments.</p>
        {options.exitUrl && <a href={options.exitUrl}>Return to ShepherdMeet sign-in</a>}
      </section>}
    </section>
  );
};

export default Login;
