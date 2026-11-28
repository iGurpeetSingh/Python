import chatsHandler from '../server/routes/chats-index.js';
import chatAgentHandler from '../server/routes/chats-agent.js';
import membersHandler from '../server/routes/members.js';
import accountDetailsHandler from '../server/routes/account-details.js';

export default async function handler(req: any, res: any) {
  if (String(req.query?.action || '').toLowerCase() === 'members') return membersHandler(req, res);
  if (String(req.query?.action || '').toLowerCase() === 'account-details') return accountDetailsHandler(req, res);
  if (String(req.query?.action || '').toLowerCase() === 'agent') {
    return chatAgentHandler(req, res);
  }
  return chatsHandler(req, res);
}
