// Small stroke icons drawn inline, so no icon library or external file is needed.
import { ReactNode } from "react";

function Svg({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const LogoIcon = () => (
  <Svg size={18}>
    <path d="M3 9.5c2.25 0 2.25-2.5 4.5-2.5S9.75 9.5 12 9.5s2.25-2.5 4.5-2.5 2.25 2.5 4.5 2.5" />
    <path d="M3 16c2.25 0 2.25-2.5 4.5-2.5S9.75 16 12 16s2.25-2.5 4.5-2.5S18.75 16 21 16" />
  </Svg>
);

export const EventsIcon = () => (
  <Svg>
    <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
    <path d="M12 8.5v4" />
    <path d="M12 16h.01" />
  </Svg>
);

export const UsersIcon = () => (
  <Svg>
    <circle cx="10" cy="8" r="3.5" />
    <path d="M3.5 20v-1a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4v1" />
    <path d="M16 4.7a3.5 3.5 0 0 1 0 6.6" />
    <path d="M20.5 20v-1a4 4 0 0 0-2.5-3.7" />
  </Svg>
);

export const LogoutIcon = () => (
  <Svg size={16}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="M16 17l5-5-5-5" />
    <path d="M21 12H9" />
  </Svg>
);

export const KeyIcon = () => (
  <Svg size={16}>
    <circle cx="8" cy="15" r="4.5" />
    <path d="M11.2 11.8L20 3" />
    <path d="M16.5 6.5l3 3" />
  </Svg>
);

export const SearchIcon = () => (
  <Svg size={17}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </Svg>
);

export const DownloadIcon = () => (
  <Svg size={16}>
    <path d="M12 3v12" />
    <path d="M7 10l5 5 5-5" />
    <path d="M5 21h14" />
  </Svg>
);

export const PlusIcon = () => (
  <Svg size={16}>
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </Svg>
);

export const TrashIcon = () => (
  <Svg size={16}>
    <path d="M3 6h18" />
    <path d="M8 6V4h8v2" />
    <path d="M6 6l1 14h10l1-14" />
  </Svg>
);

export const CloseIcon = () => (
  <Svg size={18}>
    <path d="M18 6L6 18" />
    <path d="M6 6l12 12" />
  </Svg>
);

export const CheckIcon = () => (
  <Svg size={15}>
    <path d="M5 12l5 5L20 7" />
  </Svg>
);

export const DotIcon = () => (
  <Svg size={15}>
    <circle cx="12" cy="12" r="7" />
  </Svg>
);
