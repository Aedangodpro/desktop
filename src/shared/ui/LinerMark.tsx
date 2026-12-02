import logo from "@/assets/logo.svg";

export interface LinerMarkProps {
  /** Height of the mark in px; the width follows the artwork's 45:35 ratio. */
  size?: number;
  /** Accessible name. Omit for a decorative mark. */
  label?: string;
}

/**
 * The Liner mark as a tinted mask rather than a white image, so it always
 * carries the fixed brand mint. Light chrome puts it on a small dark badge so
 * the mark keeps its contrast there too.
 */
export function LinerMark({ size = 30, label }: LinerMarkProps) {
  const width = Math.round((size * 45) / 35);

  return (
    <span
      aria-hidden={label ? undefined : true}
      className="inline-flex shrink-0 items-center justify-center rounded-[7px] bg-brand-mark-backdrop p-[4px] select-none"
    >
      <span
        role={label ? "img" : undefined}
        aria-label={label}
        style={{
          display: "block",
          width,
          height: size,
          backgroundColor: "var(--brand-accent)",
          // The SVG import is a data URL with single quotes; the quotes around
          // the URL keep it a valid CSS token (an unquoted one is dropped).
          WebkitMaskImage: `url("${logo}")`,
          maskImage: `url("${logo}")`,
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
          WebkitMaskSize: "contain",
          maskSize: "contain",
        }}
      />
    </span>
  );
}

export default LinerMark;
