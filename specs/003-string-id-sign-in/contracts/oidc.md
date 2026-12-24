# Tabelog client

Register Tabelog with the exact callback https://tabelog.kahhow.com/auth/callback. Use https://id.string.sg discovery, authorization code with S256, openid and client_secret_basic. The server verifies issuer, audience, signature, nonce and expiry, and requires a non-empty subject and name with moe_email_verified true. Do not accept a test marker.

GET /auth shows the current state. Same-origin POST /auth/sign-in begins a transaction. GET /auth/callback exchanges the code and clears the transaction. Same-origin POST /auth/sign-out clears the session. All identity responses are private and uncached.
