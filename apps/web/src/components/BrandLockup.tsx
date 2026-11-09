import { BRAND } from "@rakazo/contracts/brand";
import { useId } from "react";

function BrandMark({ className }: { className: string }) {
  const gradientId = useId();
  const { width, height, path, gradient } = BRAND.mark;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden="true">
      <defs>
        <linearGradient
          id={gradientId}
          x1={width}
          y1="0"
          x2="0"
          y2={height}
          gradientUnits="userSpaceOnUse"
        >
          {gradient.map((color, index) => (
            <stop key={color} offset={index / (gradient.length - 1)} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <path fill={`url(#${gradientId})`} d={path} />
    </svg>
  );
}

export function BrandLockup({ size = "md" }: { size?: "sm" | "md" }) {
  const small = size === "sm";
  return (
    <div
      className={`flex items-center ${small ? "gap-2" : "gap-3"}`}
      aria-label={BRAND.name}
      role="img"
    >
      <BrandMark className={small ? "h-[22px] w-5" : "h-9 w-8"} />
      <span
        aria-hidden="true"
        // off-scale: the wordmark is sized to the mark, not to body text
        className={`font-bold tracking-[-0.03em] text-foreground ${small ? "text-[19px]" : "text-[27px]"}`}
      >
        {BRAND.name}
      </span>
    </div>
  );
}
