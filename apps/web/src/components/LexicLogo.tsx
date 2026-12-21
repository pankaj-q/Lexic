export function LexicLogo({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="lexicLogoBg" x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B7BFF" />
          <stop offset="55%" stopColor="#6C5CE7" />
          <stop offset="100%" stopColor="#4F3CD6" />
        </linearGradient>
        <linearGradient id="lexicLogoGloss" x1="16" y1="4" x2="42" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="58" height="58" rx="16" fill="url(#lexicLogoBg)" />
      <rect x="5" y="5" width="54" height="28" rx="14" fill="url(#lexicLogoGloss)" />
      <rect x="4" y="4" width="56" height="56" rx="15" fill="none" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="1.5" />
      <rect x="19" y="13" width="26" height="38" rx="7" fill="#FFFFFF" fillOpacity="0.96" />
      <path d="M29 25.2C29 23.8 30.6 22.9 31.8 23.6L38.3 27.9C39.4 28.6 39.4 30.2 38.3 30.9L31.8 35.2C30.6 35.9 29 35 29 33.6V25.2Z" fill="#5C4AE7" />
      <rect x="24" y="40.5" width="16" height="3.2" rx="1.6" fill="#FFD60A" />
      <rect x="26.5" y="45.2" width="11" height="2.4" rx="1.2" fill="#5C4AE7" fillOpacity="0.35" />
      <path d="M49 12L50.3 15.7L54 17L50.3 18.3L49 22L47.7 18.3L44 17L47.7 15.7L49 12Z" fill="#FFD60A" />
    </svg>
  );
}
