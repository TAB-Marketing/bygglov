export const Logo = ({ name, dark }: { name: string; dark?: boolean }) => (
  <span className="flex items-center gap-2.5">
    <svg viewBox="0 0 24 24" className="size-8 shrink-0" aria-hidden>
      <path d="M3 21V9.5L12 3l9 6.5V13H11v8z" fill={dark ? "#143a36" : "#d8f178"} />
      <path d="M14 16h7v5h-7z" fill={dark ? "#c8e45c" : "#ffffff"} />
    </svg>
    <span className="text-[1.3125rem] font-semibold tracking-tight">{name}</span>
  </span>
);
