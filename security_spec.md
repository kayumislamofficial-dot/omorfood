# Security Specification — OMAR FOOD Smart Store

## 1. Data Invariants
1. **Verified Store Auth Only**: No unauthenticated or unverified (`email_verified == false`) user can read or write any collection (except the authenticated store passcode account `store@amorfood.local`).
2. **Store Member Boundary**: Only the owner (`kayumislam.official@gmail.com`), active `authorizedEmails`, or `store@amorfood.local` can read catalog, settings, VIP customers, and VIP memos.
3. **RBAC Role Hierarchy**:
   - **Owner (Administration)**: Ephemeral in-memory session only (auto-logs out on refresh, tab close, or 5 minutes inactivity). Full control including master owner password changes.
   - **Admin (`admin`)**: Operational management (`staff`, `authorizedEmails`, `storeSettings`, catalog, and invoices), excluding master owner password controls.
   - **Manager (`manager`)**: Manage invoices, products, categories, stock, and reports; cannot access Staff Management or Admin settings.
   - **Editor (`editor`)**: Create VIP memos and add/edit products & barcodes; cannot delete records or view profit/admin settings.
   - **Viewer (`viewer`)**: Read-only access to products, stock, and VIP memos.
4. **Master Owner Credential Protection**: `/ownerAuth/master` stores only salted SHA-256 credentials, readable and writable strictly by `isAdmin()`, never listable or deletable. Administration sessions never persist to `localStorage` or `sessionStorage`.
5. **VIP-Only Memo Persistence**: Regular calculator invoices remain transient in-memory only and are never saved. Only `/vipCustomers/{customerId}` and `/vipMemos/{memoId}` persist permanent VIP customer memo records.
6. **Immutable Audit Logs**: `priceHistory` records can only be created by Editors or higher with server timestamp (`request.time`) and cannot be updated or deleted.
7. **Barcode Uniqueness & Atomicity**: Creating or changing a product barcode requires an atomic `barcodes/{barcodeId}` lock document pointing to that `productId`.
8. **Strict Schema & No Shadow Fields**: Every write passes `isValid[Entity](incoming())` enforcing `hasAll` + `hasOnly`, strict types, string `.size()` bounds, bounded list sizes (`items.size() <= 100`), and `request.time` on `createdAt`/`updatedAt`.
