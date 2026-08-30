type P = { className?: string; size?: number };
const base = (size = 16) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
});

export const IconPlay = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M6 4.5 19 12 6 19.5z" fill="currentColor" stroke="none" /></svg>
);
export const IconPause = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none" /><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none" /></svg>
);
export const IconStop = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><rect x="5.5" y="5.5" width="13" height="13" rx="2.5" fill="currentColor" stroke="none" /></svg>
);
export const IconMonitor = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><rect x="2.5" y="4" width="19" height="13" rx="2" /><path d="M8.5 21h7M12 17v4" /></svg>
);
export const IconMic = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><rect x="9" y="2.5" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5" /></svg>
);
export const IconMicOff = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M3 3l18 18M9 9v2.5a3 3 0 0 0 4.5 2.6M15 11.5V5.5a3 3 0 0 0-5.9-.7" /><path d="M5 11a7 7 0 0 0 10.3 6.2M19 11a7 7 0 0 1-.5 2.6M12 18v3.5" /></svg>
);
export const IconCam = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><rect x="2.5" y="6" width="13" height="12" rx="2.5" /><path d="M15.5 11l6-3.5v9l-6-3.5z" /></svg>
);
export const IconCamOff = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M3 3l18 18" /><path d="M15.5 11l6-3.5v9l-3-1.7M13 6h-8.5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2H14a1.5 1.5 0 0 0 1.5-1.5V13" /></svg>
);
export const IconSpeaker = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z" /><path d="M16 9.2a4 4 0 0 1 0 5.6M18.8 6.6a8 8 0 0 1 0 10.8" /></svg>
);
export const IconZoom = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21M10.5 8v5M8 10.5h5" /></svg>
);
export const IconSparkle = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" /></svg>
);
export const IconScissors = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><circle cx="6" cy="6" r="2.6" /><circle cx="6" cy="18" r="2.6" /><path d="M8.2 7.6 20 18M20 6 8.2 16.4" /></svg>
);
export const IconTrash = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M4 6.5h16M9.5 6.5V4.8A1.3 1.3 0 0 1 10.8 3.5h2.4a1.3 1.3 0 0 1 1.3 1.3v1.7M6.5 6.5 7.4 19a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4l.9-12.5" /></svg>
);
export const IconDownload = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4 17.5v1.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5" /></svg>
);
export const IconUndo = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M4 9.5h10a5.5 5.5 0 0 1 0 11h-4M4 9.5 8.5 5M4 9.5 8.5 14" /></svg>
);
export const IconRedo = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M20 9.5H10a5.5 5.5 0 0 0 0 11h4M20 9.5 15.5 5M20 9.5 15.5 14" /></svg>
);
export const IconBack = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M15 5l-7 7 7 7" /></svg>
);
export const IconGauge = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M4 18a8 8 0 1 1 16 0" /><path d="M12 18l4.2-5.4" /></svg>
);
export const IconLayers = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M12 3.5 21 8l-9 4.5L3 8z" /><path d="M3.5 12.5 12 16.8l8.5-4.3M3.5 16.5 12 20.8l8.5-4.3" /></svg>
);
export const IconClose = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M6 6l12 12M18 6 6 18" /></svg>
);
export const IconCheck = ({ className, size }: P) => (
  <svg {...base(size)} className={className}><path d="M5 12.5 9.5 17 19 7" /></svg>
);
export const IconGithub = ({ className, size }: P) => (
  <svg viewBox="0 0 24 24" width={size ?? 16} height={size ?? 16} fill="currentColor" className={className}>
    <path d="M12 2C6.48 2 2 6.58 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.49l-.01-1.9c-2.78.62-3.37-1.2-3.37-1.2-.46-1.19-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.34 1.12 2.91.86.09-.66.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.05 0-1.12.39-2.03 1.03-2.74-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.3 9.3 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.71 1.03 1.62 1.03 2.74 0 3.92-2.34 4.79-4.57 5.04.36.32.68.94.68 1.9l-.01 2.82c0 .27.18.6.69.49A10.26 10.26 0 0 0 22 12.25C22 6.58 17.52 2 12 2z" />
  </svg>
);
