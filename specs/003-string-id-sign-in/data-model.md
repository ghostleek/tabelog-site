# Browser state

The encrypted transaction cookie contains state, nonce and a PKCE verifier for ten minutes. The encrypted session cookie contains the issuer and subject pair and the display name for one hour. Both cookies are host-only, HttpOnly, Secure on HTTPS, SameSite=Lax and scoped to root with distinct audiences. No token or account record is persisted on the server.
