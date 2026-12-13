import { BbIcon } from "./bb-sdk";
import { Icon } from "./components/Icon";

/**
 * bb 0.52.0's native machine icon (kind + OS mark), falling back to a plain
 * computer glyph on older hosts without `host.experimental_icon` or `experimental_Icon`.
 */
export function MachineIcon({
  icon,
  host,
  className,
  "aria-label": ariaLabel,
  "aria-hidden": ariaHidden,
  title,
}: {
  icon?: string | null;
  host?: { name: string; experimental_icon?: string | null };
  className?: string;
  "aria-label"?: string;
  "aria-hidden"?: boolean;
  title?: string;
}) {
  const iconName = icon ?? host?.experimental_icon;
  const label = ariaLabel ?? (ariaHidden ? undefined : host ? `Machine: ${host.name}` : undefined);
  const tooltip = title ?? host?.name;
  // Fallback: delete when engines.bb reaches >=0.52.0.
  const glyph =
    typeof BbIcon === "function" && typeof iconName === "string" && iconName.trim().length > 0 ? (
      <BbIcon name={iconName} fallback="Computer" className={className} aria-label={label} aria-hidden={ariaHidden} />
    ) : (
      <Icon name="Computer" className={className} aria-label={label} aria-hidden={ariaHidden} />
    );
  return tooltip ? (
    <span title={tooltip} className="inline-flex shrink-0 items-center">
      {glyph}
    </span>
  ) : (
    glyph
  );
}
