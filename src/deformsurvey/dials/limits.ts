/**
 * The largest magnitude the solve will drive a bone field to (issue #419).
 *
 * 🚨 **This is the bound that replaces "gave up at 4.9e9".** A dial figure is an
 * instruction — *set `knob.scaleX` to this* — and past 2²⁴ a float32 cannot hold
 * two consecutive integers apart, so a number up there is not one an author can
 * set and read back; the emitted skeleton, which rounds to six decimals, has lost
 * the precision long before. A drive the mapping asks for beyond this is
 * therefore **not posed**: the bone stops at the bound, the runtime lands on some
 * other time, and the key is reported unreachable with the ask and the bound both
 * named — never printed as if it were advice.
 *
 * The runaway #419 was filed on reached 1.2e9, 2.5e9 and 4.9e9, all two orders
 * above this, and every dial `gallery/look` and the DW fixtures ask for is under
 * 200.
 */
export const DIAL_DRIVE_LIMIT = 2 ** 24;
