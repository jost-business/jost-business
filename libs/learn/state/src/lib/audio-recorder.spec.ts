import { recordingFileName } from './audio-recorder';

describe('recordingFileName', () => {
  // Local time, as the user reads it on the clock
  const startedAt = new Date(2026, 0, 5, 7, 4);

  it('names a WebM recording (Chrome, Firefox) with the padded time it started', () => {
    expect(recordingFileName('voice-recording', startedAt, new Blob([], { type: 'audio/webm;codecs=opus' }))).toBe('voice-recording-2026-01-05-0704.webm');
  });

  it('names an MP4 recording (Safari on iPhone) .m4a', () => {
    expect(recordingFileName('tab-recording', startedAt, new Blob([], { type: 'audio/mp4' }))).toBe('tab-recording-2026-01-05-0704.m4a');
  });
});
