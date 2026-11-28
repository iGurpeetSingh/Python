import { createChatClient } from '@ably/chat';
import type { User } from './auth.js';
import { getMemberDirectory, getRegisteredMembers, type DirectoryUser } from './members.js';
import { ensurePrivateChat } from './private-chat.js';
import { resetAccountPasswordForOwner, userIdFromAccountUid } from './account-security.js';
import { isNixoraOwner } from './owner.js';

export type GuriAgentAction =
  | { type: 'refresh_chats' }
  | { type: 'start_call'; chatId: string; mode: 'voice' | 'video'; username: string; displayName: string };

export type GuriAgentToolResult = { reply: string; action?: GuriAgentAction } | null;

const cleanCommand = (value: string) => value
  .trim()
  .replace(/^(?:hey\s+)?guri[,:\s-]*/i, '')
  .replace(/^(?:please\s+)/i, '')
  .trim();

function romanizeHindiName(value: string): string {
  const consonants: Record<string, string> = {
    'क':'k','ख':'kh','ग':'g','घ':'gh','ङ':'n',
    'च':'ch','छ':'chh','ज':'j','झ':'jh','ञ':'n',
    'ट':'t','ठ':'th','ड':'d','ढ':'dh','ण':'n',
    'त':'t','थ':'th','द':'d','ध':'dh','न':'n',
    'प':'p','फ':'ph','ब':'b','भ':'bh','म':'m',
    'य':'y','र':'r','ल':'l','व':'v','श':'sh','ष':'sh','स':'s','ह':'h',
    'क़':'q','ख़':'kh','ग़':'g','ज़':'z','ड़':'r','ढ़':'rh','फ़':'f','य़':'y',
  };
  const vowels: Record<string, string> = {
    'अ':'a','आ':'aa','इ':'i','ई':'ii','उ':'u','ऊ':'uu','ऋ':'ri',
    'ए':'e','ऐ':'ai','ओ':'o','औ':'au','ऑ':'o','ऍ':'e',
  };
  const signs: Record<string, string> = {
    'ा':'aa','ि':'i','ी':'ii','ु':'u','ू':'uu','ृ':'ri',
    'े':'e','ै':'ai','ो':'o','ौ':'au','ॉ':'o','ॅ':'e',
  };
  const input = value.normalize('NFC');
  let output = '';
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (consonants[char]) {
      output += consonants[char] + 'a';
    } else if (vowels[char]) {
      output += vowels[char];
    } else if (signs[char]) {
      output = output.endsWith('a') ? output.slice(0, -1) + signs[char] : output + signs[char];
    } else if (char === '्') {
      output = output.endsWith('a') ? output.slice(0, -1) : output;
    } else if (char === 'ं' || char === 'ँ') {
      output += 'n';
    } else if (char === 'ः') {
      output += 'h';
    } else if (char === '़' || char === 'ऽ' || char === '‍' || char === '‌') {
      continue;
    } else {
      output += char;
    }
  }
  return output
    .replace(/aa|ii|uu/g, (match) => match[0])
    .replace(/ph/g, 'f')
    .replace(/chh/g, 'ch')
    .replace(/sh/g, 's')
    .replace(/a$/g, '');
}

const normalizeName = (value: string) => romanizeHindiName(value)
  .toLocaleLowerCase()
  .replace(/ee/g, 'i')
  .replace(/oo/g, 'u')
  .replace(/aa/g, 'a')
  .replace(/ph/g, 'f')
  .replace(/^@/, '')
  .replace(/[^a-z0-9]/g, '');

async function resolveMember(ownerId: string, rawQuery: string): Promise<
  | { user: DirectoryUser }
  | { matches: DirectoryUser[] }
  | { missing: true }
> {
  const query = rawQuery.trim().replace(/^@/, '').replace(/[,.!?।]+$/g, '').trim();
  if (!query) return { missing: true };
  const members = (await getRegisteredMembers(ownerId)).filter((member) => !member.accountStatus || member.accountStatus === 'active');
  const usernameMatches = members.filter((member) => member.username.toLowerCase() === query.toLowerCase());
  if (usernameMatches.length === 1) return { user: usernameMatches[0] };
  const exactNameMatches = members.filter((member) => normalizeName(member.displayName) === normalizeName(query));
  if (exactNameMatches.length === 1) return { user: exactNameMatches[0] };
  if (exactNameMatches.length > 1) return { matches: exactNameMatches.slice(0, 8) };
  const partial = members.filter((member) =>
    member.username.toLowerCase().includes(query.toLowerCase()) ||
    normalizeName(member.displayName).includes(normalizeName(query)),
  );
  if (partial.length === 1) return { user: partial[0] };
  if (partial.length > 1) return { matches: partial.slice(0, 8) };
  return { missing: true };
}

function renderChoices(members: DirectoryUser[]): string {
  return members.map((member, index) => (index + 1) + '. ' + member.displayName + ' — @' + member.username).join('\n');
}

async function resolveReply(ownerId: string, query: string): Promise<
  | { user: DirectoryUser }
  | { reply: string }
> {
  const result = await resolveMember(ownerId, query);
  if ('user' in result) return result;
  if ('matches' in result) {
    return { reply: 'इस नाम से कई members मिले हैं। कृपया exact username बताइए:\n' + renderChoices(result.matches) };
  }
  return { reply: 'इस नाम से कोई registered member नहीं मिला। Members Page पर username जाँचें या exact username बताइए।' };
}

function parsePasswordResetCommand(text: string): { target: string } | null {
  const hasPassword = /(password|passcode|पासवर्ड)/iu.test(text);
  const hasResetVerb = /(reset|update|change|बदल|अपडेट|रीसेट|बना\s+दो|बना\s+दीजिए)/iu.test(text);
  if (!hasPassword || !hasResetVerb) return null;

  const uid = text.match(/\b(?:OWN|USR)-[a-f0-9]{32}\b/i);
  if (uid) return { target: uid[0].toUpperCase() };

  const uuid = text.match(/\b[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\b/i);
  if (uuid) return { target: uuid[0].toLowerCase() };

  const explicitUsername = text.match(/@([a-z0-9_]{3,20})/i)
    || text.match(/(?:username|user\s*name|यूजरनेम)\s*[:=]?\s*([a-z0-9_]{3,20})/i)
    || text.match(/(?:for|of)\s+([a-z0-9_]{3,20})\s*$/i)
    || text.match(/(?:^|\s)([a-z][a-z0-9_]{2,19})\s+(?:ka|ki|ke|का|की|के)\s+(?:password|पासवर्ड)/iu);

  return { target: explicitUsername?.[1] ? explicitUsername[1].toLowerCase() : '' };
}

function parseCallCommand(text: string): { target: string; mode: 'voice' | 'video' } | null {
  const action = '(?:karo|kar do|lagao|laga do|करो|कर दो|लगाओ|लगा दो|लगाइए)';
  const match = text.match(new RegExp('^(.+?)\s+(?:ko|को)\s+(?:(video|वीडियो|voice|वॉइस)\s*)?(?:call|कॉल)(?:\s+' + action + ')?$', 'iu'))
    || text.match(new RegExp('^(.+?)\s+(?:(video|वीडियो|voice|वॉइस)\s*)?(?:call|कॉल)\s+' + action + '$', 'iu'));
  if (!match) return null;
  const requested = (match[2] || '').toLowerCase();
  return { target: match[1].trim(), mode: requested.includes('video') || requested.includes('वीडियो') ? 'video' : 'voice' };
}

function parseAddFriendCommand(text: string): string | null {
  const patterns = [
    /^(.+?)\s+(?:ko|को)\s+(?:friend|फ्रेंड|दोस्त)\s+(?:add|एड|जोड़|जोड़ो)(?:\s+(?:karo|kar do|करो|कर दो))?$/iu,
    /^(?:friend|फ्रेंड|दोस्त)\s+(?:add|एड|जोड़|जोड़ो)(?:\s+(?:karo|kar do|करो|कर दो))?\s+(.+)$/iu,
    /^(?:add\s+friend|friend\s+add)\s+(.+)$/iu,
    /^(?:दोस्त\s+जोड़ो|फ्रेंड\s+ऐड\s+करो)\s+(.+)$/iu,
    /^(.+?)\s+(?:ko|को)\s+(?:apna\s+)?(?:friend|फ्रेंड|दोस्त)\s+(?:banao|बनाओ)$/iu,
    /^(.+?)\s+(?:ko|को)\s+(?:friend|फ्रेंड|दोस्त)\s+(?:में\s+जोड़ो|list\s+mein\s+add\s+karo)$/iu,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const target = match?.[1]?.trim();
    if (target) return target;
  }
  return null;
}

function parseSendMessageCommand(text: string): { target: string; message: string } | null {
  const endings = '(?:bhejo|bhej\s+do|bhej\s+dena|bhejdo|send(?:\s+(?:it|message))?(?:\s+karo)?|likho|likh\s+do|likh\s+kar\s+bhejo|भेजो|भेज\s+दो|भेज\s+देना|लिखो|लिख\s+दो|भेजकर\s+भेजो)';
  const match = text.match(new RegExp('^(.+?)\s+(?:ko|को)\s+(.+?)\s+' + endings + '$', 'iu'));
  if (!match) return null;
  const target = match[1].trim().replace(/[,.!?।]+$/g, '').trim();
  const message = match[2].trim().replace(/^["'“”‘’]|["'“”‘’]$/g, '');
  if (!target || !message || message.length > 1200) return null;
  return { target, message };
}

function renderMemberSummary(
  counts: { totalRegistered: number; addedFriends: number; notAdded: number; newToday: number; newThisWeek: number },
): string {
  return [
    'Nixora Member Report:',
    '• Total registered members: ' + counts.totalRegistered,
    '• Added friends: ' + counts.addedFriends,
    '• Not added yet: ' + counts.notAdded,
    '• New registrations today: ' + counts.newToday,
    '• New registrations in the last 7 days: ' + counts.newThisWeek,
  ].join('\n');
}

export async function executeGuriMemberCommand(
  owner: User,
  rawText: string,
  realtime: any,
): Promise<GuriAgentToolResult> {
  const text = cleanCommand(rawText);
  const low = text.toLocaleLowerCase();

  const passwordReset = parsePasswordResetCommand(text);
  if (passwordReset) {
    if (!isNixoraOwner(owner.id)) {
      return { reply: 'Account passwords केवल verified Owner ही reset कर सकता है।' };
    }
    if (!passwordReset.target) {
      return { reply: 'Password Reset करने के लिए exact UID (OWN-/USR- से शुरू होने वाली ID) या @username बताइए। पुराने password को retrieve नहीं किया जा सकता।' };
    }

    let targetUserId = userIdFromAccountUid(passwordReset.target);
    if (!targetUserId && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(passwordReset.target)) {
      targetUserId = passwordReset.target.toLowerCase();
    }

    let targetUser: User | DirectoryUser | null = null;
    if (targetUserId === owner.id) {
      targetUser = owner;
    } else if (targetUserId) {
      const members = await getRegisteredMembers(owner.id);
      targetUser = members.find((member) => member.id === targetUserId) || null;
    } else {
      const resolved = await resolveReply(owner.id, passwordReset.target);
      if ('reply' in resolved) return { reply: resolved.reply };
      targetUser = resolved.user;
      targetUserId = resolved.user.id;
    }

    if (!targetUser || !targetUserId) {
      return { reply: 'इस UID या username से कोई registered account नहीं मिला। Account Details में UID जाँचें और दोबारा बताइए।' };
    }

    try {
      const reset = await resetAccountPasswordForOwner(owner.id, targetUserId, 'owner-ai');
      return {
        reply: [
          'Password Reset सफल हो गया।',
          'UID: ' + reset.uid,
          'Username: @' + reset.username,
          'Temporary Password: ' + reset.temporaryPassword,
          'Expiry: 30 मिनट',
          'यूजर को यह password सुरक्षित तरीके से भेजें। पहली successful login पर उसे अपना नया permanent password सेट करना होगा।',
          'पुराना password और पहले के login sessions अब काम नहीं करेंगे।',
        ].join('\n'),
      };
    } catch (error) {
      return { reply: error instanceof Error ? error.message : 'Password Reset पूरा नहीं हो पाया।' };
    }
  }

  const call = parseCallCommand(text);
  if (call) {
    const resolved = await resolveReply(owner.id, call.target);
    if ('reply' in resolved) return { reply: resolved.reply };
    const chat = await ensurePrivateChat(owner, resolved.user as User);
    return {
      reply: resolved.user.displayName + ' के लिए ' + (call.mode === 'video' ? 'video' : 'voice') + ' call शुरू कर रही हूँ। फोन और camera/microphone permission तैयार रखें।',
      action: {
        type: 'start_call',
        chatId: chat.id,
        mode: call.mode,
        username: resolved.user.username,
        displayName: resolved.user.displayName,
      },
    };
  }

  const send = parseSendMessageCommand(text);
  if (send) {
    const resolved = await resolveReply(owner.id, send.target);
    if ('reply' in resolved) return { reply: resolved.reply };
    const privateChat = await ensurePrivateChat(owner, resolved.user as User);
    const chatClient = createChatClient(realtime);
    const room = await chatClient.rooms.get('nixora:dm:' + privateChat.id);
    await room.messages.send({
      text: send.message,
      metadata: {
        senderName: 'Guri AI',
        agent: true,
        agentAction: 'member-message',
        source: 'owner-command',
      },
    });
    return {
      reply: 'आपका message "' + send.message + '" ' + resolved.user.displayName + ' (@' + resolved.user.username + ') को भेज दिया गया है।' +
        (privateChat.created ? ' नई private chat भी बना दी गई है।' : ''),
      action: { type: 'refresh_chats' },
    };
  }

  const addTarget = parseAddFriendCommand(text);
  if (addTarget) {
    const resolved = await resolveReply(owner.id, addTarget);
    if ('reply' in resolved) return { reply: resolved.reply };
    const privateChat = await ensurePrivateChat(owner, resolved.user as User);
    return {
      reply: privateChat.created
        ? resolved.user.displayName + ' (@' + resolved.user.username + ') को आपकी Nixora friend list में add कर दिया है।'
        : resolved.user.displayName + ' (@' + resolved.user.username + ') पहले से आपकी friend list में हैं।',
      action: { type: 'refresh_chats' },
    };
  }

  const asksLoginActivity = /(login|log in|लॉगिन)/iu.test(text)
    && /(कौन|किसने|आज|अभी|recent|latest|last|सबसे नया|किया|हुआ|हुए|activity|कब)/iu.test(text);
  if (asksLoginActivity) {
    const allMembers = await getRegisteredMembers(owner.id);
    const loggedIn = allMembers
      .filter((member) => typeof member.lastLoginAt === 'number' && member.lastLoginAt > 0)
      .sort((a, b) => (b.lastLoginAt || 0) - (a.lastLoginAt || 0));
    const now = Date.now();
    const indiaDateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(now));
    const indiaDate = Object.fromEntries(indiaDateParts.map((part) => [part.type, part.value]));
    const todayStart = Date.parse(indiaDate.year + '-' + indiaDate.month + '-' + indiaDate.day + 'T00:00:00+05:30');
    const todayLogins = loggedIn.filter((member) => (member.lastLoginAt || 0) >= todayStart && (member.lastLoginAt || 0) <= now);
    const selected = /आज|today/i.test(text) ? todayLogins : loggedIn;
    const rows = selected.slice(0, 20).map((member, index) =>
      (index + 1) + '. ' + member.displayName + ' — @' + member.username +
      ' · ' + new Date(member.lastLoginAt || 0).toLocaleString('en-IN'),
    );
    return {
      reply: (/आज|today/i.test(text) ? 'आज login करने वाले members' : 'हाल के successful logins') +
        ':\n' + (rows.length ? rows.join('\n') : 'इस समय tracked login record नहीं मिला।') +
        '\n\nआज के logins: ' + todayLogins.length +
        '\nकुल tracked members with login: ' + loggedIn.length +
        '\nNote: पुराने accounts का पिछला login history उपलब्ध नहीं था; नए successful logins से tracking शुरू हुई है।',
    };
  }

  const asksNew = /(new|नए|नया|नए सदस्य|हाल ही|recent|latest|आज register|आज जुड़|अभी जुड़)/iu.test(text)
    && /(member|members|user|users|मेंबर|मेम्बर|यूज़र|यूजर|लोग|बंदा|बंदे|सदस्य|registered|register|रजिस्टर)/iu.test(text);
  const asksNotAdded = /(not added|अभी तक add नहीं|add नहीं हुए|जो add नहीं|बाकी members|बाकी मेंबर)/iu.test(text);
  const asksAdded = /(added friends|friend list|friends list|मेरे दोस्त|मेरी friend|फ्रेंड लिस्ट|जो add हैं|added member)/iu.test(text);
  const asksCount = /(कितने|कितना|कितनी|total|count|संख्या|गिनती|how many|number of)/iu.test(text)
    && /(member|members|user|users|friend|friends|मेंबर|मेम्बर|यूज़र|यूजर|लोग|बंदा|बंदे|दोस्त|सदस्य|registered)/iu.test(text);
  const asksList = /(list|सूची|दिखाओ|बताओ|कौन-कौन|नाम बताओ|members बताओ|members दिखाओ|सभी दिखाओ)/iu.test(text)
    && /(member|members|user|users|friend|friends|मेंबर|मेम्बर|यूज़र|यूजर|लोग|दोस्त|सदस्य|register|रजिस्टर)/iu.test(text);

  if (asksNew || asksNotAdded || asksAdded || asksCount || asksList) {
    const status = asksNotAdded ? 'not-added' : asksAdded ? 'added' : 'all';
    const directory = await getMemberDirectory(owner.id, { status, page: 1, pageSize: 30 });
    if (asksCount && !asksList && !asksNew) {
      const counts = directory.counts;
      const selected = asksNotAdded ? 'अभी add नहीं हुए members: ' + counts.notAdded
        : asksAdded ? 'Added friends: ' + counts.addedFriends
        : 'Total registered members: ' + counts.totalRegistered;
      return { reply: selected + '\n' + renderMemberSummary(counts) };
    }
    const rows = directory.members.slice(0, 20).map((member, index) =>
      (index + 1) + '. ' + member.displayName + ' — @' + member.username +
      (member.friendStatus === 'added' ? ' (Added)' : ' (Not added)'),
    );
    const heading = asksNew ? 'Recently registered members' : asksNotAdded ? 'Members not added yet' : asksAdded ? 'Your added friends' : 'Registered Nixora members';
    return {
      reply: heading + ':\n' + (rows.length ? rows.join('\n') : 'इस category में अभी कोई member नहीं मिला।') +
        '\n\n' + renderMemberSummary(directory.counts) +
        (directory.indexing ? '\nपुराने accounts की directory अभी index हो रही है। कुछ seconds बाद फिर पूछें।' : '') +
        (directory.hasMore ? '\nयह पहली 20 entries हैं। पूरी list के लिए कहें: "अगले members दिखाओ" या Members Page खोलें।' : ''),
    };
  }

  return null;
}
