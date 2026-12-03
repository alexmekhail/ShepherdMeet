import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import Login from './login';

const response = (data) => ({ ok: true, status: 200, json: async () => data });
const noContent = { ok: true, status: 204 };

describe('public demo', () => {
  let container;
  let root;
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    global.fetch = originalFetch;
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });

  const findButton = (container, label) =>
    [...container.querySelectorAll('button')].find((button) => button.textContent.includes(label));

  test('presents both roles and prevents new sign-in requests while a request is pending', async () => {
    let completeSignIn;
    const authenticated = jest.fn();
    global.fetch = jest.fn()
      .mockResolvedValueOnce(response({ publicDemo: true }))
      .mockImplementationOnce(() => new Promise((resolve) => { completeSignIn = resolve; }))
      .mockResolvedValueOnce(noContent);
    await act(async () => root.render(<Login onAuthenticated={authenticated} />));
    const parishioner = findButton(container, 'Explore as Parishioner');
    const administrator = findButton(container, 'Explore as Administrator');
    await act(async () => parishioner.click());
    expect(parishioner.textContent).toContain('Signing in');
    expect(parishioner.disabled).toBe(true);
    expect(administrator.disabled).toBe(true);
    await act(async () => administrator.click());
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toEqual({ role: 'parishioner' });

    await act(async () => completeSignIn({ ok: false, status: 503, json: async () => ({ detail: 'All workspaces are busy.' }) }));
    expect(container.querySelector('[role="alert"]').textContent).toBe('All workspaces are busy.');
    await act(async () => administrator.click());
    expect(JSON.parse(global.fetch.mock.calls[2][1].body)).toEqual({ role: 'admin' });
    expect(authenticated).toHaveBeenCalledTimes(1);
  });

  test('links from Google sign-in to the independent demo origin', async () => {
    global.fetch = jest.fn().mockResolvedValue(response({
      googleConfigured: true, publicDemoUrl: 'https://demo.example/',
    }));
    await act(async () => root.render(<Login onAuthenticated={jest.fn()} />));
    expect(findButton(container, 'Sign in with Google')).toBeDefined();
    expect([...container.querySelectorAll('.demo-card a')].map((link) => link.href)).toEqual([
      'https://demo.example/?demo=parishioner',
      'https://demo.example/?demo=admin',
    ]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test('shows the demo banner, refreshes fixtures after reset, and exits to sign-in', async () => {
    const profile = { isPublicDemo: true, isAdmin: true, timeZone: 'America/Los_Angeles', firstName: 'Casey' };
    global.fetch = jest.fn()
      .mockResolvedValueOnce(response(profile))
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(noContent)
      .mockResolvedValueOnce(response([{ id: 33, date: '2000-01-01', name: 'Jordan Reed', time: '10:00 AM' }]))
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce(response({ publicDemo: true }));
    await act(async () => root.render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><App /></MemoryRouter>
    ));
    expect(container.querySelector('.demo-banner').textContent).toContain('All appointments and availability are fictional.');
    await act(async () => findButton(container, 'Reset demo').click());
    expect(global.fetch.mock.calls[2][0]).toMatch(/\/auth\/demo-reset$/);
    expect(container.textContent).toContain('Jordan Reed');

    await act(async () => findButton(container, 'Exit demo').click());
    expect(global.fetch.mock.calls[4][0]).toMatch(/\/logout$/);
    expect(container.querySelector('.demo-banner')).toBeNull();
    expect(findButton(container, 'Explore as Parishioner')).toBeDefined();
  });
});
