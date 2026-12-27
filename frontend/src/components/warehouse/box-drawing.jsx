import styles from "./warehouse.module.css";

// A box drawn to scale: a carton, or the usable space of a shelf. The front
// edge is the length, the edge going back is the width (depth).
//
// maxSpanCm: draws several boxes at one scale (see boxSpan), so they can be compared.
// clearanceCm: marks the height that must stay free.
// usedLengthCm: shades the shelf length taken by stock. The packing rule fills
//               a shelf in full-depth slices along its length, so this is
//               exactly the space it counts as used.
const DEPTH_X = 0.5;
const DEPTH_Y = 0.35;

const point = (x, y, z) => `${x + y * DEPTH_X},${-(z + y * DEPTH_Y)}`;
const face = (...points) => points.map((p) => point(...p)).join(" ");

export function boxSpan({ lengthCm, widthCm, heightCm }) {
  return Math.max(lengthCm + widthCm * DEPTH_X, heightCm + widthCm * DEPTH_Y);
}

function Box({ from = 0, length, width, height, className }) {
  const to = from + length;
  return (
    <g className={className}>
      <polygon points={face([from, 0, 0], [to, 0, 0], [to, 0, height], [from, 0, height])} />
      <polygon points={face([from, 0, height], [to, 0, height], [to, width, height], [from, width, height])} data-face="top" />
      <polygon points={face([to, 0, 0], [to, width, 0], [to, width, height], [to, 0, height])} data-face="side" />
    </g>
  );
}

export function BoxDrawing({ box, maxSpanCm, clearanceCm = 0, usedLengthCm = 0, label, className }) {
  const length = Number(box?.lengthCm);
  const width = Number(box?.widthCm);
  const height = Number(box?.heightCm);
  if (!(length > 0 && width > 0 && height > 0)) return null;

  const span = Math.max(maxSpanCm ?? 0, boxSpan({ lengthCm: length, widthCm: width, heightCm: height }));
  const margin = span * 0.04;
  const drawnWidth = length + width * DEPTH_X;
  const drawnHeight = height + width * DEPTH_Y;
  const viewWidth = (maxSpanCm ? span : drawnWidth) + margin * 2;
  const viewHeight = (maxSpanCm ? span : drawnHeight) + margin * 2;
  const clearance = Number(clearanceCm) || 0;
  const limit = height - clearance;
  const used = Math.min(Math.max(Number(usedLengthCm) || 0, 0), length);

  return (
    <svg
      viewBox={`${(drawnWidth - viewWidth) / 2} ${(-drawnHeight - viewHeight) / 2} ${viewWidth} ${viewHeight}`}
      className={`${styles.boxDrawing} ${className ?? ""}`}
      role="img"
      aria-label={label ?? `Box of ${length} by ${width} by ${height} cm, drawn to scale`}
    >
      {used > 0 && limit > 0 && <Box length={used} width={width} height={limit} className={styles.boxUsed} />}
      <Box length={length} width={width} height={height} className={styles.boxOutline} />
      {clearance > 0 && limit > 0 && (
        <polyline points={face([0, 0, limit], [length, 0, limit], [length, width, limit])} className={styles.boxClearance} />
      )}
    </svg>
  );
}
