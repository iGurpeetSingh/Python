import chatsHandler from '../server/routes/chats-index.js';
import chatAgentHandler from '../server/routes/chats-agent.js';

export default async function handler(req: any, res: any) {
  if (String(req.query?.action || '').toLowerCase() === 'agent') {
    return chatAgentHandler(req, res);
  }
  return chatsHandler(req, res);
}
