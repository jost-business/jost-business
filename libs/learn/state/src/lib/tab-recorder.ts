import { map, Observable } from 'rxjs';
import { recordAudio, RecordingRefused } from './audio-recorder';
import { asSourceRecorderEvent, MAX_RECORDING_MS, type SourceRecorderEvent } from './source-recorder';

/**
 * Records the sound of a browser tab the user picks, until `stop$` emits,
 * the user ends the sharing in the browser's own bar, or 10 minutes are up.
 *
 * getDisplayMedia shares sound only together with a picture, so a video
 * track is asked for and stopped at once: only the sound is recorded.
 * Chrome and Edge share a tab's sound; Firefox and Safari share none.
 */
export function recordTab(stop$: Observable<unknown>, now: () => Date = () => new Date()): Observable<SourceRecorderEvent> {
  return recordAudio(
    {
      supported: () => !!navigator.mediaDevices?.getDisplayMedia,
      unsupported: 'This browser cannot record a tab. Use Chrome or Edge on a computer, or choose a file.',
      // Tabs first in the browser's picker
      open: () => navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: true }),
      audioOf: shared => {
        shared.getVideoTracks().forEach(track => track.stop());
        const audio = shared.getAudioTracks();
        if (audio.length === 0) throw new RecordingRefused('No sound was shared. Choose a tab and turn on "Share tab audio".');
        if (audio[0].readyState === 'ended') throw new RecordingRefused('The sharing ended before the recording started.');
        return new MediaStream(audio);
      },
      openFailed: error => (error instanceof DOMException && error.name === 'NotAllowedError' ? 'No tab was shared.' : 'The tab could not be recorded.'),
      recordFailed: 'The tab could not be recorded.',
      maxMs: MAX_RECORDING_MS,
      timeslice: 1000,
    },
    stop$,
    now,
  ).pipe(map(asSourceRecorderEvent('tab-recording')));
}
