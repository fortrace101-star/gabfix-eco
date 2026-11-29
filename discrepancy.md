# Privacy Policy — discrepancies between the adopted policy and the current app/implementation

Prepared after adopting the pasted terms/privacy policy as the privacy policy source. This file records contradictions only; the policy text was adapted to Uganda and placed on the public page and in `admin-web/src/content/privacy-policy.ts`. Code is not changed beyond the policy text for this step.

## 1. Operator and jurisdiction

- Adopted policy: Operated by **Gabriel Isingoma Technical Services**, based in **Dubai, United Arab Emirates**. Laws referenced are UAE law and UAE authorities.
- Current app/spec: App is **Gabfix Home Solutions**, operating in **Uganda**, under Uganda’s Data Protection and Privacy Act, 2019 and Uganda’s Personal Data Protection Office.
- Adopted change: The Dubai/UAE references were replaced with Uganda for the public page and the `privacy-policy.ts` content.
- Discrepancy: The adopted policy’s original company name, jurisdiction, governing law, regulatory authority and payment/legal references (UAE law, UAE authorities) do not match the app’s current name and Uganda posture. The pasted doc also uses “Gab Fix”, while the app uses “Gabfix”. After adoption to Uganda, the doc’s legal framing still needs to be rewritten around Uganda rather than UAE.

## 2. Policy structure and Google Play privacy page

- Adopted policy: A combined Terms/Privacy document with privacy inside section **10. PRIVACY & DATA POLICY (GOOGLE PLAY COMPLIANT)**, subsections 10.1–10.6.
- Current spec and page structure: The public page and `privacy-policy.ts` use **15 numbered privacy sections** plus a short-version box, with anchors like `#who-we-are`, `#delete-your-account` and `#contact`.
- Discrepancy: The adopted doc is a combined terms document, not the standalone 15-section privacy policy used by the spec and the existing page. The “Google Play compliant” label is a claim, not proof that the text satisfies the layout/content spec in `Gabfix Home Solutions Privacy Policy Page Spec and Policy Text.md`.

## 3. Cancellation and refund numbers

- Adopted policy: User cancellation is free 3+ hours before service, up to 50% charge less than 3 hours, full charge may apply for no-show/inaccessible premises. Complaints must be submitted within **24 hours** of service completion; remedies include re-service, partial refund, or rejection; the company’s decision is final.
- Current Terms in `client-app/src/config/policies.ts`: Cancellation boundary is **24 hours** before the visit, with full refund beyond that and the deposit amount as the cancellation fee within 24 hours; refund goes to the original method.
- Discrepancy: Cancellation window (3 hours vs 24 hours), cancellation-fee amounts, and refund/dispute process differ between the adopted policy and the current Terms.

## 4. Refund and cancellation policy as a separate page

- Adopted policy: Refund and cancellation terms appear inside Fees & Payments and Refund & Dispute Policy.
- Spec Part 3: There is a separate in-app **“Payment and refund policy”** screen with an expected Refunds and cancellation fees section.
- Discrepancy: The adopted policy does not map cleanly onto the existing separate Payment and refund policy screen structure.

## 5. Account deletion

- Adopted policy: Section 12 **Account Termination** covers company-initiated suspension/termination for fraud, misuse, abuse, or violation of terms. It does not describe a user-initiated deletion flow, support-request deletion timing, or what the in-app Delete account button does.
- Current spec/content: Section 11 **Deleting your account** describes user-initiated deletion by email/phone/WhatsApp, confirmation by phone number, a 30-day target, what the app’s Delete account button does (clears phone data and signs out only), and what may be kept.
- Discrepancy: The adopted policy does not include the user deletion flow, timing, or in-app button explanation the current privacy policy requires.

## 6. Data categories, device data, and app lock

- Adopted policy: Collects name, phone, email, service/booking info, user-selected location, payment status and transaction reference, device type, app version, crash/performance diagnostics. No mention of push tokens, random device identifiers, sign-in/verification request logging, app lock/fingerprint/face, photos/videos/audio attachments, chats, reviews, or a “what we do not collect” list.
- Current spec/content: Collects push notification token, device type, random device identifier, sign-in/verification request logging, verification codes in scrambled form expiring after 10 minutes, app lock behavior, photos/videos/audio attachments, in-app chat and support messages, reviews, and an explicit “What we do not collect” statement.
- Discrepancy: The adopted privacy data list is narrower and misses several current app data points and the app-lock explanation.

## 7. Location language

- Adopted policy: Location is “Location selected by the user via map-based selection”, used to minimize address errors and assign services, no background tracking.
- Current spec/content: Location is the phone’s location used to place the pin on the address and find nearby technicians, optional, only while the app is open, approximate or precise, no background tracking.
- Discrepancy: The adopted doc frames location as map-based user selection; the current app frames it as device location for pin placement and nearby technician search.

## 8. Payments and payment providers

- Adopted policy: Prices displayed in the app, payments via third-party providers, company does not store card/banking details, taxes as required by UAE law, no refunds after service completion except under dispute process. Mentions UAE authorities for legal sharing.
- Current spec/content: Mentions payment method, mobile money number (MTN Mobile Money, Airtel Money), Visa, amounts, deposits, balances, payment reference, card payments completed on the payment provider’s secure page, refund processing, and a Uganda-based support contact.
- Discrepancy: The adopted doc’s payment language (UAE tax reference, no refund after service except under dispute process, UAE authorities) conflicts with the current app/policy treatment of mobile money providers and refunds.

## 9. Support contact details

- Adopted policy: Contact details are not fully spelled out in the pasted excerpt; operator is Gabriel Isingoma Technical Services.
- Current spec/content: Contact uses Gabfix Home Solutions, Uganda; email `gabfixuganda@gmail.com`; phone `0793195401`; WhatsApp `0752777773`; hours Open 7 days, 7:00 am to 9:00 pm; `tel:` and `wa.me/256752777773` links.
- Discrepancy: The adopted doc’s operator name and contact details do not match the current page/contact section. Until the doc is reconciled, the Uganda contact details should be used on the page.

## 10. Children, eligibility, and app scope

- Adopted policy: Users must be 18+, have legal capacity, not use the app for unlawful purposes; services include cleaning, electrical, plumbing, AC servicing, carpentry, painting, tiling, general maintenance, and related services; app is “Gab Fix – Cleaning & Technical Services App”.
- Current spec/content: Privacy spec says Gabfix is meant for adults only (18+), does not knowingly collect children’s data, frames the app as home services; current Terms are written around cleaning services.
- Discrepancy: The adopted doc describes a broader technical-services app and a different service list than the current Terms/policy framing.

## 11. Data safety form facts to confirm

Spec Part 1, section 1.6 asks to confirm before publishing that the app has no advertising/analytics tools, that requests are answered within 30 days, and that the app is for adults only.

- Adopted policy: 24-hour complaint window and “final” company decision for disputes; no explicit 30-day response commitment.
- Discrepancy: The adopted doc’s dispute time limit (24 hours) and “decision is final” language do not match the current policy’s 30-day response commitment and deletion timeline.

## 12. Last updated date

- Adopted policy: Last updated **05th January 2026**.
- Current pages/spec: Last updated **29 November 2026**.
- Discrepancy: Dates differ; the page currently uses 29 November 2026. Decide which date is authoritative after the adopted policy is finalized and re-reviewed for Uganda.

## 13. Formatting and level of detail

- Adopted policy: Plain legal-document numbering (1–13), with privacy embedded as section 10.
- Spec Part 1 layout: Requires a specific public-page layout (skip link, header bar, hero band, two-column body with sticky On this page list, short-version card, numbered sections with anchors, Contact card, print styles, WCAG AA contrast, no network calls, no cookies, no login, robots `index, follow`).
- Discrepancy: The adopted doc content does not by itself satisfy the layout spec or the standalone privacy page structure expected by the spec.

## 14. What was adopted and where it now lives

- The pasted policy was adopted as the privacy policy source.
- For the public page, the Dubai/UAE references were replaced with Uganda, and the adopted text was folded into the existing 15-section privacy structure used by `admin-web/src/content/privacy-policy.ts` and the public page (both React and static shell). The page layout was already aligned to the spec in the previous step.
- The adopted document still contains a combined terms/privacy structure and UAE-origin framing that does not match the app’s current Uganda privacy structure or the separate Payment and refund policy screen.

## Action note

After this adoption step, reconcile the following between the adopted policy and the app implementation: company name, jurisdiction, governing law, contact details, cancellation/refund numbers, account-deletion flow, data categories, location language, payment provider language, children/eligibility, dispute response timing, and last-updated date. Then update this file to mark each item resolved or intentionally kept.
