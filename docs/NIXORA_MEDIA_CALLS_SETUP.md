# Nixora private image sharing and 1-to-1 calling

This setup uses the current React UI, Ably Chat rooms, WebRTC media streams, Vercel Functions, private Vercel Blob storage, Upstash account storage and Metered TURN. Cloudflare and Supabase are not used.

## Private image sharing (Vercel Blob)

The production project is connected to a private Blob store named `nixora-private-media` in the Mumbai region. Its `BLOB_READ_WRITE_TOKEN` is connected to the Vercel project for Production, Preview and Development.

- The API authenticates each Nixora account and verifies membership in the requested DM before upload or download.
- Images are compressed to WebP in the browser and capped at 2 MB.
- Objects are stored under `nixora-chat/<chat-id>/<uuid>.webp` with private access.
- The browser never receives the Blob read/write token or a public storage URL.
- The download endpoint re-checks DM membership and streams the private object through the authenticated Vercel Function.

Do not change this store to public. If the project is transferred or recreated, connect the private Blob store again and ensure `BLOB_READ_WRITE_TOKEN` is present in the deployment environment.

## Voice/video calls (Ably signaling + WebRTC + Metered TURN)

Calls use browser-native WebRTC media streams and a private Ably Pub/Sub signaling channel per DM. No Cloudflare media product is used.

1. Create a Metered TURN account and create a TURN credential for Nixora.
2. In the Metered dashboard, open that credential and copy its credential-scoped API key. Do not use the account-wide Secret Key in client code.
3. Add these environment variables to the Nixora Vercel project:
   - `METERED_APP_NAME` — the app subdomain without `.metered.live`
   - `METERED_TURN_API_KEY` — the API key shown for that TURN credential
4. The authenticated `/api/rtc-config` endpoint obtains India-region ICE server credentials from Metered. The API key remains server-side.
5. Test one device on Wi-Fi and one on mobile data, then repeat with both on mobile data.

Google STUN remains a fallback. TURN provides relay candidates when direct peer-to-peer connectivity is blocked by carrier NAT or restrictive firewalls. If the Metered variables are absent or invalid, Nixora will show a warning and calls may fail on some networks.

## Android WebView permissions

The Android WebView app must allow camera and microphone permission requests from the trusted Nixora Vercel origin. The browser must be on HTTPS and both devices must grant microphone/camera permission before accepting or starting a call.

## Notes

- TURN relay bandwidth is billed or quota-limited according to the Metered account plan; review the provider's usage page.
- Private Blob storage and egress are subject to the Vercel team's current Blob pricing and usage limits.
- No Supabase or Cloudflare environment variables are required for the current implementation.
