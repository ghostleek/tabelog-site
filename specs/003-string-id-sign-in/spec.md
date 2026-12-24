# Sign in to Tabelog with String ID

A member can open /auth, sign in with String ID, see their display name and sign out of Tabelog. This opt-in pilot uses the existing String ID eligibility rule. The food journal stays public, and saved restaurants stay on the device.

- **FR-1** Use one exact HTTPS callback on tabelog.kahhow.com. An unconfigured deployment shows an unavailable state. Preview hosts cannot initiate sign-in.
- **FR-2** Accept a signed identity with an issuer, stable subject, display name and current verified MOE email status. Reject test identities, cancelled requests and unverified members. The flag represents inbox verification.
- **FR-3** Keep a private session for up to one hour. A changed display name keeps the same account. Sign-out clears the local session.
- **FR-4** A failed or expired flow offers a retry. No account data enters the vault, static output, public search or analytics.

Acceptance requires a browser run on desktop and mobile, with a genuine verified and an ineligible account on the registered HTTPS host before rollout. Check public browsing and device-local saves independently.
