# Gabfix Home Solutions: Privacy Policy Page Spec and Policy Text

*Prepared 29 November 2026 for the Google Play listing of the Gabfix Home Solutions client app (`com.manuelprhyme.gabfixclientmobile`). Part 1 tells your agent how to build the page. Part 2 is the policy text, to be used word for word. Part 3 covers the changes to the client app’s sign-up screen and in-app policy pages.*

## Part 1: Build spec for the agent

### 1.1 What to build

One public web page called “Privacy Policy”, inside the `admin-web` project (Vite and React 19). It must open at `/privacy-policy` with no sign-in. That URL goes into Google Play Console under **App content → Privacy policy**. The same page, at `/privacy-policy#delete-your-account`, is the link for the Play Console account-deletion question.

Google Play needs a normal web page that anyone can read without signing in. Do not publish a PDF or put the page behind a login.

### 1.2 Route: open, outside the login structure

What the code does today:

- `src/main.tsx` renders `<App />` directly.
- `App` restores a session, loads console data, opens realtime subscriptions and, when there is no user, shows `<Login />` (`App.tsx`, near line 342).
- Pages inside the dashboard use hash routes such as `#/overview`.

So the policy page must be chosen **before** `App` mounts. Otherwise every visitor triggers the session restore and ends on the login screen.

Change `src/main.tsx` like this:

```tsx
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/tokens.css';
import './styles.css';
import './styles/theme.css';

const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicy'));
const isPrivacyRoute = ['/privacy-policy', '/privacy-policy/'].includes(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPrivacyRoute ? (
      <Suspense fallback={null}>
        <PrivacyPolicyPage />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
```

Rules for the page:

- It must not import `lib/supabase`, `lib/auth`, `lib/live`, `lib/queries` or anything that makes a network call when it loads.
- It sets no cookies and writes nothing to browser storage.
- No redirect to login, ever.
- In an effect, set `document.title` to `Privacy Policy · Gabfix Home Solutions`, add a meta description (“How Gabfix Home Solutions collects, uses and protects your information.”), a canonical link, and a robots tag of `index, follow`. `index.html` currently says “Gabfix Operations”, which would be wrong for this page.

**No way in from the dashboard.** The page is reachable only by typing or pasting its address. Do not add a Sidebar item, do not add it to the `pages` array or the `PageId` type in `App.tsx`, and do not link to it from any console page, the top bar, settings, the sign-in screen or any footer.

**Hosting.** The repo has no Vercel, Netlify or redirect config, so I can’t tell where the console is hosted. Whatever host is used must answer `/privacy-policy` with `index.html` and status 200 (a single-page-app rewrite). Test it in a private browser window and with `curl -I https://<your-domain>/privacy-policy`.

### 1.2a Files to add

| File | Purpose |
| --- | --- |
| `src/content/privacy-policy.ts` | The policy as typed data (sections, paragraphs, lists, tables). Text copied exactly from Part 2. |
| `src/pages/PrivacyPolicy.tsx` | The page component. Default export. |
| `src/styles/privacy.css` | Page styles, imported by the page only. |

The apps do not link to this page. The in-app privacy page carries the full policy text itself (Part 3, section 3.2), and this web page exists for Google Play. When the policy changes, change both and keep the same Last updated date.

### 1.3 Layout

**Page frame** (top to bottom):

1. **Skip link** “Skip to policy”, visible on keyboard focus.
2. **Header bar**, 64px tall (`--topbar`), white (`--surface`), bottom border `--border`. Left: logo `src/assets/gabfix-logo.png` at 32px plus the words “Gabfix Home Solutions” in Poppins 600. Right: a text link “Contact us” that jumps to `#contact`. No sign-in link and no dashboard navigation.
3. **Hero band**, background `--green-900`, text `--on-brand`. Small eyebrow “Legal” in `--yellow-500`. `h1` “Privacy Policy”. Under it “Last updated 29 November 2026” in `--on-green-muted`. Vertical padding `--space-12`.
4. **Body**, background `--bg`, content centred, max width 1080px, side padding `--space-6`.
5. **Footer**, “© Gabfix Home Solutions” and links to “Back to top” and “Contact us”.

**Body on desktop (1024px and wider):** two columns.

- Left: a sticky “On this page” list, width 248px (`--sidebar`), `top: calc(var(--topbar) + var(--space-6))`. One link per numbered section. The current section’s link gets a 3px `--green-500` left bar and `--green-50` background (use an `IntersectionObserver`).
- Right: the article, max width 720px, in a `--surface` card with `--r-card` radius, `--shadow-card` and `--space-8` padding.

**Body on tablet and phone (under 1024px):** one column. The contents list becomes a collapsed `<details>` element labelled “On this page” above the article. The article card loses its shadow and goes edge to edge with `--space-4` padding. Nothing may scroll sideways; tables scroll inside their own `overflow-x: auto` wrapper.

**Inside the article:**

- A “The short version” card first: `--green-50` background, 1px `--green-100` border, `--r-tile` radius, six bullets.
- Each section is a `<section>` whose `id` is the anchor listed in Part 2, with an `h2` numbered “1.”, “2.” and so on, in Poppins 600.
- `h3` for sub-headings. Lists use real `<ul>`; tables use real `<table>` with a header row.
- Tables: header row `--surface-soft`, row borders `--divider`, zebra `--row-alt`, cell padding `--space-3`, text no smaller than 14px.
- The final “Contact” section renders as a card with three large tappable rows (call, WhatsApp, email), each at least 44px tall.

### 1.4 Theme

Use only the existing tokens in `src/styles/tokens.css`. That file’s own rules apply: no raw hex colours outside it, no font below 12px, radii and shadows only from its scale.

| Use | Token |
| --- | --- |
| Page background | `--bg` |
| Article and header surface | `--surface` |
| Body text | `--text` (16px, 26px line height, Inter) |
| Secondary text, dates | `--text-muted` |
| Headings | Poppins via `--font-display`; `h1` 26px/34px 700 (as in `theme.css`), `h2` 20px/28px 600, `h3` 17px/24px 600 |
| Brand bar and hero | `--green-900` |
| Links | `--green-700`, underlined, `--green-500` on hover |
| Focus ring | `0 0 0 3px var(--focus-ring)` plus a 2px `--green-500` outline |
| Callout card | `--green-50` / `--green-100` |
| Radii | `--r-card` (article), `--r-tile` (callouts), `--r-input` (buttons and rows) |

Poppins and Inter are already loaded by `index.html`. Add `@media print` styles: hide the header bar, contents list and footer links, show the article on white with no shadow, and print link URLs after the link text.

### 1.5 Behaviour and accessibility

- One `h1` per page. Landmarks: `header`, a `nav` labelled On this page, `main`, `footer`.
- Section links scroll smoothly (respect `prefers-reduced-motion`) and leave `#id` in the address bar, so deep links work. Add `scroll-margin-top: calc(var(--topbar) + var(--space-4))` to every section.
- Contrast must meet WCAG AA; the tokens above do.
- The text must be visible with no data loaded and no network calls after the first load.
- Phone and WhatsApp links use `tel:` and `https://wa.me/256752777773`; the email link uses `mailto:`.

### 1.6 Before you submit to Google Play

These are things I found in your code that the page alone cannot fix.

1. **Account deletion is not complete in the app.** The Profile → “Delete account” button runs `deleteLocalAccount()`, which clears data on the phone and signs out. Its own comment says server-side deletion still needs the profile API, and the API has no delete route. Google Play expects an in-app way to start deletion and a web link for it. Part 2, section 11 is written so the web link works through a support request, and it tells the user the in-app button only clears the phone. Before launch, either build a server-side deletion endpoint (then update section 11) or make the in-app button open the web page.
2. **Confirm these facts match reality before publishing:** that the app contains no advertising or analytics tools (none are in `package.json` today), that you respond to requests within 30 days, and that the app is for adults only.
3. **Legal review.** I am not a lawyer. Have someone qualified check this against Uganda’s Data Protection and Privacy Act, 2019, and against your payment providers’ terms.
4. **Fill in the Data safety form to match the policy.** Suggested answers, from what the code does:

| Play data type | Collected | Shared | Why | Optional |
| --- | --- | --- | --- | --- |
| Name, phone number, email address | Yes | Yes (technician, payment and messaging providers) | Account, booking, support | Email is optional |
| Address and approximate or precise location | Yes | Yes (your technician) | Place the pin, find nearby technicians, do the visit | Location permission is optional |
| Photos and videos | Yes | Yes (your technician) | Show the job, reviews, profile picture | Yes |
| Audio | Yes | Yes (your technician) | Sound on walkthrough videos you record | Yes |
| Messages | Yes | Yes (your technician and support) | In-app chat and support | Yes |
| Payment info (method, reference, amounts) | Yes | Yes (payment providers) | Take payments, refunds | Depends on payment choice |
| Device or other IDs (push token, app-generated device ID) | Yes | Yes (Expo push service) | Notifications, signed-in devices list | No |

Data is encrypted in transit (HTTPS). Deletion can be requested (Part 2, section 11). No data is sold.

## Part 2: Policy text (use word for word)

Everything from here to the end of section 15 is the content of the page. Part 3 is not part of it. The `{#id}` after each heading is the anchor to use; do not show it on the page. The short version box comes first, then sections 1 to 15 in order.

---

**The short version**

- We collect what we need to create your account, book and complete your service, take payment and help you.
- Your technician sees your name, phone number, address and booking details only after you book.
- We use your location only while you are using the app and only if you allow it.
- We keep only a payment method and reference, never your full card number.
- We do not sell your personal information, and the app has no advertising.
- You can ask us to show, correct or delete your information at any time.

### 1. Who we are {#who-we-are}

Gabriel Isingoma Technical Services, operating as Gabfix Home Solutions (“Gabfix”, “we”, “us”), provides home services in Uganda through the Gabfix Home Solutions mobile app. This policy explains what information we collect when you use the app, why we collect it, who we share it with and what choices you have. We are responsible for your personal information under the Data Protection and Privacy Act, 2019 of Uganda.

By creating an account or using the app, you confirm that you have read this policy. If you do not agree with it, please do not use the app.

### 2. Information you give us {#information-you-give-us}

**Account.** Your name, phone number and, if you choose to give one, your email address. You also set a password. We never store your password in readable form.

**Bookings and quotes.** The service you choose, the date and time, your address (including its label, area and any notes about access), the name and phone number of the person who will let the technician in, extras, and any promo code. If you ask for a quote, the details you describe.

**Photos, videos and audio.** Photos or videos you add to a booking or quote request, a profile picture if you set one, photos you attach to a review, and attachments you send in a chat. If you record a walkthrough video, the sound is recorded with it.

**Messages.** Chats between you and your technician, and messages you send to our support team, including attachments.

**Payments.** The payment method you pick, the mobile money number you enter, the amounts, deposits and balances, and a payment reference. Card payments are completed on the payment provider’s secure page; we do not receive or store your full card number.

**Reviews and support.** Ratings, review text and the details of any support request you send.

### 3. Information collected from your device {#information-from-your-device}

**Location.** With your permission, and only while the app is open, we use your phone’s location to place the pin on your address and to find nearby technicians. The app asks for approximate or precise location. We do not track your location in the background.

**Device and app details.** A push notification token and your device type (Android or iOS), so booking, quote and message alerts reach your phone. A random device identifier created by the app, and details such as the device name, operating system version and app version, shown to you in the list of devices that are signed in to your account.

**Sign-in security.** When you sign in or ask for a verification code, we record that request so we can protect your account. Verification codes are stored in scrambled form and expire after 10 minutes.

**App lock.** If you turn on app lock, your phone checks your fingerprint or face. That check happens inside your phone’s operating system. We never receive or store your fingerprint or face data.

**What we do not collect.** We do not read your contacts, text messages or call history. The app does not contain advertising or third-party analytics tools.

### 4. Permissions the app may ask for {#permissions}

Each permission is optional. If you say no, the related feature may not work, but the rest of the app will.

| Permission | Why we ask |
| --- | --- |
| Location (approximate or precise), while using the app | Place the pin on your address and find nearby technicians |
| Camera | Take photos and videos of the space or job |
| Photos and media | Choose photos or videos to attach, set a profile picture, add photos to a review |
| Microphone | Record sound when you film a walkthrough video |
| Notifications | Alert you about bookings, quotes and messages |
| Fingerprint or face (through your phone) | Unlock the app if you turn on app lock |

You can change any permission at any time in your phone’s settings.

### 5. How we use your information {#how-we-use-your-information}

We use your information to:

- create and manage your account and confirm it is really you;
- take bookings, give quotes, assign a technician and carry out the visit;
- take payments and deposits and process refunds;
- let you and your technician message each other, and let you reach our support team;
- send alerts about your bookings, quotes, payments and messages;
- keep the service safe, prevent fraud and misuse, and fix problems;
- understand, in summary form, which services and areas are busiest so we can improve;
- meet our legal, tax and accounting duties.

We do not sell your personal information and we do not use it for advertising.

### 6. Why we are allowed to use it {#legal-basis}

We use your information because you have asked us for a service and we need it to carry it out, because you have given your consent (for example when you allow location or camera access), because the law requires us to keep certain records, and because it is in our legitimate interest to keep the service secure and working properly. You can withdraw consent at any time (see section 10).

### 7. Who we share it with {#who-we-share-it-with}

**Your technician.** After you book, the technician assigned to you receives your name, phone number, address, access notes, booking details and any photos or videos you attached, so they can do the job.

**Our staff.** Gabfix support, desk and management staff can see bookings, messages and payments to run the service. Access depends on their role.

**Service providers who work for us:**

- Supabase, which hosts our database, sign-in system and file storage;
- Expo, which delivers push notifications to your phone;
- the mobile money and card payment providers you choose to pay with (such as MTN Mobile Money, Airtel Money and Visa);
- a messaging provider, if we send verification codes or alerts by text message.

They receive only what they need to do their job and may use it only for us.

**Legal and safety.** We may share information when the law requires it, to respond to a lawful request, or to protect the safety of customers, technicians and others.

**Business changes.** If Gabfix is sold or merged, your information may move to the new owner, who must honour this policy.

We do not sell your information to anyone.

### 8. Where your information is processed {#where-processed}

Our service providers may store and process information in countries other than Uganda. We choose providers that protect information with appropriate safeguards, and we expect them to keep it secure.

### 9. How long we keep it {#how-long-we-keep-it}

- **Account details:** for as long as your account is open.
- **Bookings, quotes, payments and chats:** for as long as we need them for accounting, tax, dispute handling and legal duties, even after you stop using the app.
- **Photos, videos and attachments:** with the booking they belong to. You can remove media you added to a booking from the booking itself.
- **Verification codes:** they expire after 10 minutes.
- **Information on your phone:** until you delete it or uninstall the app.

When we no longer need information, we delete it or remove anything that identifies you.

### 10. Your choices and rights {#your-rights}

You have the right to:

- ask what personal information we hold about you and get a copy;
- correct information that is wrong (you can edit your profile in the app);
- ask us to delete your information (see section 11);
- withdraw your consent, for example by turning off a permission in your phone’s settings or turning off notifications in the app;
- object to the way we use your information;
- complain to Uganda’s Personal Data Protection Office if you think we have not handled your information properly.

To use these rights, contact us using the details in section 15. We may ask you to confirm the phone number on your account so we know the request is from you. We will answer within 30 days.

### 11. Deleting your account {#delete-your-account}

**How to ask.** Send us a deletion request by email, phone call or WhatsApp using the details in section 15. Write from, or tell us, the phone number on your account. We will confirm that it is you, delete your account and the personal information linked to it, and tell you when it is done. We aim to finish within 30 days.

**What the app’s Delete account button does.** The Delete account button in your Profile removes the Gabfix data stored on your phone and signs you out. It does not by itself remove the information we hold on our servers, so please also send us a deletion request as described above.

**What we may keep.** We may keep some records after your account is deleted when the law requires it or when we need them to settle a dispute, for example payment records for accounting and tax. We keep only what is needed, for as long as it is needed, and we remove or hide what identifies you wherever we can.

### 12. How we protect your information {#security}

Information sent between the app and our servers is encrypted in transit. Your sign-in details are kept in your phone’s secure storage. Passwords and verification codes are not stored in readable form. Access to customer information inside Gabfix is limited by role, and each customer can see only their own bookings, messages and payments.

No system is completely secure. If you think your account has been used without your permission, tell us straight away using the details in section 15.

### 13. Children {#children}

Gabfix is meant for people aged 18 and over. We do not knowingly collect information from children. If you believe a child has given us information, contact us and we will delete it.

### 14. Changes to this policy {#changes}

We may update this policy from time to time. The Last updated date at the top shows the latest version. If we make an important change, we will tell you in the app before it takes effect.

### 15. Contact {#contact}

For any question about this policy, or to ask us to show, correct or delete your information:

- **Company:** Gabfix Home Solutions, Uganda
- **Email:** gabfixuganda@gmail.com
- **Phone:** 0793195401
- **WhatsApp:** 0752777773
- **Hours:** Open 7 days, 7:00 am to 9:00 pm

## Part 3: Client app changes (sign-up screen and in-app policy pages)

This part is for the client app only. Nothing in it goes on the web page. The in-app links open the in-app policy pages, never the web page.

### 3.1 Sign-up screen: the two agreement checkboxes

File: `client-app/src/app/sign-up.tsx`. Today there is one checkbox, “I agree to the Terms and the cancellation policy, including any late fee.”, followed by a row of three links: Read the Terms, Payment and refund policy, Privacy Policy.

Change it to this:

| Item | Text on screen | What a tap on the link does |
| --- | --- | --- |
| Checkbox 1 | I agree to the **Terms** and the **cancellation policy**, including any late fee. | **Terms** opens the Terms page. **cancellation policy** opens the Payment and refund policy page, scrolled to its Refunds and cancellation fees section. |
| Checkbox 2, directly below checkbox 1 | I agree to the **Privacy Policy**. | **Privacy Policy** opens the Privacy Policy page. |

Bold words are the links. Style them like the current links (`termsLink`: Poppins semibold, `auth.accent`) and underline them.

Also:

- Delete the whole row of links under the checkbox (the “Read the Terms”, “Payment and refund policy” and “Privacy Policy” links) and its `legalRow` and `legalDot` styles. All three links now live inside the checkboxes.
- All three links push the existing route `/policies/[doc]` with the doc `terms`, `payments-refunds` or `privacy`. The cancellation link also passes `section: 'cancellations'` (see 3.2).
- Add `const [privacy, setPrivacy] = useState(false)`, add `privacy?: string` to the `Errors` type, and in `validate()` add `if (!privacy) next.privacy = 'Accept the Privacy Policy to continue';`. Both boxes must be ticked before `register()` is called. Each box shows its own error and clears it when ticked.
- Put about 12px of space between the two checkboxes.
- Inside the label, make each link a nested `Text` with `accessibilityRole='link'`, an `onPress` and `suppressHighlighting`. Tapping a link must open its page and must not tick the box. Tapping anywhere else on the label ticks it. Check this on a real phone.
- Screen readers cannot reach links nested in a checkbox. Add optional `accessibilityActions` and `onAccessibilityAction` props to `Checkbox` (`src/components/ui/checkbox.tsx`) and pass them to its `Pressable`. Checkbox 1 offers the actions Read the Terms and Read the cancellation policy; checkbox 2 offers Read the Privacy Policy. Update both `accessibilityLabel` values to match the new visible text.
- Leave the existing behaviour that shows a server error from sign-up under the first checkbox.

### 3.2 In-app policy screen

File: `client-app/src/app/policies/[doc].tsx`, with content in `client-app/src/config/policies.ts`.

1. **Open at a section.** Accept an optional `section` parameter. Give `PolicySection` an optional `id`, give the Refunds and cancellation fees section of the `payments-refunds` doc the id `cancellations`, and scroll to that section when the screen opens (use each section’s `onLayout` position). Tint that section `green50` for about two seconds so the reader sees where they landed. A missing or unknown section opens at the top.
2. **Back button.** Use `router.canGoBack() ? router.back() : router.replace('/welcome')`. From sign-up, back must return to sign-up with the typed fields and ticked boxes intact. Open the policy with `router.push`, never `replace`, so the sign-up screen stays mounted underneath.
3. **Works signed out.** The policy route must stay outside any sign-in guard, as it is now.
4. **Privacy content.** Replace the `privacy` entry in `policies.ts` with the full policy from Part 2: the six short-version bullets as the summary, `updated: '29 November 2026'`, and sections 1 to 15 in order, with the text copied word for word. Extend the types so it fits: `PolicySection` gets optional `id` and `bullets: string[]` (shown as a bullet list under the paragraphs), and a paragraph may start with a bold lead-in such as `Account.`. The permissions table in section 4 becomes one bullet per line in the form Camera: take photos and videos of the space or job. The Terms and Payment and refund docs stay as they are.
5. **Footer sentence.** The screen currently ends every document with “This {title} applies to the Gabfix app and the cleaning services booked through it.” Make it part of each document (`footer`) and set the privacy one to “This privacy policy applies to the Gabfix Home Solutions app.”

### 3.3 The web page stays separate

The public page in `admin-web` (Part 1) is for Google Play only. No app screen links to it, and nothing on the dashboard links to it. Its text and the in-app privacy text must stay identical.

### 3.4 Acceptance checklist

- Tapping **Terms** opens the Terms page; back returns to sign-up with all fields intact.
- Tapping **cancellation policy** opens Payment and refund policy at the Refunds and cancellation fees section.
- Tapping **Privacy Policy** opens the full 15-section privacy policy.
- Sign Up with either box unticked shows an error under that box and makes no network call.
- Tapping a link does not tick its box; tapping the rest of the label does.
- The words “Read the Terms” and “Payment and refund policy” no longer appear on the sign-up screen.
- With a screen reader, each checkbox offers its links as actions.
- On the dashboard, signed in or out, there is no link to the privacy page, and `/privacy-policy` still opens in a private window with no sign-in.

### 3.5 Choices I made that you can change

- I kept the app’s existing lowercase wording, “cancellation policy”, in the sentence. Say if you want it capitalised.
- I removed the third link (Privacy Policy) from the old row because the new checkbox carries it.
- I adopted a separate terms doc for the business terms; the privacy policy is the standalone 15-section page used for Google Play and kept identical to the in-app privacy text.
- The privacy text has not had a legal review (see Part 1, section 1.6).
