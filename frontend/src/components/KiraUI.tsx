import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

export type KiraButtonVariant =
  | "primary"
  | "primary-blue"
  | "secondary-dark"
  | "secondary-white"
  | "ghost-dark"
  | "ghost-light"
  | "ghost-inline"
  | "error"
  | "ai";

export type KiraButtonSize = "micro" | "small" | "medium" | "default" | "large";

/** Exact four-dot loader matching Kira Button / Loaders module. */
export const BubbleLoader: React.FC<{ size?: KiraButtonSize; className?: string }> = ({
  size = "default",
  className,
}) => (
  <span className={`dgt-bubble-loader ${className || ""}`} data-size={size} aria-label="loading" role="status">
    <span />
    <span />
    <span />
    <span />
  </span>
);

export interface KiraButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: KiraButtonVariant;
  size?: KiraButtonSize;
  fullWidth?: boolean;
  circle?: boolean;
  solidIcon?: boolean;
  loading?: boolean;
  active?: boolean;
  leftDecorator?: React.ReactNode;
  label?: React.ReactNode;
}

/** Shared Kira pill button matching Button-D2OPz1QQ.css. */
export const KiraButton = React.forwardRef<HTMLButtonElement, KiraButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "default",
      fullWidth,
      circle,
      solidIcon,
      loading,
      active,
      leftDecorator,
      label,
      children,
      disabled,
      type = "button",
      ...rest
    },
    ref
  ) => (
    <button
      ref={ref}
      type={type}
      tabIndex={0}
      className={`dgt-btn ${className || ""}`}
      disabled={disabled || loading}
      data-variant={variant}
      data-size={size}
      data-full-width={fullWidth || undefined}
      data-circle={circle || undefined}
      data-solid-icon={solidIcon || undefined}
      data-loading={loading ? "true" : "false"}
      data-active={active || undefined}
      {...rest}
    >
      {leftDecorator && <span className="dgt-btn-left-dec">{leftDecorator}</span>}
      <span className="dgt-btn-content">
        {loading && (
          <span className="dgt-btn-loading-wrap">
            <BubbleLoader size={size} />
          </span>
        )}
        <span className={loading ? "dgt-btn-hidden-label" : undefined}>{label ?? children}</span>
      </span>
    </button>
  )
);
KiraButton.displayName = "KiraButton";

export interface BackButtonPillProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: KiraButtonSize;
  iconOnly?: boolean;
}

/** Kira BackButtonPill (`BackButtonPill-BTxdE2cb.css`). */
export const BackButtonPill: React.FC<BackButtonPillProps> = ({
  size = "small",
  iconOnly = false,
  children,
  className,
  ...rest
}) => (
  <KiraButton
    variant="secondary-dark"
    size={size}
    circle={iconOnly}
    aria-label={iconOnly || !children ? "Back" : undefined}
    className={`dgt-back-pill ${className || ""}`}
    {...rest}
  >
    <SvgArrowLeft />
    {!iconOnly && (children ?? "Back")}
  </KiraButton>
);

export interface KiraCheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "onChange"> {
  checked?: boolean;
  indeterminate?: boolean;
  variant?: "default" | "secondary-white";
  onChange?: (checked: boolean, event: React.ChangeEvent<HTMLInputElement>) => void;
  wrapperClassName?: string;
}

/** Kira circular-halo checkbox (`Checkbox-ChJdM9x2.css`). */
export const KiraCheckbox: React.FC<KiraCheckboxProps> = ({
  checked = false,
  indeterminate = false,
  disabled = false,
  variant = "default",
  onChange,
  onClick,
  wrapperClassName,
  className,
  id,
  "aria-label": ariaLabel,
  ...rest
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const autoId = useId();
  const inputId = id || autoId;

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = !!indeterminate;
    }
  }, [indeterminate]);

  return (
    <label
      htmlFor={inputId}
      className={`dgt-chk-wrap ${variant === "secondary-white" ? "secondary-white" : ""} ${
        disabled ? "disabled" : ""
      } ${wrapperClassName || ""}`}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        ref={inputRef}
        id={inputId}
        type="checkbox"
        className={`dgt-chk-input ${className || ""}`}
        checked={!!checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onClick={onClick}
        onChange={(e) => onChange?.(e.currentTarget.checked, e)}
        {...rest}
      />
      <svg
        viewBox="0 0 12 12"
        fill="none"
        className="dgt-chk-check"
        aria-hidden="true"
      >
        <path d="M2.2 6.2 4.8 8.8 9.8 3.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <svg
        viewBox="0 0 12 12"
        fill="none"
        className="dgt-chk-minus"
        aria-hidden="true"
      >
        <path d="M2.5 6h7" strokeLinecap="round" />
      </svg>
    </label>
  );
};

export interface ToggleOption<T extends string> {
  value: T;
  label?: React.ReactNode;
  icon?: React.ReactNode;
  title?: string;
  disabled?: boolean;
  "aria-label"?: string;
}

export interface ToggleButtonsProps<T extends string> {
  options: ToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  circles?: boolean;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}

/** Animated sliding-pill segmented control (`ToggleButtons-DAwZ9InF.css`). */
export function ToggleButtons<T extends string>({
  options,
  value,
  onChange,
  circles = false,
  disabled = false,
  className,
  "aria-label": ariaLabel,
}: ToggleButtonsProps<T>) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [thumbStyle, setThumbStyle] = useState<{ width: number; x: number; ready: boolean }>({
    width: 0,
    x: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const sync = () => {
      const activeEl = root.querySelector<HTMLElement>('[data-state="on"]');
      if (!activeEl) {
        setThumbStyle((prev) => (prev.width === 0 ? prev : { ...prev, width: 0 }));
        return;
      }
      const rect = activeEl.getBoundingClientRect();
      setThumbStyle({
        width: Math.ceil(rect.width || activeEl.offsetWidth),
        x: activeEl.offsetLeft,
        ready: true,
      });
    };
    sync();
    const raf = requestAnimationFrame(sync);
    let cancelled = false;
    if (typeof document !== "undefined" && (document as any).fonts?.ready) {
      (document as any).fonts.ready.then(() => {
        if (!cancelled) sync();
      });
    }
    if (typeof ResizeObserver === "undefined") {
      return () => {
        cancelled = true;
        cancelAnimationFrame(raf);
      };
    }
    const observer = new ResizeObserver(sync);
    observer.observe(root);
    root.querySelectorAll<HTMLElement>("button").forEach((b) => observer.observe(b));
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [value, options]);

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      data-disabled={disabled || undefined}
      className={`dgt-toggle-group ${circles ? "circles" : ""} ${className || ""}`}
      style={
        {
          "--toggle-buttons-selection-width": `${thumbStyle.width}px`,
          "--toggle-buttons-selection-x": `${thumbStyle.x}px`,
        } as React.CSSProperties
      }
    >
      <div
        className={`dgt-toggle-thumb ${thumbStyle.ready ? "" : "no-transition"}`}
        aria-hidden="true"
      />
      {options.map((opt) => {
        const isOn = opt.value === value;
        const optDisabled = disabled || opt.disabled;
        return (
          <button
            key={opt.value}
            type="button"
            className="dgt-toggle-btn"
            data-state={isOn ? "on" : "off"}
            data-disabled={optDisabled || undefined}
            disabled={optDisabled}
            title={opt.title}
            aria-pressed={isOn}
            aria-label={opt["aria-label"]}
            onClick={() => {
              if (!optDisabled && !isOn) onChange(opt.value);
            }}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface AlertModalProps {
  open: boolean;
  title: React.ReactNode;
  icon?: React.ReactNode;
  boldTitle?: boolean;
  wide?: boolean;
  children?: React.ReactNode;
  cancelLabel?: string;
  confirmLabel?: string;
  confirmVariant?: KiraButtonVariant;
  confirmDisabled?: boolean;
  loading?: boolean;
  leftFooter?: React.ReactNode;
  footer?: React.ReactNode;
  onCancel: () => void;
  onConfirm?: () => void;
}

/** Centered confirmation modal matching Kira AlertModal-C1hhyfAM.css. */
export const AlertModal: React.FC<AlertModalProps> = ({
  open,
  title,
  icon,
  boldTitle = true,
  wide = false,
  children,
  cancelLabel = "Cancel",
  confirmLabel = "Confirm",
  confirmVariant = "primary",
  confirmDisabled = false,
  loading = false,
  leftFooter,
  footer,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      className="kira-overlay"
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!loading) onCancel();
      }}
    >
      <div
        className="dgt-alert-modal"
        data-wide={wide || undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dgt-alert-header" data-bold={boldTitle || undefined}>
          {icon && <span className="dgt-alert-icon">{icon}</span>}
          <span>{title}</span>
        </div>
        {children !== undefined && <div className="dgt-alert-body">{children}</div>}
        <div className="dgt-alert-footer">
          {leftFooter && <div className="dgt-alert-footer-left">{leftFooter}</div>}
          {footer ?? (
            <>
              <KiraButton variant="secondary-dark" size="default" disabled={loading} onClick={onCancel}>
                {cancelLabel}
              </KiraButton>
              {onConfirm && (
                <KiraButton
                  variant={confirmVariant}
                  size="default"
                  disabled={confirmDisabled}
                  loading={loading}
                  onClick={onConfirm}
                >
                  {confirmLabel}
                </KiraButton>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/** Kira SvgMail01 icon (24x24 viewBox). */
export const SvgMail01: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="100%"
    height="100%"
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgMail01"
    className={className}
    aria-hidden="true"
  >
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m2 7 8.165 5.715c.661.463.992.695 1.351.784a2 2 0 0 0 .968 0c.36-.09.69-.32 1.351-.784L22 7M6.8 20h10.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C22 17.72 22 16.88 22 15.2V8.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C19.72 4 18.88 4 17.2 4H6.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C2 6.28 2 7.12 2 8.8v6.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C4.28 20 5.12 20 6.8 20"
    />
  </svg>
);

/** Kira SvgGoogle icon (solid G). */
export const SvgGoogle: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="2.5 -3.002 22 22.004"
    data-name="SvgGoogle"
    width="100%"
    height="100%"
    className={className}
    aria-hidden="true"
  >
    <path d="M13.958 6.08h10.36q.17.952.182 1.918a10.5 10.5 0 0 1-.182 1.918c-1.059 5.982-6.762 9.974-12.74 8.916S1.612 12.066 2.67 6.083C3.727.102 9.431-3.89 15.409-2.832a11 11 0 0 1 5.075 2.343l-2.703 2.733A7.07 7.07 0 0 0 13.479.806C9.51.802 6.288 4.018 6.283 7.99s3.209 7.196 7.179 7.201a7.19 7.19 0 0 0 6.936-5.275h-6.44z" />
  </svg>
);

/** Kira BackButtonPill left arrow glyph. */
export const SvgArrowLeft: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    width="16"
    height="16"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M19 12H5m0 0 6 6m-6-6 6-6"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
