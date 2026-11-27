# Nixora realtime setup

## Current architecture

- Each person creates a username/password account.
- The account API validates a signed HttpOnly session cookie.
- Each browser receives a short-lived Ably JWT limited to the private DM rooms and RTC signaling rooms that account belongs to.
- Private chat rooms use `nixora:dm:<32-character-chat-id>`; call signaling uses `nixora:rtc:<32-character-chat-id>`.
- Ably Chat provides live messages, history, presence and typing indicators.
- Upstash Redis stores accounts, username indexes, chat membership, profile details and each participant's own per-chat AI setting.
- Groq generates contextual auto-replies. A signed Ably `channel.message` webhook triggers those replies.

## Production environment

Vercel Production requires:

- `ABLY_API_KEY`
- `GROQ_API_KEY`
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`
- `NIXORA_OWNER_USER_ID` — Guri's account UUID, so saved Personal AI Rules are included in his replies.

## Enable DM AI auto-reply

Create or update an Ably Webhook integration rule with:

- URL: `https://python-puce-nine.vercel.app/api/ably-webhook`
- Event type: `channel.message`
- Channel filter: `^nixora:dm:`
- Request mode: Batch
- Encoding: JSON
- Enveloped: enabled
- Request signing: enabled, using the same Ably Root API key configured as Vercel Production `ABLY_API_KEY`.

The webhook rule is required; deploying the API endpoint alone does not make Ably send events to it. Do not leave the production webhook pointing at an old Preview deployment URL.

In a DM, each participant controls their own AI Agent toggle. When the receiving participant has enabled the toggle, Guri AI replies to new incoming text messages whether that participant is online or offline. Turning the toggle off prevents replies to that participant. An urgent message receives one acknowledgement, triggers an urgent push attempt, and pauses only that participant's auto-reply for that chat.

## Two-device validation

1. Sign into account A on device A and account B on device B.
2. Open the same private conversation on both devices and exchange messages.
3. Turn AI Agent on for account B, then send a new text from account A. Confirm Guri AI replies in the same chat while B is online.
4. Repeat with B offline. Confirm the signed webhook still produces the reply.
5. Turn B's AI Agent off and send another message. Confirm no automated reply is sent to B.
6. Start a voice and video call from A while B is viewing a different chat. Confirm B still receives the incoming call prompt.

## Troubleshooting

- While the Nixora page is open, the selected DM and background DM listeners call the authenticated auto-reply endpoint for new incoming messages. If the page is closed or the browser is fully suspended, Ably webhook delivery is required for unattended replies. Verify the webhook URL, channel filter, event type, envelope and signature configuration, and ensure the signing key matches Vercel Production `ABLY_API_KEY`.
- Check the DM header toggle: it must read `AI On` on the account that should send the automatic replies. `AI Off` means replies are disabled for that account in that DM.
- Voice/video signaling uses Ably and media uses WebRTC. Google STUN is included by default. For reliable calls across mobile carrier NATs and restrictive networks, configure a TURN provider as described in `docs/NIXORA_MEDIA_CALLS_SETUP.md`.
- Camera and microphone access requires HTTPS and browser permissions. On Android, update Android System WebView and allow Nixora camera/microphone permissions.
