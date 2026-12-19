/**
 * The blurred, darker copy of a photo behind a narrower one ("Photo sides: Blurred" on set-times images,
 * docs/plans/mirror/set-times-doubles-plan.md). Worked out on a small picture that is then stretched to the frame, so
 * it costs next to nothing and looks the same at every output size.
 *
 * Pure pixel code, mirrored in `crates/flyer-imaging` (`soft_fill`): same pixels.
 */
import { blur3, boxRadius, type Px } from './mirrorFaces';

/** Width of the small picture (px). */
export const SOFT_FILL_W = 160;
/** Blur, as a share of the width (38 px on a 1080 px image). */
const SIGMA = 0.035;
const DARKER = 0.75;

export function softFill(px: Px): void {
  const { data, width, height } = px;
  const b = blur3(Float64Array.from(data), width, height, boxRadius(width * SIGMA));
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) data[i + c] = Math.round(b[i + c] * DARKER);
}
