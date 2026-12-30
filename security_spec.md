# Hussain Enterprises ERP — Firestore Security Specification

## 1. Data Invariants
1. **Owner & Admin Only Access**: Every ERP workspace, table manifest, and table chunk holds sensitive business data (quotations, invoices, customer phone/address/GSTIN, supplier ledgers, banking records). Access (`get`, `list`, `create`, `update`, `delete`) is strictly restricted to verified admins (`parbejmusharof3@gmail.com` with `email_verified == true`, or UIDs explicitly listed in `/admins/{uid}` by the owner).
2. **Master Gate Relational Integrity**: A table manifest (`/erp_workspaces/{workspaceId}/tables/{tableName}`) or chunk (`.../chunks/{chunkId}`) cannot be read or written unless the parent workspace `/erp_workspaces/{workspaceId}` exists and the caller is the workspace owner or an admin.
3. **No Password Hashes or Session Tokens**: The cloud sync layer excludes `users`, `sessions`, and binary `uploads` completely so credentials never leave the server.
4. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` cannot be modified after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Bounded Native Payloads**: `rows` is a native Firestore list of maps strictly bounded to `<= 150` items (`chunkIndex` in `0..200`, `rowCount == rows.size()`), preventing 1MB document blowouts and Denial-of-Wallet attacks.
6. **Allowlisted Keys**: Every `create` enforces `hasAll` + `hasOnly`. Every `update` invokes `isValid[Entity]()` and restricts mutations via `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated read** of `/erp_workspaces/main`.
2. **Non-admin signed-in read** (`evil@example.com`, `email_verified: true`) of `/erp_workspaces/main`.
3. **Unverified owner spoof** (`parbejmusharof3@gmail.com`, `email_verified: false`) writing `/erp_workspaces/main`.
4. **Self-promotion** (`evil@example.com`) creating `/admins/{evilUid}` with `role: "owner"`.
5. **Shadow field injection** on `/erp_workspaces/main` create adding `"isSuperUser": true`.
6. **Owner hijacking** on `/erp_workspaces/main` create setting `ownerId: "someone-else"`.
7. **Owner mutation** on `/erp_workspaces/main` update changing `ownerId`.
8. **Timestamp forgery** on `/erp_workspaces/main` create sending a past client timestamp instead of `request.time`.
9. **ID poisoning** creating `/erp_workspaces/aaa...1500chars...` or `/tables/bad$name`.
10. **Oversized chunk array** writing `rows` with 500 entries (`> 150` limit) on `.../chunks/chunk_0`.
11. **Value poisoning** updating `rowCount` to a string `"100"` or `rows[0]` to a non-map string.
12. **Orphaned chunk write** creating `/erp_workspaces/nonexistent/tables/invoices/chunks/chunk_0` when parent workspace does not exist.
