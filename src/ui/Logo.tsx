interface LogoProps {
  size?: number;
}

export function Logo({ size = 28 }: LogoProps) {
  return (
    <svg
      className="logo-mark"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ct-logo-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a2026" />
          <stop offset="1" stopColor="#0a0c0f" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="46" height="46" rx="12" fill="url(#ct-logo-bg)" stroke="rgba(255,255,255,0.12)" />
      <path d="M14.5 32.5L24 17.5L34.5 28.5" stroke="#8ce0c8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="14.5" cy="32.5" r="4.2" fill="#f0b35e" />
      <circle cx="24" cy="17.5" r="4.2" fill="#8ce0c8" />
      <circle cx="34.5" cy="28.5" r="4.2" fill="#defff4" />
    </svg>
  );
}
