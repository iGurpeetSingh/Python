# Nixora account and private chat architecture

## Current Preview features
- Separate username/password accounts with scrypt password hashing and an HttpOnly signed session cookie.
- Exact username lookup and one-to-one private chats.
- A personal AI room for each account.
- Per-conversation AI auto-reply switch.
- Ably JWT permissions are scoped to the signed-in user's personal room and registered private chats.
- Upstash Redis stores accounts, username indexes, chat membership and AI settings. Ably Chat carries real-time messages and message history.

## Required Preview environment variables
- `ABLY_API_KEY` — Ably Root API key; server-side only.
- `GROQ_API_KEY` — Groq API key; server-side only.
- `UPSTASH_REDIS_REST_URL` — Upstash Redis REST URL.
- `UPSTASH_REDIS_REST_TOKEN` — Upstash Redis REST token.

The two Upstash variables have been added to Vercel Preview for `nixora-rebuild`. Do not add them to Production until an explicit production release is planned.

## Configure the AI webhook in Ably
After the Preview deployment is ready:

1. Open the Ably app used by Nixora.
2. Open Integrations and create a Webhook integration rule.
3. Set URL to:
   `https://python-git-nixora-rebuild-gaurisingh7878s-projects.vercel.app/api/ably-webhook`
4. Event type: `channel.message`.
5. Channel filter: `^nixora:(dm|agent):`.
6. Select Batch request, JSON encoding and Enveloped events.
7. Enable request signing and select the same Root API key configured as `ABLY_API_KEY` in Vercel.
8. Save the rule and use its test function to verify delivery.

The endpoint validates the signed raw request body, ignores AI-originated messages, and uses message serials for duplicate handling. It only sends an AI reply in a private DM when AI is enabled and the other participant is not present in that room. Personal AI rooms reply to their owner.

## User test flow
1. Register two different accounts on two separate browsers/devices.
2. On one account, search for the other account's exact username.
3. Start the private chat and send a message.
4. Verify the message appears on the other device without refresh.
5. Close or sign out the recipient device; with AI enabled and the Ably webhook configured, send a fresh message to test the offline AI reply.

## MVP boundaries
- Email verification, password reset, group chats, file attachments, voice/video calling and end-to-end encryption are not included.
- Redis stores account/chat metadata; Ably Chat provides message history. Ably's default history retention is time-limited, so this is not an archival or end-to-end encrypted messenger.
- Do not use shared demo credentials for real private conversations.
