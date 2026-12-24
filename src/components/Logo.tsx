import React, { useState } from 'react';

interface LogoProps {
  className?: string;
  size?: number;
  alt?: string;
}

const CHROME_ZEN_LOGO_PATH = '/assets/aistudio/Google_Chrome_icon__February_2022__19dc23b6.png';

export const Logo: React.FC<LogoProps> = ({
  className = '',
  size = 48,
  alt = 'Chrome Zen logo',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className={`shrink-0 rounded-full select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        <circle cx="50" cy="50" r="50" fill="#B49FD8" />
        <path d="M50 50 L93 25 A50 50 0 0 1 50 100 Z" fill="#7A56B8" />
        <path d="M50 50 L50 100 A50 50 0 0 1 7 25 Z" fill="#5B2D9E" />
        <circle cx="50" cy="50" r="24" fill="#FFFFFF" />
        <circle cx="50" cy="50" r="19" fill="#4A237A" />
      </svg>
    );
  }

  return (
    <img
      src={CHROME_ZEN_LOGO_PATH}
      alt={alt}
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`shrink-0 object-contain rounded-full select-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
};
