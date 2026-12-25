# Decisions

2026-12-24. Tabelog has a separate registrable domain and a server runtime. Use the [String ID pilot contract](https://github.com/ghostleek/string-id/blob/f398c38/specs/015-external-oidc-pilot/contracts/oidc.md) with a dedicated client. Its issuer accepts one registration. Replacing the reference client needs an owner decision. Prefer a direct pilot link while the issuer is being tested. The tested Pages project must use production-only encrypted bindings.
