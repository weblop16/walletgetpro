# Security Specification — Gram Wallet Referrals

## 1. Data Invariants
1. A `WalletAccount` at `/wallets/{userId}` can only be read, created, or updated by `request.auth.uid == userId` with a verified email (`email_verified == true`).
2. `welcomeBonusAmount` on creation must be between `500` and `1000`, and `creditedInviteCount` must start at `0`.
3. `ReferralCodeLookup` at `/referralCodes/{code}` must match `{code}` in `code`, map `ownerUid == request.auth.uid`, and can only be `get` (never `list`) by authenticated verified users.
4. A `ReferralInvite` at `/wallets/{userId}/invites/{inviteeUid}` can only be created by the invitee (`inviteeUid == request.auth.uid`), cannot be a self-referral (`userId != request.auth.uid`), must reference an existing `/wallets/{userId}` and `/referralCodes/{referralCode}` owned by `userId`, must enforce `rewardUsdt == 9`, and must atomically set `referredByUid == userId` on `/wallets/{inviteeUid}` in the same batch (`getAfter`).
5. Only the referrer (`request.auth.uid == userId`) can `list` `/wallets/{userId}/invites`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: `request.auth == null` reading `/wallets/userA` or creating `/wallets/userA/invites/userB`.
2. **Unverified email write**: `request.auth.token.email_verified == false` attempting to create `/wallets/userA`.
3. **Cross-user wallet read**: `userB` calling `get` on `/wallets/userA`.
4. **Cross-user wallet update**: `userB` updating `usdtBalance` on `/wallets/userA`.
5. **Shadow / Ghost field injection**: `userA` creating `/wallets/userA` with `{ ..., isAdmin: true }`.
6. **Self-referral**: `userA` creating `/wallets/userA/invites/userA` with `referrerUid: "userA"`.
7. **Spoofed invitee UID**: `userB` creating `/wallets/userA/invites/userC` with `inviteeUid: "userC"`.
8. **Inflated referral reward**: `userB` creating `/wallets/userA/invites/userB` with `rewardUsdt: 9999`.
9. **Non-existent referrer code**: `userB` creating `/wallets/userA/invites/userB` with a fake `referralCode: "ref_fake"`.
10. **Non-atomic invite without wallet link**: `userB` creating `/wallets/userA/invites/userB` without updating `/wallets/userB.referredByUid` in the same batch.
11. **Oversized ID poisoning**: Writing `/wallets/userA/invites/<200-char-id>` or `username` > 64 chars.
12. **Blanket list scraping**: `userB` listing `/wallets` or `/referralCodes` or `/wallets/userA/invites`.
