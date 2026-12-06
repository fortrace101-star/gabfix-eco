import type { AudioPlayer } from 'expo-audio';

import { getAudio } from '@/lib/native-module';

let player: AudioPlayer | null = null;

function getPlayer(): AudioPlayer | null {
  if (player) return player;
  // Type-only import above: expo-audio itself is loaded lazily, so a build without the
  // native module cannot fail while the bundle evaluates.
  const audio = getAudio();
  if (!audio) return null;
  try {
    player = audio.createAudioPlayer(require('../../assets/sounds/message.wav'));
    player.volume = 1;
    return player;
  } catch {
    return null;
  }
}

/** Plays the short incoming-message chime. Safe to call outside React. */
export function playMessageSound(): void {
  try {
    const p = getPlayer();
    if (!p) return;
    void p.seekTo(0).catch(() => {}).then(() => {
      p.play();
    });
  } catch {
    // Sound is non-critical; never block chat on it.
  }
}
