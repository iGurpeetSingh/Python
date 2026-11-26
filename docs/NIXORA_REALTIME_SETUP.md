# Nixora realtime setup

## Implemented in nixora-rebuild

- Each browser receives a signed, HttpOnly guest session cookie.
- The browser requests a short-lived Ably JWT from /api/ably-token. The Root API key stays on the server.
- All clients join the shared Ably Chat room named nixora:general.
- Messages, room presence and typing indicators use Ably Chat.
- The /api/ably-webhook endpoint verifies signed Ably webhook requests, calls Groq, and publishes the AI response back into the room.

## Vercel environment variables

- GROQ_API_KEY
- ABLY_API_KEY (Root key; server-side only)

Set both for Production and the nixora-rebuild Preview deployment.

## Enable the Groq auto-reply webhook after deployment

1. Open the Ably app named Nixora.
2. Open Integrations and create a new Webhook integration rule.
3. Webhook URL: https://python-puce-nine.vercel.app/api/ably-webhook
4. Event type: channel.message
5. Channel filter: ^nixora:general
6. Request mode: Batched; encoding: JSON; enable the enveloped payload.
7. Enable request signing and choose the same Root API key stored in Vercel as ABLY_API_KEY.
8. Save the rule.

Unsigned webhook requests receive HTTP 401.

## Test the live room

1. Open the Nixora Preview website on two separate browsers or devices.
2. Set a different display name using the profile gear on each device.
3. Send a message from device A. It should appear on device B without refresh.
4. After the Ably webhook rule is saved, send a new message. Nixora AI should publish a Groq-generated reply into the same room.

## MVP boundaries

- This is a shared guest room, not yet private direct messages.
- Guest identity is per browser. Email/password accounts are not implemented yet.
- The room-level AI agent replies to messages whether or not a browser is online; it is not yet a per-user offline preference.
- Ably Chat manages message history; no separate database is added in this branch.
- Attachments and voice/video calling are not included in this live-text phase.
