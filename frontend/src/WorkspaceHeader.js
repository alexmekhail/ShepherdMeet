import { NavLink } from 'react-router-dom';
import { API_URL } from './schedule';
import { useState } from 'react';
import ThemeToggle from './ThemeToggle';
import churchLogo from './spsdlogo.png';

export default function WorkspaceHeader({ profile, onSignOut, onReset }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function runAction(path, onSuccess, message) {
    setPending(true);
    setError('');
    try {
      const response = await fetch(API_URL + path, { method: 'POST', credentials: 'include' });
      if (profile.isPublicDemo && response.status === 401) {
        onSignOut();
        return;
      }
      if (!response.ok) throw new Error();
      onSuccess();
    } catch {
      setError(message);
    } finally {
      setPending(false);
    }
  }

  function signOut() {
    return runAction('/logout', () => {
      if (profile.demoExitUrl) window.location.assign(profile.demoExitUrl);
      else onSignOut();
    }, 'Could not sign out. Try again.');
  }
  return (
    <header className="workspace-header">
      <div className="header-inner">
        <NavLink className="brand" to="/">
          <img className="brand-logo" src={churchLogo} width="40" height="40" alt="" />
          ShepherdMeet
        </NavLink>
        {profile && <nav aria-label="Main navigation">
          <NavLink to="/" end>Appointments</NavLink>
          <NavLink to={profile.isAdmin ? '/availability' : '/book'}>
            {profile.isAdmin ? 'Manage availability' : 'Book a meeting'}
          </NavLink>
        </nav>}
        <ThemeToggle />
        {profile && <div className="header-account">
          <div className="account-identity">
            <strong>{profile.firstName} {profile.lastName}</strong>
            <span>{profile.isAdmin ? 'Schedule administrator' : 'Parishioner'}</span>
          </div>
          <button type="button" className="secondary" onClick={signOut} disabled={pending}>{profile.isPublicDemo ? 'Exit demo' : 'Sign out'}</button>
          {error && <p className="error" role="alert">{error}</p>}
        </div>}
      </div>
      {profile?.isPublicDemo && <div className="demo-banner">
        <span>Demo mode · All appointments and availability are fictional.</span>
        <button type="button" className="secondary" disabled={pending}
          onClick={() => runAction('/auth/demo-reset', onReset, 'Could not reset the demo. Try again.')}>
          Reset demo
        </button>
      </div>}
    </header>
  );
}
