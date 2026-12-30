// When the ship flies by forces and when by the invented fast drive. Real engines would take days between the planets. Pure module.

/** Above this height (m) there is no air to speak of: the top of the air, or 2 % of the radius. */
export const spaceLine = (body) => Math.max((body.def.atmo?.top ?? 0) * 1000, body.R * 0.02);
/** `h` height, `alt` above the ground, `boost` Shift held, `off` engines off (then it is a real orbit). */
export const fastDrive = ({ body, h, alt, boost, off }) => !off && (h > spaceLine(body) || boost && alt > 500);
