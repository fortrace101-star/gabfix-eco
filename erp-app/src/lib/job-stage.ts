import { Linking } from 'react-native';

/** Stages a technician job moves through (ERP redesign, technician workspace). */
export type Stage = 'assigned' | 'on_the_way' | 'working' | 'done' | 'closed';

export const STAGE_STEPS = ['Assigned', 'On the way', 'Working', 'Done'] as const;

export function stageFor(status: string): Stage {
  if (status === 'confirmed' || status === 'scheduled' || status === 'requested' || status === 'awaiting_confirmation') {
    return 'assigned';
  }
  if (status === 'on_the_way') return 'on_the_way';
  if (status === 'in_progress') return 'working';
  if (status === 'completed') return 'done';
  return 'closed';
}

export type PrimaryAction = { label: string; action: 'on_the_way' | 'start_job' | 'finish' } | null;

export const PRIMARY_ACTION: Record<Stage, PrimaryAction> = {
  assigned: { label: 'On the way', action: 'on_the_way' },
  on_the_way: { label: 'I have arrived, start work', action: 'start_job' },
  working: { label: 'Finish job', action: 'finish' },
  done: null,
  closed: null,
};

type Place = {
  latitude: number | null;
  longitude: number | null;
  line1: string;
  area: string | null;
};

/** Opens the phone's maps app at the job pin, or searches the written address. */
export function openDirections(place: Place) {
  const destination =
    place.latitude != null && place.longitude != null
      ? `${place.latitude},${place.longitude}`
      : [place.line1, place.area, 'Uganda'].filter(Boolean).join(', ');

  return Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`,
  );
}
