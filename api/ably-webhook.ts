import { createHmac, timingSafeEqual } from 'node:crypto';
import { createChatClient } from '@ably/chat';
import { createRealtimeClient, Message } from '@ably/pubsub-server';

export const config = { api: { bodyParser: false }, maxDuration: 10 };
const AI_ID = 'nixora-ai-agent';

async function readBody(req: any): Promise<Buffer> {
  const chunks: Buffer[]=[]; let size=0;
  for await (const chunk of req) { const part=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk); size+=part.length; if(size>1024*1024) throw new Error('Payload too large'); chunks.push(part); }
  return Buffer.concat(chunks);
}
function verify(raw: Buffer, headers: Record<string,any>) {
  const key=process.env.ABLY_API_KEY||''; const split=key.indexOf(':'); if(split<1||split===key.length-1)return false;
  if(String(headers['x-ably-key']||'')!==key.slice(0,split))return false;
  const signature=String(headers['x-ably-signature']||''); if(!signature)return false;
  const expected=createHmac('sha256',key.slice(split+1)).update(raw).digest();
  const actual=Buffer.from(signature,'base64'); return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
async function answerWithGroq(text:string,context:Array<{role:string;content:string}>,system:string) {
  const key=process.env.GROQ_API_KEY; if(!key)throw new Error('Groq key is not configured.');
  const response=await fetch('https://api.groq.com/openai/v1/chat/completions',{
    method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({model:'openai/gpt-oss-120b',messages:[{role:'system',content:system},...context,{role:'user',content:text}],max_completion_tokens:350,temperature:0.7}),
    signal:AbortSignal.timeout(7500),
  });
  const data=await response.json() as any; if(!response.ok)throw new Error('Groq HTTP '+response.status);
  const result=data?.choices?.[0]?.message?.content; if(typeof result!=='string'||!result.trim())throw new Error('Groq returned an empty answer.');
  return result.trim().slice(0,3500);
}
export default async function handler(req:any,res:any) {
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  let raw:Buffer; try{raw=await readBody(req)}catch{return res.status(413).json({error:'Payload too large'})}
  if(!verify(raw,req.headers||{}))return res.status(401).json({error:'Invalid webhook signature'});
  let payload:any; try{payload=JSON.parse(raw.toString('utf8'))}catch{return res.status(400).json({error:'Invalid JSON'})}
  const entries=Array.isArray(payload.items)?payload.items:[payload];
  const events:Array<{channel:string;messages:any[]}>= [];
  for(const entry of entries){
    const source=entry?.source||entry?.name||payload?.source;
    if(source&&source!=='channel.message')continue;
    const channel=String(entry?.channel||entry?.channelId||entry?.data?.channelId||payload?.channel||'');
    const messages=entry?.messages||entry?.data?.messages||payload?.messages||[];
    if((channel.startsWith('nixora:dm:')||channel.startsWith('nixora:agent:'))&&Array.isArray(messages)&&messages.length)events.push({channel,messages});
  }
  if(!events.length)return res.status(200).json({received:true,processed:0});
  const key=process.env.ABLY_API_KEY;if(!key)return res.status(503).json({error:'Ably not configured'});
  const realtime=createRealtimeClient({key,clientId:AI_ID});const chat=createChatClient(realtime);
  let processed=0,skipped=0;
  try{
    for(const event of events){
      const room=await chat.rooms.get(event.channel);
      const decoded=await Message.fromEncodedArray(event.messages) as any[];
      for(const incoming of decoded){
        const text=String(incoming?.data?.text||'').trim();const serial=String(incoming?.serial||'');const sender=String(incoming?.clientId||'');
        if(!text||!serial||sender===AI_ID){skipped++;continue}
        const history=await room.messages.history({limit:30});
        if(history.items.some((m:any)=>m.metadata?.sourceSerial===serial)){skipped++;continue}
        const context=history.items.filter((m:any)=>m.serial!==serial).slice(0,8).reverse().map((m:any)=>({role:m.clientId===AI_ID?'assistant':'user',content:String(m.text||'').slice(0,1200)}));
        const system=event.channel.startsWith('nixora:agent:')
          ? 'You are this user’s private Nixora AI assistant. Help with questions and tasks conversationally. Match the user language. Never claim real-world actions.'
          : 'You are Nixora AI, a shared optional assistant in a private two-person chat. Reply helpfully and briefly in the language of the latest message. Do not impersonate either participant or claim real-world actions.';
        const response=await answerWithGroq(text.slice(0,3000),context,system);
        await room.messages.send({text:response,metadata:{senderName:'Nixora AI',agent:true,sourceSerial:serial}});
        processed++;
      }
    }
    return res.status(200).json({received:true,processed,skipped});
  }catch(error){console.error('Nixora webhook error',error);return res.status(500).json({error:'AI message processing failed'});}
  finally{try{realtime.connection.close()}catch{/* cleanup */}}
}
