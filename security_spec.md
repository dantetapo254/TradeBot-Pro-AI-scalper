# Security Specification — Tradepro-BOT / VortexDesk Firestore Rules

## 1. Data Invariants
- A user profile (`/users/{userId}`) can only be read, created, or updated by its authenticated verified owner (`request.auth.uid == userId`) or a verified admin (`isAdmin()`).
- Self-assigned privilege escalation is forbidden: users cannot write `role: 'admin'` or modify `role`, `ownerId`, or `createdAt` on `/users/{userId}`.
- Workspace settings (`/users/{userId}/workspace/settings`) require the parent user profile to exist (`exists(...)`), strictly enforce `ownerId == request.auth.uid`, bound every string and numeric field, cap `watchedSymbols` at `<= 60` entries, and forbid unknown shadow fields.
- Closed trade backups (`/users/{userId}/trades/{tradeId}`) are immutable after creation (no client update/delete), require parent user existence, enforce `ownerId == request.auth.uid`, and reject unverified emails.
- No collection permits blanket reads (`isSignedIn()`), and `/admins/{adminUid}` denies all client writes.

## 2. Dirty Dozen Attack Payloads
1. Unauthenticated read of `/users/userA/workspace/settings` -> `PERMISSION_DENIED`
2. Unverified email (`email_verified: false`) writing `/users/userA/workspace/settings` -> `PERMISSION_DENIED`
3. User A reading User B's `/users/userB` PII (email) -> `PERMISSION_DENIED`
4. Spoofed admin (`email: 'brookmartins001@gmail.com'`, `email_verified: false`) reading `/users/userB` -> `PERMISSION_DENIED`
5. Self-upgrading role: User A creating `/users/userA` with `{ role: 'admin' }` -> `PERMISSION_DENIED`
6. Shadow field injection: updating `/users/userA/workspace/settings` with `{ isVerified: true }` -> `PERMISSION_DENIED`
7. Identity spoofing: creating `/users/userA/workspace/settings` with `{ ownerId: 'userB' }` -> `PERMISSION_DENIED`
8. Immortal field tampering: updating `createdAt` on `/users/userA` -> `PERMISSION_DENIED`
9. Client timestamp forgery: creating `/users/userA/trades/t1` with past `createdAt` != `request.time` -> `PERMISSION_DENIED`
10. ID poisoning: creating `/users/userA/trades/` with 200-char or invalid symbol ID -> `PERMISSION_DENIED`
11. Value poisoning: updating `fixedLotSize` to `-5` or `'huge'` or `watchedSymbols` with 100 items -> `PERMISSION_DENIED`
12. Collection scraping: `list` on `/users` by non-admin -> `PERMISSION_DENIED`
