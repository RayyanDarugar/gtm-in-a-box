/**
 * Sidebar icon set, drawn in the same flat, single-hue geometric-shape
 * language as the marks in brand-files/ (circles, ovals, triangles, a
 * checkerboard of squares) rather than a generic line-icon library — there
 * was no existing icon set that covered arbitrary nav concepts like "chats"
 * or "who to talk to", so these are new but built from the same shape
 * vocabulary and the accent tokens already in app/globals.css.
 */

type IconProps = { className?: string }

const base = 'h-4 w-4 shrink-0'

/** 2x2 board of squares — Projects. */
export function ProjectsIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 18 18" className={className ?? base} aria-hidden="true">
      <rect x="1" y="1" width="7" height="7" rx="1.5" fill="var(--biloba)" />
      <rect x="10" y="1" width="7" height="7" rx="1.5" fill="var(--biloba)" opacity="0.5" />
      <rect x="1" y="10" width="7" height="7" rx="1.5" fill="var(--biloba)" opacity="0.5" />
      <rect x="10" y="10" width="7" height="7" rx="1.5" fill="var(--biloba)" />
    </svg>
  )
}

/** Three stacked ovals, narrowing — lines of conversation. Chats. */
export function ChatsIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 18 18" className={className ?? base} aria-hidden="true">
      <ellipse cx="9" cy="3.5" rx="8" ry="2.5" fill="var(--persimmon)" />
      <ellipse cx="9" cy="9" rx="6.5" ry="2.5" fill="var(--persimmon)" opacity="0.7" />
      <ellipse cx="9" cy="14.5" rx="5" ry="2.5" fill="var(--persimmon)" opacity="0.45" />
    </svg>
  )
}

/** Two ascending triangles — progress through stages. GTM Library. */
export function LibraryIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 18 18" className={className ?? base} aria-hidden="true">
      <path d="M9 1 L16 10 H2 Z" fill="var(--golden)" />
      <path d="M9 8 L17 17 H1 Z" fill="var(--golden)" opacity="0.5" />
    </svg>
  )
}

/** A solid bookmark ribbon. Used both as the static sidebar mark (always
 *  filled) and as the save/unsave toggle on a playbook (outline when unsaved). */
export function BookmarkIcon({ className, filled = true }: IconProps & { filled?: boolean }) {
  return (
    <svg viewBox="0 0 18 18" className={className ?? base} aria-hidden="true">
      <path
        d="M4 1.5 H14 A0.5 0.5 0 0 1 14.5 2 V16.5 L9 12.5 L3.5 16.5 V2 A0.5 0.5 0 0 1 4 1.5 Z"
        fill={filled ? 'var(--golden)' : 'none'}
        stroke="var(--golden)"
        strokeWidth={filled ? 0 : 1.6}
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Circle with a smaller offset square — combining something new. Contribute. */
export function ContributeIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 18 18" className={className ?? base} aria-hidden="true">
      <circle cx="7.5" cy="7.5" r="6.5" fill="var(--mint)" />
      <rect x="10" y="10" width="6.5" height="6.5" rx="1.5" fill="var(--salmon)" />
    </svg>
  )
}

/** 2x2 grid of dots — a network of people. Who to talk to. */
export function HiveIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 18 18" className={className ?? base} aria-hidden="true">
      <circle cx="5" cy="5" r="4" fill="var(--persimmon)" />
      <circle cx="13" cy="5" r="4" fill="var(--persimmon)" opacity="0.55" />
      <circle cx="5" cy="13" r="4" fill="var(--persimmon)" opacity="0.55" />
      <circle cx="13" cy="13" r="4" fill="var(--persimmon)" />
    </svg>
  )
}

/** Two half-ovals — a stack waiting for review. Review proposals. */
export function ReviewIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 18 18" className={className ?? base} aria-hidden="true">
      <path d="M1 8 A8 6 0 0 1 17 8 Z" fill="var(--biloba)" />
      <path d="M2.5 14 A6.5 4.5 0 0 1 15.5 14 Z" fill="var(--biloba)" opacity="0.5" />
    </svg>
  )
}

/** A wrench-like crossed pair — tools. GTM Tools. */
export function ToolsIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 18 18" className={className ?? base} aria-hidden="true">
      <rect x="7.5" y="1" width="3" height="16" rx="1.5" fill="var(--mint)" transform="rotate(45 9 9)" />
      <rect x="7.5" y="1" width="3" height="16" rx="1.5" fill="var(--mint)" opacity="0.55" transform="rotate(-45 9 9)" />
    </svg>
  )
}
