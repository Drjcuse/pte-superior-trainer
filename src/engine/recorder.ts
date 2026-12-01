/** Formats to try, best first: Opus in WebM (Chrome, Firefox, Edge), then AAC in MP4 (Safari). */
export const RECORDING_FORMATS = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
] as const;

/** The first format this browser can record, or null to let the browser choose. */
export function pickRecordingFormat(isTypeSupported: (mimeType: string) => boolean): string | null {
  return RECORDING_FORMATS.find((format) => isTypeSupported(format)) ?? null;
}

export interface ActiveRecording {
  mimeType: string;
  /** Stops the recorder and resolves with everything recorded. */
  stop(): Promise<Blob>;
}

export function startRecording(stream: MediaStream): ActiveRecording {
  const format = pickRecordingFormat((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, format ? { mimeType: format } : {});
  const chunks: Blob[] = [];
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  });
  recorder.start();
  const mimeType = recorder.mimeType || format || '';
  return {
    mimeType,
    stop: () =>
      new Promise<Blob>((resolve) => {
        recorder.addEventListener('stop', () => resolve(new Blob(chunks, { type: mimeType })), { once: true });
        if (recorder.state === 'inactive') resolve(new Blob(chunks, { type: mimeType }));
        else recorder.stop();
      }),
  };
}
