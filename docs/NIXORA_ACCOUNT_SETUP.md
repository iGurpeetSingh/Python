# Nixora account and private chat architecture

## Features in this branch
- Username/password signup and login.
- Password hashing with Node scrypt; session cookie is HttpOnly, Secure on Vercel and SameSite=Lax.
- User lookup by exact username.
- Private one-to-one chat IDs derived from the two account IDs.
- Per-user personal AI room and per-private-chat AI replies.
- Ably JWT capability is restricted to the authenticated user's personal AI room and registered chat rooms.
- Upstash Redis stores accounts, username indexes and chat membership. Ably Chat stores message history.

## Required Vercel environment variables
Existing:
- ABLY_API_KEY (Root key; server only)
- GROQ_API_KEY

Add:
- UPSTASH_REDIS_REST_URL
- UPSTASH_REDIS_REST_TOKEN

Both Upstash values must be added to Preview for branch nixora-rebuild and Production only when ready to launch.

## Ably webhook
After deployment, configure a signed channel.message webhook to:
https://python-git-nixora-rebuild-gaurisingh7878s-projects.vercel.app/api/ably-webhook
Channel filter: ^nixora:(dm|agent):
Batched JSON enveloped payload; sign using the same Root API key stored in ABLY_API_KEY.

## Important
- Each person creates their own account. Usernames are unique.
- Search a username, then start a private conversation.
- AI replies in personal assistant and private chat rooms.
- This MVP has no email verification, password reset, group chats, file attachments or end-to-end encryption.
- Do not use demo credentials for real private conversations.
