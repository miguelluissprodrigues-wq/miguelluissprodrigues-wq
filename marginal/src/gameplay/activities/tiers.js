/** People and vehicles that happenings and acquaintances may use at once. `locals`: acquaintances that stand about; `sparks` of the fireworks. */
export const TIERS = {
  low: { people: 5, cars: 2, locals: 2, sparks: 220 },
  medium: { people: 6, cars: 3, locals: 3, sparks: 420 },
  high: { people: 6, cars: 3, locals: 4, sparks: 700 },
  ultra: { people: 6, cars: 3, locals: 4, sparks: 900 },
};
export const PHONE_TIERS = {
  low: { people: 4, cars: 2, locals: 1, sparks: 160 },
  medium: { people: 5, cars: 2, locals: 2, sparks: 300 },
  high: { people: 6, cars: 3, locals: 3, sparks: 420 },
  ultra: { people: 6, cars: 3, locals: 3, sparks: 500 },
};
/** The row in force. `shed`: level of the knob `activities.cast`: 1 three people and a vehicle, 2 none at all. */
export function tierRow(quality, phone, shed = 0) {
  const row = (phone ? PHONE_TIERS : TIERS)[quality] ?? TIERS.low;
  return shed === 0 ? row : shed === 1 ? { ...row, people: 3, cars: 1, locals: 1, sparks: 160 } : { people: 0, cars: 0, locals: 0, sparks: 0 };
}
