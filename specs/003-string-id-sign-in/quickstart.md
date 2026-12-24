# Release checks

Set STRING_ID_CLIENT_ID and STRING_ID_CLIENT_SECRET in the Cloudflare Pages production project to match the Tabelog registration. Set STRING_ID_SESSION_SECRET independently to 32 random bytes encoded as unpadded base64url. Keep secrets out of git and browser bundles. For loopback testing only, set LOCAL_STRING_ID_ISSUER to the local HTTP issuer origin.

Run npm run check and build the Pages Functions bundle. Use the approved public build, never fixture data, for deployment. Check https://tabelog.kahhow.com/auth in a clean browser. Confirm verified sign-in, the name, stable account after a name change, denial, cancellation, sign-out and the public journal. Verify the reference app's expected status after changing the registration.

## Local verification, 24 December 2026

The Pages Functions bundle and fixture build passed on Node 22. In Chromium at 1440px and 375px, the local String ID issuer and the Tabelog Pages runtime completed sign-in, displayed the name, preserved the account after a rename, denied unverified access, handled cancellation and cleared the session on logout. Public browsing and a saved restaurant survived the round trip. Test accounts and mail were synthetic.

The issuer still needs a production deployment of [String ID PR 110](https://github.com/ghostleek/string-id/pull/110). Check for VAULT_PAT and CLOUDFLARE_API_TOKEN in the site workflow before merging, or use an owner-approved manual production build with the real vault.
