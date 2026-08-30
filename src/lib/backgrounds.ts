export type GradientPreset = {
  id: string;
  name: string;
  /** Colour stops, painted as a diagonal linear gradient. */
  stops: string[];
  /** Optional radial bloom painted on top, for depth. */
  bloom?: { color: string; x: number; y: number; r: number };
};

export const GRADIENTS: GradientPreset[] = [
  { id: 'ember', name: 'Ember', stops: ['#2b1055', '#7597de'], bloom: { color: '#f43f5e55', x: 0.2, y: 0.15, r: 0.8 } },
  { id: 'mint', name: 'Mint', stops: ['#0f3443', '#34e89e'] },
  { id: 'dusk', name: 'Dusk', stops: ['#141e30', '#243b55'], bloom: { color: '#8b5cf644', x: 0.8, y: 0.2, r: 0.7 } },
  { id: 'peach', name: 'Peach', stops: ['#ff9a9e', '#fecfef'] },
  { id: 'cobalt', name: 'Cobalt', stops: ['#1e3c72', '#2a5298'] },
  { id: 'graphite', name: 'Graphite', stops: ['#232526', '#414345'] },
  { id: 'sunset', name: 'Sunset', stops: ['#ff512f', '#dd2476'] },
  { id: 'lagoon', name: 'Lagoon', stops: ['#43cea2', '#185a9d'] },
  { id: 'grape', name: 'Grape', stops: ['#41295a', '#2f0743'], bloom: { color: '#a855f766', x: 0.5, y: 0.9, r: 0.9 } },
  { id: 'sand', name: 'Sand', stops: ['#e6dada', '#274046'] },
  { id: 'neon', name: 'Neon', stops: ['#0f0c29', '#302b63'], bloom: { color: '#22d3ee55', x: 0.15, y: 0.85, r: 0.75 } },
  { id: 'paper', name: 'Paper', stops: ['#f5f7fa', '#c3cfe2'] },
];

export const gradientById = (id: string) => GRADIENTS.find((g) => g.id === id) ?? GRADIENTS[0];

/** CSS string for swatches in the UI — mirrors what the canvas renderer paints. */
export const gradientCss = (g: GradientPreset) => `linear-gradient(135deg, ${g.stops[0]}, ${g.stops[1]})`;
