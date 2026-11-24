# Security boundaries

Product reads are public. Writes require wallet-authenticated sessions and the appropriate role. Product ownership is assigned by the server; only its producer can prepare publication. A wallet proves control of an address, not the truth of producer claims.

Private keys stay in MetaMask. The backend and observer never sign or broadcast transactions. Login challenges are domain-bound, cookie-bound, expire after five minutes and are consumed on their first verification attempt. Sessions are HttpOnly cookies; mutating APIs require the frontend Origin. Use HTTPS in production. See [configuration](blockchain-config.md).

Tabix receives ClickHouse credentials in the browser. Its default deployment and ClickHouse HTTP bind to loopback. Protect metrics and administrative database access. Production TLS, secret management, encrypted/offsite backups, database roles, rate limits and access controls require deployment configuration.

Anchoring a root can prove integrity relative to a committed hash once the full verification pipeline exists; it does not establish that product claims are true or that a physical QR label is genuine.
