/**
 * P23 policy copy. The Terms and Payment/refund text follows the behaviour implemented in
 * the app so the screens are usable and reviewable. The privacy policy is the final text used
 * for the Google Play listing; it must stay identical to the public page in admin-web
 * (src/content/privacy-policy.ts). Product and legal still owe a legal review of the Terms.
 */
export type PolicyParagraph = string | { lead: string; text: string };

export type PolicySection = {
  heading: string;
  /** Optional anchor used to open the screen at this section. */
  id?: string;
  body: PolicyParagraph[];
  /** Bullet list shown after the paragraphs. */
  bullets?: string[];
};

export type PolicyDoc = {
  slug: PolicySlug;
  title: string;
  updated: string;
  summary: string[];
  sections: PolicySection[];
  /** Closing line under the document. */
  footer: string;
};

export type PolicySlug = 'terms' | 'privacy' | 'payments-refunds';

export const policies: Record<PolicySlug, PolicyDoc> = {
  terms: {
    slug: 'terms',
    title: 'Terms and conditions',
    updated: '1 November 2026',
    summary: [
      'Gabfix connects you with vetted cleaners in the areas we serve.',
      'Prices are shown before you confirm, with any extras added in.',
      'You can change or cancel free of charge up to 24 hours before the visit.',
      'Cash is paid to your cleaner after the service, never at booking.',
      'Treat your cleaner with respect and give safe access to the property.',
    ],
    sections: [
      {
        heading: 'Using Gabfix',
        body: [
          'You need an account with a valid phone number to book. The details you give us must be accurate so your cleaner can find you and we can reach you about the visit.',
          'You are responsible for the property you ask us to clean and for making sure the person who lets the cleaner in has authority to do so.',
        ],
      },
      {
        heading: 'Bookings and pricing',
        body: [
          'The price shown on the review screen is the price for the choices you made: service, cleaners, hours, materials, extras, frequency discount and any promo code. No tax is added.',
          'If the property is larger or dirtier than described, or you ask for work outside the booking, the cleaner may need more time. We will contact you before any additional charge is made.',
        ],
      },
      {
        heading: 'Changes and cancellations',
        body: [
          'You can reschedule or cancel from the booking details screen. More than 24 hours before the visit, any payment is refunded in full to the original method.',
          'Within 24 hours, the cancellation fee is the deposit amount. If nothing was paid, the fee is added to your account and must be settled before your next booking.',
        ],
      },
      {
        heading: 'Your cleaner',
        body: [
          'We aim to keep the same cleaner on recurring plans. If that cleaner is unavailable, we will arrange the best available match and tell you before the visit.',
          'Please provide a safe working environment, including access to water and electricity where the service needs it.',
        ],
      },
      {
        heading: 'Contact',
        body: [
          'Questions about these terms can be sent through the support options on your booking. We may update these terms and will show the new version in the app.',
        ],
      },
    ],
    footer: 'These terms and conditions apply to the Gabfix app and the cleaning services booked through it.',
  },
  privacy: {
    slug: 'privacy',
    title: 'Privacy policy',
    updated: '29 November 2026',
    summary: [
      'We collect what we need to create your account, book and complete your service, take payment and help you.',
      'Your technician sees your name, phone number, address and booking details only after you book.',
      'We use your location only while you are using the app and only if you allow it.',
      'We keep only a payment method and reference, never your full card number.',
      'We do not sell your personal information, and the app has no advertising.',
      'You can ask us to show, correct or delete your information at any time.',
    ],
    sections: [
      {
        heading: 'Who we are',
        id: 'who-we-are',
        body: [
          'Gabfix Home Solutions (“Gabfix”, “we”, “us”) provides home services in Uganda through the Gabfix Home Solutions mobile app. This policy explains what information we collect when you use the app, why we collect it, who we share it with and what choices you have. We are responsible for your personal information under the Data Protection and Privacy Act, 2019 of Uganda.',
          'By creating an account or using the app, you confirm that you have read this policy. If you do not agree with it, please do not use the app.',
        ],
      },
      {
        heading: 'Information you give us',
        id: 'information-you-give-us',
        body: [
          {
            lead: 'Account.',
            text: 'Your name, phone number and, if you choose to give one, your email address. You set a password, or you may sign in with Google instead. We never store your password in readable form.',
          },
          {
            lead: 'Bookings and quotes.',
            text: 'The service you choose, the date and time, your address (including its label, area and any notes about access), the name and phone number of the person who will let the technician in, extras, and any promo code. If you ask for a quote, the details you describe.',
          },
          {
            lead: 'Photos, videos and audio.',
            text: 'Photos or videos you add to a booking or quote request, a profile picture if you set one, photos you attach to a review, and attachments you send in a chat. If you record a walkthrough video, the sound is recorded with it.',
          },
          {
            lead: 'Messages.',
            text: 'Chats between you and your technician, and messages you send to our support team, including attachments.',
          },
          {
            lead: 'Payments.',
            text: 'The payment method you pick, the mobile money number you enter, the amounts, deposits and balances, and a payment reference. Card payments are completed on the payment provider’s secure page; we do not receive or store your full card number.',
          },
          {
            lead: 'Reviews and support.',
            text: 'Ratings, review text and the details of any support request you send.',
          },
        ],
      },
      {
        heading: 'Information collected from your device',
        id: 'information-from-your-device',
        body: [
          {
            lead: 'Location.',
            text: 'With your permission, and only while the app is open, we use your phone’s location to place the pin on your address and to find nearby technicians. The app asks for approximate or precise location. We do not track your location in the background.',
          },
          {
            lead: 'Device and app details.',
            text: 'A push notification token and your device type (Android or iOS), so booking, quote and message alerts reach your phone. A random device identifier created by the app, and details such as the device name, operating system version and app version, shown to you in the list of devices that are signed in to your account.',
          },
          {
            lead: 'Sign-in security.',
            text: 'When you sign in or ask for a verification code, we record that request so we can protect your account. Verification codes are stored in scrambled form and expire after 10 minutes.',
          },
          {
            lead: 'App lock.',
            text: 'If you turn on app lock, your phone checks your fingerprint or face. That check happens inside your phone’s operating system. We never receive or store your fingerprint or face data.',
          },
          {
            lead: 'What we do not collect.',
            text: 'We do not read your contacts, text messages or call history. The app does not contain advertising or third-party analytics tools.',
          },
        ],
      },
      {
        heading: 'Permissions the app may ask for',
        id: 'permissions',
        body: [
          'Each permission is optional. If you say no, the related feature may not work, but the rest of the app will.',
        ],
        bullets: [
          'Location (approximate or precise), while using the app: place the pin on your address and find nearby technicians.',
          'Camera: take photos and videos of the space or job.',
          'Photos and media: choose photos or videos to attach, set a profile picture, add photos to a review.',
          'Microphone: record sound when you film a walkthrough video.',
          'Notifications: alert you about bookings, quotes and messages.',
          'Fingerprint or face (through your phone): unlock the app if you turn on app lock.',
          'You can change any permission at any time in your phone’s settings.',
        ],
      },
      {
        heading: 'How we use your information',
        id: 'how-we-use-your-information',
        body: [
          'We use your information to:',
          'We do not sell your personal information and we do not use it for advertising.',
        ],
        bullets: [
          'create and manage your account and confirm it is really you;',
          'take bookings, give quotes, assign a technician and carry out the visit;',
          'take payments and deposits and process refunds;',
          'let you and your technician message each other, and let you reach our support team;',
          'send alerts about your bookings, quotes, payments and messages;',
          'keep the service safe, prevent fraud and misuse, and fix problems;',
          'understand, in summary form, which services and areas are busiest so we can improve;',
          'meet our legal, tax and accounting duties.',
        ],
      },
      {
        heading: 'Why we are allowed to use it',
        id: 'legal-basis',
        body: [
          'We use your information because you have asked us for a service and we need it to carry it out, because you have given your consent (for example when you allow location or camera access), because the law requires us to keep certain records, and because it is in our legitimate interest to keep the service secure and working properly. You can withdraw consent at any time (see section 10).',
        ],
      },
      {
        heading: 'Who we share it with',
        id: 'who-we-share-it-with',
        body: [
          {
            lead: 'Your technician.',
            text: 'After you book, the technician assigned to you receives your name, phone number, address, access notes, booking details and any photos or videos you attached, so they can do the job.',
          },
          {
            lead: 'Our staff.',
            text: 'Gabfix support, desk and management staff can see bookings, messages and payments to run the service. Access depends on their role.',
          },
          'Service providers who work for us:',
        ],
        bullets: [
          'Supabase, which hosts our database, sign-in system and file storage;',
          'Expo, which delivers push notifications to your phone;',
          'the mobile money and card payment providers you choose to pay with (such as MTN Mobile Money, Airtel Money and Visa);',
          'a messaging provider, if we send verification codes or alerts by text message.',
          'They receive only what they need to do their job and may use it only for us.',
          'Legal and safety: we may share information when the law requires it, to respond to a lawful request, or to protect the safety of customers, technicians and others.',
          'Business changes: if Gabfix is sold or merged, your information may move to the new owner, who must honour this policy.',
          'We do not sell your information to anyone.',
        ],
      },
      {
        heading: 'Where your information is processed',
        id: 'where-processed',
        body: [
          'Our service providers may store and process information in countries other than Uganda. We choose providers that protect information with appropriate safeguards, and we expect them to keep it secure.',
        ],
      },
      {
        heading: 'How long we keep it',
        id: 'how-long-we-keep-it',
        body: [
          'When we no longer need information, we delete it or remove anything that identifies you.',
        ],
        bullets: [
          'Account details: for as long as your account is open.',
          'Bookings, quotes, payments and chats: for as long as we need them for accounting, tax, dispute handling and legal duties, even after you stop using the app.',
          'Photos, videos and attachments: with the booking they belong to. You can remove media you added to a booking from the booking itself.',
          'Verification codes: they expire after 10 minutes.',
          'Information on your phone: until you delete it or uninstall the app.',
        ],
      },
      {
        heading: 'Your choices and rights',
        id: 'your-rights',
        body: [
          'You have the right to:',
          'To use these rights, contact us using the details in section 15. We may ask you to confirm the phone number on your account so we know the request is from you. We will answer within 30 days.',
        ],
        bullets: [
          'ask what personal information we hold about you and get a copy;',
          'correct information that is wrong (you can edit your profile in the app);',
          'ask us to delete your information (see section 11);',
          'withdraw your consent, for example by turning off a permission in your phone’s settings or turning off notifications in the app;',
          'object to the way we use your information;',
          'complain to Uganda’s Personal Data Protection Office if you think we have not handled your information properly.',
        ],
      },
      {
        heading: 'Deleting your account',
        id: 'delete-your-account',
        body: [
          {
            lead: 'How to ask.',
            text: 'Send us a deletion request by email, phone call or WhatsApp using the details in section 15. Write from, or tell us, the phone number on your account. We will confirm that it is you, delete your account and the personal information linked to it, and tell you when it is done. We aim to finish within 30 days.',
          },
          {
            lead: 'What the app’s Delete account button does.',
            text: 'The Delete account button in your Profile removes the Gabfix data stored on your phone and signs you out. It does not by itself remove the information we hold on our servers, so please also send us a deletion request as described above.',
          },
          {
            lead: 'What we may keep.',
            text: 'We may keep some records after your account is deleted when the law requires it or when we need them to settle a dispute, for example payment records for accounting and tax. We keep only what is needed, for as long as it is needed, and we remove or hide what identifies you wherever we can.',
          },
        ],
      },
      {
        heading: 'How we protect your information',
        id: 'security',
        body: [
          'Information sent between the app and our servers is encrypted in transit. Your sign-in details are kept in your phone’s secure storage. Passwords and verification codes are not stored in readable form. Access to customer information inside Gabfix is limited by role, and each customer can see only their own bookings, messages and payments.',
          'No system is completely secure. If you think your account has been used without your permission, tell us straight away using the details in section 15.',
        ],
      },
      {
        heading: 'Children',
        id: 'children',
        body: [
          'Gabfix is meant for people aged 18 and over. We do not knowingly collect information from children. If you believe a child has given us information, contact us and we will delete it.',
        ],
      },
      {
        heading: 'Changes to this policy',
        id: 'changes',
        body: [
          'We may update this policy from time to time. The Last updated date at the top shows the latest version. If we make an important change, we will tell you in the app before it takes effect.',
        ],
      },
      {
        heading: 'Contact',
        id: 'contact',
        body: [
          'For any question about this policy, or to ask us to show, correct or delete your information:',
        ],
        bullets: [
          'Company: Gabfix Home Solutions, Uganda',
          'Email: gabfixuganda@gmail.com',
          'Phone: 0793195401',
          'WhatsApp: 0752777773',
          'Hours: Open 7 days, 7:00 am to 9:00 pm',
        ],
      },
    ],
    footer: 'This privacy policy applies to the Gabfix Home Solutions app.',
  },
  'payments-refunds': {
    slug: 'payments-refunds',
    title: 'Payment and refund policy',
    updated: '1 November 2026',
    summary: [
      'Pay in full, pay a deposit, or pay after the service.',
      'The minimum deposit is 30% of the total or UGX 20,000, whichever is greater.',
      'MTN Mobile Money, Airtel Money and Visa can be used at booking.',
      'Cash is collected by your cleaner after the service.',
      'Refunds go back to the original method within 3 to 5 working days.',
    ],
    sections: [
      {
        heading: 'Payment plans',
        body: [
          'Pay in full: the whole total is collected when you confirm. Deposit: you pay at least 30% (or UGX 20,000, whichever is greater) now and the balance after the service. Pay after service: nothing is collected at booking; you pay the full total afterwards.',
          'No VAT is added. The total shown before you confirm is the full amount due.',
        ],
      },
      {
        heading: 'Methods',
        body: [
          'MTN Mobile Money and Airtel Money use the number you provide and may ask you to approve the charge on your phone. Visa payments are completed on the provider’s secure page.',
          'Cash cannot be used for a payment due at booking. It can be used for the balance after the service and is confirmed by the cleaner.',
        ],
      },
      {
        heading: 'Refunds and cancellation fees',
        id: 'cancellations',
        body: [
          'Cancel more than 24 hours before the visit and any amount paid is refunded in full to the original method, normally within 3 to 5 working days.',
          'Cancel within 24 hours and the deposit amount is kept as the late fee. Any remaining payment is refunded. If you had not paid anything, the fee is added to your account and must be cleared before your next booking.',
        ],
      },
      {
        heading: 'Failed or disputed payments',
        body: [
          'If a charge fails, the booking is not confirmed until payment succeeds. If you believe a charge is wrong, contact support with the booking ID and payment reference before raising a dispute with your provider.',
        ],
      },
      {
        heading: 'Contact',
        body: [
          'For a receipt, refund status or payment question, open the booking and use the receipt or support actions.',
        ],
      },
    ],
    footer: 'This payment and refund policy applies to the Gabfix app and the cleaning services booked through it.',
  },
};

export const policyBySlug = (slug?: string): PolicyDoc =>
  slug === 'privacy' || slug === 'payments-refunds' ? policies[slug] : policies.terms;
