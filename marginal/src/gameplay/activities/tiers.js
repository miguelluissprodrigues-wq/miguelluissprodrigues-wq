/** People and vehicles that happenings and acquaintances may use at once. `locals`: acquaintances that stand about; `sparks` of the fireworks. */
export const TIERS = {
  low: { people: 5, cars: 2, locals: 3, sparks: 600 },
  medium: { people: 6, cars: 3, locals: 3, sparks: 900 },
  high: { people: 6, cars: 3, locals: 4, sparks: 1200 },
  ultra: { people: 6, cars: 3, locals: 4, sparks: 1400 },
};
export const PHONE_TIERS = {
  low: { people: 4, cars: 2, locals: 2, sparks: 450 },
  medium: { people: 5, cars: 2, locals: 2, sparks: 700 },
  high: { people: 6, cars: 3, locals: 3, sparks: 900 },
  ultra: { people: 6, cars: 3, locals: 3, sparks: 1000 },
};
/** The row in force. `shed`: level of the knob `activities.cast`: 1 three people and a vehicle, 2 none at all. */
export function tierRow(quality, phone, shed = 0) {
  const row = (phone ? PHONE_TIERS : TIERS)[quality] ?? TIERS.low;
  return shed === 0 ? row : shed === 1 ? { ...row, people: 3, cars: 1, locals: 1, sparks: 350 } : { people: 0, cars: 0, locals: 0, sparks: 0 };
}
