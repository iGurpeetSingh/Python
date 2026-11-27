# Nixora image sharing and 1-to-1 calling

This upgrade keeps the existing React UI, Ably Chat rooms, Groq reply flow, Upstash account storage, Vercel deployment and Android WebView shell.

## Image sharing (private Supabase Storage)

The application uploads compressed WebP images to a private Supabase Storage bucket. Vercel API routes authenticate the current Nixora account and check membership in the requested DM before upload or download. The browser and APK never receive the Supabase service-role key.

1. Create a Supabase project on the Free plan.
2. In Storage, create a **private** bucket named `nixora-chat`.
3. Set the bucket's maximum file size to 2 MB and allowed MIME type to `image/webp`.
4. In Project Settings → API, copy the Project URL and service_role key.
5. Add these Vercel environment variables to Production and Preview:
   - `SUPABASE_URL` — project URL, e.g. `https://YOUR_PROJECT.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` — service_role secret (server-side only)
6. Redeploy the Vercel project.

The API stores files at `<chat-id>/<random-uuid>.webp`. The app sends only the attachment ID and metadata through Ably. The private image endpoint checks the user's current chat membership before returning bytes. Do not make this bucket public and never expose the service_role key in client code.

## Voice/video calls (Ably signaling + WebRTC)

Calls use browser-native WebRTC media streams and a private Ably Pub/Sub signaling channel per DM. Existing Ably authentication mints access only for DM rooms the signed-in user belongs to. No separate signaling server or paid calling SDK is used.

1. Google STUN is enabled as a connectivity helper by default.
2. For better mobile-network reliability, create a Metered TURN credential. The Metered Open Relay offer is free within its published quota; quotas and account requirements can change.
3. Add these Vercel environment variables to Production and Preview:
   - `METERED_APP_NAME` — the subdomain prefix from your Metered host, without `.metered.live`
   - `METERED_TURN_API_KEY` — the credential-scoped API key shown for that TURN credential
4. The server endpoint fetches India-region ICE server details and returns them to an authenticated Nixora user. The API key remains server-side.
5. Test calls with one device on Wi-Fi and the other on mobile data, then repeat with both devices on mobile data.

If Metered is not configured, calls still attempt Google STUN only. Some carrier NAT/firewall combinations require TURN, so STUN-only calls cannot be guaranteed to connect on every 4G/5G network.

## Android APK permissions

The Android WebView app requests Android runtime Camera and Microphone permissions when a web call starts. It grants WebView media capture only for the trusted Nixora Vercel origin. The image picker uses the Android system document picker; image downloads are routed to the Downloads folder.

## Free-tier boundaries

Supabase Free currently includes 1 GB file storage, 5 GB egress, and a 500 MB database. Metered relay use is subject to the free quota shown in its dashboard. Ably free usage is also quota-limited. The app does not add a paid dependency, but all free-plan limits and terms should be checked in the provider dashboards before broad use.
