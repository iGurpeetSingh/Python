import loginHandler from '../server/routes/auth-login.js';
import logoutHandler from '../server/routes/auth-logout.js';
import registerHandler from '../server/routes/auth-register.js';

export default async function handler(req: any, res: any) {
  const action = String(req.query?.action || '').toLowerCase();
  if (action === 'login') return loginHandler(req, res);
  if (action === 'logout') return logoutHandler(req, res);
  if (action === 'register') return registerHandler(req, res);
  res.setHeader('Allow', 'POST');
  return res.status(404).json({ error: 'Unknown authentication action.' });
}
