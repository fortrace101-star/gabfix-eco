/**
 * Mock-gated client behaviors that the backend now owns.
 *
 * Both switches are off today (src/config/mock.ts). They remain as explicit gates so
 * production builds cannot accidentally run the demo assignment/completion paths, and so
 * the remaining Track 1/2 "not end to end" behaviors are visible in one place.
 *
 * This file is documentation + the one place new mock-gated UI branches should be added.
 * It does not change runtime behavior yet — the branches already exist in:
 *   - src/store/bookings.ts        (assignAtISO derivation, seedNextRecurringVisit)
 *   - src/lib/assignment.ts        (pickAssignee, processDueAssignments, processDueCompletions)
 *   - src/lib/local-notifications.ts (assignment reminder scheduling)
 *   - src/app/booking/[id]/track.tsx / booking/[id]/... (dev "Mark job complete" button)
 */
import { mock } from '@/config/mock';

/**
 * Behaviors that run only when the matching mock flag is on.
 *
 * Today all are off, because assignment and completion are desk actions and the mock
 * versions invented crews and completed jobs the dashboard never saw.
 */
export const mockGatedBehaviors = {
  assignment: {
    flag: mock.assignment.enabled,
    whatItDoes: [
      'Derives assignAtISO on a new booking (src/store/bookings.ts addBooking)',
      'Schedules the assignment reminder when notifications allow it (src/lib/local-notifications.ts)',
      'Runs pickAssignee + processDueAssignments from the root-layout ticker (src/lib/assignment.ts)',
    ],
    productionRule: 'Set mock.assignment.enabled = false and delete the local timer path from the production build (Phase 2 checklist W4).',
  },
  completion: {
    flag: mock.completion.enabled,
    whatItDoes: [
      'Runs processDueCompletions at the scheduled end and on the dev button (src/lib/assignment.ts)',
      'Computes completedAtISO + posts the "How did it go?" notification (src/store/bookings.ts completeBooking)',
      'Optionally seeds the next recurring visit for the same person/plan (F6, src/store/bookings.ts seedNextRecurringVisit)',
    ],
    productionRule: 'This demo button is __DEV__-guarded at render time and also gated by mock.completion.devButton. Both must be true for it to render; in a production build it is never shown.',
  },
  devDemoButton: {
    flag: mock.completion.devButton,
    where: 'src/app/booking/[id]/track.tsx and any other booking-detail demo action',
    whatItDoes: 'Exposes a dev-only "Mark job complete (demo)" action that completes the booking immediately.',
    productionRule: 'The demo button must not render in a production build; guard it under __DEV__ or the mock flag.',
  },
} as const;

/**
 * Derived gating helper used by any new mock-gated UI so the branch is explicit rather
 * than buried in a component. Today every entry is false.
 */
export const mockIsActive = {
  assignment: mock.assignment.enabled,
  completion: mock.completion.enabled,
  devDemoButton: mock.completion.devButton,
} as const;
