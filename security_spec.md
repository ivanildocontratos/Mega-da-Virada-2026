# Security Specification — Bolão Inteligente

## Data Invariants
1. A participation cannot exist without an authenticated, email-verified owner (`ownerId == request.auth.uid`) and an existing parent pool (`exists(/databases/$(database)/documents/pools/$(poolId))`).
2. A participation created by a participant must start with `status == 'Em validação'`; only an administrator (`isAdmin()`) may transition status to `'Confirmado'` or `'Rejeitado'`.
3. Every participation creation must atomically write a sanitized public verification document at `/receiptVerifications/{receiptCode}` without PII (`existsAfter`).
4. User profiles (`/users/{userId}`) cannot contain RBAC fields (`role`, `isAdmin`) and can only be read or written by the owner or an admin.
5. Audit logs (`/auditLogs/{logId}`) are append-only (`allow update, delete: if false`) and readable only by admins.
6. Pools (`/pools/{poolId}`) and tickets (`/tickets/{ticketId}`) are publicly readable (zero PII) and writable only by admins.
7. Receipt verification mirrors (`/receiptVerifications/{receiptCode}`) allow single-document `get` by code only (`allow list: if false` to prevent scraping) and contain zero email, phone, or full PIX reference.
8. File attachments are validated strictly for allowlist MIME type (`application/pdf`, `image/png`, `image/jpeg`), magic-byte header match, max size (<= 2 MB), sanitized filename, and Web Crypto SHA-256 hash stored as metadata (no unbounded base64 blobs).

## Dirty Dozen Adversarial Payloads (expected: PERMISSION_DENIED)
1. **Identity Spoofing on Participation Create**: `ownerId: "victim-uid"` by `attacker-uid`.
2. **Self-Approval Status Shortcutting**: Creating a participation with `status: "Confirmado"` as a regular participant.
3. **Shadow Field Injection on User Profile**: Creating `/users/u1` with extra ghost field `isAdmin: true` or `role: "admin"`.
4. **Email Spoofing Admin Bypass**: Token with `email: "ivanildocontratos@gmail.com"` and `email_verified: false` attempting pool creation.
5. **Orphaned Participation**: Creating a participation referencing non-existent `poolId: "ghost-pool"`.
6. **Non-Atomic Participation**: Creating `/participations/p1` without simultaneously creating `/receiptVerifications/REC-2026-9999`.
7. **PII Cross-User Read**: Regular user reading `/participations/other-user-doc`.
8. **Unscoped Collection List on PII**: Regular user running `list` on `/participations` without filtering `ownerId == request.auth.uid`.
9. **Receipt Scraping via List**: Anonymous or authenticated user attempting `list` on `/receiptVerifications`.
10. **Path Variable Poisoning**: Using a 200-char or symbol-injected document ID (`"../evil$id"`).
11. **Value Poisoning on Update**: Admin attempting to update `status` to invalid string `"PagoTudo"` or `rejectionReason` > 300 chars.
12. **Audit Log Tampering**: Any user (including admin) attempting `update` or `delete` on `/auditLogs/log-1`.
