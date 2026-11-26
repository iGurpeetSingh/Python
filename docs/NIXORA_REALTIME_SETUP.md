# Nixora realtime setup

## Current architecture on nixora-rebuild

- Each person creates a username/password account.
- The account API validates the signed HttpOnly session cookie using a server-side secret derived from the Ably Root API key.
- Each browser receives a short-lived Ably JWT restricted to that user's personal AI room and the DM rooms that Redis says they belong to.
- Private chat uses room name `nixora:dm:<32-character-chat-id>`.
- Personal AI chat uses room name `nixora:agent:<user-id>`.
- Ably Chat provides live messages, message history, presence and typing indicators.
- Upstash Redis stores accounts, username index, chat membership and AI configuration.
- Personal AI messages are answered by an authenticated server route that invokes Groq and publishes a reply as the Nixora AI client. A signed Ably `channel.message` webhook handles only offline DM replies.

## Preview environment variables

- `ABLY_API_KEY`
- `GROQ_API_KEY`
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`

Set these for the `nixora-rebuild` Preview environment. Do not change Production while testing.

## Enable offline AI replies

Create an Ably Webhook integration rule with:

- URL: `https://python-git-nixora-rebuild-gaurisingh7878s-projects.vercel.app/api/ably-webhook`
- Event type: `channel.message`
- Channel filter: `^nixora:dm:`
- Request mode: Batch
- Encoding: JSON
- Enveloped: enabled
- Request signing: enabled, using the same Root API key as `ABLY_API_KEY`

The webhook handler strips Ably Chat's `::$chat` suffix before opening the room. It handles only DM rooms, checks the recipient's presence and the stored AI setting before replying. Personal AI replies use the authenticated `/api/agent/reply` endpoint and do not depend on an Ably webhook. The route verifies the signed-in user's message serial against that user's own agent room, prevents duplicate processing with a Redis lock, and publishes the reply back to the same room.

## Two-device test

1. On device A, create an account with a unique username.
2. On device B, create a different account.
3. In A's Nixora sidebar, search the exact username from B and open a private chat.
4. Send text from A and confirm B receives it live without reloading.
5. Reply from B and confirm A receives it.
6. Test chat history by refreshing each device.
7. With B signed out/offline and AI enabled, send a new message from A. After the Ably webhook rule is saved, confirm Nixora AI replies in the same conversation.

## Not included in this MVP

No email verification, password reset, group chat, attachments, audio/video calls or end-to-end encryption. Ably Chat's message history is not an unlimited archive; use dedicated durable message storage before promising long-term retention.
