# Nixora Private Messaging — restored application scope

This branch restores the Nixora private-messaging application as the primary Vite/React web app. The Guri Learn / Student Learning Platform and DoubtDesk portal are not part of this branch.

## Existing application

- Username/password login and account creation, with scrypt password hashing and signed HttpOnly session cookies.
- One-to-one private conversations. Each account can search for another registered username and create/open a private DM.
- Ably Chat for message delivery, history, presence and typing indicators.
- Per-participant AI auto-reply controls, with Groq-generated replies and a signed Ably webhook for offline DM delivery.
- Private WebP image sharing through authenticated Vercel Blob upload/download endpoints. Chat membership is checked on both operations.
- One-to-one voice and video calls using WebRTC media, Ably RTC signaling and authenticated incoming-call notifications. TURN credentials are supplied by the server when configured.
- Browser push notifications, notification sounds/vibration preferences, message reactions and profile editing.
- Owner-only Members directory, Personal AI Rules and Agent New Code Fix controls.

## Owner / Admin identity

The existing Nixora owner account remains the administrator. Ownership is determined server-side by \`NIXORA_OWNER_USER_ID\`, which must contain the existing account UUID in the Vercel server-side environment. The app does not create a replacement owner account or infer ownership from a display name or username.

Owner-only endpoints check the authenticated session and compare its user ID with \`NIXORA_OWNER_USER_ID\`. The same check protects the members directory and Personal AI Rules. Keep this variable private; do not put it in Vite-prefixed client variables or commit its value.

## Service configuration

Required server-side Vercel environment variables:

- \`ABLY_API_KEY\`
- \`GROQ_API_KEY\`
- \`UPSTASH_REDIS_REST_URL\`
- \`UPSTASH_REDIS_REST_TOKEN\`
- \`NIXORA_OWNER_USER_ID\`

Image sharing additionally requires \`BLOB_READ_WRITE_TOKEN\` for the private Blob store. Push notifications require the configured VAPID keys. Voice/video calls use \`METERED_APP_NAME\` and \`METERED_TURN_API_KEY\` for TURN relay credentials; STUN remains a fallback.

Configure the Ably \`channel.message\` webhook to call the current deployment's \`/api/ably-webhook\` endpoint, with the channel filter \`^nixora:dm:\`, batch JSON envelope delivery and request signing using the same Ably Root API key as \`ABLY_API_KEY\`. Do not leave the webhook pointing to an old preview URL.

## State management decision

The current UI uses React state/hooks in the existing application. Recoil was not added: the official \`facebookexperimental/Recoil\` repository was archived on 1 January 2025 and is read-only. Avoid introducing an unmaintained state library into the restored messenger. A maintained store should only be introduced where a concrete cross-component state requirement warrants it.

## Validation checklist before production release

1. Sign in with the existing owner account and confirm the Owner-only Members, Personal AI Rules and Agent New Code Fix controls are available.
2. Sign in with two different accounts on separate browser profiles/devices; search by exact username and start a private chat.
3. Send messages in both directions and verify they appear without refreshing the page.
4. Share a WebP image and verify both participants can preview it; a non-member must not be able to fetch it.
5. Turn AI auto-reply on for the receiving account, test a new message while online, then test offline delivery with the Ably webhook configured. Turn AI off and verify no reply is generated.
6. Test voice and video calls between Wi-Fi and mobile-data networks with microphone/camera permissions granted.
7. Verify push notifications and the relevant Vercel environment variables. Run production security, multi-browser and concurrency checks before relying on this as a high-volume service.

This branch is a restore baseline, not a statement that live production credentials, webhook delivery, TURN connectivity or two-device tests have already been verified.
