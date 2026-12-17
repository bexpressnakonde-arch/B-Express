# B-Express Security Specification (Nakonde Only)

## 1. Data Invariants
1. **Nakonde Geospatial Lock**: All `rides` pickup/dropoff coordinates and `drivers`/`drivers_public` coordinates must remain strictly within Nakonde bounds (`lat` in `[-9.40, -9.30]`, `lng` in `[32.75, 32.85]`).
2. **Identity Integrity**: Customers can only create `users_customers/{uid}` and `rides` where `customerId == request.auth.uid`. Drivers can only create `drivers/{uid}` where `uid == request.auth.uid`, and cannot self-approve (`status` starts `'pending'`) or self-activate subscriptions (`subscriptionStatus` starts `'none'`).
3. **PII Isolation**: Sensitive fields (`nrc`, `licenseNumber`, `email`, `phone`) in `users_customers` and `drivers` are readable only by the document owner or `isAdmin()`. `drivers_public` contains zero PII (`nrc`, `licenseNumber`, `email`, `phone` omitted).
4. **Admin Lock**: Only `bexpressnakonde@gmail.com` (verified email) or emails explicitly added to `/admins/{email}` have `isAdmin()` privileges.
5. **Subscription Auto-Expiry**: Only `isAdmin()` can set `subscriptionStatus == 'active'` and `subscriptionEndDate`. Drivers can submit `'pending'` subscription receipts and transition an expired `'active'` subscription to `'expired'` when `request.time.toMillis() >= existing().subscriptionEndDate`.
6. **Terminal Ride Locking**: Once a ride reaches `'completed'` or `'cancelled'`, state fields cannot be reopened except by `isAdmin()`, and customers may only submit a 1–5 star rating once on a `'completed'` ride.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Driver Signup**: `POST /drivers/uid1` with extra `isVerifiedAdmin: true` -> rejected by `hasOnly(...)`.
2. **Self-Approval Privilege Escalation**: `POST /drivers/uid1` with `status: 'active'` or `subscriptionStatus: 'active'` -> rejected by driver create constraint.
3. **Self-Activation of Subscription**: `PATCH /subscriptions/sub1` by driver setting `status: 'active'` -> rejected (`isAdmin()` required).
4. **Driver Reading Another Driver's NRC/License**: `GET /drivers/uid2` by `uid1` -> rejected (`driverId == uid || isAdmin()`).
5. **Unauthenticated Ride Creation**: `POST /rides/r1` with `auth == null` -> rejected.
6. **Out-of-Bounds Ride Coordinates (Lusaka)**: `POST /rides/r1` with `dropoffLat: -15.4167, dropoffLng: 28.2833` -> rejected by Nakonde bounds check.
7. **Ride Spoofing Customer ID**: `POST /rides/r1` by `uid1` with `customerId: 'uid2'` -> rejected (`customerId == request.auth.uid`).
8. **Reopening Completed Ride**: `PATCH /rides/r1` changing `status` from `'completed'` to `'in_progress'` -> rejected by terminal state lock.
9. **Non-Admin Adding Admin**: `POST /admins/hacker@gmail.com` by non-admin -> rejected (`isAdmin()` required).
10. **Non-Admin Changing Pricing**: `PATCH /settings/pricing` setting `withinTownFlat: 1` by customer -> rejected (`isAdmin()` required).
11. **Oversized String / Resource Poisoning**: `POST /rides/r1` with 50KB `pickupName` or 2KB document ID -> rejected by `isValidId` and `.size()` checks.
12. **Unverified Email Admin Spoof**: `GET /admins` with `email == 'bexpressnakonde@gmail.com'` and `email_verified == false` -> rejected (`email_verified == true` enforced).
